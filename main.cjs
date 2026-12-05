'use strict';

const { app, BrowserWindow, ipcMain, protocol } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const editorURL = 'studio://editor/';
let win;
let gateway;
let port;
let startupTimer;

protocol.registerSchemesAsPrivileged([{
  scheme: 'studio',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
}]);

async function forwardToGateway(request) {
  const url = new URL(request.url);
  if (url.host !== 'editor' || request.method !== 'GET') {
    return new Response(null, { status: 403 });
  }
  if (!port) return new Response(null, { status: 503 });

  const destination = new URL('http://127.0.0.1:' + port);
  destination.pathname = url.pathname;
  destination.search = url.search;
  try {
    // Loopback traffic must stay local even when Chromium uses a proxy or DNS override.
    return await fetch(destination, { redirect: 'error' });
  } catch (error) {
    console.error('Local gateway request failed:', url.pathname, error.cause || error);
    return new Response('Local gateway unavailable', { status: 502 });
  }
}

function stopGateway() {
  clearTimeout(startupTimer);
  const child = gateway;
  gateway = null;
  port = null;
  if (child) child.stdin.end();
}

function showFailure(message) {
  stopGateway();
  if (!win || win.isDestroyed()) return;
  const safe = String(message).replace(/[&<>"]/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'
  })[c]);
  const html = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>3D Studio</title>
    <body style="font:16px system-ui;background:#192c40;color:white;padding:35px">
    <h2>Не удалось запустить 3D Studio</h2><p>${safe}</p>
    <button id="retry" style="padding:12px">Повторить запуск</button>
    <script>document.getElementById('retry').onclick = () => window.studio.start()</script></body></html>`;
  win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html)).catch(console.error);
}

function start() {
  if (gateway || !win || win.isDestroyed()) return;
  const web = app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, 'app');
  const exe = path.join(app.isPackaged ? process.resourcesPath : path.join(web, 'dist'), 'studio-gateway.exe');
  if (!fs.existsSync(exe)) return showFailure('В установщике отсутствует studio-gateway.exe.');
  if (!fs.existsSync(path.join(web, 'index.html'))) return showFailure('В установщике отсутствует index.html.');

  const env = { ...process.env, STUDIO_WEB_ROOT: web };
  delete env.THINGIVERSE_TOKEN;
  const child = spawn(exe, ['--port', '0', '--parent-stdin'], { cwd: web, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  gateway = child;
  const fail = message => {
    if (gateway === child) showFailure(message);
  };
  startupTimer = setTimeout(() => fail('Сервер не запустился за 35 секунд.'), 35000);
  let output = '';
  child.stdout.on('data', chunk => {
    if (gateway !== child || port) return;
    output = (output + chunk.toString()).slice(-4096);
    const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
    if (!match) return;
    const announcedPort = Number(match[1]);
    if (announcedPort < 1 || announcedPort > 65535) return;
    port = announcedPort;
    win.loadURL(editorURL).then(() => {
      if (gateway === child) clearTimeout(startupTimer);
    }).catch(err => fail('Не удалось открыть редактор. ' + err.message));
  });
  child.stdin.on('error', err => { if (err.code !== 'EPIPE') fail(err.message); });
  child.stderr.on('data', chunk => console.error('Gateway:', chunk.toString().slice(0, 300)));
  child.on('error', err => fail('Ошибка запуска сервера. ' + err.message));
  child.on('exit', code => fail('Локальный сервер завершился. Код ' + code));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    protocol.handle('studio', forwardToGateway);
    win = new BrowserWindow({
      width: 1450, height: 920, backgroundColor: '#192c40', autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') }
    });
    ipcMain.on('studio:start', event => {
      if (event.sender === win.webContents && event.senderFrame === win.webContents.mainFrame && event.senderFrame.url.startsWith('data:')) start();
    });
    win.maximize();
    start();
  });
  app.on('before-quit', stopGateway);
  app.on('window-all-closed', () => app.quit());
}

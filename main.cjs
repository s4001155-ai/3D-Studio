'use strict';

const { app, BrowserWindow, dialog, ipcMain, protocol } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const editorURL = 'studio://editor/';
let win;
let gateway;
let catalogPort;

protocol.registerSchemesAsPrivileged([{
  scheme: 'studio',
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true }
}]);

function webRoot() {
  return app.isPackaged ? path.join(process.resourcesPath, 'web') : path.join(__dirname, 'app');
}

async function serveEditorRequest(request) {
  const url = new URL(request.url);
  if (url.host !== 'editor' || request.method !== 'GET') return new Response(null, { status: 403 });
  const isIndex = url.pathname === '/' || url.pathname === '/index.html';
  const isModule = /^\/vendor\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-][A-Za-z0-9_.-]*\.js$/.test(url.pathname);
  const workshopModule = /^\/workshop\/[a-z][a-z-]*\.js$/.test(url.pathname);
  if (isIndex || isModule || workshopModule) {
    const file = isIndex ? 'index.html' : url.pathname.slice(1);
    try {
      const body = await fs.promises.readFile(path.join(webRoot(), file));
      return new Response(body, { headers: {
        'Content-Type': isIndex ? 'text/html; charset=utf-8' : 'text/javascript; charset=utf-8',
        'Cache-Control': 'no-store'
      } });
    } catch (error) {
      console.error('Cannot open editor resource:', file, error.message);
      return new Response('Editor resource unavailable', { status: 404 });
    }
  }
  if (!url.pathname.startsWith('/studio-v5/') && !url.pathname.startsWith('/studio-api/')) {
    return new Response(null, { status: 404 });
  }
  try {
    const port = await getCatalogPort();
    const destination = new URL('http://127.0.0.1:' + port);
    destination.pathname = url.pathname;
    destination.search = url.search;
    return await fetch(destination, { redirect: 'error' });
  } catch (error) {
    console.error('Catalog unavailable:', error.message);
    return Response.json({ error: 'Локальный каталог недоступен. Повторите поиск.' }, { status: 503 });
  }
}

function stopGateway() {
  const child = gateway;
  gateway = null;
  catalogPort = null;
  if (child) child.stdin.end();
}

function getCatalogPort() {
  if (catalogPort) return catalogPort;
  const web = webRoot();
  const exe = path.join(app.isPackaged ? process.resourcesPath : path.join(web, 'dist'), 'studio-gateway.exe');
  const env = { ...process.env, STUDIO_WEB_ROOT: web };
  delete env.THINGIVERSE_TOKEN;
  const child = spawn(exe, ['--port', '0', '--parent-stdin'], {
    cwd: web, env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe']
  });
  gateway = child;
  catalogPort = new Promise((resolve, reject) => {
    const fail = err => {
      clearTimeout(timer);
      if (gateway === child) stopGateway();
      reject(err);
    };
    // On the first installed launch, Windows can take longer to start the bundled executable.
    const timer = setTimeout(() => fail(new Error('Catalog startup timed out after 90 seconds')), 90000);
    let output = '';
    function readPort(chunk) {
      output = (output + chunk.toString()).slice(-4096);
      const match = output.match(/http:\/\/127\.0\.0\.1:(\d+)\//);
      if (!match) return;
      const port = Number(match[1]);
      if (port < 1 || port > 65535) return;
      clearTimeout(timer);
      child.stdout.removeListener('data', readPort);
      child.stdout.resume();
      resolve(port);
    }
    child.stdout.on('data', readPort);
    child.stderr.on('data', chunk => console.error('Gateway:', chunk.toString().slice(0, 300)));
    child.stdin.on('error', err => { if (err.code !== 'EPIPE') fail(err); });
    child.on('error', fail);
    child.on('exit', code => fail(new Error('Catalog exited with code ' + code)));
  });
  return catalogPort;
}

function showFailure(message) {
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
  if (!win || win.isDestroyed()) return;
  if (!fs.existsSync(path.join(webRoot(), 'index.html'))) return showFailure('В установщике отсутствует index.html.');
  win.loadURL(editorURL).catch(err => showFailure('Не удалось открыть редактор. ' + err.message));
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
    protocol.handle('studio', serveEditorRequest);
    win = new BrowserWindow({
      width: 1450, height: 920, backgroundColor: '#192c40', autoHideMenuBar: true,
      webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs') }
    });
    ipcMain.handle('studio:save-video', async (event, bytes) => {
      if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== editorURL) throw Error('Unknown editor');
      if (!(bytes instanceof Uint8Array) || bytes.length < 4 || bytes.length > 64 * 1024 * 1024 || Buffer.from(bytes.subarray(0, 4)).toString('hex') !== '1a45dfa3') throw Error('Invalid video');
      const result = await dialog.showSaveDialog(win, { defaultPath: '3D-Studio-360.webm', filters: [{name:'WebM',extensions:['webm']}] });
      if (result.canceled || !result.filePath) return false;
      await fs.promises.writeFile(result.filePath, bytes);
      return true;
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

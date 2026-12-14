'use strict';

const { app, BrowserWindow, dialog, ipcMain, protocol } = require('electron');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const editorURL = 'studio://editor/';
let win;
let gateway;
let catalogPort;

const localModel = 'qwen3:4b-instruct';
const cableSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['diameter', 'count', 'clearance', 'unsupported'],
  properties: {
    diameter: { type: ['number', 'null'], minimum: 2, maximum: 20 },
    count: { type: ['integer', 'null'], minimum: 1, maximum: 8 },
    clearance: { type: ['number', 'null'], minimum: 0, maximum: 2 },
    unsupported: { type: 'boolean' }
  }
};
const cableInstructions = [
  'Извлеки параметры открытого держателя кабеля из одного описания. Ответ только в JSON.',
  'diameter — диаметр кабеля в мм (2–20), count — целое число пазов (1–8),',
  'clearance — зазор с одной стороны в мм (0–2). Если зазор не упомянут, используй 0.4. Фразы «без зазора» и «нулевой зазор» явно означают clearance = 0.',
  'Различай диаметр, число пазов и зазор. Понимай десятичные запятые и числа, написанные словами.',
  'Один кабель занимает один паз. Число проводов или кабелей означает число пазов.',
  'Не придумывай диаметр или число пазов. Если величина не указана или неоднозначна, верни null только для этой величины.',
  'Не меняй числа для попадания в диапазон. Если размеры или модель выходят за пределы шаблона, unsupported = true, иначе false.',
  'Пример: «Три паза под кабель 6,5 мм, зазор 0,2 мм» → {"diameter":6.5,"count":3,"clearance":0.2,"unsupported":false}.',
  'Пример: «Два паза под кабель 8 мм, без зазора» → {"diameter":8,"count":2,"clearance":0,"unsupported":false}.',
  'Пример: «Держатель на четыре провода» → {"diameter":null,"count":4,"clearance":0.4,"unsupported":false}.',
  JSON.stringify(cableSchema)
].join(' ');
const vectorSchema = (length, minimum, maximum) => ({
  type: 'array', minItems: length, maxItems: length,
  items: { type: 'number', minimum, maximum }
});
const { alignments, faceAlignment, resolveObjectPlan } = require('./generated-plan.cjs');
const shortName = { type: 'string', minLength: 1, maxLength: 80 };
const parentIndex = { type: 'integer', minimum: 0, maximum: 6 };
const placementFields = {
  name: shortName,
  position: { ...vectorSchema(3, -300, 300), description: 'Free part: [center X, bottom Y, center Z] in mm.' },
  rotation: vectorSchema(3, -360, 360),
  anchor: {
    oneOf: [
      { type: 'object', additionalProperties: false, required: ['part', 'face'],
        properties: { part: parentIndex, face: { enum: Object.keys(faceAlignment) } } },
      { type: 'object', additionalProperties: false, required: ['part', 'align'],
        properties: { part: parentIndex, align: { type: 'array', minItems: 3, maxItems: 3, items: { enum: alignments } } } }
    ]
  }
};
const objectSchema = {
  type: 'object', additionalProperties: false, required: ['name', 'parts'],
  properties: {
    name: shortName,
    parts: {
      type: 'array', minItems: 1, maxItems: 8,
      items: {
        oneOf: [
          { type: 'object', additionalProperties: false, required: ['name', 'kind', 'size'],
            properties: { ...placementFields, kind: { enum: ['box', 'cylinder', 'sphere'] }, size: vectorSchema(3, 0.1, 300) } },
          { type: 'object', additionalProperties: false, required: ['name', 'kind', 'thickness', 'outline'],
            properties: { ...placementFields, kind: { const: 'profile' }, thickness: { type: 'number', minimum: 0.1, maximum: 300 },
              outline: { type: 'array', minItems: 3, maxItems: 25, items: vectorSchema(2, -300, 300) } } }
        ]
      }
    }
  }
};
function objectInstructions(description) {
  const rules = [
    'Создай запрошенный трёхмерный предмет как JSON с name и parts. Подбери недостающие размеры сам. 1–8 редактируемых деталей с короткими русскими именами.',
    'Тела: box — брусок, cylinder — цилиндр с осью Y, sphere — шар или эллипсоид. У них size=[ширина,высота,глубина] в мм: три положительных числа. У тела вращения ширина и глубина равны диаметру.',
    'Ось Y вертикальна. Свободная деталь задаётся position=[центр X, низ Y, центр Z]. По умолчанию она основанием стоит в [0,0,0]. Опускай rotation, если поворот не нужен.',
    'Для соединения вместо position используй anchor: part — индекс ранее заданной детали, face — сторона крепления (top, bottom, left, right, front, back). Это устанавливает деталь снаружи точно по центру грани. Для детали сверху используй face="top". Первая деталь всегда без anchor.',
    'Произвольный плоский силуэт — kind="profile", outline из точек [x,y] в миллиметрах по внешнему контуру и thickness по Z.',
    'Не добавляй части и повороты, которых не требует предмет. Сохрани явно заданное число деталей, размеры и расположение.'
  ];
  if (/контур|силуэт|вырез|выемк|профил|вершин|многоуголь|outline|contour|polygon|cutout|profile/iu.test(description)) {
    rules.push('Для единой пластины с фигурным краем создай один profile. Обходи только границу оставшегося материала, включая внутренние углы. Вырез — пустое пространство. Вершины идут по порядку, без пересечений, от 3 до 24. Если даны точки в мм, перенеси их точно.');
  }
  if (/симметр|по\s+(углам|краям|сторонам)|(?:^|[^\p{L}])(ряд|парн|повтор)|corners|symmetr|opposite/iu.test(description)) {
    rules.push('Для совмещения по разным осям у anchor вместо face используй align=[X,Y,Z]. min или max совмещают края изнутри, before или after — приставляют снаружи, center — совпадение центров, offset — сдвиг position по этой оси.',
      'both расставляет одинаковую деталь у обоих краёв одной оси, две оси both дают четыре копии. Группа по четырём нижним углам: align=["both","before","both"]; по четырём верхним: ["both","after","both"]. Это одна запись в parts. Не дублируй экземпляры.');
  }
  return rules.join(' ');
}

let pendingLocalRequest = null;
function cancelObjectDescription(requestId = 0) {
  if (!Number.isSafeInteger(requestId) || !pendingLocalRequest || pendingLocalRequest.requestId !== requestId) return false;
  const { controller } = pendingLocalRequest;
  pendingLocalRequest = null;
  controller.abort();
  return true;
}

async function requestLocalJSON(description, instructions, schema, options, timeout, requestId, revision = []) {
  if (pendingLocalRequest) return { error: 'busy' };
  const request = { requestId, controller: new AbortController() };
  pendingLocalRequest = request;
  const timeoutSignal = AbortSignal.timeout(timeout);
  const signal = AbortSignal.any([request.controller.signal, timeoutSignal]);
  const failure = code => {
    if (request.controller.signal.aborted) return { error: 'cancelled' };
    return { error: timeoutSignal.aborted ? 'timeout' : code };
  };
  try {
    let response;
    try {
      response = await fetch('http://127.0.0.1:11434/api/chat', {
        method: 'POST', redirect: 'error', signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: localModel, stream: false, format: schema,
          messages: [
            { role: 'system', content: instructions },
            { role: 'user', content: description.trim() },
            ...revision
          ],
          options: { temperature: 0, num_ctx: 4096, ...options }
        })
      });
    } catch {
      return failure('unavailable');
    }
    if (!response.ok) {
      await response.body?.cancel();
      return { error: response.status === 404 ? 'model' : 'service' };
    }
    try {
      const result = await response.json();
      if (signal.aborted) return failure('output');
      if (result.done !== true || result.done_reason === 'length') return { error: 'output' };
      const content = result.message?.content;
      if (typeof content !== 'string' || content.length > 32768) return { error: 'output' };
      const value = JSON.parse(content);
      if (!value || typeof value !== 'object' || Array.isArray(value)) return { error: 'output' };
      return { value };
    } catch {
      return failure('output');
    }
  } finally {
    if (pendingLocalRequest === request) pendingLocalRequest = null;
  }
}

async function describeCable(description) {
  if (typeof description !== 'string' || description.length > 280 || !description.trim()) return { error: 'description' };
  const { value, error } = await requestLocalJSON(description, cableInstructions, cableSchema, { num_predict: 160 }, 90000);
  if (error) return { error };
  const { diameter, count, clearance, unsupported } = value;
  if (typeof unsupported !== 'boolean') return { error: 'output' };
  if (unsupported) return { clarification: 'unsupported' };
  if ((diameter !== null && (!Number.isFinite(diameter) || diameter < 2 || diameter > 20)) ||
      (count !== null && (!Number.isInteger(count) || count < 1 || count > 8)) ||
      (clearance !== null && (!Number.isFinite(clearance) || clearance < 0 || clearance > 2))) return { error: 'output' };
  if (diameter === null && count === null) return { clarification: 'both' };
  if (diameter === null) return { clarification: 'diameter' };
  if (count === null) return { clarification: 'count' };
  if (clearance === null) return { clarification: 'clearance' };
  return { diameter, count, clearance };
}

async function describeObject(description, requestId = 0) {
  if (!Number.isSafeInteger(requestId) || requestId < 0) return { error: 'description' };
  if (typeof description !== 'string' || description.length > 600 || !description.trim()) return { error: 'description' };
  let revision = [];
  for (let attempt = 0; attempt < 2; attempt++) {
    const { value, error } = await requestLocalJSON(description, objectInstructions(description), objectSchema, { num_predict: 2200 }, 360000, requestId, revision);
    if (error && error !== 'output') return { error };
    const plan = value ? resolveObjectPlan(value) : { error: 'output', reason: 'Верни компактный завершённый JSON-объект по заданной схеме.' };
    if (!plan.error) return plan;
    if (attempt === 0) {
      const previous = value ? JSON.stringify(value) : '';
      revision = [];
      if (previous && previous.length <= 4500) revision.push({ role: 'assistant', content: previous });
      revision.push({ role: 'user', content: 'Проверка отклонила модель. ' + plan.reason +
        ' Исправь причину и заново верни весь объект по исходному описанию и той же схеме.' });
    }
  }
  return { error: 'output' };
}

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

// The Electron test harness checks for this contract before opening an executable.
const hiddenTestWindows = process.env.STUDIO_TEST_HIDDEN_WINDOWS === '1';

// An isolated test must never activate an already-running editor through the instance lock.
if (!hiddenTestWindows && !app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (hiddenTestWindows || !win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    protocol.handle('studio', serveEditorRequest);
    win = new BrowserWindow({
      width: 1450, height: 920, backgroundColor: '#192c40', autoHideMenuBar: true,
      ...(hiddenTestWindows && { show: false, focusable: false, fullscreenable: false, skipTaskbar: true }),
      webPreferences: {
        nodeIntegration: false, contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.cjs'),
        ...(hiddenTestWindows && { backgroundThrottling: false, disableDialogs: true, disableHtmlFullscreenWindowResize: true })
      }
    });
    if (hiddenTestWindows) {
      // Keep native activation and renderer popups off the desktop for the lifetime of the test.
      for (const method of ['show', 'showInactive', 'focus', 'maximize', 'restore', 'setFullScreen', 'setKiosk']) {
        win[method] = () => {};
      }
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      win.webContents.session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
      dialog.showSaveDialog = async () => ({ canceled: true, filePath: '' });
    }
    const editorCommands = {
      'studio:describe-cable': describeCable,
      'studio:describe-object': describeObject,
      'studio:cancel-object-description': cancelObjectDescription
    };
    for (const [channel, handler] of Object.entries(editorCommands)) {
      ipcMain.handle(channel, (event, ...args) => {
        if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== editorURL) throw Error('Unknown editor');
        return handler(...args);
      });
    }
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
    if (!hiddenTestWindows) win.maximize();
    start();
  });
  app.on('before-quit', stopGateway);
  app.on('window-all-closed', () => app.quit());
}

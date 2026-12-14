'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const electron = require('./hidden-electron.cjs');

async function run(profile, phase) {
  const app = await electron.launch({
    executablePath: process.env.STUDIO_TEST_EXE || path.resolve('dist/win-unpacked/3D Studio.exe'),
    args: ['--user-data-dir=' + profile, '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
      '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1'],
    timeout: 45000
  });
  app.process().stderr?.on('data', chunk => {
    const message = chunk.toString();
    if (/Catalog unavailable|Gateway:|editor resource/i.test(message)) console.error(message.trim());
  });
  const errors = [];
  let page;
  try {
    page = await app.firstWindow();
    const windows = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().map(window => ({
      visible: window.isVisible(), focused: window.isFocused(),
      fullscreen: window.isFullScreen(), focusable: window.isFocusable()
    })));
    assert(windows.length > 0);
    for (const state of windows) {
      assert.deepEqual(state, { visible: false, focused: false, fullscreen: false, focusable: false });
    }
    page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
    page.on('console', m => { if (m.type() === 'error') console.error(m.text()); });
    page.on('requestfailed', r => console.error('Request failed:', r.url(), r.failure()?.errorText));
    await page.waitForURL('studio://editor/', { timeout: 45000 });
    if (await page.locator('#retry').count()) throw Error('Gateway startup failed');
    await page.waitForFunction(() => typeof document.querySelector('#newProject')?.onclick === 'function');
    const catalog = await page.evaluate(async () => {
      const response = await fetch('/studio-v5/status');
      return { status: response.status, data: await response.json() };
    });
    assert.equal(catalog.status, 200, JSON.stringify(catalog.data));
    assert.equal(catalog.data.cloud, true);
    if (phase === 'create') {
      await page.evaluate(() => {
        document.querySelector('#newProjectName').value = 'Offline test';
        for (const id of ['newProject', 'sphere', 'cylinder', 'undo', 'undo']) document.getElementById(id).click();
      });
      assert.equal(await page.locator('#objects button').count(), 1);
      await page.evaluate(() => {
        document.getElementById('sphere').click();
        document.getElementById('homeProject').click();
      });
      assert.equal(await page.locator('#projectList .project-row strong').textContent(), 'Offline test');
    } else {
      await page.locator('#projectList .project-thumbnail').evaluate(el => el.click());
      assert.equal(await page.locator('#objects button').count(), 2);
      assert.equal(await page.locator('#projectHome').evaluate(el => el.hidden), true);
      await require('./test-workshop.cjs')(page,app,profile);
    }
    assert.deepEqual(errors, []);
    console.log(phase + ': offline editor passed');
  } catch (error) {
    console.error('Failed phase:', phase, 'URL:', page?.url());
    if (page) console.error((await page.locator('body').innerText({timeout: 2000}).catch(() => '')).slice(0, 500));
    throw error;
  } finally {
    const stop = setTimeout(() => app.process().kill(), 8000);
    try { await app.close(); } finally { clearTimeout(stop); }
  }
}

async function main() {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), '3d-studio-test-'));
  try {
    await run(profile, 'create');
    await run(profile, 'reopen');
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

if (!process.versions.electron) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), '3d-studio-test-'));
  try {
    for (const phase of ['create', 'reopen']) {
      const result = spawnSync(require('electron'), [__filename, profile, phase], {
        encoding: 'utf8', timeout: 90000
      });
      if (result.error) throw result.error;
      assert.equal(result.status, 0, result.stderr);
      assert.ok(result.stdout.includes('STUDIO_TEST_OK'), result.stderr || result.stdout);
    }
    console.log('Offline create, save and reopen passed across two desktop launches.');
  } finally {
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
} else {
  const { app } = require('electron');
  const [profile, phase] = process.argv.slice(-2);
  app.setPath('userData', profile);
  app.commandLine.appendSwitch('use-angle', 'swiftshader');
  app.commandLine.appendSwitch('enable-unsafe-swiftshader');
  const timer = setTimeout(() => {
    console.error('Editor did not become ready');
    app.quit();
  }, 60000);

  app.on('web-contents-created', (_event, contents) => {
    contents.session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*'] }, (details, callback) => {
      callback({ cancel: new URL(details.url).hostname !== '127.0.0.1' });
    });
    contents.on('did-finish-load', async () => {
      try {
        assert.equal(contents.getURL(), 'studio://editor/', await contents.executeJavaScript('document.body.innerText.slice(0, 400)'));
        const result = await contents.executeJavaScript(phase === 'create' ? `(() => {
          document.getElementById('newProjectName').value = 'Offline test';
          document.getElementById('newProject').click();
          document.getElementById('sphere').click();
          document.getElementById('cylinder').click();
          document.getElementById('undo').click();
          document.getElementById('undo').click();
          if (document.querySelectorAll('#objects button').length !== 1) throw Error('Undo did not remove both shapes');
          document.getElementById('sphere').click();
          document.getElementById('homeProject').click();
          const project = JSON.parse(localStorage.getItem('3dstudio.projects.v1'))[0];
          return [project.name, project.data.scene.object.children.length];
        })()` : `(() => {
          const row = document.querySelector('#projectList .project-row');
          row.querySelector('.project-thumbnail').click();
          return [row.querySelector('strong').textContent, document.querySelectorAll('#objects button').length,
            document.getElementById('projectHome').hidden];
        })()`);
        assert.deepEqual(result, phase === 'create' ? ['Offline test', 2] : ['Offline test', 2, true]);
        console.log('STUDIO_TEST_OK');
      } catch (error) {
        console.error(error);
      } finally {
        clearTimeout(timer);
        app.quit();
      }
    });
  });
  require('../main.cjs');
}

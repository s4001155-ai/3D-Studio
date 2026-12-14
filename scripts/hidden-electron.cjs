'use strict';

const fs = require('node:fs');
const path = require('node:path');
const childProcess = require('node:child_process');

// Playwright 1.48 launches Electron through cmd.exe on Windows. Cover console helpers
// (including its synchronous taskkill fallback) before Playwright captures spawn.
if (process.platform === 'win32') {
  for (const method of ['spawn', 'spawnSync']) {
    const original = childProcess[method];
    childProcess[method] = function spawnHidden(command, args, options) {
      if (!Array.isArray(args)) return original(command, { ...args, windowsHide: true });
      return original(command, args, { ...options, windowsHide: true });
    };
  }
}

const { _electron } = require('playwright-core');

function assertHiddenWindowSupport(options) {
  const repository = options.cwd || process.cwd();
  const executable = path.resolve(repository, options.executablePath);
  const resources = path.join(path.dirname(executable), 'resources');
  let main;
  if (options.args.includes('.') && path.basename(executable).toLowerCase() === 'electron.exe') {
    main = fs.readFileSync(path.join(repository, 'main.cjs'), 'utf8');
  } else if (fs.existsSync(path.join(resources, 'app.asar'))) {
    // Older packaged applications ignore the hidden-windows flag. Inspect before launch.
    const asar = require('@electron/asar');
    main = asar.extractFile(path.join(resources, 'app.asar'), 'main.cjs').toString('utf8');
  } else {
    main = fs.readFileSync(path.join(resources, 'app', 'main.cjs'), 'utf8');
  }
  if (!main.includes("const hiddenTestWindows = process.env.STUDIO_TEST_HIDDEN_WINDOWS === '1';")) {
    throw new Error('The selected editor lacks hidden test window support. Use the current sources or rebuild the test executable.');
  }
}

// Supply a unique --user-data-dir with each test. The default editor uses its normal startup.
async function launch(options) {
  if (!options.args.some(arg => arg.startsWith('--user-data-dir=') && arg.length > '--user-data-dir='.length)) {
    throw new Error('Hidden Electron tests need a separate --user-data-dir.');
  }
  assertHiddenWindowSupport(options);
  return _electron.launch({
    ...options,
    env: { ...process.env, ...options.env, STUDIO_TEST_HIDDEN_WINDOWS: '1' }
  });
}

module.exports = { launch };

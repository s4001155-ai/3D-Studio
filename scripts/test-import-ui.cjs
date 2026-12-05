'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {before, test} = require('node:test');

let core, THREE;
before(async () => {
  core = await import('../app/stl-import.mjs');
  THREE = await import('three');
});

// Execute the actual editor entry point in a small host, without loading WebGL
// or contacting a provider. The assertions cover behavior, not source formatting.
const html = fs.readFileSync(path.join(__dirname, '../app/index.html'), 'utf8');
const start = html.indexOf('async function v5import(');
const end = html.indexOf('async function v5search(', start);
assert.ok(start !== -1 && end > start, 'Editor import entry point is present');
const importSource = html.slice(start, end);
const multipartStart = html.indexOf('async function v541ImportParts(');
assert.ok(multipartStart !== -1 && multipartStart < start);
const multipartSource = html.slice(multipartStart, start);

function host(importParts) {
  const statuses = [], errors = [], downloads = [];
  const controls = {v5find: {disabled: false}, v5more: {disabled: false}};
  const context = vm.createContext({
    v5importing: false,
    v5busy: false,
    v5: id => controls[id],
    v541ImportParts: importParts,
    v5status: status => statuses.push(status),
    console: {error: error => errors.push(error)},
    URL: {revokeObjectURL() {}},
    fetch: async url => { downloads.push(url); throw Error('Unexpected single-file download'); }
  });
  vm.runInContext(importSource, context, {filename: 'editor-import-entry.js'});
  return {context, statuses, errors, downloads, controls};
}

const model = {provider: 'thingiverse', id: '100', importable: true};

test('Thingiverse opens multipart import directly and re-enables its button', async () => {
  const imported = [], button = {disabled: false};
  const state = host(async value => imported.push(value));
  await state.context.v5import(model, button);
  assert.equal(imported.length, 1);
  assert.equal(imported[0], model);
  assert.equal(state.downloads.length, 0, 'Thingiverse must not first download a single STL');
  assert.equal(button.disabled, false);
  assert.equal(state.context.v5importing, false);
  assert.equal(state.controls.v5find.disabled, false);
  assert.equal(state.controls.v5more.disabled, false);
});

for (const name of ['AbortError', 'TimeoutError', 'Error']) {
  test(name + ' from multipart import restores controls and allows another import', async () => {
    let calls = 0;
    const failure = Object.assign(Error('Fixture import failure'), {name});
    const state = host(async () => { if (++calls === 1) throw failure; });
    const button = {disabled: false};
    await state.context.v5import(model, button);
    assert.equal(button.disabled, false);
    assert.equal(state.context.v5importing, false);
    assert.equal(state.controls.v5find.disabled, false);
    assert.equal(state.controls.v5more.disabled, false);
    assert.ok(state.statuses.length > 0);
    await state.context.v5import(model, button);
    assert.equal(calls, 2);
    assert.equal(button.disabled, false);
    assert.equal(state.downloads.length, 0);
  });
}

test('a second import cannot run while the first one is pending', async () => {
  let finish, calls = 0;
  const state = host(async () => { calls++; await new Promise(resolve => { finish = resolve; }); });
  const firstButton = {disabled: false}, secondButton = {disabled: false};
  const first = state.context.v5import(model, firstButton);
  assert.equal(firstButton.disabled, true);
  assert.equal(state.context.v5importing, true);
  await state.context.v5import(model, secondButton);
  assert.equal(calls, 1);
  assert.equal(secondButton.disabled, false);
  finish();
  await first;
  assert.equal(state.context.v5importing, false);
  assert.equal(firstButton.disabled, false);
});

test('unavailable catalog authorization does not start any import', async () => {
  let calls = 0;
  const state = host(async () => { calls++; });
  const button = {disabled: false};
  await state.context.v5import({...model, importable: false}, button);
  assert.equal(calls, 0);
  assert.equal(state.downloads.length, 0);
  assert.equal(button.disabled, false);
});

function stagedHost({failAt, cancelAfterPrepare = false, badManifest = false} = {}) {
  const scene = new THREE.Group();
  const original = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
  original.name = 'Existing work';
  scene.add(original);
  const staged = [0, 1].map(index => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial());
    mesh.name = 'Part ' + index;
    return mesh;
  });
  const disposed = [];
  for (const mesh of staged) {
    mesh.geometry.addEventListener('dispose', () => disposed.push(mesh.geometry));
    mesh.material.addEventListener('dispose', () => disposed.push(mesh.material));
  }
  let originalDisposed = 0;
  original.geometry.addEventListener('dispose', () => originalDisposed++);
  original.material.addEventListener('dispose', () => originalDisposed++);
  const history = Array.from({length: 25}, (_, index) => ({id: index}));
  const previousHistory = history.slice();
  let context, controller, closed = 0, refreshed = false, preparations = 0;
  if (failAt === 'add') {
    const add = scene.add.bind(scene);
    scene.add = mesh => {
      if (mesh === staged[1]) throw Error('Fixture scene add failed');
      return add(mesh);
    };
  }
  context = vm.createContext({
    ...core, THREE, STLLoader: class {}, AbortController, TextDecoder,
    root: scene, selected: original, undoStack: history,
    v5status() {}, console: {error() {}},
    v5createImportDialog(_model, value) {
      controller = value;
      return {choose: async choices => choices, update() {}, close() { closed++; }};
    },
    fetchBytes: async () => new TextEncoder().encode(badManifest ? 'broken JSON' : JSON.stringify({files: [
      {id: '1', name: 'first.stl'}, {id: '2', name: 'second.stl'}
    ]})).buffer,
    prepareStlParts: async () => {
      preparations++;
      if (cancelAfterPrepare) controller.abort();
      return {meshes: staged};
    },
    saveUndo() {
      history.push(scene.children.map(child => child.clone(true)));
      if (history.length > 25) history.shift();
    },
    select(mesh) { context.selected = mesh; },
    refresh() {
      if (failAt === 'refresh' && !refreshed) {
        refreshed = true;
        throw Error('Fixture scene refresh failed');
      }
    },
    checkBounds() {}, updateEstimate() {}
  });
  vm.runInContext(multipartSource, context, {filename: 'editor-multipart-transaction.js'});
  return {
    context, scene, original, staged, history, previousHistory, disposed,
    get closed() { return closed; }, get preparations() { return preparations; },
    get originalDisposed() { return originalDisposed; },
    cleanup() { core.disposeMeshes([original, ...staged]); }
  };
}

test('editor commits all prepared parts together with one undo snapshot', async () => {
  const state = stagedHost();
  try {
    await state.context.v541ImportParts(model);
    assert.deepEqual(state.scene.children, [state.original, ...state.staged]);
    assert.equal(state.context.selected, state.staged[0]);
    assert.equal(state.history.length, 25);
    assert.deepEqual(state.history.slice(0, -1), state.previousHistory.slice(1));
    assert.equal(state.history.at(-1).length, 1);
    assert.equal(state.history.at(-1)[0].name, 'Existing work');
    assert.equal(state.disposed.length, 0);
    assert.equal(state.closed, 1);
  } finally { state.cleanup(); }
});

for (const failAt of ['add', 'refresh']) {
  test('editor rolls back scene, selection and full undo history after ' + failAt + ' failure', async () => {
    const state = stagedHost({failAt});
    try {
      await assert.rejects(state.context.v541ImportParts(model), /Fixture scene/);
      assert.deepEqual(state.scene.children, [state.original]);
      assert.equal(state.context.selected, state.original);
      assert.deepEqual(state.history, state.previousHistory);
      assert.ok(state.staged.every(mesh => mesh.parent === null));
      assert.equal(state.disposed.length, 4);
      assert.equal(new Set(state.disposed).size, 4);
      assert.equal(state.originalDisposed, 0);
      assert.equal(state.closed, 1);
    } finally { state.cleanup(); }
  });
}

test('cancellation after preparation never adds parts or changes undo history', async () => {
  const state = stagedHost({cancelAfterPrepare: true});
  try {
    await assert.rejects(state.context.v541ImportParts(model), {name: 'AbortError'});
    assert.deepEqual(state.scene.children, [state.original]);
    assert.deepEqual(state.history, state.previousHistory);
    assert.equal(state.context.selected, state.original);
    assert.equal(state.disposed.length, 4);
    assert.equal(state.originalDisposed, 0);
    assert.equal(state.closed, 1);
  } finally { state.cleanup(); }
});

test('invalid manifest closes the import dialog before preparing geometry', async () => {
  const state = stagedHost({badManifest: true});
  try {
    await assert.rejects(state.context.v541ImportParts(model));
    assert.deepEqual(state.scene.children, [state.original]);
    assert.deepEqual(state.history, state.previousHistory);
    assert.equal(state.preparations, 0);
    assert.equal(state.closed, 1);
  } finally { state.cleanup(); }
});

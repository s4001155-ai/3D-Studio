'use strict';

const assert = require('node:assert/strict');
const {before, test} = require('node:test');

let core, THREE, STLLoader;
before(async () => {
  core = await import('../app/stl-import.mjs');
  THREE = await import('three');
  ({STLLoader} = await import('three/addons/loaders/STLLoader.js'));
});

const firstTriangle = [[10, 5, 20], [12, 5, 20], [10, 7, 20]];
const secondTriangle = [[20, 9, 30], [22, 9, 30], [20, 11, 30]];

function binaryStl(triangles = [firstTriangle], header = '3D Studio test fixture') {
  const buffer = new ArrayBuffer(84 + triangles.length * 50);
  new Uint8Array(buffer).set(new TextEncoder().encode(header).subarray(0, 80));
  const view = new DataView(buffer);
  view.setUint32(80, triangles.length, true);
  for (let i = 0; i < triangles.length; i++) {
    let offset = 84 + i * 50;
    for (const value of [0, 0, 1, ...triangles[i].flat()]) {
      view.setFloat32(offset, value, true);
      offset += 4;
    }
  }
  return buffer;
}

function asciiStl(triangles = [firstTriangle], name = 'fixture') {
  const facets = triangles.map(vertices => [
    'facet normal 0 0 1', 'outer loop',
    ...vertices.map(vertex => 'vertex ' + vertex.join(' ')),
    'endloop', 'endfacet'
  ].join('\n'));
  return new TextEncoder().encode(['solid ' + name, ...facets, 'endsolid ' + name].join('\n')).buffer;
}

function streamResponse(chunks, {headers = {}, status = 200, stall = false, onCancel = () => {}} = {}) {
  let index = 0;
  return new Response(new ReadableStream({
    pull(controller) {
      if (index < chunks.length) controller.enqueue(Uint8Array.from(chunks[index++]));
      else if (!stall) controller.close();
    },
    cancel(reason) { onCancel(reason); }
  }), {headers, status});
}

function abortablePendingFetch(_url, {signal}) {
  return new Promise((_resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener('abort', () => reject(signal.reason), {once: true});
  });
}

const model = {id: '100', title: 'Two parts', url: 'https://www.thingiverse.com/thing:100', author: 'Fixture author', license: 'CC BY'};
function files(sizes = [null, null]) {
  return sizes.map((size, index) => ({id: String(index + 1), name: 'part-' + (index + 1) + '.stl', size}));
}

function trackedThree() {
  const geometries = [], materials = [];
  class TrackingLoader extends STLLoader {
    parse(bytes) {
      const geometry = super.parse(bytes);
      const record = {value: geometry, disposed: 0};
      geometry.addEventListener('dispose', () => record.disposed++);
      geometries.push(record);
      return geometry;
    }
  }
  class TrackingMaterial extends THREE.MeshStandardMaterial {
    constructor(...args) {
      super(...args);
      const record = {value: this, disposed: 0};
      this.addEventListener('dispose', () => record.disposed++);
      materials.push(record);
    }
  }
  return {THREE: {...THREE, MeshStandardMaterial: TrackingMaterial}, STLLoader: TrackingLoader, geometries, materials};
}

function assertDisposed(tracking) {
  for (const record of [...tracking.geometries, ...tracking.materials]) {
    assert.equal(record.disposed, 1, 'Every staged resource must be disposed exactly once');
  }
}

function fixtureFetch(buffers, requests = []) {
  return async url => {
    requests.push(url);
    const index = requests.length - 1;
    assert.ok(index < buffers.length, 'Unexpected extra download');
    const bytes = buffers[index];
    return new Response(bytes.slice(0), {headers: {'content-length': String(bytes.byteLength)}});
  };
}

test('download reports received bytes and known total, and returns intact data', async () => {
  const events = [];
  const result = await core.fetchBytes('/fixture', {
    maxBytes: 6,
    fetchImpl: async () => streamResponse([[1, 2], [3, 4], [5, 6]], {headers: {'content-length': '6'}}),
    onProgress: event => events.push(event)
  });
  assert.deepEqual([...new Uint8Array(result)], [1, 2, 3, 4, 5, 6]);
  assert.equal(events.at(-1).loaded, 6);
  assert.equal(events.at(-1).total, 6);
  assert.ok(events.every((event, index) => index === 0 || event.loaded >= events[index - 1].loaded));
});

test('oversized declared body is rejected before downloading and its stream is cancelled', async () => {
  let cancelled = false;
  await assert.rejects(core.fetchBytes('/fixture', {
    maxBytes: 8,
    fetchImpl: async () => streamResponse([], {
      headers: {'content-length': '900'}, stall: true, onCancel: () => { cancelled = true; }
    })
  }));
  assert.equal(cancelled, true);
});

for (const length of [null, '1']) {
  test('actual byte limit is enforced with ' + (length === null ? 'no Content-Length' : 'an understated Content-Length'), async () => {
    let cancelled = false;
    await assert.rejects(core.fetchBytes('/fixture', {
      maxBytes: 5,
      fetchImpl: async () => streamResponse([[1, 2, 3], [4, 5, 6]], {
        headers: length === null ? {} : {'content-length': length}, stall: true,
        onCancel: () => { cancelled = true; }
      })
    }));
    assert.equal(cancelled, true);
  });
}

test('compressed Content-Length is not used as a decoded-byte progress total', async () => {
  const events = [];
  const result = await core.fetchBytes('/fixture', {
    maxBytes: 8,
    fetchImpl: async () => streamResponse([[1, 2, 3], [4, 5, 6]], {headers: {'content-length': '2', 'content-encoding': 'gzip'}}),
    onProgress: event => events.push(event)
  });
  assert.equal(result.byteLength, 6);
  assert.ok(events.every(event => event.total === null));
});

test('abort before request does not start a download', async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  await assert.rejects(core.fetchBytes('/fixture', {
    signal: controller.signal, fetchImpl: async () => { calls++; return new Response('unwanted'); }
  }), {name: 'AbortError'});
  assert.equal(calls, 0);
});

test('abort during response-header wait terminates the request', async () => {
  const controller = new AbortController();
  const pending = core.fetchBytes('/fixture', {signal: controller.signal, fetchImpl: abortablePendingFetch});
  controller.abort();
  await assert.rejects(pending, {name: 'AbortError'});
});

test('header timeout is distinguishable from user cancellation', async () => {
  await assert.rejects(core.fetchBytes('/fixture', {timeoutMs: 15, fetchImpl: abortablePendingFetch}), {name: 'TimeoutError'});
});

test('body timeout cancels a stalled stream and does not wait indefinitely', async () => {
  let cancelled = false;
  await assert.rejects(core.fetchBytes('/fixture', {
    timeoutMs: 15,
    fetchImpl: async () => streamResponse([[1]], {stall: true, onCancel: () => { cancelled = true; }})
  }), {name: 'TimeoutError'});
  assert.equal(cancelled, true);
});

test('user cancellation during body transfer cancels its reader', async () => {
  const controller = new AbortController();
  let cancelled = false;
  await assert.rejects(core.fetchBytes('/fixture', {
    signal: controller.signal,
    fetchImpl: async () => streamResponse([[1]], {stall: true, onCancel: () => { cancelled = true; }}),
    onProgress: ({loaded}) => { if (loaded) controller.abort(); }
  }), {name: 'AbortError'});
  assert.equal(cancelled, true);
});

test('HTTP errors preserve a bounded provider explanation', async () => {
  await assert.rejects(core.fetchBytes('/fixture', {
    fetchImpl: async () => new Response(JSON.stringify({error: 'Fixture provider unavailable'}), {
      status: 502, headers: {'content-type': 'application/json'}
    })
  }), /Fixture provider unavailable/);
});

test('a progress callback failure still closes the body stream', async () => {
  let cancelled = false;
  await assert.rejects(core.fetchBytes('/fixture', {
    fetchImpl: async () => streamResponse([[1]], {stall: true, onCancel: () => { cancelled = true; }}),
    onProgress: ({loaded}) => { if (loaded) throw Error('Fixture progress failure'); }
  }), /Fixture progress failure/);
  assert.equal(cancelled, true);
});

test('manifest normalizes identifiers and treats unreliable sizes as unknown', () => {
  const result = core.validateManifest({files: [
    {id: 1, name: 'a.stl', size: 134}, {id: '2', name: 'b.STL', size: -4},
    {id: '3', name: 'c.stl', size: Infinity}, {id: '4', name: 'd.stl', size: 0}
  ]});
  assert.equal(result[0].id, '1');
  assert.equal(result[0].size, 134);
  assert.deepEqual(result.slice(1).map(file => file.size), [null, null, null]);
});

test('empty, duplicate, malformed and oversized manifests are rejected', () => {
  const invalid = [
    {}, {files: []}, {files: [{id: 'x', name: 'a.stl'}]}, {files: [{id: '1', name: 'a.zip'}]},
    {files: [{id: '1', name: 'a.stl'}, {id: '1', name: 'b.stl'}]},
    {files: Array.from({length: 41}, (_, index) => ({id: String(index + 1), name: 'a.stl'}))}
  ];
  for (const manifest of invalid) assert.throws(() => core.validateManifest(manifest));
});

test('valid binary STL, including a header beginning with solid, is recognized', () => {
  assert.equal(core.validateStlBytes(binaryStl()), 1);
  assert.equal(core.validateStlBytes(binaryStl([firstTriangle, secondTriangle], 'solid binary fixture')), 2);
});

test('valid ASCII STL can contain multiple named solids', () => {
  const text = new TextDecoder().decode(asciiStl([firstTriangle], 'first')) + '\n' + new TextDecoder().decode(asciiStl([secondTriangle], 'second'));
  assert.equal(core.validateStlBytes(new TextEncoder().encode(text).buffer), 2);
});

test('empty and truncated binary STL cannot reach the geometry parser', () => {
  assert.throws(() => core.validateStlBytes(binaryStl([])));
  const valid = binaryStl();
  assert.throws(() => core.validateStlBytes(valid.slice(0, valid.byteLength - 1)));
  assert.throws(() => core.validateStlBytes(new ArrayBuffer(12)));
});

test('nonfinite binary coordinates or normals are rejected', () => {
  for (const [offset, value] of [[96, NaN], [100, Infinity], [84, -Infinity]]) {
    const invalid = binaryStl();
    new DataView(invalid).setFloat32(offset, value, true);
    assert.throws(() => core.validateStlBytes(invalid));
  }
});

test('malformed ASCII and values overflowing Float32 are rejected', () => {
  const text = new TextDecoder().decode(asciiStl());
  const invalid = [
    'solid empty\nendsolid empty', text.replace('endfacet', ''),
    text.replace('vertex 12 5 20', 'vertex 12 5'),
    text.replace('vertex 10 5 20', 'vertex 1e100 5 20'),
    text.replace('endloop', 'vertex 1 2 3\nendloop')
  ];
  for (const value of invalid) assert.throws(() => core.validateStlBytes(new TextEncoder().encode(value).buffer));
});

test('triangle budgets are enforced before geometry allocation for both formats', () => {
  for (const buffer of [binaryStl([firstTriangle, secondTriangle]), asciiStl([firstTriangle, secondTriangle])]) {
    assert.throws(() => core.validateStlBytes(buffer, {maxTriangles: 1}));
  }
});

test('multipart success preserves source dimensions, relative coordinates and metadata', async () => {
  const tracking = trackedThree(), requests = [], progress = [];
  const result = await core.prepareStlParts({
    model, files: files(), ...tracking,
    fetchImpl: fixtureFetch([binaryStl(), asciiStl([secondTriangle])], requests),
    onProgress: event => progress.push(event)
  });
  try {
    assert.equal(result.meshes.length, 2);
    assert.equal(result.triangles, 2);
    assert.equal(result.totalBytes, binaryStl().byteLength + asciiStl([secondTriangle]).byteLength);
    assert.equal(requests.length, 2);
    assert.ok(requests.every(url => url.includes('/studio-v5/part/thingiverse/100?file=')));
    const [first, second] = result.meshes;
    assert.deepEqual(first.position.toArray(), [-16, -5, -25]);
    assert.deepEqual(second.position.toArray(), first.position.toArray());
    for (const mesh of result.meshes) {
      assert.equal(mesh.parent, null, 'Preparation must not mutate a scene');
      assert.deepEqual(mesh.scale.toArray(), [1, 1, 1]);
      assert.equal(mesh.userData.modelId, '100');
      assert.equal(mesh.userData.author, model.author);
      assert.equal(mesh.userData.license, model.license);
      assert.equal(mesh.userData.sourceURL, model.url);
      assert.equal(mesh.userData.source, 'thingiverse');
    }
    assert.deepEqual(Array.from(first.geometry.getAttribute('position').array), firstTriangle.flat());
    assert.deepEqual(Array.from(second.geometry.getAttribute('position').array), secondTriangle.flat());
    const firstWorld = new THREE.Vector3().fromBufferAttribute(first.geometry.getAttribute('position'), 0).add(first.position);
    const secondWorld = new THREE.Vector3().fromBufferAttribute(second.geometry.getAttribute('position'), 0).add(second.position);
    assert.deepEqual(secondWorld.sub(firstWorld).toArray(), [10, 4, 10]);
    assert.ok(progress.some(event => event.phase === 'download'));
    assert.equal(progress.at(-1).phase, 'ready');
    assert.ok([...tracking.geometries, ...tracking.materials].every(record => record.disposed === 0));
  } finally { core.disposeMeshes(result.meshes); }
  assertDisposed(tracking);
});

for (const [label, prefix] of [['six leading spaces', '      '], ['a BOM and Unicode whitespace', '\ufeff\u2003\n\t']]) {
  test('ASCII with ' + label + ' reaches the real STL loader safely', async () => {
    const tracking = trackedThree();
    const raw = new TextEncoder().encode(prefix + new TextDecoder().decode(asciiStl())).buffer;
    assert.equal(core.validateStlBytes(raw), 1);
    const result = await core.prepareStlParts({
      model, files: files([null]), ...tracking, fetchImpl: fixtureFetch([raw])
    });
    try {
      assert.equal(result.triangles, 1);
      assert.equal(result.totalBytes, raw.byteLength);
      assert.deepEqual(Array.from(result.meshes[0].geometry.getAttribute('position').array), firstTriangle.flat());
      assert.deepEqual(result.meshes[0].scale.toArray(), [1, 1, 1]);
      assert.deepEqual(result.meshes[0].position.toArray(), [-11, -5, -20]);
    } finally { core.disposeMeshes(result.meshes); }
    assertDisposed(tracking);
  });
}

for (const [label, solidName] of [
  ['facet-like text', 'x facet normal 0 0 1 vertex 0 0 0 vertex 1 0 0 vertex 0 1 0 endfacet'],
  ['an endsolid marker', 'named endsolid marker inside the solid name']
]) {
  test('ASCII solid names containing ' + label + ' cannot alter parser geometry', async () => {
    const tracking = trackedThree();
    const raw = asciiStl([firstTriangle], solidName);
    assert.equal(core.validateStlBytes(raw, {maxTriangles: 1}), 1);
    const selectedFiles = files([null]);
    const result = await core.prepareStlParts({
      model, files: selectedFiles, ...tracking, limits: {maxTriangles: 1}, fetchImpl: fixtureFetch([raw])
    });
    try {
      assert.equal(result.triangles, 1);
      assert.equal(result.meshes.length, 1);
      const mesh = result.meshes[0];
      assert.equal(mesh.geometry.getAttribute('position').count, 3);
      assert.deepEqual(Array.from(mesh.geometry.getAttribute('position').array), firstTriangle.flat());
      assert.equal(mesh.name, selectedFiles[0].name, 'Object name comes from the manifest, not STL markup');
      assert.deepEqual(mesh.scale.toArray(), [1, 1, 1]);
      assert.deepEqual(mesh.position.toArray(), [-11, -5, -20]);
    } finally { core.disposeMeshes(result.meshes); }
    assertDisposed(tracking);
  });
}

test('a damaged second STL disposes the first staged mesh and returns no partial result', async () => {
  const tracking = trackedThree();
  await assert.rejects(core.prepareStlParts({
    model, files: files(), ...tracking, fetchImpl: fixtureFetch([binaryStl(), binaryStl([])])
  }));
  assert.equal(tracking.geometries.length, 1);
  assert.equal(tracking.materials.length, 1);
  assertDisposed(tracking);
});

test('geometry returned by the parser is checked and cleaned up before a mesh is accepted', async () => {
  const tracking = trackedThree();
  class InvalidResultLoader extends tracking.STLLoader {
    parse(bytes) {
      const geometry = super.parse(bytes);
      geometry.getAttribute('position').array[0] = NaN;
      return geometry;
    }
  }
  await assert.rejects(core.prepareStlParts({
    model, files: files([null]), ...tracking, STLLoader: InvalidResultLoader, fetchImpl: fixtureFetch([binaryStl()])
  }));
  assert.equal(tracking.geometries.length, 1);
  assertDisposed(tracking);
});

test('aggregate actual download size is bounded even when manifest sizes understate it', async () => {
  const tracking = trackedThree(), requests = [];
  await assert.rejects(core.prepareStlParts({
    model, files: files([1, 1]), ...tracking, limits: {maxTotalBytes: 267},
    fetchImpl: fixtureFetch([binaryStl(), binaryStl([secondTriangle])], requests)
  }));
  assert.equal(requests.length, 2);
  assert.equal(tracking.geometries.length, 1);
  assertDisposed(tracking);
});

test('known oversized selection is rejected without network work', async () => {
  let calls = 0;
  await assert.rejects(core.prepareStlParts({
    model, files: files([134, 134]), THREE, STLLoader, limits: {maxTotalBytes: 200},
    fetchImpl: async () => { calls++; return new Response(binaryStl()); }
  }));
  assert.equal(calls, 0);
});

test('known oversized individual file is rejected without network work', async () => {
  let calls = 0;
  await assert.rejects(core.prepareStlParts({
    model, files: files([134]), THREE, STLLoader, limits: {maxFileBytes: 133},
    fetchImpl: async () => { calls++; return new Response(binaryStl()); }
  }));
  assert.equal(calls, 0);
});

test('triangle limit applies to the complete selection, not each file separately', async () => {
  const tracking = trackedThree();
  await assert.rejects(core.prepareStlParts({
    model, files: files(), ...tracking, limits: {maxTriangles: 1},
    fetchImpl: fixtureFetch([binaryStl(), binaryStl([secondTriangle])])
  }));
  assert.equal(tracking.geometries.length, 1);
  assertDisposed(tracking);
});

test('cancellation before preparation does no downloads and allocates no meshes', async () => {
  const tracking = trackedThree(), controller = new AbortController();
  let calls = 0;
  controller.abort();
  await assert.rejects(core.prepareStlParts({
    model, files: files(), ...tracking, signal: controller.signal,
    fetchImpl: async () => { calls++; return new Response(binaryStl()); }
  }), {name: 'AbortError'});
  assert.equal(calls, 0);
  assert.equal(tracking.geometries.length, 0);
  assert.equal(tracking.materials.length, 0);
});

test('cancellation between parts cleans up already prepared resources', async () => {
  const tracking = trackedThree(), controller = new AbortController(), requests = [];
  await assert.rejects(core.prepareStlParts({
    model, files: files(), ...tracking, signal: controller.signal,
    fetchImpl: fixtureFetch([binaryStl(), binaryStl([secondTriangle])], requests),
    onProgress: event => { if (event.phase === 'waiting' && event.index === 1) controller.abort(); }
  }), {name: 'AbortError'});
  assert.equal(requests.length, 1);
  assert.equal(tracking.geometries.length, 1);
  assertDisposed(tracking);
});

test('cancellation at the final ready boundary still returns no staged resources', async () => {
  const tracking = trackedThree(), controller = new AbortController();
  await assert.rejects(core.prepareStlParts({
    model, files: files(), ...tracking, signal: controller.signal,
    fetchImpl: fixtureFetch([binaryStl(), binaryStl([secondTriangle])]),
    onProgress: event => { if (event.phase === 'ready') controller.abort(); }
  }), {name: 'AbortError'});
  assert.equal(tracking.geometries.length, 2);
  assert.equal(tracking.materials.length, 2);
  assertDisposed(tracking);
});

import assert from 'node:assert/strict';
import * as THREE from 'three';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { buildGeneratedObject } from '../app/workshop/generated-geometry.js';

const profile = {
  name: 'Уголок', kind: 'profile', size: [40, 28, 5], position: [0, 14, 0], rotation: [0, 0, 0],
  outline: [[0, 0], [0.5, 0], [1, 0], [1, 0.25], [0.25, 0.25], [0.25, 1], [0, 1]]
};
const make = parts => buildGeneratedObject(THREE, { name: 'Сборка', parts });
function stl(group) {
  group.updateMatrixWorld(true);
  return Buffer.from(new STLExporter().parse(group, { binary: true }).buffer);
}
const dimensions = mesh => new THREE.Box3().setFromObject(mesh).getSize(new THREE.Vector3()).toArray();
for (const outline of [profile.outline, profile.outline.toReversed()]) {
  const group = make([{ ...profile, outline }]);
  assert.deepEqual(dimensions(group), [40, 28, 5]);
  const data = stl(group), count = data.readUInt32LE(80), edges = new Map();
  let volume = 0;
  for (let t = 0; t < count; t++) {
    const tri = [0, 1, 2].map(j => {
      const offset = 84 + 50 * t + 12 * (1 + j);
      return new THREE.Vector3(data.readFloatLE(offset), data.readFloatLE(offset+4), data.readFloatLE(offset+8));
    });
    volume += tri[0].dot(tri[1].clone().cross(tri[2])) / 6;
    for (let j = 0; j < 3; j++) {
      const a = tri[j].toArray().join(','), b = tri[(j+1)%3].toArray().join(',');
      const k = [a, b].sort().join('|');
      const counts = edges.get(k) || [0, 0];
      counts[Number(a < b)]++;
      edges.set(k, counts);
    }
  }
  assert(Math.abs(volume - 40 * 28 * 5 * (1 - 0.75 ** 2)) < 1e-5);
  for (const counts of edges.values()) assert.deepEqual(counts, [1, 1]);
}
const primitives = ['box', 'sphere', 'cylinder'].map((kind, i) => ({
  name: kind, kind, size: [5, 8, 3], rotation: [0, 0, 0], position: [i * 10, 4, 0]
}));
const assembly = make([profile, ...primitives]);
for (const mesh of assembly.children.slice(1)) assert.deepEqual(dimensions(mesh), [5, 8, 3]);
assembly.children[1].position.x += 8;
assembly.children[2].rotation.y = 0.4;
assembly.updateMatrixWorld(true);
const restored = new THREE.ObjectLoader().parse(assembly.toJSON());
assert.deepEqual(restored.children.map(m => m.name), assembly.children.map(m => m.name));
assert(stl(restored).equals(stl(assembly)), 'STL changed after reopening the edited assembly');

for (const patch of [
  { kind: 'script' }, { size: [0, 5, 4] }, { position: [Infinity, 0, 0] }, { rotation: [0, 361, 0] },
  { outline: [[0, 0], [1, 0], [0.4, 0], [0, 1]] }, // adjacent segments overlap
  { outline: [[0, 0], [0.8, 1], [0, 1], [1, 0.2]] }, // crossing with nonzero signed area
  { outline: [[0, 0], [1, 0], [1, 1], [0.5, 0], [0, 1]] }, // vertex touches an unrelated edge
  { outline: [[0, 0], [1, 0], [1, 0], [0, 1]] }, { outline: new Array(25).fill([0, 0]) }
]) assert.throws(() => make([profile, { ...profile, ...patch }]));
assert.throws(() => make(new Array(9).fill(profile)));
console.log('Generated solids, contour validation and STL/JSON round trip passed.');

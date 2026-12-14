import assert from 'node:assert/strict';
import * as T from 'three';
import { STLLoader } from 'three/addons/loaders/STLLoader.js';
import { STLExporter } from 'three/addons/exporters/STLExporter.js';
import { binarySTL } from '../app/workshop/binary-stl.js';

const vector = () => new T.Vector3();
const cube = new T.BoxGeometry(10, 20, 30);
const close = (x, y) => assert(Math.abs(x - y) < 1e-4 * Math.max(1, Math.abs(y)), x + ' != ' + y);
let cases = 0;
function check(root, expected) {
  const view = binarySTL(root);
  const geometry = new STLLoader().parse(view.buffer);
  const { position, normal } = geometry.attributes;
  assert.equal(position.count, expected.length * 36);
  assert.equal(view.getUint32(80, true), expected.length * 12);
  for (let i = 0; i < expected.length; i++) {
    const [center, volume] = expected[i];
    let actual = 0;
    for (let j = i * 36; j < (i + 1) * 36; j += 3) {
      const [a, b, c] = [j,j+1,j+2].map(k => vector().fromBufferAttribute(position,k));
      const n = vector().fromBufferAttribute(normal,j);
      const geometricNormal = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
      assert(geometricNormal.dot(n) > 0.99999, 'STL normal must match vertex order');
      assert(a.clone().sub(center).dot(n) > 0, 'surface faces into the box');
      actual += a.dot(b.cross(c)) / 6;
    }
    close(actual,volume);
  }
  cases++;
  return view;
}
const raw = root => new STLExporter().parse(root,{binary:true});
for (const geometry of [cube,cube.toNonIndexed()]) {
  const mesh = new T.Mesh(geometry);
  const initial = geometry.toJSON();
  for (const x of [-1,1]) for (const y of [-1,1]) for (const z of [-1,1]) {
    mesh.scale.set(x,y,z);
    mesh.rotation.set(.1,.2,-.4);
    mesh.position.set(1,3,5);
    const data = check(mesh,[[mesh.position,6000]]);
    if(x*y*z > 0) assert.deepEqual(data,raw(mesh));
    assert.deepEqual(geometry.toJSON(),initial,'source geometry changed');
  }
}
const group = new T.Group();
const ordinary = new T.Mesh(cube), mirrored = ordinary.clone();
ordinary.position.x=-20;
mirrored.position.x=20;
mirrored.scale.x=-1;
group.add(ordinary,mirrored);
const expected = [[ordinary.position,6000],[mirrored.position,6000]];
const before=check(group,expected);
assert.equal(ordinary.geometry,mirrored.geometry);
assert.deepEqual(check(new T.ObjectLoader().parse(group.toJSON()),expected),before);
const parent = new T.Group();
parent.add(group);
parent.scale.set(-2,3,1);
parent.position.set(4,5,6);
check(group,[[new T.Vector3(44,5,6),36000],[new T.Vector3(-36,5,6),36000]]);
check(ordinary,[[new T.Vector3(44,5,6),36000]]);
console.log('PASS',cases,'indexed, non-indexed, mixed, nested and reloaded STL exports');

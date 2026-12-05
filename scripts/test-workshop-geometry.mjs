import assert from 'node:assert/strict';
import * as T from 'three';
import {component,ringMask,silhouette,snapCandidate,clayBall,brush,explode,pose} from '../app/workshop/geometry.js';

const w=18,h=18,pixels=new Uint8ClampedArray(w*h*4).fill(255);
for(let y=3;y<=13;y++)for(let x=3;x<=13;x++){
  if(x>=7&&x<=9&&y>=7&&y<=9)continue;
  pixels.fill(0,4*(y*w+x),4*(y*w+x)+3);
}
pixels.fill(0,0,3);
const mask=component(pixels,w,h,128);
assert.equal(mask.reduce((a,b)=>a+b),112);
assert.equal(component(pixels,w,h,128,0).reduce((a,b)=>a+b),1);
assert.equal(component(pixels,w,h,128,2).reduce((a,b)=>a+b),0);
const ring=ringMask(mask,w,h,{x:13,y:8},4);
assert.equal(ring[8*w+13],0);assert.equal(ring[8*w+16],1);
const geometry=silhouette(mask,w,h,55,3);
geometry.computeBoundingBox();const size=geometry.boundingBox.getSize(new T.Vector3());
assert(Math.abs(size.x-55)<1e-4);assert(Math.abs(size.y-3)<1e-4);
const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));
const hits=x=>new T.Raycaster(new T.Vector3(x,10,0),new T.Vector3(0,-1,0)).intersectObject(mesh);
assert.equal(hits(0).length,0);assert(hits(20).length>0);
const loaded=new T.ObjectLoader().parse(mesh.toJSON());assert.equal(loaded.geometry.attributes.position.count,geometry.attributes.position.count);
const cube=()=>new T.Mesh(new T.BoxGeometry(10,10,10),new T.MeshBasicMaterial());
const a=cube(),b=cube();b.position.x=13;
assert.equal(snapCandidate(a,[b]).delta,3);
b.position.z=30;assert.equal(snapCandidate(a,[b]),null);
const clay=clayBall(),pos=clay.attributes.position;
const point=new T.Vector3().fromBufferAttribute(pos,0),before=pos.array.slice();brush(clay,point,8,'pull',true);
assert(pos.array.some((x,i)=>x!==before[i]));
brush(clay,point,8,'smooth',true);assert(pos.array.every(Number.isFinite));
const group=new T.Group();group.add(a,b);const start=b.position.clone();explode(group,0);assert.deepEqual(b.position,start);
explode(group,1);assert(b.position.distanceTo(start)>1);
const pivot=new T.Vector3(-5,0,0);a.updateMatrix();const world=pivot.clone().applyMatrix4(a.matrix);
pose(a,{type:'hinge',axis:'y',range:90,pivot:pivot.toArray()},1);
assert(pivot.clone().applyMatrix4(a.matrix).distanceTo(world)<1e-6);
console.log('Workshop geometry passed');

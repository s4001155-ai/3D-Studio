import * as T from 'three';

export function baked(geometry) {
  return new T.BufferGeometry().copy(geometry);
}

// Flood fill keeps disconnected marks on the page out of the selected silhouette.
export function component(pixels, width, height, threshold, seed) {
  const count = width * height, visited = new Uint8Array(count), queue = new Int32Array(count);
  const dark = i => pixels[i*4+3] > 127 && (.299*pixels[i*4] + .587*pixels[i*4+1] + .114*pixels[i*4+2]) < threshold;
  let best = [];
  for (let start = seed ?? 0; start < (seed == null ? count : seed+1); start++) {
    if (visited[start] || !dark(start)) continue;
    let read = 0, end = 1;
    visited[start] = 1; queue[0] = start;
    const add = i => { if (!visited[i] && dark(i)) { visited[i] = 1; queue[end++] = i; } };
    while (read < end) {
      const i = queue[read++], x = i % width;
      if (x) add(i-1);
      if (x+1 < width) add(i+1);
      if (i >= width) add(i-width);
      if (i+width < count) add(i+width);
    }
    if (end > best.length) best = queue.slice(0, end);
  }
  const mask = new Uint8Array(count);
  for (const i of best) mask[i] = 1;
  return mask;
}

export function ringMask(base, width, height, center, radius) {
  const mask = base.slice();
  if (!center) return mask;
  for (let y=Math.max(0, Math.floor(center.y-radius)); y<Math.min(height,center.y+radius+1); y++) {
    for (let x=Math.max(0, Math.floor(center.x-radius)); x<Math.min(width,center.x+radius+1); x++) {
      const d = Math.hypot(x-center.x, y-center.y);
      if (d <= radius) mask[y*width+x] = d > radius*.48 ? 1 : 0;
    }
  }
  return mask;
}

export function silhouette(mask, w, h, size, depth) {
  const edges = new Map(), stride = w+1;
  function edge(x,y,xx,yy) {
    const k=y*stride+x, q=yy*stride+xx;
    if (!edges.has(k)) edges.set(k, []);
    edges.get(k).push(q);
  }
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=y*w+x; if(!mask[i]) continue;
    if (!y || !mask[i-w]) edge(x,y,x+1,y);
    if (x===w-1 || !mask[i+1]) edge(x+1,y,x+1,y+1);
    if (y===h-1 || !mask[i+w]) edge(x+1,y+1,x,y+1);
    if (!x || !mask[i-1]) edge(x,y+1,x,y);
  }
  const outlines=[], holes=[];
  while(edges.size){
    const first=edges.keys().next().value, loop=[];
    let k=first;
    do {
      loop.push(new T.Vector2(k%stride,-Math.floor(k/stride)));
      const next=edges.get(k);
      const old=k; k=next.pop(); if(!next.length) edges.delete(old);
    } while(k!==first);
    const points=loop.filter((p,i)=>{
      const a=loop[(i+loop.length-1)%loop.length], b=loop[(i+1)%loop.length];
      return (p.x-a.x)*(b.y-p.y)!==(p.y-a.y)*(b.x-p.x);
    });
    if(points.length>=3) (T.ShapeUtils.isClockWise(points)?outlines:holes).push(points);
  }
  if(!outlines.length) return null;
  const inside=(p,poly)=>{
    let hit=false;
    for(let i=0,j=poly.length-1;i<poly.length;j=i++){
      const a=poly[i], b=poly[j];
      if ((a.y>p.y)!==(b.y>p.y) && p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x) hit=!hit;
    } return hit;
  };
  const shapes=outlines.map(points=>new T.Shape(points));
  for(const hole of holes){
    const index=outlines.findIndex(p=>inside(hole[0],p));
    if(index>=0) shapes[index].holes.push(new T.Path(hole));
  }
  const geo=new T.ExtrudeGeometry(shapes,{depth,bevelEnabled:false});
  geo.computeBoundingBox();
  const box=geo.boundingBox, scale=size/Math.max(box.max.x-box.min.x,box.max.y-box.min.y,1);
  geo.translate(-(box.min.x+box.max.x)/2,-(box.min.y+box.max.y)/2,0);
  geo.scale(scale,scale,1); geo.rotateX(-Math.PI/2);
  return baked(geo);
}

export function snapCandidate(object, others, tolerance=5) {
  const a=new T.Box3().setFromObject(object);
  let best=null;
  for(const other of others){
    if(other===object) continue;
    const b=new T.Box3().setFromObject(other);
    for(const axis of ['x','y','z']){
      const rest=['x','y','z'].filter(k=>k!==axis);
      if(rest.some(k=>Math.min(a.max[k],b.max[k])-Math.max(a.min[k],b.min[k])<=0)) continue;
      for(const delta of [b.min[axis]-a.max[axis],b.max[axis]-a.min[axis]]){
        if(Math.abs(delta)>tolerance || (best && Math.abs(delta)>=Math.abs(best.delta))) continue;
        best={axis,delta,other};
      }
    }
  }
  return best;
}

export function clayBall() {
  const source=new T.IcosahedronGeometry(20,10), positions=source.attributes.position;
  const lookup=new Map(),vertices=[],indices=[];
  for(let i=0;i<positions.count;i++){
    const xyz=[positions.getX(i),positions.getY(i),positions.getZ(i)];
    const key=xyz.map(v=>Math.round(v*100000)).join(',');
    if(!lookup.has(key)){lookup.set(key,vertices.length/3); vertices.push(...xyz);}
    indices.push(lookup.get(key));
  }
  const geo=new T.BufferGeometry();
  geo.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geo.setIndex(indices);geo.computeVertexNormals();source.dispose();return geo;
}

const neighbors=new WeakMap();
function adjacent(geo){
  if(neighbors.has(geo)) return neighbors.get(geo);
  const sets=Array.from({length:geo.attributes.position.count},()=>new Set());
  const indices=geo.index.array;
  for(let i=0;i<indices.length;i+=3) for(let j=0;j<3;j++){
    const a=indices[i+j],b=indices[i+(j+1)%3];sets[a].add(b);sets[b].add(a);
  }
  neighbors.set(geo,sets);return sets;
}
export function brush(geo,point,radius,mode,mirror){
  const pos=geo.attributes.position, norm=geo.attributes.normal, smooth=mode==='smooth';
  const original=smooth?pos.clone():pos, links=smooth?adjacent(geo):null;
  const v=new T.Vector3(), offset=new T.Vector3(), neighbor=new T.Vector3();
  for(let i=0;i<pos.count;i++){
    v.fromBufferAttribute(original,i);
    let distance=v.distanceTo(point);
    if(mirror) distance=Math.min(distance,Math.hypot(v.x+point.x,v.y-point.y,v.z-point.z));
    if(distance>=radius) continue;
    const weight=(1-distance/radius)**2;
    if(smooth){
      offset.set(0,0,0);
      for(const j of links[i]) offset.add(neighbor.fromBufferAttribute(original,j));
      offset.divideScalar(links[i].size).sub(v).multiplyScalar(.7*weight);
    } else offset.fromBufferAttribute(norm,i).multiplyScalar((mode==='pull'?1:-1)*radius*.16*weight);
    v.add(offset);pos.setXYZ(i,v.x,v.y,v.z);
  }
  pos.needsUpdate=true;geo.computeVertexNormals();geo.computeBoundingSphere();geo.computeBoundingBox();
}

export function explode(group, amount){
  const items=group.children.length===1 && group.children[0].isGroup ? group.children[0].children : group.children;
  const bounds=new T.Box3().setFromObject(group), center=bounds.getCenter(new T.Vector3());
  const travel=Math.max(20,bounds.getSize(new T.Vector3()).length()*.55);
  const shifts=items.map((item,i)=>{
    const origin=new T.Box3().setFromObject(item).getCenter(new T.Vector3()), dir=origin.clone().sub(center);
    if(dir.lengthSq()<.001) dir.set(Math.cos(i*2.39996),.25,Math.sin(i*2.39996));
    const end=origin.clone().addScaledVector(dir.normalize(),travel*amount);
    return item.parent.worldToLocal(end).sub(item.parent.worldToLocal(origin));
  });
  items.forEach((item,i)=>item.position.add(shifts[i]));
}

export function pose(object,joint,amount) {
  const axis=new T.Vector3(); axis[joint.axis]=1;
  if(joint.type==='slider'){object.translateOnAxis(axis,amount*joint.range);return;}
  const pivot=new T.Vector3().fromArray(joint.pivot), before=pivot.clone().applyMatrix4(object.matrix);
  object.rotateOnAxis(axis,T.MathUtils.degToRad(amount*joint.range));
  object.updateMatrix();
  object.position.add(before.sub(pivot.applyMatrix4(object.matrix)));object.updateMatrix();
}

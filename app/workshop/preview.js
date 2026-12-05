import * as T from 'three';

export function makePreview() {
  let renderer;
  const scene=new T.Scene(), camera=new T.PerspectiveCamera(36,1,.05,10000);
  const sky=new T.HemisphereLight(0xffffff,0x738095,2.1);
  const sun=new T.DirectionalLight(0xffffff,2.3); sun.position.set(3,5,4);scene.add(sky,sun);
  function paint(canvas,model,{angle=.65,background='#e8edf4',bounds}={}){
    if(!renderer){
      renderer=new T.WebGLRenderer({antialias:true,preserveDrawingBuffer:true});
      renderer.outputColorSpace=T.SRGBColorSpace;
    }
    const w=canvas.width,h=canvas.height;
    renderer.setSize(w,h,false);renderer.setClearColor(background);
    scene.add(model);
    try{
      const box=bounds??new T.Box3().setFromObject(model);
      const center=box.getCenter(new T.Vector3()),radius=Math.max(2,box.getSize(new T.Vector3()).length()/2);
      camera.aspect=w/h;
      const distance=radius/Math.sin(T.MathUtils.degToRad(camera.fov/2))*1.12 / Math.min(1,camera.aspect);
      camera.position.set(Math.sin(angle),.55,Math.cos(angle)).normalize().multiplyScalar(distance).add(center);
      camera.near=Math.max(.01,distance-radius*2);camera.far=distance+radius*3+1;
      camera.updateProjectionMatrix();camera.lookAt(center);renderer.render(scene,camera);
      canvas.getContext('2d').drawImage(renderer.domElement,0,0);
    } finally {scene.remove(model);}
  }
  return paint;
}

export async function readPhoto(file,limit){
  if(!file || !file.type.startsWith('image/')) throw Error('Image file required');
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    const scale=Math.min(1,limit/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*scale)); canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  } finally {URL.revokeObjectURL(url);}
}

function db(){
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('3dstudio-parts',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('parts',{keyPath:'id'});
    req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
}
export async function shelf(action,value){
  const database=await db();
  try{
    return await new Promise((resolve,reject)=>{
      const tx=database.transaction('parts',action==='getAll'?'readonly':'readwrite'), store=tx.objectStore('parts');
      const req=action==='getAll'?store.getAll():store[action](value);
      tx.oncomplete=()=>resolve(req.result);tx.onerror=tx.onabort=()=>reject(tx.error||req.error);
    });
  } finally {database.close();}
}

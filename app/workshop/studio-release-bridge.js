// Bind the release controls to the editor's existing scene and project history.
// Positions and sizes are in mm. Position Y is measured from the object's floor.
export function createBridge({
  THREE,root,scene,renderer,canvas,camera,controls,grid,getSelected,select,add,
  saveUndo,refresh,markSceneChanged,updateEstimate,dimensions,bottomY,setBottomY,
  undoStack,projectId
}) {
  const axes=['x','y','z'];
  const shapes=new Set(['cube','sphere','cylinder','cone','torus','pyramid']);
  const byId=id=>document.getElementById(id);
  const subscribers=new Set();
  const undoButton=byId('undo');
  const nativeUndo=undoButton.onclick.bind(undoButton);
  const future=[];
  const selectedAt=new WeakMap();
  const top=()=>undoStack[undoStack.length-1];
  const selectedIndex=()=>root.children.indexOf(getSelected());
  const remember=()=>{
    const index=selectedIndex();
    saveUndo();
    selectedAt.set(top(),index);
    future.length=0;
  };
  // The legacy editor pushes a fresh snapshot on each change. Its identity
  // distinguishes a new edit from a redo, even when the 25-entry stack is full.
  let redoAnchor;
  function canRedo(){
    if(future.length && (redoAnchor!==top() || future[future.length-1].project!==projectId())) future.length=0;
    return future.length>0;
  }
  function undo(restoreSelection=true){
    if(!undoStack.length)return false;
    canRedo();
    const previous=top();
    future.push({project:projectId(),objects:root.children.map(o=>o.clone(true)),index:selectedIndex()});
    nativeUndo();
    redoAnchor=top();
    const index=selectedAt.get(previous);
    if(restoreSelection && index>=0 && root.children[index]) select(root.children[index]);
    updateEstimate();
    notify();
    return true;
  }
  // Existing keyboard shortcuts and the old toolbar also participate.
  undoButton.onclick=()=>undo(false);
  function redo(){
    if(!canRedo())return false;
    const frame=future.pop(),index=selectedIndex();
    saveUndo();
    selectedAt.set(top(),index);
    redoAnchor=top();
    // Use native restore so the spacing tool and dirty flags stay in sync.
    undoStack.push(frame.objects);
    nativeUndo();
    if(frame.index>=0 && root.children[frame.index])select(root.children[frame.index]);
    updateEstimate();
    notify();
    return true;
  }
  function info(o){
    return {id:o.uuid,name:o.name,type:o.userData.shape||(o.isGroup?'group':'mesh')};
  }
  function colorOf(o){
    let color;
    o.traverse(child=>{
      if(color || !child.isMesh)return;
      const material=[].concat(child.material??[]).find(m=>m?.color);
      if(material)color='#'+material.color.getHexString();
    });
    return color||'#57b4ff';
  }
  const triplet=f=>Object.fromEntries(axes.map(axis=>[axis,f(axis)]));
  const themeName=()=>byId('themeChoice')?.value||'dark';
  function state(){
    const obj=getSelected();
    let selected=null;
    if(obj && root.children.includes(obj)){
      const size=dimensions(obj);
      selected={...info(obj),color:colorOf(obj),
        size:triplet(axis=>size[axis]),
        position:triplet(axis=>axis==='y'?bottomY(obj):obj.position[axis]),
        rotation:triplet(axis=>THREE.MathUtils.radToDeg(obj.rotation[axis]))};
    }
    return {objects:root.children.map(info),selected,grid:grid.visible,theme:themeName(),
      projectId:projectId(),canUndo:!!undoStack.length,canRedo:canRedo()};
  }
  let previousState='';
  function notify(){
    if(!subscribers.size)return;
    const current=state(), key=JSON.stringify(current);
    if(key===previousState)return;
    previousState=key;
    for(const fn of subscribers)fn(current);
  }
  function subscribe(fn){
    subscribers.add(fn);
    fn(state());
    return ()=>subscribers.delete(fn);
  }
  function set(patch){
    const obj=getSelected();
    if(!obj || !root.children.includes(obj) || !patch)return false;
    const current=state().selected;
    const changes={};
    for(const key of ['size','position','rotation']){
      for(const axis of axes){
        const value=patch[key]?.[axis];
        if(value===undefined)continue;
        if(!Number.isFinite(value) || (key==='size' && (value<=0 || current.size[axis]<1e-8)))return false;
        if(Math.abs(value-current[key][axis])>1e-8)(changes[key]??={})[axis]=value;
      }
    }
    if(typeof patch.name==='string' && patch.name!==current.name)changes.name=patch.name;
    if(patch.color!==undefined){
      if(!/^#[a-f0-9]{6}$/i.test(patch.color))return false;
      if(patch.color.toLowerCase()!==current.color)changes.color=patch.color;
    }
    if(!Object.keys(changes).length)return true;
    remember();
    if(changes.name!==undefined)obj.name=changes.name;
    if(changes.color){
      // A clone can share its original's material and all prior undo snapshots.
      const recolor=m=>{
        if(!m?.color)return m;
        const copy=m.clone();
        copy.color.set(changes.color);
        return copy;
      };
      obj.traverse(child=>{
        if(child.isMesh)child.material=Array.isArray(child.material)?child.material.map(recolor):recolor(child.material);
      });
    }
    if(changes.size){
      const floor=bottomY(obj);
      for(const [axis,value] of Object.entries(changes.size))obj.scale[axis]*=value/current.size[axis];
      setBottomY(obj,floor);
    }
    for(const [axis,value] of Object.entries(changes.rotation||{}))obj.rotation[axis]=THREE.MathUtils.degToRad(value);
    for(const [axis,value] of Object.entries(changes.position||{})){
      if(axis==='y')setBottomY(obj,value);
      else obj.position[axis]=value;
    }
    markSceneChanged();
    refresh();
    updateEstimate();
    notify();
    return true;
  }
  function cameraAction(action){
    const offset=camera.position.clone().sub(controls.target);
    const distance=Math.max(1,offset.length());
    switch(action){
      case 'fit':{
        const bounds=new THREE.Box3().setFromObject(root);
        if(!bounds.isEmpty()){
          const sphere=bounds.getBoundingSphere(new THREE.Sphere());
          const half=camera.fov*Math.PI/360;
          const angle=Math.min(half,Math.atan(Math.tan(half)*camera.aspect));
          controls.target.copy(sphere.center);
          camera.position.copy(sphere.center).addScaledVector(offset.normalize(),Math.max(1,sphere.radius*1.25/Math.sin(angle)));
          break;
        }
      }
      case 'home':
        controls.target.set(0,60,0);
        camera.position.set(220,190,260);
        break;
      case 'front':
        camera.position.copy(controls.target).add(new THREE.Vector3(0,0,distance));
        break;
      case 'top':
        // OrbitControls needs a nonzero horizontal projection at the pole.
        camera.position.copy(controls.target).add(new THREE.Vector3(0,distance,distance*1e-5));
        break;
      case 'in':
      case 'out':
        camera.position.copy(controls.target).addScaledVector(offset.normalize(),
          THREE.MathUtils.clamp(distance*(action==='in'?.8:1.25),1,3000));
        break;
      default:return false;
    }
    controls.update();
    return true;
  }
  function applyBackground(){
    if(themeName()==='light'){
      renderer.setClearColor(0xedf2fa,1);
      document.documentElement.style.setProperty('--ui-scene','#edf2fa');
    }
  }
  // Route changes through existing settings so user preferences are persisted.
  function appearance(id,value){
    const el=byId(id);
    if(el.type==='checkbox')el.checked=value;
    else el.value=value;
    el.dispatchEvent(new Event('input',{bubbles:true}));
    applyBackground();
    notify();
  }
  function png(){
    controls.update();
    renderer.render(scene,camera);
    return new Promise((resolve,reject)=>{
      canvas.toBlob(blob=>{
        if(!blob){reject(new Error('PNG export failed'));return;}
        const url=URL.createObjectURL(blob),link=document.createElement('a');
        link.href=url;
        link.download='3D-Studio.png';
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(()=>URL.revokeObjectURL(url),10000);
        resolve(true);
      },'image/png');
    });
  }
  // Keep the new controls synchronized with the original inspector, project
  // manager, canvas drag, keyboard actions and workshop without polling.
  let queued=false;
  function schedule(){
    if(queued)return;
    queued=true;
    requestAnimationFrame(()=>{queued=false;notify();});
  }
  const observer=new MutationObserver(records=>{
    if(records.some(r=>r.target===byId('projectHome'))) future.length=0;
    schedule();
  });
  observer.observe(byId('objects'),{childList:true});
  observer.observe(byId('projectHome'),{attributes:true,attributeFilter:['hidden']});
  for(const event of ['input','change','pointerup','pointercancel','keyup'])document.addEventListener(event,schedule,true);
  canvas.addEventListener('pointermove',e=>{if(e.buttons)schedule();});
  byId('themeChoice').addEventListener('input',applyBackground);
  byId('resetAppearance').addEventListener('click',()=>{applyBackground();schedule();});
  applyBackground();
  return {
    state,subscribe,set,undo,redo,png,camera:cameraAction,
    select(id){
      const obj=id==null?null:root.children.find(o=>o.uuid===id);
      if(obj===undefined)return false;
      select(obj);
      updateEstimate();
      notify();
      return true;
    },
    add(type){
      if(!shapes.has(type))return false;
      const index=selectedIndex();
      add(type);
      selectedAt.set(top(),index);
      future.length=0;
      updateEstimate();
      notify();
      return true;
    },
    grid(value){appearance('showGrid',value===undefined?!grid.visible:!!value);},
    theme(value){if(value==='light'||value==='dark')appearance('themeChoice',value);}
  };
}

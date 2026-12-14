import * as T from 'three';
import {component,ringMask,silhouette,snapCandidate,clayBall,brush,explode,pose} from './geometry.js';
import {film} from './video.js';
import {makePreview,readPhoto,shelf} from './preview.js';

const names={
 drawing:'Оживить рисунок|Drawing to 3D|绘图转模型',magnet:'Магнитная сборка|Magnetic assembly|磁吸拼装',
 clay:'Лепка из пластилина|Sculpt clay|黏土雕刻',size:'Какого это размера?|Size references|尺寸参考',
 photo:'Собрать по фотографии|Photo reference|照片参考',motion:'Оживить механизм|Motion preview|机构预览',
 versions:'Версии рядом|Compare versions|版本比较',explode:'Разобрать сборку|Exploded view|分解视图',
 shelf:'Свой набор деталей|My parts|我的零件',film:'Показать работу|Turntable video|旋转展示视频'
};
const mm=' мм| mm| 毫米';
export function initWorkshop(api){
 const {root,scene,camera,canvas,controls}=api;
 const language=document.getElementById('uiLanguage');
 const tr=s=>s.split('|')[({ru:0,en:1,zh:2})[language.value]??0]||s.split('|')[0];
 const element=(tag,parent,attrs={})=>{
   const el=document.createElement(tag);Object.assign(el,attrs);if(parent)parent.append(el);return el;
 };
 const host=element('div',document.body,{id:'workshop-host'}), shadow=host.attachShadow({mode:'open'});
 const style=element('style',shadow);
 style.textContent=`
 :host{font:14px/1.45 system-ui,sans-serif;color:#eaf1fa}
 section{position:fixed;left:12px;bottom:16px;z-index:1400;width:min(322px,calc(100vw - 32px));max-height:76vh;overflow:auto;background:#182536;border:1px solid #607188;border-radius:12px;padding:14px;box-shadow:0 6px 22px #0007}
 [hidden]{display:none!important}header,.row{display:flex;align-items:center;gap:7px}header{justify-content:space-between;margin-bottom:8px}strong{font-size:16px}
 select,button,input{font:inherit;color:inherit;box-sizing:border-box}select,input:not([type=checkbox]){width:100%;margin:3px 0 7px}
 button,select,input[type=text],input[type=number]{background:#263b51;border:1px solid #70849a;border-radius:6px;padding:5px 8px}button{cursor:pointer;margin:3px 3px 3px 0}button:hover,button:focus-visible{background:#345575}
 button:disabled{opacity:.55}label{display:block;margin-top:5px}input[type=range]{accent-color:#70c8ff}input[type=color]{height:32px}
 canvas{display:block;width:100%;height:auto;border-radius:5px;margin:6px 0;background:#dce4ec}canvas.pick{cursor:crosshair;touch-action:none}p{margin:8px 0;color:#d5dfeb}output{color:#8fddc1;display:block;margin-top:6px}.row>*{min-width:0;flex:1}
 `;
 const panel=element('section',shadow,{hidden:true}), header=element('header',panel), title=element('strong',header);
 const close=element('button',header,{textContent:'×',type:'button'});
 const selector=element('select',panel,{id:'ws-tool'}), body=element('div',panel), status=element('output',panel);
 status.setAttribute('aria-live','polite');
 const launcher=element('button',null,{id:'workshop-open',type:'button'});
 document.getElementById('projectToolbar').prepend(launcher);
 const paint=makePreview(), ray=new T.Raycaster();
 const state={photo:null}, helper=new T.Group();scene.add(helper);
 let reference=null,photoMesh=null,photoJob=0,marker=null,magnet=false,candidate=null,stroke=null,armed=null;
 let task=new AbortController(), drawing=null;
 function stopStroke(){if(!stroke)return;const id=stroke.id;stroke=null;controls.enabled=true;if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);api.refresh();}
 function deactivate(){
   task.abort();task=new AbortController();armed=null;stopStroke();
 }
 function hide(){deactivate();panel.hidden=true;launcher.setAttribute('aria-expanded','false');}
 close.onclick=hide;
 function message(text){status.textContent=tr(text);}
 function error(err){message('Не удалось выполнить действие|Action failed|操作失败');status.textContent+=' · '+err.message;}
 function guard(fn){const signal=task.signal;return async(...args)=>{if(signal.aborted)return;try{await fn(...args);}catch(e){if(!signal.aborted)error(e);}};}
 const button=(id,label,fn,parent=body)=>{
   const b=element('button',parent,{type:'button',id:'ws-'+id,textContent:tr(label)});b.onclick=guard(fn);return b;
 };
 const note=s=>element('p',body,{textContent:tr(s)});
 const field=(s,id,tag='input',props={})=>{
   const label=element('label',body);const name=element('span',label,{textContent:tr(s)});
   const input=element(tag,label,{id:'ws-'+id,...props});return {input,name};
 };
 function choice(label,id,values,value){
   const {input}=field(label,id,'select');
   for(const [key,text] of Object.entries(values))element('option',input,{value:key,textContent:tr(text)});
   if(value!=null)input.value=value;
   return input;
 }
 function range(label,id,lo,hi,value,unit='',update=()=>{}){
   const {input,name}=field(label,id,'input',{type:'range',min:lo,max:hi,value});
   const display=()=>{name.textContent=tr(label)+' · '+input.value+(unit?tr(unit):'');};
   display();input.oninput=guard(()=>{display();return update(+input.value);});return input;
 }
 function check(s,id,value=false){
   const label=element('label',body),input=element('input',label,{id:'ws-'+id,type:'checkbox',checked:value});
   label.append(' '+tr(s));return input;
 }
 const cv=(parent=body,w=400,h=240)=>element('canvas',parent,{width:w,height:h});
 function selected(){const obj=api.selected();if(!obj)message('Сначала выбери деталь на сцене.|Select a part in the scene first.|请先选择场景中的零件。');return obj;}
 function insert(obj){api.saveUndo();root.add(obj);api.ground(obj);api.select(obj);api.changed();}
 function clean(obj){
   if(!obj)return;obj.removeFromParent();obj.traverse(n=>{n.geometry?.dispose();n.material?.map?.dispose();n.material?.dispose();});
 }
 function clearMarker(){if(marker){clean(marker);marker=null;}candidate=null;}
 function draw(){
   deactivate();body.replaceChildren();status.textContent='';
   renderers[selector.value]();
 }
 function show(){panel.hidden=false;launcher.setAttribute('aria-expanded','true');draw();}
 launcher.onclick=()=>panel.hidden?show():hide();
 selector.onchange=draw;
 function localize(){
   const value=selector.value;
   title.textContent=launcher.textContent=tr('Мастерская|Workshop|工作室');
   close.setAttribute('aria-label',tr('Закрыть|Close|关闭'));selector.setAttribute('aria-label',tr('Инструмент|Tool|工具'));
   selector.replaceChildren();for(const [key,s] of Object.entries(names))element('option',selector,{value:key,textContent:tr(s)});
   if(value)selector.value=value;if(!panel.hidden)draw();
 }
 function cast(e){
   const r=canvas.getBoundingClientRect();
   ray.setFromCamera(new T.Vector2((e.clientX-r.left)/r.width*2-1,1-(e.clientY-r.top)/r.height*2),camera);
   return ray.intersectObjects(root.children,true)[0];
 }
 function dab(e){
   const hit=cast(e);
   if(hit?.object!==stroke.object)return;
   const point=hit.object.worldToLocal(hit.point.clone());
   brush(hit.object.geometry,point,+stroke.radius.value,stroke.mode.value,stroke.mirror.checked);
   api.markSceneChanged();
 }
 document.addEventListener('pointerdown',e=>{
   if(panel.hidden||e.target!==canvas||e.button!==0||!armed||stroke)return;
   const hit=cast(e);
   if(!hit)return;
   if(armed.type==='face'){
     e.preventDefault();e.stopImmediatePropagation();
     let owner=hit.object;while(owner.parent&&owner.parent!==root)owner=owner.parent;
     const normal=hit.face.normal.clone().applyNormalMatrix(new T.Matrix3().getNormalMatrix(hit.object.matrixWorld)).normalize();
     if(!armed.first){
       armed.first={owner,point:hit.point.clone(),normal};api.select(owner);
       message('Теперь щёлкни по грани второй детали.|Now click a face on the second part.|请点击第二个零件的面。');return;
     }
     if(owner===armed.first.owner)return;
     const first=armed.first, moving=first.owner, local=moving.worldToLocal(first.point.clone());
     api.saveUndo();
     const rotation=new T.Quaternion().setFromUnitVectors(first.normal,normal.negate());
     moving.quaternion.premultiply(rotation);moving.updateWorldMatrix(true,false);
     const shift=hit.point.clone().sub(moving.localToWorld(local));
     moving.position.add(shift);moving.updateMatrixWorld(true);
     armed=null;api.select(moving);api.changed();message('Грани совмещены.|Faces aligned.|面已对齐。');return;
   }
   if(armed.type==='pivot'){
     const object=selected();
     if(!object||!(object===hit.object||object.getObjectById(hit.object.id)))return;
     e.preventDefault();e.stopImmediatePropagation();armed.pick(object.worldToLocal(hit.point.clone()));armed=null;return;
   }
   if(!hit.object.userData.workshopClay)return;
   e.preventDefault();e.stopImmediatePropagation();
   api.select(hit.object);api.saveUndo();hit.object.geometry=hit.object.geometry.clone();
   stroke={...armed,id:e.pointerId,object:hit.object};controls.enabled=false;canvas.setPointerCapture(e.pointerId);dab(e);
 },true);
 document.addEventListener('pointermove',e=>{if(stroke?.id===e.pointerId){e.preventDefault();e.stopImmediatePropagation();dab(e);}},true);
 for(const type of ['pointerup','pointercancel','lostpointercapture'])document.addEventListener(type,e=>{
   if(stroke?.id===e.pointerId){e.stopImmediatePropagation();stopStroke();api.changed();}
 },true);
 function dragMove(obj){
   clearMarker();if(!magnet||!obj)return;
   candidate=snapCandidate(obj,root.children);
   if(candidate){marker=new T.BoxHelper(candidate.other,0x24efaa);helper.add(marker);}
 }
 function dragEnd(obj,apply){
   if(apply&&magnet&&candidate&&obj){obj.position[candidate.axis]+=candidate.delta;api.refresh();api.changed();}
   clearMarker();
 }
 function drawingUI(){
   note('Загрузи тёмный рисунок на светлом фоне. Щёлкни по области, которую хочешь превратить в объёмную деталь.|Load a dark drawing on a light background. Click the region to turn into a solid.|载入浅色背景上的深色图画，点击要转为模型的区域。');
   const file=field('Рисунок|Drawing|图画','drawing-file','input',{type:'file',accept:'image/*'}).input;
   const flat=cv(), preview=cv();flat.className='pick';flat.hidden=preview.hidden=true;
   const threshold=range('Порог контура|Outline threshold|轮廓阈值','threshold',10,245,140,'',()=>{if(drawing){drawing.seed=null;drawing.threshold=+threshold.value;update();}});
   const size=range('Размер|Size|尺寸','drawing-size',15,180,60,mm,()=>update());
   const depth=range('Толщина|Thickness|厚度','depth',1,20,4,mm,()=>update());
   const ring=check('Поставить ушко щелчком по краю|Click an edge to add a key ring|点击边缘添加挂孔','ring',!!drawing?.ring);
   ring.onchange=()=>{if(!ring.checked&&drawing){drawing.ring=null;update();}};
   let geometry;
   const signal=task.signal;
   function update(){
     if(!drawing)return;
     const {pixels,w,h,seed}=drawing;
     flat.hidden=preview.hidden=false;flat.width=w;flat.height=h;
     const base=component(pixels.data,w,h,+threshold.value,seed);
     const mask=ringMask(base,w,h,drawing.ring,7);
     const ctx=flat.getContext('2d');const image=new ImageData(new Uint8ClampedArray(pixels.data),w,h);
     for(let i=0;i<mask.length;i++) if(mask[i]){image.data[4*i]=38;image.data[4*i+1]=146;image.data[4*i+2]=185;}
     ctx.putImageData(image,0,0);
     geometry?.dispose();geometry=silhouette(mask,w,h,+size.value,+depth.value);
     const model=new T.Group();
     if(geometry)model.add(new T.Mesh(geometry,displayMaterial));
     paint(preview,model);
   }
   const displayMaterial=api.material();
   signal.addEventListener('abort',()=>{geometry?.dispose();displayMaterial.dispose();},{once:true});
   flat.onclick=e=>{
     if(!drawing)return;
     const r=flat.getBoundingClientRect(),x=Math.min(flat.width-1,Math.floor((e.clientX-r.left)*flat.width/r.width)),y=Math.min(flat.height-1,Math.floor((e.clientY-r.top)*flat.height/r.height));
     if(ring.checked){
       const base=component(drawing.pixels.data,drawing.w,drawing.h,+threshold.value,drawing.seed);
       let touches=false;
       for(let dy=-6;dy<=6;dy++)for(let dx=-6;dx<=6;dx++) if(dx*dx+dy*dy<=36&&x+dx>=0&&x+dx<flat.width&&base[(y+dy)*flat.width+x+dx])touches=true;
       if(!touches){message('Поставь ушко ближе к контуру.|Place the ring closer to the outline.|请将挂孔放在轮廓附近。');return;}
       drawing.ring={x,y};
     } else {drawing.seed=y*flat.width+x;drawing.ring=null;}
     update();
   };
   let token=0;
   file.onchange=guard(async()=>{
     const num=++token, source=await readPhoto(file.files[0],144);
     if(signal.aborted||num!==token)return;
     const w=source.width+20,h=source.height+20,sample=document.createElement('canvas');sample.width=w;sample.height=h;
     const ctx=sample.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,w,h);ctx.drawImage(source,10,10);
     drawing={pixels:ctx.getImageData(0,0,w,h),w,h,seed:null,ring:null};ring.checked=false;update();
   });
   button('add-drawing','Добавить в проект|Add to project|添加至项目',()=>{
     if(!geometry){message('Выбери заполненную область рисунка.|Select a filled region first.|请选择填充区域。');return;}
     const mesh=new T.Mesh(geometry.clone(),api.material());mesh.name=tr(names.drawing);insert(mesh);
   });
   if(drawing){threshold.value=drawing.threshold??140;threshold.oninput();}
 }
 function magnetUI(){
   const toggle=check('Притягивать детали при перемещении|Snap nearby parts while dragging|拖动时吸附到附近零件','magnet',magnet);
   toggle.onchange=()=>{magnet=toggle.checked;clearMarker();};
   button('align-faces','Совместить две грани|Align two faces|对齐两个面',()=>{
     armed={type:'face',first:null};message('Щёлкни по грани перемещаемой детали.|Click a face on the part to move.|点击要移动零件的一个面。');
   });
   note('Подведи деталь к соседней на расстояние до 5 мм. Зелёная рамка покажет цель. Отпусти деталь, чтобы совместить края их габаритов.|Drag within 5 mm of another part. A green outline marks the target. Release to align their bounding edges.|拖到另一零件的5毫米范围内。绿色轮廓表示目标，松开即可对齐外边界。');
 }
 function clayUI(){
   button('new-clay','Добавить шар пластилина|Add clay ball|添加黏土球',()=>{
     const mesh=new T.Mesh(clayBall(),api.material());mesh.userData.workshopClay=true;mesh.name=tr('Пластилин|Clay|黏土');insert(mesh);
   });
   const mode=choice('Кисть|Brush|画笔','brush',{pull:'Вытянуть|Pull|拉伸',push:'Вдавить|Push|按压',smooth:'Сгладить|Smooth|平滑'});
   const radius=range('Радиус кисти|Brush radius|笔刷半径','radius',3,20,10,mm);
   const mirror=check('Зеркально по X|Mirror across X|沿 X 镜像','mirror');
   armed={type:'clay',mode,radius,mirror};note('Проведи мышью по шару. Каждое движение можно отменить.|Drag over the clay ball. Each stroke can be undone.|在黏土球上拖动。每一笔均可撤销。');
 }
 function sizeUI(){
   const kind=choice('Предмет|Reference object|参照物','size-kind',{card:'Банковская карта · 85,6 × 53,98 мм|Bank card · 85.6 × 53.98 mm|银行卡 · 85.6 × 53.98 毫米',aa:'Батарейка AA · 50,5 × Ø14,5 мм|AA battery · 50.5 × Ø14.5 mm|AA 电池 · 50.5 × Ø14.5 毫米',a4:'Лист A4 · 210 × 297 мм|A4 sheet · 210 × 297 mm|A4 纸 · 210 × 297 毫米'});
   button('show-size','Поставить рядом|Place next to model|放在模型旁边',()=>{
     clean(reference);const k=kind.value;
     const geo=k==='aa'?new T.CylinderGeometry(7.25,7.25,50.5,32):k==='card'?new T.BoxGeometry(85.6,.76,53.98):new T.BoxGeometry(210,.1,297);
     reference=new T.Mesh(geo,new T.MeshStandardMaterial({color:k==='aa'?0xe6a43b:k==='card'?0x41bdbb:0xf7f7ed}));
     const box=new T.Box3().setFromObject(root),size=new T.Box3().setFromObject(reference).getSize(new T.Vector3());
     reference.position.set((box.isEmpty()?0:box.max.x)+5+size.x/2,size.y/2,box.getCenter(new T.Vector3()).z);
     helper.add(reference);
   });
   button('hide-size','Убрать ориентир|Remove reference|移除参照物',()=>{clean(reference);reference=null;});
 }
 function applyPhoto(){
   if(!photoMesh||!state.photo)return;
   const p=state.photo, image=photoMesh.material.map.image, w=p.width,h=p.width*image.height/image.width;
   photoMesh.scale.set(w,h,1);photoMesh.rotation.set(0,0,0);photoMesh.position.set(0,h/2,-.5);
   if(p.plane==='top'){photoMesh.rotation.x=-Math.PI/2;photoMesh.position.set(0,.15,0);}
   if(p.plane==='side'){photoMesh.rotation.y=Math.PI/2;photoMesh.position.set(-.5,h/2,0);}
   photoMesh.material.opacity=p.opacity;
 }
 async function restore(photo,edited=false){
   const job=++photoJob;clean(photoMesh);photoMesh=null;state.photo=null;
   if(!photo||typeof photo.src!=='string'||!/^data:image\/(jpeg|png|webp);base64,/.test(photo.src)||photo.src.length>2500000){
     if(edited)api.markProjectChanged();
     return;
   }
   state.photo={src:photo.src,width:T.MathUtils.clamp(Number(photo.width)||100,1,10000),
     opacity:T.MathUtils.clamp(Number(photo.opacity)||.4,.05,1),plane:['top','front','side'].includes(photo.plane)?photo.plane:'front'};
   if(edited)api.markProjectChanged();
   const img=new Image();img.src=photo.src;
   try{await img.decode();}catch{
     if(job===photoJob){
       state.photo=null;
       if(edited)api.markProjectChanged();
     }
     return;
   }
   if(job!==photoJob)return;
   const texture=new T.Texture(img);texture.colorSpace=T.SRGBColorSpace;texture.needsUpdate=true;
   photoMesh=new T.Mesh(new T.PlaneGeometry(1,1),new T.MeshBasicMaterial({map:texture,side:T.DoubleSide,transparent:true,depthWrite:false}));
   helper.add(photoMesh);applyPhoto();
 }
 function photoUI(){
   const file=field('Фотография|Photograph|照片','photo-file','input',{type:'file',accept:'image/*'}).input;
   const plane=choice('Вид|Plane|平面','plane',{front:'Спереди|Front|正视',side:'Сбоку|Side|侧视',top:'Сверху|Top|俯视'},state.photo?.plane);
   const width=field('Ширина фотографии, мм|Photo width, mm|照片宽度，毫米','photo-width','input',{type:'number',min:1,max:10000,value:state.photo?.width??100}).input;
   const opacity=range('Прозрачность подложки|Reference transparency|参考图透明度','opacity',0,95,Math.round((1-(state.photo?.opacity??.4))*100),'%',()=>sync());
   const sync=()=>{if(state.photo){Object.assign(state.photo,{plane:plane.value,width:T.MathUtils.clamp(+width.value||100,1,10000),opacity:1-(+opacity.value)/100});applyPhoto();api.markProjectChanged();}};
   plane.onchange=width.onchange=sync;
   note('Для точного масштаба отметь на фотографии две точки и введи расстояние между ними.|To calibrate the scale, mark two points in the photo and enter their real distance.|在照片上标记两点，输入实际距离以校准比例。');
   const known=field('Расстояние между точками, мм|Distance between points, mm|两点间距离，毫米','known-distance','input',{type:'number',min:.1,value:20}).input;
   const picture=cv();picture.className='pick';picture.hidden=true;
   const points=[];let source=null,seq=0;const signal=task.signal;
   async function showImage(){
     if(!state.photo){picture.hidden=true;return;}
     const img=new Image();img.src=state.photo.src;const id=++seq;await img.decode();if(signal.aborted||id!==seq)return;
     source=img;picture.width=320;picture.height=Math.max(1,Math.round(320*img.height/img.width));picture.hidden=false;repaint();
   }
   function repaint(){
     if(!source)return;
     const ctx=picture.getContext('2d');ctx.drawImage(source,0,0,picture.width,picture.height);
     ctx.fillStyle='#ff3e51';
     for(const p of points){ctx.beginPath();ctx.arc(p.x,p.y,4,0,2*Math.PI);ctx.fill();}
   }
   picture.onclick=e=>{
     const r=picture.getBoundingClientRect();if(points.length===2)points.length=0;
     points.push({x:(e.clientX-r.left)*picture.width/r.width,y:(e.clientY-r.top)*picture.height/r.height});repaint();
     if(points.length===2){
       const distance=Math.hypot(points[0].x-points[1].x,points[0].y-points[1].y);
       if(distance>1&&+known.value>0){width.value=Math.min(10000,Math.max(1,+(picture.width*known.value/distance).toFixed(2)));sync();}
     }
   };
   let request=0;
   file.onchange=guard(async()=>{
     const id=++request, img=await readPhoto(file.files[0],850);
     if(signal.aborted||id!==request)return;
     points.length=0;await restore({src:img.toDataURL('image/jpeg',.72),width:+width.value,plane:plane.value,opacity:1-opacity.value/100},true);
     if(!signal.aborted)await showImage();
   });
   button('remove-photo','Убрать фотографию|Remove photo|移除照片',()=>{++request;++seq;points.length=0;restore(null,true);picture.hidden=true;});
   guard(showImage)();
 }
 function motionUI(){
   const initial=api.selected()?.userData.workshopJoint;
   const type=choice('Механизм|Mechanism|机构','joint',{hinge:'Дверца|Hinge|铰链',wheel:'Колесо|Wheel|车轮',slider:'Ползунок|Slider|滑块'},initial?.type);
   const axis=choice('Местная ось|Local axis|局部轴','axis',{x:'X',y:'Y',z:'Z'},initial?.axis??'y');
   const extent=field('Ход в мм или поворот в градусах|Travel in mm or rotation in degrees|行程（毫米）或角度','extent','input',{type:'number',min:1,max:1000,value:initial?.range??90}).input;
   let pivot=initial?.pivot, owner=api.selected();
   type.onchange=()=>{extent.value=type.value==='hinge'?90:type.value==='wheel'?360:40;pivot=null;};
   button('pick-pivot','Указать точку оси на детали|Pick pivot on part|在零件上选择轴心',()=>{
     const obj=selected();if(!obj)return;owner=obj;armed={type:'pivot',pick:p=>{pivot=p.toArray();message('Точка выбрана|Pivot selected|已选轴心');}};
     message('Щёлкни по точке на поверхности детали.|Click a point on the part.|请点击零件表面。');
   });
   const preview=cv();
   function joint(obj){
     const box=new T.Box3().makeEmpty();
     obj.updateWorldMatrix(true,true);
     const inv=obj.matrixWorld.clone().invert();
     obj.traverse(n=>{if(n.isMesh){n.geometry.computeBoundingBox();box.union(n.geometry.boundingBox.clone().applyMatrix4(new T.Matrix4().multiplyMatrices(inv,n.matrixWorld)));}});
     const center=box.getCenter(new T.Vector3());
     if(type.value==='hinge'){const side=axis.value==='x'?'y':'x';center[side]=box.min[side];}
     return {type:type.value,axis:axis.value,range:T.MathUtils.clamp(+extent.value||90,1,1000),pivot:owner===obj&&pivot?pivot:center.toArray()};
   }
   function view(amount){
     const obj=selected();if(!obj)return;
     const group=root.clone(true),copy=group.children[root.children.indexOf(obj)];
     if(!copy)return;
     const bounds=new T.Box3().setFromObject(group);
     copy.updateMatrix();pose(copy,joint(obj),amount);bounds.union(new T.Box3().setFromObject(group));
     paint(preview,group,{bounds});
   }
   const progress=range('Положение|Position|位置','motion-progress',0,100,0,'%',v=>view(v/100));
   button('save-joint','Запомнить механизм|Save joint|保存机构',()=>{
     const obj=selected();if(!obj)return;api.saveUndo();obj.userData.workshopJoint=joint(obj);view(+progress.value/100);api.changed();
   });
   if(api.selected())view(0);
 }
 function versionsUI(){
   const current=api.projects().find(p=>p.id===api.currentId());if(!current)return;
   const family=current.variantOf||current.id,others=api.projects().filter(p=>p.id!==current.id&&(p.variantOf||p.id)===family);
   const name=field('Имя новой версии|New version name|新版本名称','variant-name','input',{type:'text',maxLength:80,value:current.name+' · '+(others.length+2)}).input;
   button('new-version','Создать редактируемую копию|Create editable copy|创建可编辑副本',()=>{
     if(!api.save())return;
     const items=api.projects(), src=items.find(p=>p.id===current.id);
     const id='p-'+T.MathUtils.generateUUID(),title=name.value.trim()||src.name+' (2)';
     items.push({...src,id,name:title,variantOf:family,updated:new Date().toISOString(),data:{...src.data,name:title}});
     api.setProjects(items);api.open(id);selector.value='versions';show();
   });
   if(!others.length)return;
   const list=choice('Сравнить с версией|Compare with|比较版本','other-version',Object.fromEntries(others.map(p=>[p.id,p.name.replaceAll('|','／')])));
   note('Слева текущая версия, справа выбранная.|Current version on the left, selected version on the right.|左边为当前版本，右边为所选版本。');
   const row=element('div',body,{className:'row'}),left=cv(row,230,200),right=cv(row,230,200);
   function compare(){
     const p=others.find(x=>x.id===list.value),a=root.clone(true),b=new T.ObjectLoader().parse(p.data.scene);
     const bounds=new T.Box3().setFromObject(a).union(new T.Box3().setFromObject(b));
     paint(left,a,{bounds});paint(right,b,{bounds});disposeParsed(b);
   }
   list.onchange=guard(compare);compare();
   button('compare-refresh','Обновить сравнение|Refresh comparison|刷新比较',compare);
   button('open-version','Продолжить правую версию|Edit right-hand version|编辑右侧版本',()=>{api.open(list.value);selector.value='versions';show();});
 }
 function disposeParsed(group){group.traverse(n=>{n.geometry?.dispose();for(const m of [].concat(n.material??[]))m.dispose();});}
 function explodedUI(){
   note('Раздвинь детали ползунком и посмотри, как они собраны.|Move the slider to see how the parts fit together.|移动滑块查看零件的装配方式。');
   const preview=cv();
   function view(v){const group=root.clone(true);explode(group,v/100);paint(preview,group);}
   const amount=range('Разнести детали|Separate parts|分解程度','explode',0,100,0,'%',view);
   button('assemble','Собрать обратно|Reassemble|重新组装',()=>{amount.value=0;amount.oninput();});
   view(0);
 }
 function shelfUI(){
   const signal=task.signal;
   const name=field('Название детали|Part name|零件名称','part-name','input',{type:'text',maxLength:80,value:api.selected()?.name||''}).input;
   button('store-part','Сохранить выбранную деталь|Save selected part|保存所选零件',async()=>{
     const obj=selected();if(!obj)return;
     await shelf('put',{id:T.MathUtils.generateUUID(),name:name.value.trim()||obj.name||'Part',json:obj.toJSON()});
     if(!signal.aborted)await populate();
   });
   const list=choice('Мои детали|My parts|我的零件','parts',{});
   async function populate(){
     const rows=await shelf('getAll');if(signal.aborted)return;
     list.replaceChildren();for(const r of rows.sort((a,b)=>a.name.localeCompare(b.name)))element('option',list,{value:r.id,textContent:r.name});
     add.disabled=remove.disabled=!rows.length;
   }
   const add=button('insert-part','Вставить в проект|Insert into project|插入项目',async()=>{
     const id=list.value,r=(await shelf('getAll')).find(x=>x.id===id);if(!r||signal.aborted)return;
     const obj=new T.ObjectLoader().parse(r.json);obj.traverse(n=>{n.uuid=T.MathUtils.generateUUID();if(n.geometry)n.geometry.uuid=T.MathUtils.generateUUID();for(const m of [].concat(n.material??[]))m.uuid=T.MathUtils.generateUUID();});
     obj.position.set(0,0,0);obj.name=r.name;insert(obj);
   });
   const remove=button('forget-part','Убрать из набора|Remove from shelf|移出零件库',async()=>{
     await shelf('delete',list.value);if(!signal.aborted)await populate();
   });
   add.disabled=remove.disabled=true;guard(populate)();
 }
 function filmUI(){
   const background=field('Цвет фона|Background color|背景颜色','background','input',{type:'color',value:'#e2ebf5'}).input;
   const preview=cv(body,640,480),signal=task.signal;
   const refresh=()=>paint(preview,root.clone(true),{background:background.value});
   background.oninput=refresh;refresh();
   const record=button('record','Сохранить видео 360° · WebM|Save 360° video · WebM|保存 360° 视频 · WebM',async()=>{
     if(!root.children.length)return;
     record.disabled=background.disabled=true;message('Идёт запись оборота…|Recording one turn…|正在录制旋转视频…');
     try{
       const model=root.clone(true),blob=await film(preview,angle=>paint(preview,model,{angle,background:background.value}),signal,
         percent=>{if(!signal.aborted)status.textContent=tr('Подготовка видео|Preparing video|正在生成视频')+' · '+percent+'%';});
       if(!blob||signal.aborted)return;
       if(window.studio?.saveVideo){
         const saved=await window.studio.saveVideo(new Uint8Array(await blob.arrayBuffer()));
         if(!saved){message('Сохранение отменено.|Saving cancelled.|已取消保存。');return;}
       }else{
         const url=URL.createObjectURL(blob),link=element('a',document.body,{href:url,download:'3D-Studio-360.webm'});
         link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
       }
       message('Видео сохранено.|Video saved.|视频已保存。');
     }finally{record.disabled=background.disabled=false;}
   });
 }
 const renderers={drawing:drawingUI,magnet:magnetUI,clay:clayUI,size:sizeUI,photo:photoUI,motion:motionUI,versions:versionsUI,explode:explodedUI,shelf:shelfUI,film:filmUI};
 language.addEventListener('change',localize);localize();
 function reset(){
   hide();clearMarker();clean(reference);reference=null;restore(null);drawing=null;magnet=false;
 }
 return {reset,hide,restore,dragMove,dragEnd,serialize:()=>state.photo?{photo:state.photo}:undefined};
}

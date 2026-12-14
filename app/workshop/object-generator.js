import * as THREE from 'three';
import {buildGeneratedObject} from './generated-geometry.js';
import {makePreview} from './preview.js';

const labels={
  title:['Создать по описанию','Create from description','根据描述创建'],
  prompt:['Какой предмет хотите создать?','What would you like to make?','你想制作什么物体？'],
  example:['Например, снеговика из двух шаров: нижний диаметром 30 мм, верхний 20 мм. Голова сверху по центру.','For example, a snowman made of two balls. The lower ball is 30 mm across, with a 20 mm head centered on top.','例如，用两个球做一个雪人。底部的球直径 30 毫米，直径 20 毫米的头部居中放在上面。'],
  generate:['Показать предпросмотр','Generate preview','生成预览'],
  angle:['Повернуть вид','Rotate view','旋转视图'],
  add:['Добавить в проект','Add to project','添加到项目'],
  close:['Закрыть','Close','关闭'],
  working:['Локальная Qwen строит модель…','Local Qwen is generating the model…','本地 Qwen 正在生成模型…'],
  unavailable:['Запустите локальный Ollama и повторите запрос.','Start Ollama locally and try again.','请启动本地 Ollama，然后重试。'],
  desktop:['Этот инструмент доступен в Windows-приложении.','Open the Windows app to use this tool.','请在 Windows 应用中使用此工具。'],
  model:['Загрузите модель командой ollama pull qwen3:4b-instruct.','Install the model with ollama pull qwen3:4b-instruct.','请运行 ollama pull qwen3:4b-instruct 下载模型。'],
  busy:['Qwen обрабатывает другой запрос. Повторите чуть позже.','Qwen is processing another request. Try again shortly.','Qwen 正在处理其他请求，请稍后重试。'],
  timeout:['Qwen не успела ответить. Попробуйте более короткое описание.','Qwen timed out. Try a shorter description.','Qwen 请求超时，请尝试较短的描述。'],
  service:['Ошибка локального Ollama. Проверьте запуск модели и попробуйте ещё раз.','Ollama returned an error. Check that the model runs and try again.','本地 Ollama 出错。请检查模型是否可以运行并重试。'],
  output:['Не удалось построить геометрию. Уточните форму, размеры и расположение деталей.','Could not build this geometry. Describe the shapes, sizes and positions more precisely.','无法构建此几何体。请说明形状、尺寸和位置。'],
  description:['Введите описание длиной до 600 символов.','Enter a description of up to 600 characters.','请输入不超过 600 个字符的描述。'],
  parts:['Детали','Parts','零件'],
};

export function initObjectGenerator({currentProject,addToScene}){
  const toolbar=document.getElementById('projectToolbar');
  const open=document.createElement('button');
  open.id='generateObjectOpen';
  open.type='button';
  open.setAttribute('aria-haspopup','dialog');
  toolbar.prepend(open);
  const dialog=document.createElement('dialog');
  dialog.id='generateObjectDialog';
  dialog.setAttribute('aria-labelledby','generateObjectTitle');
  dialog.innerHTML='<div class="gen-head"><h2 id="generateObjectTitle"></h2><button type="button" id="generateObjectClose">×</button></div>'+
    '<label for="generateObjectPrompt" data-label="prompt"></label><textarea id="generateObjectPrompt" rows="3" maxlength="600"></textarea>'+
    '<button type="button" id="generateObjectPreview" data-label="generate"></button>'+
    '<p role="status" id="generateObjectStatus"></p>'+
    '<section class="gen-result" hidden><canvas width="640" height="320"></canvas>'+
    '<label class="gen-angle"><span data-label="angle"></span><input type="range" min="-180" max="180" value="36"></label>'+
    '<p class="gen-info"></p><button type="button" id="generateObjectAdd" data-label="add"></button></section>';
  document.body.append(dialog);
  const prompt=dialog.querySelector('textarea'), preview=dialog.querySelector('#generateObjectPreview');
  const panel=dialog.querySelector('.gen-result'), canvas=dialog.querySelector('canvas'), angle=dialog.querySelector('input');
  const add=dialog.querySelector('#generateObjectAdd'), close=dialog.querySelector('#generateObjectClose');
  const status=dialog.querySelector('[role=status]'), info=dialog.querySelector('.gen-info');
  const t=key=>labels[key][{ru:0,en:1,zh:2}[document.getElementById('uiLanguage').value]??0];
  const paint=makePreview();
  let draft=null, activeRequest=null, serial=0, project=null;

  function localize(){
    open.textContent=t('title');
    dialog.querySelector('h2').textContent=t('title');
    prompt.placeholder=t('example');
    close.setAttribute('aria-label',t('close'));
    for(const node of dialog.querySelectorAll('[data-label]'))node.textContent=t(node.dataset.label);
  }
  function invalidate(){
    if(activeRequest!==null){
      window.studio?.cancelObjectDescription?.(activeRequest)?.catch(()=>{});
      activeRequest=null;
    }
    if(draft){
      for(const mesh of draft.children){mesh.geometry.dispose();mesh.material.dispose();}
      draft=null;
    }
    panel.hidden=true;
    add.disabled=true;
    preview.disabled=!prompt.value.trim();
    status.textContent='';
  }
  function draw(){
    paint(canvas,draft,{angle:THREE.MathUtils.degToRad(Number(angle.value))});
  }
  open.onclick=()=>{
    if(project!==currentProject())prompt.value='';
    project=currentProject();
    invalidate();
    dialog.showModal();
    prompt.focus();
  };
  prompt.oninput=invalidate;
  angle.oninput=()=>{if(draft)draw();};
  preview.onclick=async()=>{
    invalidate();
    const description=prompt.value.trim();
    if(!description)return;
    if(!window.studio?.describeObject){status.textContent=t('desktop');return;}
    const id=++serial;
    activeRequest=id;
    preview.disabled=true;
    status.textContent=t('working');
    try{
      const answer=await window.studio.describeObject(description,id);
      if(activeRequest!==id||!dialog.open||project!==currentProject())return;
      if(answer.error){status.textContent=t(Object.hasOwn(labels,answer.error)?answer.error:'output');return;}
      draft=buildGeneratedObject(THREE,answer);
      const size=new THREE.Box3().setFromObject(draft).getSize(new THREE.Vector3());
      angle.value='36';
      draw();
      const names=draft.children.map(mesh=>mesh.name).join(', ');
      info.textContent=t('parts')+' ('+draft.children.length+') · '+names;
      status.textContent=draft.name+' · '+size.toArray().map(n=>Number(n.toFixed(1))).join(' × ')+' mm (X × Y × Z)';
      panel.hidden=false;
      add.disabled=false;
    }catch{
      if(activeRequest===id){
        invalidate();
        status.textContent=t('output');
      }
    }finally{
      if(activeRequest===id){activeRequest=null;preview.disabled=false;}
    }
  };
  add.onclick=()=>{
    if(!draft||project!==currentProject())return;
    addToScene(draft);
    draft=null;
    dialog.close();
  };
  close.onclick=()=>dialog.close();
  dialog.addEventListener('close',invalidate);
  dialog.addEventListener('keydown',event=>event.stopPropagation());
  window.addEventListener('studio-language-changed',localize);
  localize();
}

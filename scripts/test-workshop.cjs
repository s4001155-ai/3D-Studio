'use strict';

const assert=require('node:assert/strict');

module.exports=async function testWorkshop(page,app,profile) {
  const ui=id=>page.locator('#ws-'+id);
  const tool=async value=>ui('tool').selectOption(value);
  const click=id=>ui(id).evaluate(el=>el.click());
  const readProjects=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('3dstudio.projects.v1')));
  const save=()=>page.locator('#saveProject').evaluate(el=>el.click());
  const count=()=>page.locator('#objects button').count();
  const projectName='Workshop test';
  await page.evaluate(name=>{
    document.getElementById('homeProject').click();
    document.getElementById('newProjectName').value=name;
    document.getElementById('newProject').click();
    document.getElementById('workshop-open').click();
  },projectName);
  assert.equal(await ui('tool').locator('option').count(),10);
  const data=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=64;
    const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,64,64);
    ctx.fillStyle='black';ctx.fillRect(8,12,48,40);ctx.fillStyle='white';ctx.fillRect(24,22,12,10);
    return c.toDataURL('image/png').split(',')[1];
  });
  const image={name:'shape.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')};
  await tool('drawing');
  await ui('drawing-file').setInputFiles(image);
  await page.locator('#workshop-host canvas.pick').waitFor({state:'visible'});
  await click('add-drawing');assert.equal(await count(),2);

  await tool('magnet');await ui('magnet').check();
  await tool('clay');await click('new-clay');assert.equal(await count(),3);
  await tool('size');await click('show-size');assert.equal(await count(),3);await click('hide-size');
  await tool('photo');await ui('photo-file').setInputFiles(image);
  await page.locator('#workshop-host canvas.pick').waitFor({state:'visible'});
  await ui('plane').selectOption('top');
  await tool('motion');await ui('joint').selectOption('slider');await click('save-joint');
  await tool('explode');await ui('explode').evaluate(el=>{el.value=80;el.dispatchEvent(new Event('input'));});await click('assemble');
  await tool('shelf');await ui('part-name').fill('Reusable');await click('store-part');
  await page.waitForFunction(()=>document.querySelector('#workshop-host').shadowRoot.querySelector('#ws-parts')?.options.length===1);
  await tool('versions');await ui('variant-name').fill('Workshop B');await click('new-version');
  await ui('open-version').waitFor();
  await tool('shelf');await ui('insert-part').waitFor();
  await page.waitForFunction(()=>!document.querySelector('#workshop-host').shadowRoot.querySelector('#ws-insert-part').disabled);
  await click('insert-part');
  await page.waitForFunction(()=>document.querySelectorAll('#objects button').length===4);
  await save();
  const projects=await readProjects(),original=projects.find(p=>p.name===projectName),variant=projects.find(p=>p.name==='Workshop B');
  assert.equal(original.data.scene.object.children.length,3);
  assert.equal(variant.data.scene.object.children.length,4);
  assert.equal(variant.variantOf,original.id);
  assert.equal(variant.data.workshop.photo.plane,'top');
  assert(original.data.scene.object.children.some(n=>n.userData?.workshopJoint?.type==='slider'));
  await tool('versions');await click('open-version');assert.equal(await count(),3);
  await tool('film');
  const fs=require('node:fs'),path=require('node:path');
  const file=path.join(profile,'turntable.webm');
  await app.evaluate(({dialog},dest)=>{
    dialog.showSaveDialog=async()=>({canceled:false,filePath:dest});
  },file);
  await click('record');
  await page.waitForFunction(()=>!document.querySelector('#workshop-host').shadowRoot.querySelector('#ws-record')?.disabled,undefined,{timeout:120000});
  const status=await page.locator('#workshop-host output').textContent();
  assert(fs.existsSync(file),'Missing WebM file: '+status);
  const bytes=fs.readFileSync(file);
  assert(bytes.length>100);assert.equal(bytes.subarray(0,4).toString('hex'),'1a45dfa3');
  const duration=await page.evaluate(async base64=>{
    const v=document.createElement('video');v.preload='metadata';
    const meta=new Promise((res,rej)=>{v.onloadedmetadata=()=>res([v.duration,v.videoWidth,v.videoHeight]);v.onerror=()=>rej(Error('Invalid WebM'));});
    v.src='data:video/webm;base64,'+base64;return meta;
  },bytes.toString('base64'));
  assert.deepEqual(duration,[4,640,480]);
  console.log('Workshop passed: ten tools, persistent projects and shelf, independent variants, WebM export');
};

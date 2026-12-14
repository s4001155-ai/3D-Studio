'use strict';
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const electron = require('./hidden-electron.cjs');

async function run(){
 const profile=await fs.mkdtemp(path.join(os.tmpdir(),'studio-modes-'));
 let app;
 try{
  const packed=process.env.STUDIO_TEST_EXE;
  app=await electron.launch({
   cwd:path.join(__dirname,'..'),executablePath:packed||require('electron'),
   args:[...(packed?[]:['.']),'--user-data-dir='+profile,'--use-angle=swiftshader','--enable-unsafe-swiftshader',
    '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost, EXCLUDE 127.0.0.1']
  });
  const page=await app.firstWindow(), errors=[];
  page.setDefaultTimeout(20000);
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
  await page.waitForURL('studio://editor/');
  const ready=()=>page.waitForFunction(()=>document.querySelector('#newProject')?.onclick&&document.querySelector('#editorModes')?.shadowRoot);
  await ready();
  await page.evaluate(()=>{localStorage.setItem('3dstudio.beginner-guide.v1','done');localStorage.setItem('3dstudio.ui.language','ru')});
  await page.reload();await ready();
  const ui=q=>page.locator('#editorModes '+q);
  const click=id=>ui('#'+id).click();
  const field=key=>ui('[data-field="'+key+'"]');
  await page.locator('#newProjectName').fill('Studio modes');
  await page.locator('#newProject').click();
  await ui('#rail').waitFor();
  await ui('#rail [data-shape="torus"]').click();
  await ui('.panel .colors button').first().click();
  await click('full');
  assert.equal(await ui('#items button').count(),2);
  assert.equal(await ui('.right .colors button').first().getAttribute('data-on'),'true');
  assert.equal(Number(await field('size-y').inputValue()),14);
  await field('position-x').fill('42');await field('position-x').blur();
  await click('modeUndo');assert.equal(Number(await field('position-x').inputValue()),0);
  await click('redo');assert.equal(Number(await field('position-x').inputValue()),42);
  await click('theme');await click('theme');
  await click('grid');await click('grid');
  await click('fit');await click('top');await click('front');await click('home');
  await click('save');await page.locator('#export3dCancel').click();
  await click('fileMenu');await click('classic');await page.locator('#newLayout').click();
  await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setContentSize(1100,700));
  await page.waitForFunction(()=>Math.abs(document.querySelector('#view').clientWidth-document.querySelector('#editorModes').shadowRoot.querySelector('#viewport').clientWidth)<2);
  await click('backHome');
  await page.reload();await ready();
  await page.locator('#projectList .project-thumbnail').first().click();
  await ui('#items button').last().click();
  assert.equal(Number(await field('position-x').inputValue()),42);
  assert.equal(Number(await field('size-y').inputValue()),14);
  await click('simple');await ui('#rail').waitFor();
  assert.equal(await page.locator('#studioError').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS editor modes, palette, inspector, undo/redo, export dialog, classic view, theme, grid, persistence, torus orientation.');
 }finally{
  if(app)await app.close();
  await fs.rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
}
run().catch(e=>{console.error(e);process.exitCode=1});

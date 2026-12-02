// Desktop check for the resizable / collapsible tools panel: dragging the handle
// must resize the panel and the article text next to it, and the width must be
// remembered. Collapsing must fall back to the 64px icon rail.
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-panel-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/panel');
fs.mkdirSync(shots,{recursive:true});

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length>0);

  const metrics=()=>page.evaluate(()=>{
    const panel=document.querySelector('.tools-panel').getBoundingClientRect();
    const doc=document.querySelector('.reflow-document').getBoundingClientRect();
    return {panel:Math.round(panel.width),document:Math.round(doc.width)};
  });

  const initial=await metrics();
  assert.equal(initial.panel,340,'the panel starts at its default width');

  // The handle sits on the panel's right edge: dragging right makes the panel wider and the text column narrower.
  await page.waitForTimeout(500);
  const handle=page.locator('.tools-resizer');
  const box=await handle.boundingBox();
  assert.ok(box,'the resize handle exists next to the tools panel');
  const hit=await page.evaluate(({x,y})=>document.elementFromPoint(x,y)?.className??'',{x:box.x+box.width/2,y:box.y+box.height/2});
  assert.equal(hit,'tools-resizer','the handle is the topmost element at its centre');
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.waitForTimeout(80);
  await page.mouse.move(box.x+box.width/2+120,box.y+box.height/2,{steps:8});
  await page.waitForTimeout(160);
  await page.mouse.up();
  await page.waitForTimeout(160);
  const wider=await metrics();
  assert.ok(Math.abs(wider.panel-460)<=6,`panel followed the drag (${wider.panel})`);
  assert.ok(wider.document<initial.document-100,`article text reflowed narrower (${initial.document} -> ${wider.document})`);
  const stored=Number(await page.evaluate(()=>localStorage.getItem('congdu.toolsWidth')));
  assert.ok(Math.abs(stored-wider.panel)<=3,`width is remembered (${stored} vs ${wider.panel})`);

  // Collapse to the icon rail and back: it must return to the saved width and the
  // text column must take the freed space again.
  await page.getByRole('button',{name:'收起工具栏',exact:true}).click();
  await page.waitForTimeout(250);
  const collapsed=await metrics();
  assert.equal(collapsed.panel,64,'collapsed panel shrinks to the icon rail');
  assert.ok(collapsed.document>initial.document,'the article uses the freed width');
  await page.getByRole('button',{name:'展开工具栏',exact:true}).click();
  await page.waitForTimeout(250);
  const reopened=await metrics();
  assert.equal(reopened.panel,wider.panel,'reopening keeps the chosen width');

  await page.screenshot({path:path.join(shots,'panel.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,initial:initial.panel,wider:wider.panel,collapsed:collapsed.panel,reopened:reopened.panel,documentWidths:[initial.document,wider.document,collapsed.document],screenshots:shots}));
}finally{
  await app?.close();
  new Promise(resolve=>setTimeout(resolve,200));
}

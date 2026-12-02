import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-selection-'));
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results','selection');
fs.mkdirSync(screenshots,{recursive:true});
let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.locator('.textLayer span').first().waitFor();
  for(const stage of ['initial','zoom','resize']){
    if(stage==='zoom')await page.getByRole('button',{name:'放大',exact:true}).click();
    if(stage==='resize')await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1240,860));
    await page.waitForFunction(()=>{const layer=document.querySelector('.textLayer');return !!layer?.querySelector('span')&&layer.childElementCount>20;});
    // Wait for layout/canvas rendering to settle after the responsive viewport changes.
    await page.waitForTimeout(400);
    await page.evaluate(()=>document.fonts.ready);
    const span=page.locator('.textLayer span').filter({hasText:'Reading a research paper is an active'}).first();
    await span.scrollIntoViewIfNeeded();const b=await span.boundingBox();assert.ok(b&&b.width>20);
    const end=await span.evaluate(el=>{const first=el.getBoundingClientRect();const next=[...el.parentElement.querySelectorAll('span')].find(item=>{const r=item.getBoundingClientRect();return r.top>first.top+first.height&&r.top<first.top+first.height*3&&Math.abs(r.left-first.left)<4;});const r=next?.getBoundingClientRect()??first;return {x:r.left+r.width*.85,y:r.top+r.height/2};});
    await page.mouse.move(b.x+2,b.y+b.height/2);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:15});await page.mouse.up();
    const state=await span.evaluate(el=>{const style=getComputedStyle(el),selection=getComputedStyle(el,'::selection'),layer=el.closest('.textLayer');return {quote:window.getSelection()?.toString(),fontSize:parseFloat(style.fontSize),expected:parseFloat(style.getPropertyValue('--font-height'))*parseFloat(getComputedStyle(layer).getPropertyValue('--total-scale-factor')),transform:style.transform,selectionColor:selection.color,selectionFill:selection.webkitTextFillColor,layerWidth:layer.getBoundingClientRect().width};});
    await page.screenshot({path:path.join(screenshots,`${stage}.png`)});
    console.log(JSON.stringify({stage,b,...state}));
    assert.match(state.selectionColor,/rgba\(0, 0, 0, 0\)|transparent/,'selected text layer must remain invisible above the canvas');
    assert.ok(Number.isFinite(state.expected)&&Math.abs(state.fontSize-state.expected)<.1,'PDF text font size must follow PDF.js viewport scaling');
    assert.notEqual(state.transform,'none','text width transform must align selection with PDF glyphs');
    assert.ok(state.quote?.length>10,'real mouse drag must select text');
    assert.ok((await page.locator('.source-quote').innerText()).includes(state.quote.trim()),'selection must reach the translation panel');
    await page.evaluate(()=>window.getSelection()?.removeAllRanges());
  }
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,stages:3,screenshots}));
}finally{await app?.close();}

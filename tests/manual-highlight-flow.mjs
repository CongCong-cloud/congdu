import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {DEFAULT_SETTINGS,cacheKey} from '../electron/models.mjs';
import {splitLongBlocks} from '../electron/reading-segments.mjs';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-manual-ranges-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/manual-ranges');fs.mkdirSync(shots,{recursive:true});
const library=await Library.open(data),doc=library.importFile(path.join(root,'assets/reading-guide.pdf'));
const config={...DEFAULT_SETTINGS,model:'manual-fixture'};library.setSetting('model',config);
library.saveBlocks(doc.id,[{page:1,text:'Fixture source paragraph for selecting text.',kind:'text',bbox:[.1,.2,.8,.2]}],3,'pdfjs-figure-v5');
library.db.run('DELETE FROM blocks WHERE doc_id=?',[doc.id]);
const raw=[{id:doc.id+':1:0',page:1,text:Array.from({length:30},(_,i)=>`Sentence ${i} describes carefully measured scientific evidence and experimental controls.`).join(' '),kind:'text',bbox:[.1,.2,.8,.2]},{id:doc.id+':1:1',page:1,text:'Another paragraph describes the limits of the controlled experiment and explains why the source evidence must be retained.',kind:'text',bbox:[.1,.6,.8,.2]}];
for(const [i,b] of raw.entries())library.db.run('INSERT INTO blocks(id,doc_id,page,kind,text,bbox,position,caption) VALUES(?,?,?,?,?,?,?,?)',[b.id,doc.id,b.page,b.kind,b.text,JSON.stringify(b.bbox),i,'']);
const parts=splitLongBlocks(raw);
for(const [i,b] of parts.entries())library.cacheSet(cacheKey(config,b.text),doc.id,`第${i}段译文：前导文字。重复短句，重复短句。这里是选区之后的内容，保留实验结果和分析。`);
library.flush();library.close();
let app;const errors=[];
async function launch(){
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));await page.getByRole('heading',{name:'我的文献库'}).waitFor();
  await page.evaluate(()=>{localStorage.setItem('congdu.autoTranslate','off');});
  await app.evaluate(({net})=>{const original=net.fetch.bind(net);net.fetch=async(input,options)=>String(input).startsWith('http://127.0.0.1:11434/v1/')?Response.json({choices:[{message:{content:'隔离测试译文'}}]}):original(input,options);});
  await page.locator('.paper-open').first().click();await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(count=>document.querySelectorAll('.inline-translation').length===count,parts.length);
  const toggle=page.getByLabel('重点高亮');if(await toggle.isChecked())await toggle.uncheck();
  return page;
}
async function select(page,{selector,index,start,end,endIndex=index,backward=false}){
  await page.locator(selector).nth(index).scrollIntoViewIfNeeded();
  await page.evaluate(({selector,index,start,end,endIndex,backward})=>{
    const hosts=document.querySelectorAll(selector),point=(host,offset)=>{const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode()){if(offset<=node.textContent.length)return [node,offset];offset-=node.textContent.length;}throw new Error('Bad fixture offset');};
    const [a,ai]=point(hosts[index],start),[b,bi]=point(hosts[endIndex],end),s=window.getSelection();s.removeAllRanges();s.setBaseAndExtent(...(backward?[b,bi,a,ai]:[a,ai,b,bi]));
    document.querySelector('.reading-area').dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
    document.querySelector('.reading-area').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:650,clientY:270}));
  },{selector,index,start,end,endIndex,backward});
  await page.locator('.selection-menu').waitFor();
}
async function colour(page,name){await page.getByRole('button',{name:'高亮颜色 '+name,exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.selection-menu'));assert.equal(await page.evaluate(()=>window.getSelection()?.toString()??''),'','native blue selection is cleared so the chosen colour is visible');}
try{
  let page=await launch();const t='.inline-translation > p',s='.reflow-block > p';
  const second=await page.locator(t).nth(1).textContent(),at=second.lastIndexOf('重复短句');
  await select(page,{selector:t,index:1,start:at,end:at+4});await colour(page,'绿');
  assert.equal(await page.locator(t).nth(1).locator('mark').textContent(),'重复短句');assert.equal(await page.locator(t).nth(0).locator('mark').count(),0);
  assert.equal(await page.getByLabel('重点高亮').isChecked(),false);assert.equal(await page.locator(s+' mark').count(),0);
  await select(page,{selector:t,index:1,start:at+2,end:at+4,backward:true});await colour(page,'蓝');
  assert.ok(await page.locator(t).nth(1).locator('mark').evaluateAll(nodes=>nodes.some(n=>n.textContent==='短句'&&getComputedStyle(n).backgroundColor==='rgb(185, 220, 255)')));
  await select(page,{selector:s,index:0,start:20,end:30,endIndex:1,backward:true});await colour(page,'黄');
  assert.ok(await page.locator(s).nth(0).locator('mark').count()>0);assert.ok(await page.locator(s).nth(1).locator('mark').count()>0);
  await select(page,{selector:t,index:1,start:5,end:10,endIndex:2});await colour(page,'紫');
  for(const index of [1,2])assert.ok(await page.locator(t).nth(index).locator('mark').evaluateAll(nodes=>nodes.some(n=>getComputedStyle(n).backgroundColor==='rgb(220, 201, 255)')));
  const saved=await page.evaluate(async id=>(await window.paperdesk.highlights(id)).data,doc.id);assert.ok(saved.length>=7);assert.ok(saved.filter(h=>h.target==='translation').every(h=>h.anchor?.renderId));
  await page.locator(t).nth(1).scrollIntoViewIfNeeded();await page.screenshot({path:path.join(shots,'manual-translated-ranges.png')});
  await page.getByRole('button',{name:'原版',exact:true}).click();await page.locator('.textLayer span').first().waitFor();
  await select(page,{selector:'.textLayer span',index:0,start:0,end:8});await colour(page,'橙');
  await page.waitForFunction(()=>document.querySelectorAll('.pdf-manual-highlight').length>0);
  const before=await page.locator('.pdf-manual-highlight').first().boundingBox();await page.getByRole('button',{name:'放大',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.pdf-sheet')?.getBoundingClientRect().width>700);
  const after=await page.locator('.pdf-manual-highlight').first().boundingBox();assert.ok(after.width>before.width);
  await page.screenshot({path:path.join(shots,'manual-pdf-range.png')});
  await app.close();app=null;page=await launch();assert.equal(await page.locator('.inline-translation').count(),parts.length);assert.ok(await page.locator('.inline-translation mark').count()>0);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,manualWorksWithAutoOff:true,repeatedTextExact:true,backwardsSelection:true,crossParagraphSource:true,crossParagraphTranslation:true,overlapNewColour:true,pdfRange:true,pdfZoom:true,splitTranslationCacheRestored:true,restartHighlights:true,readingFragments:parts.length,savedMarks:saved.length,screenshots:shots}));
}finally{await app?.close();}

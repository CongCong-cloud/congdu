import {_electron} from 'playwright';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-visual-')),output=process.env.PAPERDESK_SCREENSHOTS;
fs.mkdirSync(output,{recursive:true});
const baseline=process.env.PAPERDESK_VISUAL_BASELINE==='1',samples=process.env.PAPERDESK_REAL_SAMPLES;
const files=['rsc-2022-d2ra00199c.pdf','frontiers-2017-00105.pdf'].map(name=>path.join(samples,name));
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
const wait=async(check,ms=30000)=>{for(let i=0;i<ms/100;i++){if(await check())return;await new Promise(r=>setTimeout(r,100));}throw Error('condition not reached');};
try{
 const win=await app.firstWindow();win.setDefaultTimeout(20000);const button=name=>win.getByRole('button',{name,exact:true});
 const shot=async name=>{await win.waitForTimeout(1500);await win.screenshot({path:path.join(output,name+'.png')});};
 const appearance=()=>win.evaluate(()=>document.documentElement.dataset.appearance);
 const setDark=async()=>{if(await appearance()!=='dark'){await button('深色模式').click();await wait(async()=>await appearance()==='dark');}};
 const setLight=async()=>{if(await appearance()==='dark'){await button('深色模式').click();await wait(async()=>await appearance()==='standard');}};
 await win.locator('.empty-library').waitFor();await shot('empty-light');
 if(!baseline){
   const hero=win.locator('.studio-hero');await hero.waitFor();
   const decor=hero.locator('.studio-aurora');
   assert.ok(await decor.evaluate(el=>getComputedStyle(el).animationName!=='none'));
   await win.emulateMedia({reducedMotion:'reduce'});assert.equal(await decor.evaluate(el=>getComputedStyle(el).animationName),'none');
   await win.emulateMedia({reducedMotion:'no-preference'});
   await button('减少动效').click();assert.equal(await win.evaluate(()=>document.documentElement.dataset.motion),'reduced');
   assert.equal(await decor.evaluate(el=>getComputedStyle(el).animationName),'none');
   await win.reload();await hero.waitFor();assert.equal(await button('减少动效').getAttribute('aria-pressed'),'true');
   await button('减少动效').click();assert.notEqual(await win.evaluate(()=>document.documentElement.dataset.motion),'reduced');
   assert.equal(await button('减少动效').getAttribute('aria-pressed'),'false');
   await win.getByLabel('搜索文献').focus();assert.ok((await win.getByLabel('搜索文献').evaluate(el=>getComputedStyle(el.closest('.search-field')).boxShadow))!=='none');
   await win.getByLabel('搜索文献').blur();
 }
 await setDark();await shot('empty-dark');await setLight();
 await button('护眼模式').click();await wait(async()=>await appearance()==='eye');await shot('empty-eye');await button('护眼模式').click();
 await wait(async()=>await appearance()==='standard');
 await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});},files);
 const imported=await win.evaluate(()=>window.paperdesk.importFiles());assert.ok(imported.ok,imported.error);assert.equal(imported.data.length,2);
 const rsc=imported.data.find(x=>x.document.filename.includes('d2ra00199c')).document.id,frontiers=imported.data.find(x=>x.document.filename.includes('00105')).document.id;
 const open=async(id,expected)=>{
   if(await button('返回文献库').isVisible()){await button('返回文献库').click();await win.locator('.library-footer').waitFor();}
   const title=await win.evaluate(async id=>(await window.paperdesk.list()).data.find(d=>d.id===id).title,id);
   await win.locator('.paper-open').filter({hasText:title}).click();await button('重排').waitFor();await button('重排').click();
   await win.locator('.reflow-block').first().waitFor({timeout:45000});
   await wait(async()=>{const r=await win.evaluate(id=>window.paperdesk.blocks(id),id);return r.ok&&r.data.length===expected;},45000);
   await win.getByLabel('自动翻译可见段落').uncheck();await win.getByLabel('重点高亮').uncheck();await win.waitForTimeout(700);
 };
 await win.reload();await open(frontiers,142);await open(rsc,175);await button('返回文献库').click();await win.locator('.library-footer').waitFor();await win.locator('.paper-row').first().waitFor();
 await win.locator('.paper-row').first().getByRole('button',{name:'收藏文献',exact:true}).click();
 await button('卡片视图').click();await win.locator('.paper-table.paper-grid').waitFor();assert.equal(await win.locator('.paper-row').count(),2);
 if(!baseline){assert.equal(await win.locator('[data-studio-metric=library]').textContent(),'2');assert.equal(await win.locator('[data-studio-metric=favorites]').textContent(),'1');}
 if(!baseline){
   // Actual live renderer frames, never simulated artwork. Focus on the title
   // animation on selecting the real favorites filter.
   const hero=win.locator('.studio-hero');const clip=await hero.boundingBox();
   await win.locator('.sidebar nav button').filter({hasText:'我的收藏'}).click();await hero.getByRole('heading',{name:'我的收藏'}).waitFor();
   for(let frame=0;frame<8;frame++){await win.screenshot({path:path.join(output,'motion-'+String(frame).padStart(2,'0')+'.png'),clip,animations:'allow'});await win.waitForTimeout(115);}
   await win.locator('.sidebar nav button').filter({hasText:'全部文献'}).click();await hero.getByRole('heading',{name:'我的文献库'}).waitFor();
 }
 await shot('library-light');await setDark();await shot('library-dark');await setLight();await button('列表视图').click();await shot('library-list-light');
 await open(rsc,175);await win.waitForTimeout(700);await win.evaluate(()=>document.querySelector('.reflow-scroll').scrollTo({top:0,behavior:'instant'}));await shot('reader-light');
 await button('更多阅读工具').click();await win.locator('.more-sheet').getByRole('button',{name:'深色模式'}).click();await wait(async()=>await appearance()==='dark');
 if(await win.locator('.more-sheet').isVisible())await button('更多阅读工具').click();await shot('reader-dark');
 if(!baseline){
   // New visuals must not animate, transform, or filter article text or images.
   assert.ok(await win.locator('.reflow-block').first().evaluate(el=>{const s=getComputedStyle(el);return s.animationName==='none'&&s.transform==='none'&&s.filter==='none'}));
   await button('更多阅读工具').click();const reduce=win.locator('.more-sheet').getByRole('button',{name:'减少动效',exact:true});await reduce.click();assert.equal(await win.evaluate(()=>document.documentElement.dataset.motion),'reduced');
   await reduce.click();assert.notEqual(await win.evaluate(()=>document.documentElement.dataset.motion),'reduced');
 }
 console.log(JSON.stringify({baseline,emptyStates:true,themeLightDarkEye:true,libraryCardList:true,realPapers:2,readerLightDark:true,motionPreference:!baseline,keyboardFocus:!baseline}));
}finally{await app.close();}

import http from 'node:http';
import {_electron} from 'playwright';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';

const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-real-budget-'));
const samples=process.env.PAPERDESK_REAL_SAMPLES;
const files=['rsc-2022-d2ra00199c.pdf','frontiers-2017-00105.pdf'].map(name=>path.join(samples,name));
for(const file of files)assert.equal(fs.readFileSync(file).subarray(0,5).toString(),'%PDF-');
const baseline=process.env.PAPERDESK_AUTO_BUDGET_BASELINE==='1',calls=[];
const service=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'reading-mock'}]}));
 let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),source=body.messages?.at(-1)?.content??'';
 calls.push({source,aborted:false});const entry=calls.at(-1);res.on('close',()=>{if(!res.writableEnded)entry.aborted=true});
 await new Promise(r=>setTimeout(r,60));
 if(!res.destroyed)res.end(JSON.stringify({choices:[{message:{content:'【阅读模拟】'+source}}]}));
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
const wait=async(check,ms=18000)=>{for(let i=0;i<ms/50;i++){if(await check())return;await new Promise(r=>setTimeout(r,50));}throw Error('Checkpoint not reached');};
try{
 const win=await app.firstWindow();win.setDefaultTimeout(20000);const button=name=>win.getByRole('button',{name,exact:true}),auto=win.getByLabel('自动翻译可见段落');
 await win.locator('.library-footer').waitFor();await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});},files);
 const imported=await win.evaluate(()=>window.paperdesk.importFiles());assert.ok(imported.ok,imported.error);assert.equal(imported.data.length,2);
 const rsc=imported.data.find(x=>x.document.filename.includes('d2ra00199c')).document.id,frontiers=imported.data.find(x=>x.document.filename.includes('00105')).document.id;
 const stats=()=>win.evaluate(async()=>{const r=await window.paperdesk.translationStats();if(!r.ok)throw Error(r.error);return r.data;});
 const open=async(id,expected)=>{
   if(await button('返回文献库').isVisible()){await button('返回文献库').click();await win.locator('.library-footer').waitFor();}
   const title=await win.evaluate(async id=>(await window.paperdesk.list()).data.find(d=>d.id===id).title,id);
   await win.locator('.paper-open').filter({hasText:title}).click();await button('重排').waitFor();await button('重排').click();
   await win.locator('.reflow-block').first().waitFor({timeout:45000});
   await wait(async()=>{const b=await win.evaluate(id=>window.paperdesk.blocks(id),id);return b.ok&&b.data.length===expected;},45000);
   await win.locator('.reflow-document section[data-page]').last().waitFor();await win.waitForTimeout(500);
 };
 const goto=async p=>{
   await win.locator('.reflow-document [data-page="'+p+'"]').waitFor();
   await win.evaluate(n=>{const scroll=document.querySelector('.reflow-scroll'),target=scroll.querySelector('[data-page="'+n+'"]');scroll.scrollTo({top:scroll.scrollTop+target.getBoundingClientRect().top-scroll.getBoundingClientRect().top+8,behavior:'instant'});},p);
 };
 const panel=()=>win.locator('.translation-usage[open]');
 const openPanel=async()=>{await button('翻译调度').click();await panel().waitFor();};
 const closePanel=async()=>panel().getByRole('button',{name:'关闭',exact:true}).click();
 const setLimit=async n=>{
   await win.getByLabel('自动模型请求上限').fill(String(n));await panel().getByRole('button',{name:'应用上限',exact:true}).click();
   await wait(async()=>(await stats()).budget.limit===n);
 };
 await win.reload();await open(rsc,175);await auto.uncheck();await win.getByLabel('重点高亮').uncheck();
 await button('模型设置').click();await win.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');await win.getByLabel('模型名称',{exact:true}).fill('reading-mock');await button('保存设置').click();
 await win.locator('.settings-dialog').waitFor({state:'detached'});
 await openPanel();await win.getByLabel('自动翻译预取范围').selectOption('0');
 if(!baseline){assert.equal((await stats()).budget.limit,0);await setLimit(3);}
 await closePanel();await goto(1);await win.waitForTimeout(400);assert.equal(calls.length,0);
 const phases={};
 await auto.check();await win.waitForTimeout(1500);phases.firstScreen=calls.length;
 await goto(2);await win.waitForTimeout(75);await goto(4);await win.waitForTimeout(75);await goto(6);await win.waitForTimeout(1150);phases.afterFastScroll=calls.length;
 await auto.uncheck();await wait(async()=>!(await stats()).active);await auto.check();await win.waitForTimeout(1000);phases.afterPauseResume=calls.length;
 await open(rsc,175);await win.waitForTimeout(1000);phases.afterReopen=calls.length;
 await open(frontiers,142);await goto(2);await win.waitForTimeout(1100);await goto(4);await win.waitForTimeout(1100);
 if(baseline){await auto.uncheck();await wait(async()=>!(await stats()).active);}
 else {await wait(async()=>{const s=await stats();return s.budget.exhausted&&!s.active;});assert.ok(await auto.isChecked(),'budget pause preserves automatic preference');assert.equal(await win.evaluate(()=>localStorage.getItem('congdu.autoTranslate')),'on');}
 await win.waitForTimeout(150);phases.afterCrossDocument=calls.length;
 const readPhase=await stats();assert.equal(readPhase.httpAttempts,calls.length);
 if(!baseline){
   assert.equal(readPhase.budget.used,3);assert.equal(readPhase.autoHttpAttempts,3);assert.equal(readPhase.manualHttpAttempts,0);assert.equal(calls.length,3);
   assert.ok(await win.locator('[data-budget-paused=true]').isVisible());assert.equal(await win.locator('.reflow-translation-error').count(),0);
   await openPanel();await panel().locator('[data-metric=budgetUsed]').waitFor();assert.match(await panel().locator('[data-metric=budgetUsed]').textContent(),/3.*3.*已暂停/);
   await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'real-reading-budget-paused.png')});await closePanel();
 }
 const beforeManual=calls.length;await goto(7);await win.waitForTimeout(400);
 console.log(JSON.stringify({readingCheckpoint:true,baseline,phases,readingHttp:readPhase.httpAttempts}));
 const candidate=win.locator('.reflow-document [data-page="7"] .reflow-block:not(.byline)').first();
 await candidate.hover();const blockId=await candidate.getAttribute('data-block-id');assert.ok(blockId);
 await candidate.getByRole('button',{name:/^(翻译|重新翻译)$/}).click();await wait(()=>calls.length>beforeManual);await candidate.locator('.inline-translation').waitFor({timeout:45000});
 await wait(async()=>!(await stats()).active);const manualText=await candidate.locator('.inline-translation').textContent();const manualHttp=calls.length-beforeManual;assert.ok(manualHttp>0);
 if(!baseline){const s=await stats();assert.equal(s.budget.used,3);assert.equal(s.autoHttpAttempts,3);assert.equal(s.manualHttpAttempts,manualHttp);assert.equal(await auto.isChecked(),true);}
 const beforeReopen=calls.length;await open(frontiers,142);const sameBlock=win.locator('.reflow-block[data-block-id="'+blockId+'"] .inline-translation');await sameBlock.waitFor();assert.equal(await sameBlock.textContent(),manualText);
 await win.waitForTimeout(350);assert.equal(calls.length,beforeReopen,'cached explicit translation must survive reopening without network');
 console.log(JSON.stringify({baseline,phases,readingHttp:readPhase.httpAttempts,manualHttp,cacheReopenHttp:calls.length-beforeReopen,readingStats:readPhase}));
 if(!baseline){
   // Raise the allowance by one, and then explicitly reset a cap of one.
   await goto(3);await openPanel();await setLimit(4);await closePanel();
   await wait(async()=>{const s=await stats();return s.budget.used===4&&s.budget.exhausted&&!s.active;});
   const afterRaise=await stats();assert.equal(afterRaise.autoHttpAttempts,4);assert.ok(await auto.isChecked());
   await goto(5);await openPanel();await setLimit(1);
   assert.equal((await stats()).budget.used,4,'changing limit does not clear used count');
   await panel().getByRole('button',{name:'重置本轮预算',exact:true}).click();await closePanel();
   await wait(async()=>{const s=await stats();return s.budget.used===1&&s.budget.exhausted&&!s.active;});
   const afterReset=await stats();assert.equal(afterReset.autoHttpAttempts,5);assert.equal(afterReset.manualHttpAttempts,manualHttp);
   assert.equal(afterReset.httpAttempts,calls.length);assert.equal(await auto.isChecked(),true);
   await openPanel();await wait(async()=>Number(await panel().locator('[data-metric=autoHttpAttempts]').textContent())===5);
   await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'real-reading-budget-reset.png')});await closePanel();
   console.log(JSON.stringify({raiseAdded:afterRaise.autoHttpAttempts-readPhase.autoHttpAttempts,resetAdded:afterReset.autoHttpAttempts-afterRaise.autoHttpAttempts,manualStillAvailable:true,autoPreferenceRetained:true,afterReset,fixtureHttpCalls:calls.length}));
 }
}finally{await app.close();service.close();}

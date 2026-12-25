import http from 'node:http';
import {_electron} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-budget-')),file=path.join(data,'translation-budget.pdf');
const pdf=await PDFDocument.create(),sample=[];
for(let page=1;page<=3;page++){
  const sheet=pdf.addPage([600,800]);sheet.drawText('Translation scheduling test '+page,{x:50,y:740,size:18});
  for(let i=0;i<13;i++)sample.push({kind:'text',page,text:'Page '+page+' block '+i+' has unique measurable evidence. Its scientific result compares the experimental control and a distinct measurement '+page+'-'+i+'.',bbox:[.1,.08+i*.061,.8,.049]});
}
fs.writeFileSync(file,await pdf.save());
const calls=[],pending=[];let hold=false;
const service=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'model-a'},{id:'model-b'}]}));
  let raw='';for await(const part of req)raw+=part;
  const body=JSON.parse(raw),source=body.messages?.at(-1)?.content??'';
  calls.push({model:body.model,source,system:body.messages?.[0]?.content});
  const reply=()=>{if(!res.writableEnded)res.end(JSON.stringify({choices:[{message:{content:'【'+body.model+'】'+source}}]}));};
  if(hold)pending.push(reply);else reply();
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
const wait=async(check,ms=12000)=>{for(let i=0;i<ms/50;i++){if(await check())return;await new Promise(r=>setTimeout(r,50));}throw Error('Condition not reached');};
try{
 const win=await app.firstWindow();win.setDefaultTimeout(15000);const button=name=>win.getByRole('button',{name,exact:true});
 await win.locator('.library-footer').waitFor();
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);
 const imported=await win.evaluate(async sample=>{
    const result=await window.paperdesk.importFiles(),doc=result.data[0].document;
    const saved=await window.paperdesk.saveBlocks(doc.id,sample,3,'Translation scheduling fixture');
    return {saved,id:doc.id};
 },sample);
 assert.ok(imported.saved.ok,imported.saved.error);
 await win.reload();await win.locator('.paper-open').first().click();await button('重排').click();
 const first=win.locator('.reflow-block').first(),auto=win.getByLabel('自动翻译可见段落');await first.waitFor();
 await auto.uncheck();await win.getByLabel('重点高亮').uncheck();
 const settings=async({model,target,address=false}={})=>{
   await button('模型设置').click();
   if(address)await win.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');
   if(model)await win.getByLabel('模型名称',{exact:true}).fill(model);
   if(target)await win.getByLabel('翻译目标语言').selectOption(target);
   await button('保存设置').click();await win.locator('.settings-dialog').waitFor({state:'detached'});
 };
 await settings({address:true,model:'model-a'});
 await first.hover();await first.getByRole('button',{name:'翻译',exact:true}).click();await first.locator('.inline-translation').waitFor();
 assert.equal(calls.length,1);assert.match(await first.locator('.inline-translation').textContent(),/model-a/);
 // This assertion is deliberately also run against 1.5.3.
 await settings();await first.locator('.inline-translation').waitFor({timeout:3000});
 assert.equal(calls.length,1,'reopening and saving the same settings must restore the cached paragraph with no network call');
 if(process.env.PAPERDESK_BUDGET_BASELINE==='1')throw Error('old build unexpectedly passed the cache-reload regression');
 const getStats=()=>win.evaluate(async()=>{const r=await window.paperdesk.translationStats();if(!r.ok)throw Error(r.error);return r.data;});
 const source=await first.locator(':scope > p').textContent(),blockId=await first.getAttribute('data-block-id');
 const cached=await win.evaluate(async({docId,blockId,source})=>window.paperdesk.translate({docId,blockId,text:source,requestId:crypto.randomUUID()}),{docId:imported.id,blockId,source});
 assert.ok(cached.ok&&cached.data.cached);assert.equal(calls.length,1);assert.equal((await getStats()).fullHits,1);
 await settings({model:'model-b'});await first.locator('.inline-translation').waitFor({state:'detached'});
 await first.hover();await first.getByRole('button',{name:'翻译',exact:true}).click();await first.locator('.inline-translation').waitFor();assert.match(await first.locator('.inline-translation').textContent(),/model-b/);assert.equal(calls.length,2);
 await settings({model:'model-a'});await first.locator('.inline-translation').waitFor();assert.match(await first.locator('.inline-translation').textContent(),/model-a/);assert.equal(calls.length,2);
 await settings({target:'English'});await first.locator('.inline-translation').waitFor({state:'detached'});
 await settings({target:'简体中文'});await first.locator('.inline-translation').waitFor();assert.equal(calls.length,2);
 // The panel displays actual requests, distinct cache reuse, and controls.
 await button('翻译调度').click();const dialog=win.locator('.translation-usage[open]'),prefetch=win.getByLabel('自动翻译预取范围');
 await dialog.locator('[data-metric=httpAttempts]').waitFor();assert.equal(await dialog.locator('[data-metric=httpAttempts]').textContent(),'2');
 assert.equal(await dialog.locator('[data-metric=fullHits]').textContent(),'1');assert.equal(await dialog.locator('[data-metric=available]').textContent(),'1');
 assert.equal(await prefetch.inputValue(),'4');await prefetch.selectOption('0');assert.equal(await win.evaluate(()=>localStorage.getItem('congdu.prefetch')),'0');
 if(process.env.PAPERDESK_SCREENSHOTS)await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'translation-budget-panel.png')});
 await dialog.getByRole('button',{name:'关闭',exact:true}).click();
 const goto=page=>win.evaluate(n=>{
   const scroll=document.querySelector('.reflow-scroll'),target=scroll.querySelector('[data-page="'+n+'"]');
   scroll.scrollTo({top:scroll.scrollTop+target.getBoundingClientRect().top-scroll.getBoundingClientRect().top+8,behavior:'instant'});
 },page);
 await goto(1);await win.waitForTimeout(500);
 const viewport=await win.evaluate(()=>{
    const scroller=document.querySelector('.reflow-scroll'),r=scroller.getBoundingClientRect();
    return [...scroller.querySelectorAll('.reflow-block')].filter(n=>{const b=n.getBoundingClientRect();return b.bottom>r.top+8&&b.top<r.bottom-12&&!n.querySelector('.inline-translation')}).map(n=>n.querySelector(':scope > p').textContent);
 });
 assert.ok(viewport.length>2,'fixture must have queued visible paragraphs');
 hold=true;const mark=calls.length;await auto.check();await wait(()=>calls.length>=mark+2);
 assert.equal(calls.length,mark+2,'automatic runs only two blocks concurrently');assert.ok(calls.slice(mark).every(c=>viewport.includes(c.source)));
 // Jump across pages while old requests are in flight. Old waiting paragraphs must not be dispatched.
 await goto(3);await win.waitForTimeout(450);
 hold=false;for(const release of pending.splice(0))release();
 await wait(()=>calls.slice(mark+2).some(c=>/^Page 3 /.test(c.source)));
 await win.waitForTimeout(350);await auto.uncheck();await wait(async()=>!(await getStats()).active);
 assert.ok(calls.slice(mark+2).every(c=>/^Page 3 /.test(c.source)),'stale page 1/2 waiting work must not dispatch after jump');
 await button('翻译调度').click();await dialog.locator('[data-metric=httpAttempts]').waitFor();
 await wait(async()=>Number(await dialog.locator('[data-metric=httpAttempts]').textContent())===calls.length);
 const discarded=Number(await dialog.locator('[data-metric=discarded]').textContent());assert.ok(discarded>0);
 assert.equal(await prefetch.inputValue(),'0');await prefetch.selectOption('2');assert.equal(await win.evaluate(()=>localStorage.getItem('congdu.prefetch')),'2');
 if(process.env.PAPERDESK_SCREENSHOTS)await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'translation-budget-after-scroll.png')});
 await dialog.getByRole('button',{name:'关闭',exact:true}).click();
 const stats=await getStats();assert.equal(stats.httpAttempts,calls.length);
 console.log(JSON.stringify({sameConfigCacheRestored:true,modelIsolation:true,targetIsolation:true,defaultPrefetch:4,selected:[0,2],initialVisible:viewport.length,firstInFlight:2,discarded,staleCalls:0,httpAttempts:stats.httpAttempts,fixtureHttpCalls:calls.length,fullCacheHits:stats.fullHits,stats,automaticTruePreserved:await auto.isChecked()===false}));
}finally{hold=false;for(const release of pending.splice(0))release();await app.close();service.close();}

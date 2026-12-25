import http from 'node:http';
import {_electron} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {launchEnv} from './launch-env.mjs';
import {splitForTranslation} from '../electron/models.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import assert from 'node:assert/strict';

const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-share-'));
const same='The same measured paragraph appears in two documents.';
const abandon='Cancel every subscriber for this source.';
const queued='A shared job waiting behind four independent model calls.';
const common='Common evidence shows consistent measures for independent controls. '.repeat(7);
const longA= (common+'Separate tail A contains an independent interpretation. '.repeat(3)).trim();
const longB= (common+'Separate tail B contains a different interpretation. '.repeat(3)).trim();
const ca=splitForTranslation(longA),cb=splitForTranslation(longB);
assert.equal(ca[0],cb[0]);assert.equal(ca.length,2);assert.equal(cb.length,2);
const fillers=Array.from({length:4},(_,i)=>'Distinct filler request number '+i+' waits for release.');
const sources=[[same,abandon,queued,longA,...fillers],[same,abandon,queued,longB]];
const files=[];
for(let i=0;i<2;i++){
 const doc=await PDFDocument.create();doc.setTitle('Sharing fixture '+i);
 const page=doc.addPage([600,800]);page.drawText('Sharing fixture '+i,{x:55,y:720,size:20});
 const file=path.join(data,'sharing-fixture-'+i+'.pdf');fs.writeFileSync(file,await doc.save());files.push(file);
}
const calls=[],service=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'test-model'}]}));
 let raw='';for await(const chunk of req)raw+=chunk;
 const body=JSON.parse(raw),entry={source:body.messages?.at(-1)?.content,aborted:false,response:res};
 calls.push(entry);
 res.on('close',()=>{if(!res.writableEnded)entry.aborted=true});
 entry.reply=(value='模拟译文',status=200)=>{
   if(res.destroyed||res.writableEnded)return;
   res.statusCode=status;res.end(JSON.stringify(status===200?{choices:[{message:{content:value}}]}:{}));
 };
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
const wait=async(check,ms=10000)=>{for(let i=0;i<ms/50;i++){if(await check())return;await new Promise(r=>setTimeout(r,50));}throw Error('Checkpoint not reached');};
try{
 const win=await app.firstWindow();win.setDefaultTimeout(15000);
 const button=name=>win.getByRole('button',{name,exact:true});
 await win.locator('.library-footer').waitFor();
 await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});},files);
 const saved=await win.evaluate(async sources=>{
   const result=await window.paperdesk.importFiles();if(!result.ok)throw Error(result.error);
   const docs=[];
   for(const item of result.data){
     const doc=item.document,index=Number(doc.filename.match(/sharing-fixture-(\d)/)?.[1]);if(!Number.isInteger(index))throw Error(doc.filename);
     const saved=await window.paperdesk.saveBlocks(doc.id,sources[index].map((text,n)=>({kind:'text',page:1,text,bbox:[.1,.06+n*.1,.8,.07]})),1,'Sharing fixture '+index);
     if(!saved.ok)throw Error(saved.error);
     const blocks=(await window.paperdesk.blocks(doc.id)).data;
     docs.push({index,id:doc.id,blocks});
   }
   return docs.sort((a,b)=>a.index-b.index);
 },sources);
 assert.equal(saved.length,2);assert.notEqual(saved[0].id,saved[1].id);
 await win.reload();await win.locator('.paper-open').first().click();await button('重排').click();await win.locator('.reflow-block').first().waitFor();
 await win.getByLabel('自动翻译可见段落').uncheck();await win.getByLabel('重点高亮').uncheck();
 await button('模型设置').click();await win.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');
 await win.getByLabel('模型名称',{exact:true}).fill('test-model');await button('保存设置').click();
 await win.locator('.settings-dialog').waitFor({state:'detached'});
 const start=(doc,source,name,refresh=false)=>{
   const block=saved[doc].blocks.find(b=>b.text===source);assert.ok(block,'block exists');
   return win.evaluate(args=>{window.sharedJobs??=new Map();window.sharedJobs.set(args.requestId,window.paperdesk.translate(args));}, {docId:saved[doc].id,blockId:block.id,text:source,requestId:name,refresh});
 };
 const result=name=>win.evaluate(n=>window.sharedJobs.get(n),name);
 const cancel=name=>win.evaluate(n=>window.paperdesk.cancel(n),name);
 const stats=()=>win.evaluate(async()=>{const r=await window.paperdesk.translationStats();assertRemote(r);function assertRemote(v){if(!v.ok)throw Error(v.error)}return r.data;});
 const cache=(doc,source)=>win.evaluate(async({id,block})=>(await window.paperdesk.cachedTranslations(id)).data[block],{id:saved[doc].id,block:saved[doc].blocks.find(b=>b.text===source).id});
 const checkCancelled=r=>assert.ok(!r.ok&&/取消/.test(r.error),JSON.stringify(r));
 const checkText=(r,text)=>{assert.ok(r.ok,r.error);assert.equal(r.data.text,text)};

 // Both jobs are in flight before the server releases either response.
 await start(0,same,'first-doc');await start(1,same,'second-doc');
 await wait(()=>calls.length>=1);
 if(process.env.PAPERDESK_SHARING_BASELINE==='1'){
   await wait(()=>calls.length>=2);assert.equal(calls.length,2);console.log(JSON.stringify({baselineCrossDocumentHttp:2,identicalSource:true}));
   calls.forEach(c=>c.reply('旧版示例'));await Promise.all([result('first-doc'),result('second-doc')]);
 }else{
   await wait(async()=>(await stats()).sharedChunks===1);await win.waitForTimeout(150);
   assert.equal(calls.length,1);assert.equal((await stats()).flights,1);
   await cancel('first-doc');checkCancelled(await result('first-doc'));assert.equal(calls[0].aborted,false);
   assert.equal(await cache(0,same),undefined);calls[0].reply('共享成功');checkText(await result('second-doc'),'共享成功');
   assert.equal(await cache(0,same),'共享成功');assert.equal(await cache(1,same),'共享成功');
   await start(0,same,'later-cache');assert.ok((await result('later-cache')).data.cached);assert.equal(calls.length,1);
   console.log(JSON.stringify({crossDocumentHttp:1,leaderCancelled:true,survivorCompleted:true,sharedCacheAvailable:true}));
   // The last subscriber may withdraw; no valid cached result exists until retry.
   await start(0,abandon,'abandon-a');await start(1,abandon,'abandon-b');await wait(async()=>calls.length===2&&(await stats()).sharedChunks===2);
   await cancel('abandon-b');checkCancelled(await result('abandon-b'));assert.equal(calls[1].aborted,false);
   await cancel('abandon-a');checkCancelled(await result('abandon-a'));await wait(async()=>(await stats()).abandonedSent===1);
   assert.equal(await cache(0,abandon),undefined);assert.equal(await cache(1,abandon),undefined);
   await start(1,abandon,'retry-abandon');await wait(()=>calls.length===3);calls[2].reply('重试成功');checkText(await result('retry-abandon'),'重试成功');
   assert.equal(await cache(0,abandon),'重试成功');
   // Exact common chunk across different complete paragraphs; a separate failed
   // tail must not cancel the remaining subscriber.
   const beforeLong=calls.length;await start(0,longA,'long-a');await start(1,longB,'long-b');
   await wait(async()=>calls.length===beforeLong+3&&(await stats()).sharedChunks===3);
   const shared=calls.slice(beforeLong).find(c=>c.source===ca[0]),tailA=calls.slice(beforeLong).find(c=>c.source===ca[1]),tailB=calls.slice(beforeLong).find(c=>c.source===cb[1]);
   assert.ok(shared&&tailA&&tailB);tailA.reply('',503);const failed=await result('long-a');assert.ok(!failed.ok&&/503/.test(failed.error));assert.equal(shared.aborted,false);
   shared.reply('共同');tailB.reply('B');checkText(await result('long-b'),'共同B');
   await start(0,longA,'long-retry');await wait(()=>calls.length===beforeLong+4);assert.equal(calls.at(-1).source,ca[1]);calls.at(-1).reply('A');checkText(await result('long-retry'),'共同A');
   // Saturate the four shared local model slots; a coalesced job behind
   // them is withdrawn before any transport call.
   const mark=calls.length;
   for(let i=0;i<fillers.length;i++)await start(0,fillers[i],'filler-'+i);
   await wait(()=>calls.length===mark+4);await start(0,queued,'queued-a');await start(1,queued,'queued-b');
   await wait(async()=>(await stats()).sharedChunks===4&&(await stats()).flights===5);
   assert.equal(calls.length,mark+4);
   await cancel('queued-a');checkCancelled(await result('queued-a'));await cancel('queued-b');checkCancelled(await result('queued-b'));
   await wait(async()=>(await stats()).abandonedQueued===1);assert.equal(await cache(0,queued),undefined);
   calls.slice(mark).forEach(c=>c.reply('填充成功'));await Promise.all(fillers.map((_,i)=>result('filler-'+i)));
   await win.waitForTimeout(150);assert.ok(calls.every(c=>c.source!==queued));assert.equal(calls.length,mark+4);
   const final=await stats();assert.equal(final.httpAttempts,calls.length);assert.equal(final.sharedChunks,4);assert.equal(final.cancelled,5);assert.equal(final.failed,1);assert.equal(final.flights,0);assert.equal(final.active,0);
   await button('翻译调度').click();const panel=win.locator('.translation-usage[open]');const metric=k=>panel.locator('[data-metric='+k+']');
   await metric('sharedChunks').waitFor();
   assert.equal(await metric('sharedChunks').textContent(),'4');assert.equal(Number(await metric('httpAttempts').textContent()),calls.length);
   assert.equal(await metric('abandonedQueued').textContent(),'1');assert.equal(await metric('abandonedSent').textContent(),'1');
   if(process.env.PAPERDESK_SCREENSHOTS)await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'translation-sharing-panel.png')});
   console.log(JSON.stringify({crossDocumentHttp:1,longDifferentParagraphHttp:3,longRetryHttp:1,allCancelledNoCache:true,queuedHttp:0,lastSentAbortObserved:calls[1].aborted,stats:final,fixtureHttpCalls:calls.length}));
 }
}finally{calls.forEach(c=>c.reply?.('测试结束'));await app.close();service.close();}

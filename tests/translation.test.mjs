import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {ModelClient,DEFAULT_SETTINGS,splitForTranslation,cacheKey} from '../electron/models.mjs';
import {TranslationService} from '../electron/translation.mjs';

const messages=text=>[{role:'user',content:text}];
const source=Array.from({length:8},(_,i)=>`Section ${i} provides measured evidence and a separate experimental control. `.repeat(6)).join('\n');
async function fixture(fetcher){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-translation-')),library=await Library.open(root);
  const doc=library.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url))),config={...DEFAULT_SETTINGS,model:'translation-fixture'};
  const client=new ModelClient(()=>config,()=>'',fetcher),service=new TranslationService({library,client,getConfig:()=>config});
  return {root,library,doc,config,client,service,close(){library.close();fs.rmSync(root,{recursive:true,force:true});}};
}
async function until(check){for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setImmediate(r));}throw new Error('Fixture did not reach its checkpoint');}
const respond=content=>Response.json({choices:[{message:{content}}]});

test('shared model slots queue excess work in FIFO order and cancellation removes a waiting request before any network call',async()=>{
  const started=[],release=[];let running=0,peak=0;
  const client=new ModelClient(()=>({...DEFAULT_SETTINGS,model:'m'}),()=>'',async(_url,options)=>{
    const text=JSON.parse(options.body).messages[0].content;started.push(text);running++;peak=Math.max(peak,running);
    await new Promise((resolve,reject)=>{release.push(resolve);options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});});running--;return respond(text);
  });
  // 并发上限由 client.limit 决定（API 服务 4 路 / ChatGPT 3 路）。
  const limit=client.limit;
  const jobs=[];
  for(let index=0;index<limit;index+=1)jobs.push(client.completion(messages(String.fromCharCode(65+index)),`job${index}`));
  const extra=client.completion(messages('Z'),'extra'),cancelled=assert.rejects(extra,/取消/);
  await until(()=>started.length===limit);
  assert.ok(!started.includes('Z'),'超出上限的任务在队列里等');
  client.cancel('extra');await cancelled;
  const spec=client.completion(messages('Y'),'spec');
  const all=Promise.all([...jobs,spec]);
  // 一个一个放行：每放行一个，队列里就补上下一个。
  let done=false;all.then(()=>{done=true;});
  while(!done){const slot=release.shift();if(slot)slot();else await new Promise(r=>setTimeout(r,2));await new Promise(r=>setTimeout(r,2));}
  await all;
  assert.equal(peak,limit);
  assert.equal(client.active.size,0);assert.equal(client.running,0);assert.equal(client.waiting.length,0);
});

test('long paragraphs translate several chunks at a time, restore original order and reuse both old full and new chunk caches',async()=>{
  const chunks=splitForTranslation(source),completed=[],calls=[];let running=0,peak=0;
  const f=await fixture(async(_url,options)=>{
    const text=JSON.parse(options.body).messages.at(-1).content,index=chunks.indexOf(text);calls.push(text);running++;peak=Math.max(peak,running);
    await new Promise(r=>setTimeout(r,index===0?60:12));completed.push(index);running--;return respond(`T${index}`);
  });
  try{
    const result=await f.service.translate({docId:f.doc.id,text:source,requestId:'long'});
    assert.equal(result.text,chunks.map((_,i)=>`T${i}`).join(''));assert.equal(peak,2);assert.notEqual(completed[0],0);
    const firstCalls=calls.length;assert.equal((await f.service.translate({docId:f.doc.id,text:source,requestId:'cached'})).cached,true);assert.equal(calls.length,firstCalls);
    // Remove just the full paragraph to prove all completed chunks can assemble it.
    f.library.db.run('DELETE FROM translations WHERE cache_key=?',[cacheKey(f.config,source)]);
    await f.service.translate({docId:f.doc.id,text:source,requestId:'chunks'});assert.equal(calls.length,firstCalls);
    await f.service.translate({docId:f.doc.id,text:source,requestId:'refresh',refresh:true});assert.equal(calls.length,firstCalls*2);
  }finally{f.close();}
});

test('chunk failure preserves completed chunks but never caches an incomplete paragraph; retry requests only missing chunks',async()=>{
  const chunks=splitForTranslation(source),calls=[];let fail=true;
  const f=await fixture(async(_url,options)=>{
    const text=JSON.parse(options.body).messages.at(-1).content,index=chunks.indexOf(text);calls.push(index);
    if(fail&&index===1){await new Promise(r=>setTimeout(r,30));return new Response('{}',{status:503});}
    await new Promise((resolve,reject)=>{const timer=setTimeout(resolve,index===0?5:100);options.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(new Error('aborted'));},{once:true});});
    return respond('T'+index);
  });
  try{
    await assert.rejects(f.service.translate({docId:f.doc.id,text:source,requestId:'fail'}),/503/);
    assert.equal(f.library.cacheGet(cacheKey(f.config,source)),null);assert.equal(f.library.cacheGet(cacheKey(f.config,chunks[0])),'T0');assert.equal(f.client.active.size,0);
    const mark=calls.length;fail=false;const result=await f.service.translate({docId:f.doc.id,text:source,requestId:'retry'});
    assert.equal(result.text,chunks.map((_,i)=>'T'+i).join(''));assert.ok(!calls.slice(mark).includes(0));
  }finally{f.close();}
});

test('cancelling a paragraph stops active and queued children and never dispatches the remaining chunks',async()=>{
  let calls=0;
  const f=await fixture(async(_url,options)=>{calls++;return new Promise((resolve,reject)=>{options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});});});
  try{
    const promise=f.service.translate({docId:f.doc.id,text:source,requestId:'cancel'});await until(()=>calls>=2);f.service.cancel('cancel');await assert.rejects(promise,/取消/);
    assert.equal(calls,2);assert.equal(f.library.cacheGet(cacheKey(f.config,source)),null);assert.equal(f.client.active.size,0);assert.equal(f.service.active.size,0);
  }finally{f.close();}
});

test('concurrent paragraphs share the same model slots, and cancelled queued jobs do not prevent later questions',async()=>{
  let running=0,peak=0;
  const f=await fixture(async(_url,options)=>{running++;peak=Math.max(peak,running);await new Promise(r=>setTimeout(r,10));running--;return respond('完整译文');});
  try{
    await Promise.all([f.service.translate({docId:f.doc.id,text:source,requestId:'first'}),f.service.translate({docId:f.doc.id,text:source+'Additional evidence.',requestId:'second'}),f.client.completion(messages('question'),'qa')]);
    assert.ok(peak<=f.client.limit&&peak>=2,'并发受统一上限约束（peak='+peak+', limit='+f.client.limit+'）');assert.equal(f.client.waiting.length,0);assert.equal(f.client.active.size,0);
  }finally{f.close();}
});

test('translation hints include only matching local terms and invalidate only relevant cache keys',async()=>{
  const sent=[];
  const f=await fixture(async(_url,options)=>{sent.push(JSON.parse(options.body).messages);return respond('示例');});
  try{
    const text='A confidence interval is reported.', request={text,docId:f.doc.id,requestId:'term-test'};
    const key=cacheKey(f.config,text);
    await f.service.translate(request);
    f.config.localTerms=[['private-term','不应出现'],['den','不能命中局部']];
    assert.equal(cacheKey(f.config,text),key);
    assert.ok((await f.service.translate(request)).cached);
    f.config.localTerms.push(['Confidence Interval','置信区间']);
    assert.notEqual(cacheKey(f.config,text),key);
    await f.service.translate(request);
    assert.equal(sent.length,2);
    assert.match(sent[1][0].content,/置信区间/);
    assert.doesNotMatch(sent[1][0].content,/不应出现|不能命中局部/);
    assert.equal(sent[1][1].content,text);
    f.config.target='English';
    assert.equal(cacheKey(f.config,text),cacheKey({...f.config,localTerms:[]},text));
  }finally{f.close();}
});

test('actual translation transport counters distinguish completed, cached, merged, and explicit refresh tasks',async()=>{
  const sentence='Evidence remains available for independent review across these measurements. '.repeat(6);
  const text=sentence.repeat(8).trim(),chunks=splitForTranslation(text),unique=new Set(chunks);
  assert.ok(unique.size<chunks.length);
  let calls=0;
  const f=await fixture(async()=>{calls++;await new Promise(r=>setTimeout(r,10));return respond('译文');});
  try{
    await f.service.translate({docId:f.doc.id,text,requestId:'repeat'});
    const first=f.service.stats();
    assert.equal(first.httpAttempts,calls);assert.equal(calls,unique.size);assert.ok(first.mergedChunks>0);
    assert.equal(first.chunkHits+first.mergedChunks,chunks.length-unique.size);
    assert.equal(first.completed,1);
    await f.service.translate({docId:f.doc.id,text,requestId:'full'});
    assert.equal(f.service.stats().fullHits,1);assert.equal(f.service.stats().httpAttempts,calls);
    f.library.db.run('DELETE FROM translations WHERE cache_key=?',[cacheKey(f.config,text)]);
    await f.service.translate({docId:f.doc.id,text,requestId:'chunks'});
    assert.equal(f.service.stats().chunkHits,first.chunkHits+chunks.length);
    assert.equal(f.service.stats().httpAttempts,unique.size);
    await f.service.translate({docId:f.doc.id,text,requestId:'refresh',refresh:true});
    assert.equal(f.service.stats().httpAttempts,unique.size+chunks.length);
    f.service.recordManualHit();assert.equal(f.service.stats().manualHits,1);assert.equal(f.service.stats().completed,5);
  }finally{f.close();}
});

test('queued translation cancellation before model transport is counted as cancellation, not HTTP',async()=>{
  let calls=0,release;
  const f=await fixture(async()=>{calls++;await new Promise(r=>{release=r});return respond('qa');});
  f.client.limit=1;
  try{
    const question=f.client.completion(messages('blocking question'),'blocker');
    await until(()=>calls===1);
    const pending=f.service.translate({docId:f.doc.id,text:'A distinct paragraph.',requestId:'waiting'});
    const cancelled=assert.rejects(pending,/取消/);
    await until(()=>f.client.waiting.length===1);
    f.service.cancel('waiting');await cancelled;
    assert.equal(calls,1);assert.equal(f.service.stats().httpAttempts,0);assert.equal(f.service.stats().cancelled,1);
    release();await question;
  }finally{f.close();}
});

test('cache isolation across model, target, protocol, and matching prompt terms preserves prior valid cache',async()=>{
  let calls=0;
  const f=await fixture(async()=>{calls++;return respond('T'+calls);});
  const request={docId:f.doc.id,text:'Confidence interval evidence.',requestId:'isolation'};
  try{
    assert.equal((await f.service.translate(request)).text,'T1');
    f.config.model='different';assert.equal((await f.service.translate(request)).text,'T2');
    f.config.model='translation-fixture';assert.ok((await f.service.translate(request)).cached);assert.equal(calls,2);
    f.config.target='English';assert.equal((await f.service.translate(request)).text,'T3');
    f.config.target='简体中文';f.config.localTerms=[['confidence interval','置信区间']];
    assert.equal((await f.service.translate(request)).text,'T4');
    f.config.localTerms=[];assert.equal((await f.service.translate(request)).text,'T1');
    assert.equal(f.service.stats().fullHits,2);
    assert.notEqual(cacheKey(f.config,request.text),cacheKey({...f.config,apiMode:'responses'},request.text));
  }finally{f.close();}
});

function secondDocument(f){
  const file=path.join(f.root,'second.pdf');
  fs.copyFileSync(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)),file);
  fs.appendFileSync(file,'\n% distinct second fixture\n');
  const doc=f.library.importFile(file);assert.notEqual(doc.id,f.doc.id);return doc;
}
function heldTransport({ignoreAbort=false}={}){
  const calls=[];
  const fetcher=async(_url,options)=>{
    const body=JSON.parse(options.body),entry={source:body.messages?.at(-1)?.content,body,signal:options.signal};
    calls.push(entry);
    return new Promise((resolve,reject)=>{
      entry.release=(value='译文')=>resolve(typeof value==='string'?respond(value):value);
      if(!ignoreAbort)options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});
    });
  };
  return {calls,fetcher};
}

test('same in-flight chunk across independent documents: leader cancel leaves subscriber and actual transport alive',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher),doc2=secondDocument(f);
  const text='The same source paragraph in two imported documents.',key=cacheKey(f.config,text);
  try{
    const first=f.service.translate({docId:f.doc.id,text,requestId:'leader'});
    const cancelled=assert.rejects(first,/取消/);
    await until(()=>calls.length===1);
    const second=f.service.translate({docId:doc2.id,text,requestId:'subscriber'});
    await until(()=>f.service.stats().sharedChunks===1);
    assert.equal(calls.length,1);assert.equal(f.service.stats().flights,1);
    f.service.cancel('leader');await cancelled;
    assert.equal(calls[0].signal.aborted,false);assert.equal(f.library.cacheGet(key),null);
    assert.equal(f.service.stats().active,1);
    calls[0].release('共享译文');assert.equal((await second).text,'共享译文');
    assert.equal(f.library.cacheGet(key),'共享译文');
    assert.deepEqual([f.service.stats().httpAttempts,f.service.stats().sharedChunks,f.service.stats().cancelled,f.service.stats().completed,f.service.stats().flights],[1,1,1,1,0]);
    assert.equal((await f.service.translate({docId:f.doc.id,text,requestId:'cache-check'})).cached,true);assert.equal(calls.length,1);
  }finally{f.close();}
});

test('last subscriber cancel aborts once; an uncooperative late old response cannot cache or steal replacement flight',async()=>{
  const {calls,fetcher}=heldTransport({ignoreAbort:true}),f=await fixture(fetcher);
  const text='A completely abandoned in-flight request.',key=cacheKey(f.config,text);
  try{
    const a=f.service.translate({docId:f.doc.id,text,requestId:'old-a'}),b=f.service.translate({docId:f.doc.id,text,requestId:'old-b'});
    const rejectedA=assert.rejects(a,/取消/),rejectedB=assert.rejects(b,/取消/);
    await until(()=>calls.length===1&&f.service.stats().sharedChunks===1);
    f.service.cancel('old-b');await rejectedB;assert.equal(calls[0].signal.aborted,false);
    f.service.cancel('old-a');await rejectedA;assert.equal(calls[0].signal.aborted,true);
    assert.equal(f.service.stats().abandonedSent,1);assert.equal(f.library.cacheGet(key),null);
    const replacement=f.service.translate({docId:f.doc.id,text,requestId:'replacement'});
    await until(()=>calls.length===2);calls[0].release('不应写入的旧结果');
    await until(()=>f.client.active.size===1);assert.equal(f.library.cacheGet(key),null);assert.equal(f.service.stats().flights,1);
    calls[1].release('重试结果');assert.equal((await replacement).text,'重试结果');assert.equal(f.library.cacheGet(key),'重试结果');
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('all subscribers cancel before shared slot acquisition: one queued flight removed, zero model requests',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher);f.client.limit=1;
  const text='Queued duplicate waiting behind a question.';
  try{
    const blocker=f.client.completion(messages('blocking question'),'question');await until(()=>calls.length===1);
    const a=f.service.translate({docId:f.doc.id,text,requestId:'waiting-a'}),b=f.service.translate({docId:f.doc.id,text,requestId:'waiting-b'});
    const ra=assert.rejects(a,/取消/),rb=assert.rejects(b,/取消/);
    await until(()=>f.client.waiting.length===1&&f.service.stats().sharedChunks===1);
    f.service.cancel('waiting-a');await ra;assert.equal(f.client.waiting.length,1);
    f.service.cancel('waiting-b');await rb;assert.equal(f.client.waiting.length,0);
    assert.equal(f.service.stats().abandonedQueued,1);assert.equal(f.service.stats().httpAttempts,0);
    calls[0].release('问答');await blocker;
    const retry=f.service.translate({docId:f.doc.id,text,requestId:'waiting-retry'});await until(()=>calls.length===2);
    calls[1].release('重试');await retry;assert.equal(f.service.stats().httpAttempts,1);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('shared queued subscribers retain FIFO against distinct manual or automatic tasks',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher);f.client.limit=1;
  try{
    const blocker=f.client.completion(messages('blocker'),'blocker');await until(()=>calls.length===1);
    const shared='Shared queued paragraph.',distinct='Distinct paragraph submitted later.';
    const a=f.service.translate({docId:f.doc.id,text:shared,requestId:'automatic'}),b=f.service.translate({docId:f.doc.id,text:shared,requestId:'manual-shared'}),c=f.service.translate({docId:f.doc.id,text:distinct,requestId:'manual-distinct'});
    const ra=assert.rejects(a,/取消/);
    await until(()=>f.client.waiting.length===2&&f.service.stats().sharedChunks===1);
    f.service.cancel('automatic');await ra;
    calls[0].release();await blocker;await until(()=>calls.length===2);
    assert.equal(calls[1].source,shared);calls[1].release('shared');await b;
    await until(()=>calls.length===3);assert.equal(calls[2].source,distinct);calls[2].release('distinct');await c;
    assert.equal(f.service.stats().httpAttempts,2);assert.equal(f.service.stats().abandonedQueued,0);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('two different paragraphs share exact chunk; failure of one separate suffix never cancels other subscriber',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher),doc2=secondDocument(f);
  const common='Common evidence shows consistent measures for independent controls. '.repeat(7);
  const textA=common+'Separate tail A contains an independent interpretation. '.repeat(3),textB=common+'Separate tail B contains a different interpretation. '.repeat(3);
  const ca=splitForTranslation(textA),cb=splitForTranslation(textB);assert.equal(ca.length,2);assert.equal(cb.length,2);assert.equal(ca[0],cb[0]);assert.notEqual(ca[1],cb[1]);
  try{
    const a=f.service.translate({docId:f.doc.id,text:textA,requestId:'different-a'}),b=f.service.translate({docId:doc2.id,text:textB,requestId:'different-b'});
    const ra=assert.rejects(a,/503/);
    await until(()=>calls.length===3&&f.service.stats().sharedChunks===1);
    const shared=calls.find(c=>c.source===ca[0]),tailA=calls.find(c=>c.source===ca[1]),tailB=calls.find(c=>c.source===cb[1]);
    tailA.release(new Response('{}',{status:503}));await ra;
    assert.equal(shared.signal.aborted,false);assert.equal(f.library.cacheGet(cacheKey(f.config,textA)),null);
    shared.release('共同');tailB.release('B');assert.equal((await b).text,'共同B');assert.equal(f.library.cacheGet(cacheKey(f.config,textB)),'共同B');
    const retry=f.service.translate({docId:f.doc.id,text:textA,requestId:'retry-tail'});await until(()=>calls.length===4);
    assert.equal(calls[3].source,ca[1]);calls[3].release('A');assert.equal((await retry).text,'共同A');
    assert.equal(f.service.stats().httpAttempts,4);assert.equal(f.service.stats().failed,1);assert.ok(f.service.stats().chunkHits>=1);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('queued prompt becomes obsolete before dispatch; both old subscribers cancel without hitting model',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher);f.client.limit=1;
  const text='A confidence interval was measured.',oldKey=cacheKey(f.config,text);
  try{
    const blocker=f.client.completion(messages('blocker'),'blocker');await until(()=>calls.length===1);
    const a=f.service.translate({docId:f.doc.id,text,requestId:'old-prompt-a'}),b=f.service.translate({docId:f.doc.id,text,requestId:'old-prompt-b'});
    const ra=assert.rejects(a,/取消/),rb=assert.rejects(b,/取消/);
    await until(()=>f.client.waiting.length===1);
    f.config.localTerms=[['confidence interval','置信区间']];
    calls[0].release();await blocker;await Promise.all([ra,rb]);
    assert.equal(calls.length,1);assert.equal(f.service.stats().httpAttempts,0);assert.equal(f.service.stats().abandonedQueued,1);assert.equal(f.library.cacheGet(oldKey),null);
    const next=f.service.translate({docId:f.doc.id,text,requestId:'new-prompt'});await until(()=>calls.length===2);
    assert.match(calls[1].body.messages[0].content,/置信区间/);calls[1].release('新版提示');await next;
    assert.equal(f.service.stats().httpAttempts,1);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('in-flight mismatched target, model, term hint or output cap cannot join; obsolete result not cached',async()=>{
  const changes=[
    c=>{c.model='other-model';},c=>{c.target='English';},c=>{c.localTerms=[['confidence interval','置信区间']];},c=>{c.maxOutputTokens=4096;}
  ];
  for(const change of changes){
    const {calls,fetcher}=heldTransport(),f=await fixture(fetcher),text='The confidence interval was measured.';
    try{
      const old=f.service.translate({docId:f.doc.id,text,requestId:'old-config'});const rejected=assert.rejects(old,/取消/);
      await until(()=>calls.length===1);change(f.config);
      const fresh=f.service.translate({docId:f.doc.id,text,requestId:'new-config'});await until(()=>calls.length===2);
      calls[0].release('旧配置');await rejected;assert.equal(f.library.cacheGet(cacheKey(f.config,text)),null);
      calls[1].release('新配置');assert.equal((await fresh).text,'新配置');
      assert.equal(f.service.stats().sharedChunks,0);assert.equal(f.service.stats().httpAttempts,2);assert.equal(f.service.stats().flights,0);
    }finally{for(const c of calls)c.release?.();f.close();}
  }
});

test('explicit refresh never joins ordinary flight; its saved result survives older late success',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher),text='An explicit retranslation must stay independent.';
  try{
    const normal=f.service.translate({docId:f.doc.id,text,requestId:'normal'});
    await until(()=>calls.length===1);
    const refresh=f.service.translate({docId:f.doc.id,text,requestId:'refresh',refresh:true});
    await until(()=>calls.length===2);calls[1].release('新的明确重译');await refresh;
    calls[0].release('较早请求的结果');assert.equal((await normal).text,'较早请求的结果');
    assert.equal(f.library.cacheGet(cacheKey(f.config,text)),'新的明确重译');assert.equal(f.service.stats().sharedChunks,0);
  }finally{for(const c of calls)c.release?.();f.close();}
});

const budgetPaused=/自动翻译本轮 HTTP 请求预算已用完/;

test('automatic HTTP budget defaults unlimited, caps concurrent dispatch synchronously, and never blocks manual requests',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher);
  try{
    assert.equal(f.service.budgetStatus().limit,0);
    f.service.setBudgetLimit(2);
    const intents=Array.from({length:5},(_,i)=>({docId:f.doc.id,text:'Automatic distinct source '+i+'.',requestId:'auto-'+i,automatic:true}));
    const jobs=intents.map(input=>f.service.translate(input)),all=Promise.allSettled(jobs);
    const manual=f.service.translate({docId:f.doc.id,text:'Explicit translator task.',requestId:'manual'});
    await until(()=>calls.length===3&&f.service.stats().budgetBlocked===3);
    assert.equal(f.service.budgetStatus().used,2);assert.ok(f.service.budgetStatus().exhausted);
    assert.equal(f.service.stats().autoHttpAttempts,2);assert.equal(f.service.stats().manualHttpAttempts,1);
    calls.forEach(c=>c.release('译文'));const outcomes=await all;await manual;
    assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,2);
    for(let i=0;i<outcomes.length;i++)if(outcomes[i].status==='rejected'){assert.match(outcomes[i].reason.message,budgetPaused);assert.equal(f.library.cacheGet(cacheKey(f.config,intents[i].text)),null);}
    assert.equal(f.service.stats().httpAttempts,3);assert.equal(f.service.stats().budgetPausedTasks,3);assert.equal(f.service.stats().failed,0);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('budget counts a shared automatic attempt once; late manual subscriber and full-cache hits do not charge again',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher),text='Shared automatic source.';
  try{
    f.service.setBudgetLimit(1);
    const auto=f.service.translate({docId:f.doc.id,text,requestId:'auto-leader',automatic:true});
    await until(()=>calls.length===1);assert.equal(f.service.budgetStatus().used,1);
    const manual=f.service.translate({docId:f.doc.id,text,requestId:'manual-joined'});
    await until(()=>f.service.stats().sharedChunks===1);calls[0].release('共享');await Promise.all([auto,manual]);
    assert.equal(calls.length,1);assert.equal(f.service.stats().autoHttpAttempts,1);assert.equal(f.service.stats().manualHttpAttempts,0);
    assert.ok((await f.service.translate({docId:f.doc.id,text,requestId:'cache',automatic:true})).cached);
    assert.equal(f.service.budgetStatus().used,1);assert.equal(f.service.stats().fullHits,1);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('a queued automatic request joined by a manual subscriber before HTTP dispatch proceeds even at exhausted budget',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher);f.client.limit=1;
  try{
    f.service.setBudgetLimit(1);
    const initial=f.service.translate({docId:f.doc.id,text:'First automatic source.',requestId:'first',automatic:true});await until(()=>calls.length===1);
    calls[0].release();await initial;
    const blocker=f.client.completion(messages('blocking question'),'blocker');await until(()=>calls.length===2);
    const text='Coalesced queued manual request.';
    const a=f.service.translate({docId:f.doc.id,text,requestId:'auto-queued',automatic:true}),b=f.service.translate({docId:f.doc.id,text,requestId:'manual-queued'});
    await until(()=>f.client.waiting.length===1&&f.service.stats().sharedChunks===1);calls[1].release();await blocker;
    await until(()=>calls.length===3);calls[2].release('显式共享');await Promise.all([a,b]);
    assert.equal(f.service.budgetStatus().used,1);assert.equal(f.service.stats().autoHttpAttempts,1);assert.equal(f.service.stats().manualHttpAttempts,1);assert.equal(f.service.stats().budgetBlocked,0);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('budget-paused long paragraph keeps already-started chunk, no incomplete full cache; reset retries only missing chunk',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher);
  const text='Independent evidence supports a comparison of measured controls. '.repeat(7)+'A separate tail reports a different control. '.repeat(4),chunks=splitForTranslation(text);assert.equal(chunks.length,2);
  try{
    f.service.setBudgetLimit(1);
    const pending=f.service.translate({docId:f.doc.id,text,requestId:'partial-budget',automatic:true}),paused=assert.rejects(pending,budgetPaused);
    await until(()=>calls.length===1&&f.service.stats().budgetBlocked===1);assert.equal(calls[0].signal.aborted,false);
    calls[0].release('第一块');await paused;
    assert.equal(f.library.cacheGet(cacheKey(f.config,text)),null);assert.equal(f.library.cacheGet(cacheKey(f.config,chunks[0])),'第一块');
    assert.equal(f.service.stats().budgetPausedTasks,1);assert.equal(f.service.stats().failed,0);
    f.service.resetBudget();assert.equal(f.service.budgetStatus().used,0);assert.equal(f.service.stats().autoHttpAttempts,1);
    const retry=f.service.translate({docId:f.doc.id,text,requestId:'retry-budget',automatic:true});await until(()=>calls.length===2);
    assert.equal(calls[1].source,chunks[1]);calls[1].release('第二块');assert.equal((await retry).text,'第一块第二块');
    assert.equal(f.service.stats().autoHttpAttempts,2);assert.equal(f.service.budgetStatus().used,1);assert.ok(f.service.stats().chunkHits>=1);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('queued or stale automatic request does not consume budget until actual dispatch',async()=>{
  const {calls,fetcher}=heldTransport(),f=await fixture(fetcher);f.client.limit=1;
  try{
    f.service.setBudgetLimit(2);
    const blocker=f.client.completion(messages('blocking question'),'blocker');await until(()=>calls.length===1);
    const a=f.service.translate({docId:f.doc.id,text:'Queued old source.',requestId:'queue-auto',automatic:true}),ra=assert.rejects(a,/取消/);
    await until(()=>f.client.waiting.length===1);f.service.cancel('queue-auto');await ra;
    const stale=f.service.translate({docId:f.doc.id,text:'Confidence interval.',requestId:'stale-auto',automatic:true}),rs=assert.rejects(stale,/取消/);
    await until(()=>f.client.waiting.length===1);f.config.localTerms=[['confidence interval','置信区间']];
    calls[0].release();await blocker;await rs;
    assert.equal(calls.length,1);assert.equal(f.service.budgetStatus().used,0);assert.equal(f.service.stats().autoHttpAttempts,0);assert.equal(f.service.stats().budgetBlocked,0);
  }finally{for(const c of calls)c.release?.();f.close();}
});

test('automatic authentication retry is a separate HTTP attempt and cannot pass the cap',async()=>{
  const f=await fixture(async()=>{calls++;return new Response('{}',{status:401});});let calls=0;
  try{
    Object.assign(f.config,{provider:'chatgpt',apiMode:'responses',baseUrl:'https://api.openai.com/v1',allowRemote:true,accountId:'mock-account'});
    f.service.setBudgetLimit(1);
    // ModelClient test transport is injected: no real provider call occurs.
    await assert.rejects(f.service.translate({docId:f.doc.id,text:'Auto auth retry.',requestId:'auth-budget',automatic:true}),budgetPaused);
    assert.equal(calls,1);assert.equal(f.service.stats().httpAttempts,1);assert.equal(f.service.stats().budgetBlocked,1);assert.equal(f.service.budgetStatus().used,1);
  }finally{f.close();}
});

test('budget preference persists across service restarts; adjusting cap retains spent count, explicit reset only clears current period',async()=>{
  const f=await fixture(async()=>respond('译文'));
  try{
    const events=[];f.service.budget.onChanged=s=>events.push(s);
    f.service.setBudgetLimit(1);
    await f.service.translate({docId:f.doc.id,text:'Count first source.',requestId:'first-auto',automatic:true});
    assert.equal(f.service.setBudgetLimit(3).used,1);assert.equal(f.service.budgetStatus().exhausted,false);
    assert.equal(f.service.setBudgetLimit(1).exhausted,true);
    assert.throws(()=>f.service.setBudgetLimit(-1),/整数/);assert.throws(()=>f.service.setBudgetLimit(1.2),/整数/);assert.throws(()=>f.service.setBudgetLimit('4'),/整数/);
    f.service.resetBudget();assert.equal(f.service.budgetStatus().used,0);assert.equal(f.service.stats().autoHttpAttempts,1);assert.equal(f.service.budgetStatus().limit,1);
    assert.ok(events.every((e,i)=>i===0||e.revision>events[i-1].revision));
    const restarted=new TranslationService({library:f.library,client:f.client,getConfig:()=>f.config});
    assert.equal(restarted.budgetStatus().limit,1);assert.equal(restarted.budgetStatus().used,0);assert.equal(restarted.stats().httpAttempts,0);
  }finally{f.close();}
});

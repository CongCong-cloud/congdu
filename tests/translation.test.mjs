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

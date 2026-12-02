import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Library} from '../electron/library.mjs';
import {ResearchService} from '../electron/research.mjs';

const question='检索近一年结核分枝杆菌耐药机制文献，IF≥5，2篇';
const plan=JSON.stringify({query:'Mycobacterium tuberculosis resistance',limit:2,fromDate:'',toDate:'',minImpactFactor:5});
const crossref=()=>Response.json({message:{items:[{DOI:'10.1234/ONE',title:['First real candidate'],published:{'date-parts':[[2026,9,1]]},'container-title':['Evidence Journal']}]}});
const pmc=()=>Response.json({nextCursorMark:'page2',resultList:{result:[{doi:'10.1234/one',title:'First real candidate',abstractText:'Measured resistance mechanisms.',pubYear:'2026'},{doi:'10.1234/two',title:'Second real candidate',pubYear:'2026'}]}});
async function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-job-')),library=await Library.open(root),calls=[],network=[];
  const client={completion:async(messages)=>{calls.push(messages);return messages[0].content.includes('检索词转换器')?plan:'Based on saved evidence [1]';},cancel(){}};
  const fetcher=async url=>{network.push(url);return url.includes('crossref')?crossref():pmc();};
  const service=new ResearchService({library,client,fetcher});
  return {root,library,client,fetcher,calls,network,service};
}
async function until(check){for(let i=0;i<100;i++){if(check())return;await new Promise(r=>setImmediate(r));}throw new Error('Fixture did not reach checkpoint');}

test('answer failure preserves independent evidence; restart and resume reuse it and commit exactly once',async()=>{
  const f=await fixture();try{
    f.client.completion=async messages=>{f.calls.push(messages);if(messages[0].content.includes('检索词转换器'))return plan;throw new Error('model unavailable');};
    const c=f.service.create();await assert.rejects(f.service.ask({conversationId:c.id,question,requestId:'first'}),/model unavailable/);
    let job=f.service.get(c.id).jobs[0];assert.equal(job.status,'failed');assert.equal(job.stage,'answering');assert.equal(job.prepared,true);assert.equal(job.sources.length,2);assert.ok(job.sources[0].abstract);assert.equal(job.search.minImpactFactor,5);assert.equal(f.service.get(c.id).turns.length,0);
    assert.ok(job.events.some(e=>e.detail==='Crossref 正在检索'));assert.ok(job.events.some(e=>e.detail.includes('Europe PMC 已返回')));
    const originalSources=job.sources;f.library.close();f.library=await Library.open(f.root);
    f.client.completion=async messages=>{f.calls.push(messages);return 'Recovered [1]';};
    f.service=new ResearchService({library:f.library,client:f.client,fetcher:()=>{throw new Error('resume must not search again');}});
    const answer=await f.service.resume({jobId:job.id,requestId:'retry'});
    assert.deepEqual(answer.sources,originalSources);assert.equal(f.network.length,6);assert.ok(f.calls.at(-1).at(-1).content.includes('First real candidate'));
    assert.equal(f.service.get(c.id).jobs.length,0);assert.equal(f.service.get(c.id).turns.length,1);
    const calls=f.calls.length;assert.equal((await f.service.resume({jobId:job.id,requestId:'retry-again'})).id,answer.id);assert.equal(f.calls.length,calls);assert.equal(f.service.get(c.id).turns.length,1);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('a process interrupted during generation reopens as interrupted with sources and stage intact',async()=>{
  const f=await fixture();try{
    f.client.completion=async messages=>messages[0].content.includes('检索词转换器')?plan:new Promise(()=>{});
    const c=f.service.create();void f.service.ask({conversationId:c.id,question,requestId:'interrupted'});
    await until(()=>f.service.get(c.id).jobs[0]?.stage==='answering');
    const before=f.service.get(c.id).jobs[0];f.library.close();f.library=await Library.open(f.root);
    f.client.completion=async()=> 'Restarted answer [1]';f.service=new ResearchService({library:f.library,client:f.client,fetcher:()=>{throw new Error('unexpected network');}});
    const after=f.service.get(c.id).jobs[0];assert.equal(after.id,before.id);assert.equal(after.status,'interrupted');assert.equal(after.stage,'answering');assert.deepEqual(after.sources,before.sources);
    await f.service.resume({jobId:after.id,requestId:'after-restart'});assert.equal(f.service.get(c.id).turns.length,1);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('cancel after one provider completes keeps that evidence; resume merges DOI variants without duplicates',async()=>{
  const f=await fixture();try{
    f.service.fetcher=(url,options)=>{
      f.network.push(url);if(url.includes('crossref'))return Promise.resolve(crossref());
      return new Promise((_,reject)=>{options.signal.addEventListener('abort',()=>reject(new Error('cancelled')),{once:true});});
    };
    const c=f.service.create(),pending=f.service.ask({conversationId:c.id,question,requestId:'partial'});
    await until(()=>f.service.get(c.id).jobs[0]?.sources.length===1);
    assert.equal(f.service.get(c.id).jobs[0].search.providerStates.Crossref.status,'completed');
    f.service.cancel('partial');await assert.rejects(pending,/取消/);
    const job=f.service.get(c.id).jobs[0];assert.equal(job.status,'cancelled');assert.equal(job.prepared,false);assert.equal(job.sources.length,1);assert.equal(job.search.providerStates['Europe PMC'].status,'cancelled');
    f.service.fetcher=f.fetcher;const resumed=await f.service.resume({jobId:job.id,requestId:'resume-partial'});
    assert.equal(resumed.sources.length,2);assert.equal(new Set(resumed.sources.map(s=>s.doi.toLowerCase())).size,2);assert.ok(resumed.sources.find(s=>s.doi.toLowerCase()==='10.1234/one').abstract);
    assert.equal(f.calls.filter(c=>c[0].content.includes('检索词转换器')).length,1);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('resuming cannot race a turn in the same conversation and uses the original history snapshot',async()=>{
  const f=await fixture();try{
    const c=f.service.create();f.client.completion=async()=>{throw new Error('first failure');};
    await assert.rejects(f.service.ask({conversationId:c.id,question:'原问题',requestId:'one',online:false}),/first failure/);
    const job=f.service.get(c.id).jobs[0];
    f.client.completion=async()=> 'Unrelated later answer';await f.service.ask({conversationId:c.id,question:'后来的独立问题',requestId:'later',online:false});
    let release,messages;f.client.completion=input=>{messages=input;return new Promise(r=>{release=r;});};
    const resumed=f.service.resume({jobId:job.id,requestId:'resume'});await until(()=>!!release);
    await assert.rejects(f.service.resume({jobId:job.id,requestId:'duplicate'}),/正在生成/);
    assert.ok(!messages.some(m=>m.content.includes('Unrelated later answer')));assert.ok(messages.at(-1).content.includes('原问题'));
    release('Saved answer');await resumed;
    assert.equal(f.service.get(c.id).turns.length,2);
    await assert.rejects(f.service.resume({jobId:'unknown',requestId:'missing'}),/不存在/);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

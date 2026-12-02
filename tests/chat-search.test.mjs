import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Library} from '../electron/library.mjs';
import {ResearchService} from '../electron/research.mjs';
import {planLiteratureSearch,needsLiteratureSearch,researchToday} from '../electron/research-search.mjs';

const original='检索近一年内50篇结核分枝杆菌耐药机制相关的文献，影响因子为重';
const query='Mycobacterium tuberculosis drug resistance mechanisms';
const plan=JSON.stringify({query,limit:50,fromDate:'2025-05-07',toDate:'2026-05-07',minImpactFactor:null});
async function fixture(){const library=await Library.open(fs.mkdtempSync(path.join(os.tmpdir(),'congdu-chat-search-unit-'))),calls=[],network=[];let cursor=0;
  const client={completion:async messages=>{calls.push(messages);return messages[0].content.includes('检索词转换器')?plan:'本轮真实检索已返回候选文献，IF 待核实。[1]';},cancel(){}};
  const fetcher=async(url,options)=>{network.push({url,options});const u=new URL(url),limit=Number(u.searchParams.get('rows')||u.searchParams.get('pageSize')),start=u.hostname.includes('crossref')?Number(u.searchParams.get('offset')||0):u.searchParams.get('cursorMark')==='*'?0:Number(u.searchParams.get('cursorMark').replace('page',''));
    const rows=Array.from({length:limit},(_,i)=>({index:start+i}));
    if(u.hostname.includes('crossref'))return Response.json({message:{items:rows.map(({index})=>({DOI:'10.1234/mtb'+index,title:['Tuberculosis resistance mechanism '+index],published:{'date-parts':[[2026,9,1]]},'container-title':['Test Journal']}))}});
    return Response.json({nextCursorMark:'page'+(start+limit),resultList:{result:rows.map(({index})=>({doi:'10.1234/mtb'+index,title:'Tuberculosis resistance mechanism '+index,abstractText:'Experimentally tested resistance mechanisms.',pubYear:'2026',firstPublicationDate:'2026-09-01',journalInfo:{journal:{title:'Test Journal',issn:'1234-5678'}}}))}});
  };
  const service=new ResearchService({library,client,fetcher});return {library,client,calls,network,service};
}
test('the real legacy conversation now runs online search on IF/count clarification, then continues beyond seen records',async()=>{
  const f=await fixture();try{const c=f.service.create();f.library.db.run('INSERT INTO research_turns(id,conversation_id,question,answer,sources,method,created) VALUES(?,?,?,?,?,?,?)',['legacy',c.id,original,'我没有可用的实时联网检索工具。','[]','legacy','2026-10-26T00:00:00Z']);f.library.flush();
    const result=await f.service.ask({conversationId:c.id,question:'IF≥5，20篇吧',requestId:'first'});assert.equal(f.network.length,6);assert.equal(result.search.limit,20);assert.equal(result.search.minImpactFactor,5);assert.equal(result.search.count,20);assert.equal(result.search.toDate,researchToday());assert.equal(result.sources.length,20);assert.ok(result.sources.every(s=>s.kind==='external'&&s.impactFactor===null));assert.ok(result.search.warnings.some(w=>w.includes('IF≥5')));
    assert.ok(new URL(f.network[0].url).searchParams.get('filter').includes('until-pub-date:'+researchToday()));assert.ok(new URL(f.network[1].url).searchParams.get('query').includes('FIRST_PDATE:'));
    assert.ok(f.calls.at(-1).at(-1).content.includes('Tuberculosis resistance mechanism'));assert.ok(f.calls.at(-1)[0].content.includes('不沿用历史'));
    const second=await f.service.ask({conversationId:c.id,question:'继续查',requestId:'next'});assert.equal(second.search.count,20);assert.equal(f.calls.length,3,'continue reuses the plan and only calls the answer model');assert.ok(second.sources.every(s=>!result.sources.some(old=>old.url===s.url)));assert.equal(new URL(f.network[6].url).searchParams.get('offset'),'20');assert.equal(new URL(f.network[7].url).searchParams.get('cursorMark'),'page20');
    assert.equal(f.service.get(c.id).turns.length,3);
  }finally{f.library.close();}
});
test('relative date, latest count and scope are derived from user requests, not stale assistant dates',async()=>{
  const client={completion:async()=>plan};const recent=[{question:original}];const p=await planLiteratureSearch(client,'IF≥5，20篇吧',recent,'plan','2026-10-26');assert.equal(p.fromDate,'2025-10-26');assert.equal(p.toDate,'2026-10-26');assert.equal(p.limit,20);assert.equal(p.minImpactFactor,5);
  const two=await planLiteratureSearch(client,'改成近两年，10篇',recent,'two','2026-10-26');assert.equal(two.fromDate,'2024-10-26');assert.equal(two.limit,10);
  assert.ok(needsLiteratureSearch(original,[]));assert.ok(needsLiteratureSearch('找几篇关于衍射的文章',[]));assert.equal(needsLiteratureSearch('请不要联网检索论文',[]),false);assert.ok(needsLiteratureSearch('继续查',recent));assert.equal(needsLiteratureSearch('只在本地文献库检索耐药机制',recent),false);assert.equal(needsLiteratureSearch('这些结论有什么局限？',recent),false);
});
test('cancel during online retrieval aborts the whole pipeline and commits no answer',async()=>{
  const f=await fixture();try{let reached;const started=new Promise(r=>{reached=r;});f.service.fetcher=(url,options)=>new Promise((resolve,reject)=>{reached();options.signal.addEventListener('abort',()=>reject(new Error('aborted')),{once:true});if(options.signal.aborted)reject(new Error('aborted'));});const c=f.service.create(),request=f.service.ask({conversationId:c.id,question:original,requestId:'cancel'});await started;f.service.cancel('cancel');await assert.rejects(request,/取消/);assert.equal(f.service.get(c.id).turns.length,0);assert.equal(f.calls.length,1);
  }finally{f.library.close();}
});
test('disabling online search makes no external request and explicit provider failures are given to the answer model',async()=>{
  const f=await fixture();try{const c=f.service.create();await f.service.ask({conversationId:c.id,question:original,requestId:'offline',online:false});assert.equal(f.network.length,0);f.service.fetcher=async()=>{throw new Error('network unavailable');};const failed=await f.service.ask({conversationId:c.id,question:original,requestId:'failed'});assert.equal(failed.search.count,0);assert.ok(failed.search.warnings[0].includes('Crossref'));assert.ok(f.calls.at(-1).at(-1).content.includes('暂时无法连接'));
  }finally{f.library.close();}
});

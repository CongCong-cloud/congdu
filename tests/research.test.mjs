import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {ResearchService,collectAcrossLibrary} from '../electron/research.mjs';
import {searchLiterature,literatureUrl,externalUrl,LITERATURE_SITES} from '../electron/literature.mjs';

async function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-research-unit-'));const library=await Library.open(root),calls=[];const client={completion:async(messages,requestId,purpose)=>{calls.push({messages,requestId,purpose});return `模型回答 ${calls.length}`;}};return {root,library,calls,client,service:new ResearchService({library,client})};}
const paper={title:'External evidence',url:'https://doi.org/10.1234/example',doi:'10.1234/example',authors:'Test Author',year:'2026',abstract:'Evidence only in the supplied abstract.',provider:'Crossref'};
test('every research question calls the model, including an empty library and repeated questions; follow-ups persist',async()=>{
  const f=await fixture();try{const c=f.service.create();for(let n=0;n<9;n++)await f.service.ask({conversationId:c.id,question:n?'继续解释':'如何设计研究？',requestId:'request'+n,papers:n===0?[paper]:[]});
    assert.equal(f.calls.length,9);assert.ok(f.calls.every(c=>c.purpose==='qa'));
    assert.ok(f.calls[1].messages.some(m=>m.role==='assistant'&&m.content.includes('模型回答 1')));assert.ok(f.calls[1].messages.at(-1).content.includes(paper.title));
    assert.equal(f.calls.at(-1).messages.filter(m=>m.role==='assistant').length,6);assert.ok(!f.calls.at(-1).messages.some(m=>m.content.includes('模型回答 1\n')));
    assert.ok(f.calls[0].messages.at(-1).content.includes('未读取全文'));
    f.library.close();f.library=await Library.open(f.root);f.service=new ResearchService({library:f.library,client:f.client});assert.equal(f.service.get(c.id).turns.length,9);
    const separate=f.service.create();await f.service.ask({conversationId:separate.id,question:'独立问题',requestId:'separate'});assert.equal(f.calls.at(-1).messages.length,2);assert.equal(f.service.get(c.id).turns.length,9);
  }finally{f.library.close();}
});
test('failed generation is not committed; duplicate pending turns are rejected; request validation precedes calls',async()=>{
  const f=await fixture();try{const c=f.service.create();let release;f.client.completion=()=>new Promise((_,reject)=>{release=reject;});const pending=f.service.ask({conversationId:c.id,question:'问题',requestId:'one'});await assert.rejects(f.service.ask({conversationId:c.id,question:'重复',requestId:'two'}),/正在生成/);release(new Error('操作已取消。'));await assert.rejects(pending,/取消/);assert.equal(f.service.get(c.id).turns.length,0);f.client.completion=async()=> '恢复后的回答';await f.service.ask({conversationId:c.id,question:'问题',requestId:'three'});assert.equal(f.service.get(c.id).turns.length,1);
    await assert.rejects(f.service.ask({conversationId:c.id,question:'x'.repeat(4001),requestId:'bad'}),/4000/);await assert.rejects(f.service.ask({conversationId:c.id,question:'问题',requestId:'bad',papers:[{...paper,url:'javascript:alert(1)'}]}),/HTTPS/);
  }finally{f.library.close();}
});
test('retrieval excludes figure payloads and fresh local evidence reaches the next model call',async()=>{
  const f=await fixture();try{const doc=f.library.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)));f.library.saveBlocks(doc.id,[{page:1,text:'Phage defense requires carefully controlled experimental evidence.',kind:'text',bbox:[.1,.2,.5,.1]}],1);assert.equal(collectAcrossLibrary(f.library,'phage evidence',{matchingOnly:true})[0].kind,'local');assert.deepEqual(collectAcrossLibrary(f.library,'zxq-unmatched-fixture',{matchingOnly:true}),[]);const c=f.service.create();await f.service.ask({conversationId:c.id,question:'phage evidence',requestId:'local'});assert.ok(f.calls[0].messages.at(-1).content.includes('本地全文片段'));assert.ok(f.service.get(c.id).turns[0].sources[0].doc_id===doc.id);
  }finally{f.library.close();}
});
test('literature providers merge DOI duplicates, preserve abstracts, isolate failures and never send model credentials',async()=>{
  const calls=[];const fetcher=async(url,options)=>{calls.push({url,options});return Response.json(url.includes('crossref')?{message:{items:[{DOI:paper.doi,title:[paper.title],author:[{given:'Test',family:'Author'}],published:{'date-parts':[[2026]]}}]}}:{resultList:{result:[{doi:paper.doi,title:paper.title,abstractText:'<p>Verified &amp; plain abstract</p>',pubYear:'2026'}]}});};
  const result=await searchLiterature('phage & NAD+',fetcher,{providers:['Crossref','Europe PMC']});assert.equal(result.papers.length,1);assert.equal(result.papers[0].abstract,'Verified & plain abstract');assert.equal(result.papers[0].provider,'Crossref / Europe PMC');assert.ok(calls.every(c=>!c.options.headers.Authorization));assert.equal(new URL(calls[0].url).searchParams.get('query.bibliographic'),'phage & NAD+');
  const partial=await searchLiterature('phage',async(url,options)=>url.includes('crossref')?Response.json({}, {status:429}):fetcher(url,options),{providers:['Crossref','Europe PMC']});assert.equal(partial.warnings.length,1);assert.equal(partial.papers.length,1);
  await assert.rejects(searchLiterature('phage',async()=>{throw new Error('offline');}),/Crossref.*暂时无法连接/s);
});
test('all nine literature entrances encode the query; unsafe external protocols are refused',()=>{
  assert.equal(LITERATURE_SITES.length,9);for(const site of LITERATURE_SITES){const url=new URL(literatureUrl(site.id,'噬菌体 & NAD+'));assert.equal(url.protocol,'https:');assert.equal(url.searchParams.get(site.parameter),'噬菌体 & NAD+');}
  for(const url of ['file:///C:/private','javascript:alert(1)','https://user:pass@example.com','http://example.com'])assert.throws(()=>externalUrl(url));assert.throws(()=>literatureUrl('fake','x'));
});

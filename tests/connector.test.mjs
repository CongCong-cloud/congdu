import {test} from 'node:test';import assert from 'node:assert/strict';import {createRequire} from 'node:module';const require=createRequire(import.meta.url);import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';import {ConnectorStore,captureUrl} from '../electron/connector-store.mjs';import {ConnectorServer} from '../electron/connector-server.mjs';
const pdf=fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url));
async function fixture(){const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-connector-unit-')),library=await Library.open(root);return {root,library,store:new ConnectorStore(library)};}
const article={id:'one',title:'Captured evidence',itemType:'journalArticle',DOI:'10.1234/EVIDENCE',url:'https://example.org/article',creators:[{firstName:'Ada',lastName:'Chen'}],tags:[{tag:'biology'}]};
test('capture persists complete metadata without PDF, deduplicates DOI, and retains an offline snapshot',async()=>{
 const f=await fixture();try{const a=f.store.saveItems({sessionID:'s1',items:[article]}).items[0];assert.equal(f.library.get(a.docId).source_type,'metadata');assert.equal(f.store.details(a.docId).metadata.creators[0].lastName,'Chen');f.store.saveItems({sessionID:'s2',items:[{...article,DOI:'10.1234/evidence'}]});assert.equal(f.library.list().length,1);
 f.store.singleFile({sessionID:'s1',url:article.url,snapshotContent:'<!doctype html><h1>Offline evidence</h1>'});assert.match(f.store.details(a.docId).snapshot,/Offline evidence/);
 f.library.close();f.library=await Library.open(f.root);f.store=new ConnectorStore(f.library);assert.equal(f.store.session('s1').items.one,a.docId);assert.match(f.store.details(a.docId).snapshot,/Offline evidence/);
 }finally{f.library.close();}
});
test('session updates assign multiple captures to collections and preserve an independent note per item',async()=>{
 const f=await fixture();try{const c=f.library.addCollection('浏览器采集',0);const saved=f.store.saveItems({sessionID:'multi',items:[article,{...article,id:'two',DOI:'10.1234/two',title:'Other evidence'}]});f.store.update({sessionID:'multi',target:'C'+c.id,tags:'test, biology',note:'A captured note'});assert.equal(f.library.collections()[0].count,2);for(const item of saved.items){assert.equal(f.library.notes(item.docId).length,1);assert.equal(f.library.get(item.docId).tags,'test, biology');}
 f.store.update({sessionID:'multi',target:'L1',tags:'updated',note:'Changed note'});assert.equal(f.library.collections()[0].count,0);for(const item of saved.items){assert.equal(f.library.notes(item.docId).length,1);assert.equal(f.library.notes(item.docId)[0].content,'Changed note');}
 }finally{f.library.close();}
});
test('browser PDF attachments become readable library files; existing PDF imports merge and survive restart',async()=>{
 const f=await fixture();try{const existing=f.library.importFile(pdf);const item=f.store.saveItems({sessionID:'pdf',items:[article]}).items[0];f.store.singleFile({sessionID:'pdf',url:article.url,snapshotContent:'<p>Keep this snapshot.</p>'});f.store.attach({sessionID:'pdf'},fs.readFileSync(pdf),{parentItemID:'one',contentType:'application/pdf',title:'Full text PDF',url:'https://example.org/a.pdf'});assert.equal(f.library.list().length,1);assert.equal(f.store.session('pdf').items.one,existing.id);assert.equal(f.store.details(existing.id).metadata.DOI,'10.1234/evidence');assert.match(f.store.details(existing.id).snapshot,/Keep this snapshot/);assert.ok(fs.existsSync(f.library.file(existing.id)));assert.throws(()=>f.store.attach({sessionID:'pdf'},Buffer.from('<html>login</html>'),{parentItemID:'one',contentType:'application/pdf'}),/不是 PDF/);
 }finally{f.library.close();}
});
test('loopback connector pairs only with a short-lived code, enforces token and origin binding, and supports revocation',async()=>{
 const f=await fixture(),server=new ConnectorServer({library:f.library,port:0});try{await server.start();const base='http://127.0.0.1:'+server.port,origin='chrome-extension://'+'a'.repeat(32),headers={'Content-Type':'application/json','Origin':origin};
 const wrong=await fetch(base+'/connector/ping',{method:'POST',headers,body:'{}'});assert.equal(wrong.status,403);
 assert.equal((await fetch(base+'/congdu/pair',{method:'POST',headers:{...headers,Origin:'https://example.org'},body:'{}'})).status,403);
 const pairing=server.beginPairing();const paired=await fetch(base+'/congdu/pair',{method:'POST',headers,body:JSON.stringify({code:pairing.code,name:'Test Browser'})});assert.equal(paired.status,200);const {token}=await paired.json();assert.equal(server.status().clients.length,1);assert.ok(!JSON.stringify(server.status()).includes(token));const auth={...headers,'X-Congdu-Token':token};
 assert.equal((await fetch(base+'/connector/ping',{method:'POST',headers:auth,body:'{}'})).status,200);
 assert.equal((await fetch(base+'/connector/ping',{method:'POST',headers:{...auth,Origin:'chrome-extension://'+'b'.repeat(32)},body:'{}'})).status,403);
 const saved=await fetch(base+'/connector/saveItems',{method:'POST',headers:auth,body:JSON.stringify({sessionID:'auth',items:[article]})});assert.equal(saved.status,201);assert.equal(f.library.list().length,1);
 server.revoke(server.status().clients[0].id);assert.equal((await fetch(base+'/connector/ping',{method:'POST',headers:auth,body:'{}'})).status,403);
 for(const u of ['file:///C:/private','javascript:alert(1)','https://user:pass@example.org'])assert.throws(()=>captureUrl(u));
 }finally{server.close();f.library.close();}
});

test('single-item saves without a sessionID are accepted (PubMed result pages send none)',async()=>{
 const f=await fixture();try{
  const direct=f.store.saveItems({items:[article]});
  assert.equal(direct.items.length,1,'没有 sessionID 也能直接保存');
  assert.equal(f.library.get(direct.items[0].docId).title,'Captured evidence');
  const server=new ConnectorServer({library:f.library,port:0});await server.start();
  const origin='chrome-extension://'+'b'.repeat(32);
  const token=require('node:crypto').randomBytes(32).toString('hex');
  const sha=require('node:crypto').createHash('sha256').update(token).digest('hex');
  f.library.setSetting('connector.clients',[{id:'test',hash:sha,origin,name:'测试浏览器',created:new Date().toISOString()}]);
  const response=await fetch('http://127.0.0.1:'+server.port+'/connector/saveItems',{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,'X-Congdu-Token':token},body:JSON.stringify({items:[{...article,id:'two',DOI:'10.1234/two',title:'Second evidence'}]})});
  assert.equal(response.status,201,'服务端同样接受无会话保存');
  const body=await response.json();assert.equal(body.items.length,1);
  server.close();
 }finally{f.library.close();}
});
test('PDF attachment without a resolvable parent still imports as its own document',async()=>{
 const f=await fixture();try{
  f.store.saveItems({items:[article]});
  const bytes=fs.readFileSync(pdf);
  // 会话不一致：父条目不在该会话里
  const saved=f.store.attach({sessionID:'other-session'},bytes,{parentItemID:'one',contentType:'application/pdf',title:'Fallback PDF'},false);
  assert.ok(saved,'附件保存不抛错');
  const docs=f.library.list().filter(doc=>doc.source_type==='pdf');
  assert.ok(docs.length>=1,'PDF 作为独立文献入库');
  assert.equal(docs[0].parser!==null,true,'入库后等待首次打开时解析');
 }finally{f.library.close();}
});
test('PDF arriving under a different session still attaches to the just-saved item',async()=>{
 const f=await fixture();try{
  const saved=f.store.saveItems({sessionID:'capture-1',items:[article]}).items[0];
  // 扩展换了会话 ID：附件应回落到最近一次采集会话，而不是再建一条独立文献
  const result=f.store.attach({sessionID:'capture-2'},fs.readFileSync(pdf),{parentItemID:'one',contentType:'application/pdf',title:'Full text PDF'});
  assert.equal(result.docId,saved.docId,'PDF 挂到刚保存的条目上');
  assert.equal(f.library.list().length,1,'没有产生重复文献');
  const details=f.store.details(saved.docId);
  assert.ok(details.attachments.some(a=>a.type==='application/pdf'),'条目下能查到 PDF 附件');
  assert.equal(f.library.get(saved.docId).source_type,'pdf','条目已升级为 PDF 文献');
 }finally{f.library.close();}
});

test('page snapshot uploaded under a different session lands on the just-saved webpage item',async()=>{
 const f=await fixture();try{
  const saved=f.store.saveItems({sessionID:'page-1',items:[{...article,url:'https://example.org/page',DOI:''}]}).items[0];
  f.store.singleFile({sessionID:'page-2',url:'https://example.org/page',title:'Captured evidence',snapshotContent:'<p>Snapshot kept</p>'});
  assert.equal(f.library.list().length,1,'网页快照没有新建重复条目');
  assert.match(f.store.details(saved.docId).snapshot||'',/Snapshot kept/,'快照写进了同一条目');
 }finally{f.library.close();}
});
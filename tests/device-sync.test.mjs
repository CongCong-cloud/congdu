import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';
import {Library} from '../electron/library.mjs';import {DeviceSyncServer} from '../electron/device-sync.mjs';
import {open,seal,toBase64,connectionCode,parseConnectionCode} from '../electron/sync-protocol.mjs';
import {captureDocuments,mergeDocument} from '../electron/sync-merge.mjs';
const sample=path.resolve('assets/reading-guide.pdf');
const key=toBase64(crypto.randomBytes(32));
test('sync envelopes authenticate every byte without sending readable notes or a model key',async()=>{
  const value={note:'private test note',at:Date.now()};const packet=await seal(value,key,'test-device-123');assert.ok(!JSON.stringify(packet).includes(value.note));assert.deepEqual(await open(packet,key,'test-device-123'),value);
  await assert.rejects(open({...packet,id:'wrong-device'},key,'test-device-123'));const data=packet.data;await assert.rejects(open({...packet,data:(data[0]==='A'?'B':'A')+data.slice(1)},key,'test-device-123'));
});
test('connection codes accept private LAN hosts and reject public addresses',()=>{
  const c={v:1,id:'test-device-123',key,addresses:['192.168.137.1'],port:23124};assert.deepEqual(parseConnectionCode(connectionCode(c)),c);
  assert.throws(()=>parseConnectionCode(connectionCode({...c,addresses:['example.com']})));assert.throws(()=>parseConnectionCode(connectionCode({...c,addresses:['8.8.8.8']})));
});
const source=(id,content)=>({hash:'a'.repeat(64),filename:'paper.pdf',pages:3,created:'2026-11-01T00:00:00Z',last_opened:'2026-11-18T00:00:00Z',title:'Paper',page:1,favorite:0,tags:'',notes:[{id:'same-note',page:1,quote:'quoted',content,color:'yellow',created:'2026-11-18T01:00:00Z'}],highlights:[]});
test('concurrent note edits converge while retaining both versions',()=>{
  const a=captureDocuments([source('a','desktop edit')],{},'desktop',100)[0],b=captureDocuments([source('b','phone edit')],{},'phone',100)[0];
  const ab=mergeDocument(a,b,{}),ba=mergeDocument(b,a,{});assert.deepEqual(ab.notes,ba.notes);assert.equal(ab.notes.length,2);
  assert.deepEqual(mergeDocument(ab,ba,{}).notes,ab.notes);
});
test('independent metadata changes merge by field and local deletions do not reappear',()=>{
  const sa={},sb={};const a=captureDocuments([source('a','note')],sa,'desktop',100)[0],b=captureDocuments([source('b','note')],sb,'phone',100)[0];
  const aa=captureDocuments([{...source('a','note'),title:'Renamed'}],sa,'desktop',200)[0],bb=captureDocuments([{...source('b','note'),page:3}],sb,'phone',300)[0];
  const merged=mergeDocument(aa,bb,{});assert.equal(merged.fields.title.value,'Renamed');assert.equal(merged.fields.page.value,3);
  const hidden={hiddenNotes:['same-note']};assert.equal(mergeDocument({...a,notes:[]},b,hidden).notes.length,0);
});
async function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-device-sync-'));const library=await Library.open(root);const server=new DeviceSyncServer({library,protect:v=>v,unprotect:v=>v,port:0,host:'127.0.0.1'});await server.start();
  const call=async(action,data={})=>{const requestId=crypto.randomUUID(),packet=await seal({action,...data,at:Date.now(),requestId},server.key,server.device);const r=await fetch(`http://127.0.0.1:${server.port}/sync`,{method:'POST',body:JSON.stringify(packet),headers:{'Content-Type':'application/json'}});const reply=await open(await r.json(),server.key,server.device);assert.equal(reply.requestId,requestId);if(!reply.ok)throw Error(reply.error);return reply.data;};
  return {root,library,server,call,async close(){await server.stop();library.close();const target=path.resolve(root),base=path.resolve(os.tmpdir());if(!target.startsWith(base+path.sep)||!path.basename(target).startsWith('congdu-device-sync-'))throw Error('Unexpected test directory');fs.rmSync(target,{recursive:true,force:true});}};
}
test('encrypted server exchange merges phone notes, highlights and page without exporting settings',async()=>{
  const f=await fixture();try{
    const d=f.library.importFile(sample);f.library.saveBlocks(d.id,[{page:1,kind:'text',text:'A practical guide to reading research papers',bbox:[.1,.1,.8,.2]}],3,'test');f.library.setSetting('modelKeys','sensitive-model-key-test');
    const snap=await f.call('manifest');assert.ok(!JSON.stringify(snap).includes('sensitive-model-key-test'));const remote=structuredClone(snap.documents[0]);remote.fields.page={value:2,at:Date.now()+1000,device:'phone'};remote.notes=[{id:'phone-note',page:1,quote:'reading research papers',content:'Phone note',color:'green',created:new Date().toISOString()}];remote.highlights=[{syncId:'phone-highlight',type:'manual',quote:'reading research papers',page:1,target:'source',color:'#ffe58a',created:new Date().toISOString()}];
    await f.call('merge',{documents:[remote]});await f.call('merge',{documents:[remote]});assert.equal(f.library.notes(d.id).length,1);assert.equal(f.library.highlights(d.id).length,1);assert.equal(f.library.get(d.id).page,2);
    f.library.deleteNote('phone-note');await f.call('merge',{documents:[remote]});assert.equal(f.library.notes(d.id).length,0);
    const info=await f.call('file-info',{hash:d.hash}),part=await f.call('file-read',{hash:d.hash,offset:0});assert.equal(Buffer.from(part.data,'base64').length,info.bytes);
  }finally{await f.close();}
});
test('PDF upload resumes by offset, verifies SHA256, and rejects replayed requests',async()=>{
  const f=await fixture();try{
    const bytes=fs.readFileSync(sample),hash=crypto.createHash('sha256').update(bytes).digest('hex');const d=captureDocuments([{...source('a','note'),hash,filename:'uploaded.pdf'}],{},'phone')[0];
    await f.call('file-write',{hash,bytes:bytes.length,offset:0,data:bytes.subarray(0,100).toString('base64')});assert.equal((await f.call('file-status',{hash})).offset,100);
    await f.call('file-write',{hash,bytes:bytes.length,offset:100,data:bytes.subarray(100).toString('base64')});await f.call('file-finish',{document:d});assert.equal(f.library.list().length,1);assert.equal(f.library.list()[0].hash,hash);
    const packet=await seal({action:'manifest',at:Date.now(),requestId:crypto.randomUUID()},f.server.key,f.server.device);const url=`http://127.0.0.1:${f.server.port}/sync`;assert.equal((await fetch(url,{method:'POST',body:JSON.stringify(packet)})).status,200);assert.equal((await fetch(url,{method:'POST',body:JSON.stringify(packet)})).status,401);
  }finally{await f.close();}
});

test('moving a document to the bin excludes it only until local restoration',async()=>{
  const f=await fixture();
  try{
    const doc=f.library.importFile(sample);
    const before=await f.call('manifest');
    assert.equal(before.documents[0].hash,doc.hash);
    f.library.trash(doc.id);
    const hidden=await f.call('manifest');
    assert.equal(hidden.documents.length,0);
    assert.ok(hidden.excluded.includes(doc.hash));
    f.library.restore(doc.id);
    const after=await f.call('manifest');
    assert.equal(after.documents[0].hash,doc.hash);
    assert.ok(!after.excluded.includes(doc.hash));
  }finally{await f.close();}
});

test('encrypted evidence exchange matches PDF hash, rejects stale writes and hides trashed documents',async()=>{
  const f=await fixture();
  try{
    const d=f.library.importFile(sample),send=data=>f.call('evidence-exchange',{hash:d.hash,...data});
    const before=await send({});
    before.value.stage='精读中';await send(before);
    assert.equal((await send({})).value.stage,'精读中');
    await assert.rejects(send(before),/变化/);
    f.library.trash(d.id);assert.equal((await send({})).absent,true);
    f.library.restore(d.id);assert.equal((await send({})).value.stage,'精读中');
    const p=await send({hash:'learning'});p.value.terms=[['example','示例']];
    await send({...p,hash:'learning'});
    assert.deepEqual((await send({hash:'learning'})).value.terms,p.value.terms);
  }finally{await f.close();}
});

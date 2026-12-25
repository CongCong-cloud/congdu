import {Library} from '../electron/library.mjs';
import {searchBatch} from '../electron/search-batch.mjs';
import {cacheKey} from '../electron/models.mjs';
import {initRevisions} from '../electron/revisions.mjs';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-fulltext-'));
const config={provider:'local',model:'demo',baseUrl:'http://127.0.0.1:18000',target:'简体中文'};
const ids=Array.from({length:300},(_,i)=>'paper'+i);
const bytes=()=>fs.statSync(path.join(root,'library.sqlite')).size;
let lib=await Library.open(root);
try{
  initRevisions(lib);
  lib.db.run('BEGIN');
  const add=lib.db.prepare("INSERT INTO blocks(id,doc_id,page,kind,text,bbox,position) VALUES(?,?,1,'text',?,'[0,0,1,0.1]',?)");
  for(const id of ids){
    lib.db.run("INSERT INTO documents(id,hash,title,filename,created) VALUES(?,?,?,?,?)",[id,id,id,id,'2026']);
    for(let i=0;i<60;i++)add.run([id+'-'+i,id,'Comparison of different reading conditions, sample '+id+' number '+i+' 记录'+(i===26&&id==='paper299'?' RareNeedle':'')+'.',i]);
  }
  add.free();lib.db.run('COMMIT');
  lib.cacheSet(cacheKey(config,'test'),ids[0],'示例');lib.flush();
  console.log({documents:ids.length,blocks:18000,bytes:bytes()});
  async function run(query,expected){
    const start=performance.now();
    let hits=0;
    for(let i=0;i<ids.length;i+=20){
      const batch=await searchBatch(lib,config,ids.slice(i,i+20),query);
      assert.equal(batch.errors,0);hits+=batch.hits.length;
    }
    assert.equal(hits,expected);
    console.log(JSON.stringify({query,hits,ms:Math.round(performance.now()-start)}));
  }
  await run('RareNeedle',1);
  await run('absent-text',0);
  await run('conditions',18000);
  lib.close();console.log({restart:true,bytes:bytes()});lib=await Library.open(root);
  initRevisions(lib);
  await run('RareNeedle',1);
  await run('never-matched',0);
}finally{lib.close();fs.rmSync(root,{recursive:true,force:true});}

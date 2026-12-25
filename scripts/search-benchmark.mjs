import {Library} from '../electron/library.mjs';
import {searchBatch} from '../electron/search-batch.mjs';
import {splitLongBlocks} from '../electron/reading-segments.mjs';
import {cacheKey} from '../electron/models.mjs';
import os from 'node:os';import fs from 'node:fs';import path from 'node:path';
const root=fs.mkdtempSync(path.join(os.tmpdir(),'desk-bench-')),db=await Library.open(root);
const config={provider:'local',model:'test',baseUrl:'http://127.0.0.1:18000',target:'简体中文'};
const ids=Array.from({length:300},(_,i)=>'doc'+i);
db.db.run('BEGIN');
const insert=db.db.prepare("INSERT INTO blocks(id,doc_id,page,kind,text,bbox,position) VALUES(?,?,1,'text',?,'[0,0,1,0.1]',?)");
for(const id of ids){
 db.db.run("INSERT INTO documents(id,hash,title,filename,created) VALUES(?,?,?,?,?)",[id,id,id,id,'2026']);
 for(let i=0;i<60;i++)insert.run([id+'-'+i,id,'An example paragraph for this document number '+id+' item '+i+(i===20?' knownresult':'')+'.',i]);
}
insert.free();db.db.run('COMMIT');
db.cacheSet(cacheKey(config,'example'),ids[0],'example');
async function run(next){
 const start=performance.now();let total=0,bytes=0;
 if(next){
 for(let i=0;i<ids.length;i+=20){
 const b=await searchBatch(db,config,ids.slice(i,i+20),'knownresult');
 if(b.errors)throw Error(b.errors);
 total+=b.hits.length;bytes+=Buffer.byteLength(JSON.stringify(b));
 }
 }else{
 for(const id of ids){
 const blocks=splitLongBlocks(db.blocks(id)),notes=db.notes(id),translations={};
 for(const b of splitLongBlocks(db.blocks(id))){const t=db.cacheGet(cacheKey(config,b.text));if(t)translations[b.id]=t}
 for(const b of blocks)if(b.text.toLowerCase().includes('knownresult'))total++;
 bytes+=Buffer.byteLength(JSON.stringify([blocks,notes,translations]));
 }
 }
 console.log(JSON.stringify({next,total,bytes,ms:Math.round(performance.now()-start)}));
}
for(const n of [false,true,true,false])await run(n);
db.close();fs.rmSync(root,{recursive:true,force:true});

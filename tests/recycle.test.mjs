import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';

test('recycle and restore keep PDF, note and translations after restart, purge requires a bin entry',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-bin-test-'));
  let lib=await Library.open(root);
  try{
    const input=path.join(root,'stable-input.pdf');
    fs.copyFileSync(new URL('../assets/reading-guide.pdf',import.meta.url),input);
    const d=lib.importFile(input);
    const file=lib.file(d.id);
    assert.throws(()=>lib.purge(d.id),/回收站/);
    lib.saveNote({doc_id:d.id,page:1,quote:'test',content:'保存记录',color:'yellow'});
    lib.cacheSet('sample',d.id,'示例译文');lib.trash(d.id);lib.close();lib=await Library.open(root);
    assert.equal(lib.list().length,0);assert.equal(lib.allNotes().length,0);
    assert.equal(lib.trashList()[0].id,d.id);
    lib.restore(d.id);assert.equal(lib.cacheGet('sample'),'示例译文');assert.equal(lib.allNotes()[0].content,'保存记录');
    assert.deepEqual(fs.readFileSync(file),fs.readFileSync(input));
    lib.trash(d.id);lib.purge(d.id);
    assert.equal(lib.trashList().length,0);assert.ok(!fs.existsSync(file));
  }finally{lib.close();fs.rmSync(root,{recursive:true,force:true});}
});
test('cache coalesces bursts and a close commits outstanding writes',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-cache-test-'));
  let lib=await Library.open(root);
  try{
    const doc=lib.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)));
    const flush=lib.flush.bind(lib);let writes=0;
    lib.flush=()=>{writes++;flush();};
    for(let i=0;i<50;i++)lib.cacheSet('sample-'+i,doc.id,'test'+i);
    assert.equal(writes,0);
    await new Promise(resolve=>setTimeout(resolve,500));assert.equal(writes,1);
    lib.cacheSet('last',doc.id,'closing');lib.close();lib=await Library.open(root);
    assert.equal(lib.cacheGet('last'),'closing');assert.equal(lib.cacheGet('sample-49'),'test49');
  }finally{lib.close();fs.rmSync(root,{recursive:true,force:true});}
});


test('drafts stay local across restart, survive move to bin and disappear on purge',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-draft-test-'));
  let lib=await Library.open(root);
  try{
    const doc=lib.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)));
    lib.db.run('INSERT INTO evidence_drafts VALUES(?,?,?)',[doc.id,'q0',JSON.stringify({checked:false})]);
    lib.trash(doc.id);lib.close();lib=await Library.open(root);
    lib.restore(doc.id);
    assert.equal(JSON.parse(lib.one('SELECT data FROM evidence_drafts').data).checked,false);
    lib.trash(doc.id);lib.purge(doc.id);
    assert.equal(lib.all('SELECT * FROM evidence_drafts').length,0);
  }finally{lib.close();fs.rmSync(root,{recursive:true,force:true});}
});

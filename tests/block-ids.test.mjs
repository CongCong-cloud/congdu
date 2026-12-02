import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {baseBlockId} from '../electron/block-ids.mjs';

test('derived reading-segment ids resolve to the stored block',()=>{
  assert.equal(baseBlockId('doc:3:12'),'doc:3:12');
  assert.equal(baseBlockId('doc:3:12~2'),'doc:3:12');
  assert.equal(baseBlockId('doc:3:12~17'),'doc:3:12');
  assert.equal(baseBlockId(''),'');
  assert.equal(baseBlockId(null),null);
  assert.equal(baseBlockId(undefined),undefined);
});

test('a note saved from a split paragraph anchors the original block',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-ids-'));
  const lib=await Library.open(path.join(root,'data'));
  try{
    const doc=lib.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)));
    lib.saveBlocks(doc.id,[{page:1,text:'A paragraph that will be split for reading.',kind:'text',bbox:[.1,.2,.6,.1]}],3);
    const block=lib.blocks(doc.id)[0];
    const note=lib.saveNote({doc_id:doc.id,page:1,block_id:`${block.id}~3`,quote:'split part',content:'记一笔',color:'yellow'});
    assert.equal(note.block_id,block.id,'派生 id 落库时还原成原块 id');
    assert.throws(()=>lib.saveNote({doc_id:doc.id,page:1,block_id:'missing-block~2',quote:'x',content:'y'}),/段落已变化/);
  }finally{
    try{fs.rmSync(root,{recursive:true,force:true});}catch{}
  }
});

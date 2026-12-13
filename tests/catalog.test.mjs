import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Library} from '../electron/library.mjs';
import {fillFirstPage,duplicateGroups,catalogText} from '../electron/library-index.mjs';
import {searchBatch} from '../electron/search-batch.mjs';
import {cacheKey} from '../electron/models.mjs';
import {missingTokens} from '../src/translation-check.mjs';

test('identifiers require unambiguous first-page labels and preserve existing fields',()=>{
  const text='Published online 8 July 2020. PMID: 12345678 (https://doi.org/10.1111/X(3)).';
  const blocks=[{page:1,text},{page:2,text:'doi:10.2222/test'}];
  assert.deepEqual(fillFirstPage({},blocks),{DOI:'10.1111/x(3)',date:'2020',PMID:'12345678'});
  assert.deepEqual(fillFirstPage({metadata:'{"DOI":"keep","date":"keep","PMID":"keep"}'},blocks),{});
  assert.deepEqual(fillFirstPage({},[{page:1,text:'DOI:10.1234/x doi:10.1234/y'}]),{});
  assert.deepEqual(fillFirstPage({},[{page:1,text:'References\n'+text}]),{});
});
test('identifier groups take precedence over normalized titles',()=>{
  const a={id:'1',title:'A sufficiently long title',metadata:'{"DOI":"https://doi.org/10.1234/X","creators":[{"lastName":"Wu"}]}'};
  const b={id:'2',title:'A sufficiently long title!',metadata:'{"doi":"10.1234/x"}'};
  assert.match(catalogText(a),/Wu/);
  assert.deepEqual(duplicateGroups([a,b]).map(g=>g.label),['DOI 10.1234/x']);
  assert.match(duplicateGroups([a,{...b,metadata:'{}'}])[0].label,/标题/);
});
test('review detects lost signs, percentages, references and repeated numbers',()=>{
  assert.deepEqual(missingTokens('−2.5% [3–5] 10 10','2.5% [3] 10'),['-2.5%','[3-5]','10']);
  assert.deepEqual(missingTokens('1,200 and 80 % [3, 5]','1200 与 80％ [3,5]'),[]);
});
test('legacy backfill and batched search include cached translation, exclude trash',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-catalog-'));
  const db=await Library.open(root);
  t.after(()=>{db.close();fs.rmSync(root,{recursive:true,force:true});});
  const {id}=db.importFile('assets/reading-guide.pdf');
  const text='Published 2020 DOI: 10.12345/abc';
  db.saveBlocks(id,[{page:1,text,kind:'text',bbox:[0,0,1,1]}],1);
  db.db.run("UPDATE documents SET metadata='{}'");
  assert.equal(db.enrichExisting().length,1);
  assert.equal(db.enrichExisting().length,0);
  const config={provider:'local',model:'test',baseUrl:'http://127.0.0.1:18000',target:'简体中文'};
  db.cacheSet(cacheKey(config,text),id,'命中的翻译');
  const result=await searchBatch(db,config,[id],'命中的');
  assert.equal(result.errors,0);
  assert.equal(result.hits[0][1],'译文');
  assert.equal((await searchBatch(db,config,[id],'10.12345')).hits.length,2);
  db.db.run('INSERT INTO recycle_bin VALUES(?,?)',[id,new Date().toISOString()]);
  assert.equal((await searchBatch(db,config,[id],'10.12345')).hits.length,0);
});

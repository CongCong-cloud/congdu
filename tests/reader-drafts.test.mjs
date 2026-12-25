import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {readerDrafts} from '../electron/reader-drafts.mjs';

function setup(t){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'reader-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const crypto={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from(s),decryptString:b=>b.toString()};
  return {dir,crypto,store:readerDrafts(dir,crypto,15)};
}
const draft=noteText=>({noteText,question:'why'});
test('coalesces edits, reads pending changes, restores each document independently',async t=>{
  const {dir,crypto,store}=setup(t);
  const a=store.put('a',draft('one')),b=store.put('a',draft('two'));
  assert.equal(a,b);
  assert.deepEqual(store.read('a'),draft('two'));
  await Promise.all([a,b,store.put('b',draft('other'))]);
  const next=readerDrafts(dir,crypto);
  assert.deepEqual(next.read('a'),draft('two'));
  assert.deepEqual(next.read('b'),draft('other'));
});
test('clearing cancels pending write and quit flushes without waiting',async t=>{
  const {dir,crypto,store}=setup(t);
  const prior=store.put('a',draft('temp'));
  await store.put('a',null);await prior;
  const next=store.put('b',draft('done'));store.flushAll();await next;
  const restored=readerDrafts(dir,crypto);
  assert.equal(restored.read('a'),null);assert.deepEqual(restored.read('b'),draft('done'));
});
test('encryption failure preserves the last saved draft and refuses invalid payloads',async t=>{
  const {crypto,store}=setup(t);
  await store.put('a',draft('old'));crypto.isEncryptionAvailable=()=>false;
  await assert.rejects(store.put('a',draft('new')),/加密/);
  assert.deepEqual(store.read('a'),draft('old'));
  assert.throws(()=>store.put('a',draft('中'.repeat(400000))),/1 MB/);
  assert.throws(()=>store.put('',{}),/编号/);
});

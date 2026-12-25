import test from 'node:test';
import assert from 'node:assert/strict';
import {prioritize,orderColumns,batchItems,isEquation} from '../src/reader-helpers.mjs';

test('manual column order keeps wide separators and leaves source untouched',()=>{
  const left=(id,y)=>({id,bbox:[.05,y,.35,.05]});
  const right=(id,y)=>({id,bbox:[.55,y,.33,.05]});
  const rows=[right('b',.12),left('a',.14),left('a2',.21),{id:'table',bbox:[.1,.3,.8,.12]},right('d',.43),left('c',.5)];
  assert.deepEqual(orderColumns(rows,.5).map(b=>b.id),['a','a2','b','table','c','d']);
  assert.equal(rows[0].id,'b');
  assert.equal(orderColumns(rows,undefined),rows);
});
test('batch respects page ranges, prior edits, empty captions and ignored text',()=>{
  const rows=['text','figure','table','byline','table','figure'].map((kind,i)=>({kind,id:i,page:i===5?3:2,text:'An example',caption:i===4?'':'Example caption'}));
  const plan={from:2,to:2,captions:true};
  assert.deepEqual(batchItems(rows,plan,{1:'修订'}).map(b=>b.id),[2]);
  assert.deepEqual(batchItems(rows,{...plan,captions:false},{}).map(b=>b.id),[0,1,2]);
});
test('formula cue recognizes operators but ignores a plain sample size',()=>{
  assert.ok(isEquation('E = mc²'));
  assert.ok(isEquation('∑ x'));
  assert.ok(!isEquation('Sample size n = 52'));
});
test('visible blocks first, stable remaining page order and no duplicate submissions',()=>{
  const queue=[1,2,3,4,5].map(page=>({id:String(page),page}));
  const sorted=prioritize(queue,3,new Set(['4']));
  assert.deepEqual(sorted.map(b=>b.page),[4,3,5,1,2]);
  assert.deepEqual(queue.map(b=>b.page),[1,2,3,4,5]);
});

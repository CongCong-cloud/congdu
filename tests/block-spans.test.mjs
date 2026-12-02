import {test} from 'node:test';
import assert from 'node:assert/strict';
import {baseBlockId,spansForBlock} from '../src/block-spans.mjs';

test('derived reading-segment ids resolve to their base block',()=>{
  assert.equal(baseBlockId('doc:3:56~2'),'doc:3:56');
  assert.equal(baseBlockId('doc:3:56~12'),'doc:3:56');
  assert.equal(baseBlockId('doc:3:56'),'doc:3:56');
  assert.equal(baseBlockId(''),'');
});

test('spans saved on the base block are found from any split segment',()=>{
  const spans={'doc:3:56':[{type:'manual',quote:'碰撞能量（CID）为 35%。',color:'#ffe58a',target:'translation'}]};
  assert.deepEqual(spansForBlock(spans,'doc:3:56~2'),spans['doc:3:56'],'片段 2 能拿到原块的高亮');
  assert.deepEqual(spansForBlock(spans,'doc:3:56'),spans['doc:3:56']);
  assert.equal(spansForBlock(spans,'doc:9:1~1'),undefined,'无关段落不会串色');
});

test('a segment with its own spans prefers them over the base block',()=>{
  const spans={'doc:1:1':[{type:'manual',quote:'base',color:'#ffe58a'}],'doc:1:1~1':[{type:'manual',quote:'part',color:'#b7eccb'}]};
  assert.equal(spansForBlock(spans,'doc:1:1~1')[0].quote,'part');
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {pairedCuts,cuts} from '../src/sentence-cuts.mjs';
test('sentence boundaries preserve decimals, academic abbreviations, spaces and UTF-16 offsets',()=>{
  const source='See Fig. 2 for 3.5 units. Next example. ',target='见图二。下一个例子。';
  const pair=pairedCuts(source,target);
  assert.deepEqual(pair.source,[source.indexOf('Next'),source.length]);
  assert.deepEqual(pair.translation,[4,target.length]);
  assert.deepEqual(cuts('A 🐋. Next.'),[6,11]);
  assert.equal(pairedCuts(source,'合并为一句。'),null);
});

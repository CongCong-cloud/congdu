import {test} from 'node:test';
import assert from 'node:assert/strict';
import {composeHighlightRanges} from '../src/highlight-ranges.mjs';
import {textFingerprint} from '../electron/highlight-anchors.mjs';

test('manual marks remain visible when automatic highlighting is off',()=>{
  const text='Research methods and reliable conclusions.';
  const spans=[{type:'method',quote:'Research methods'},{type:'manual',quote:'reliable conclusions',color:'#b7eccb'}];
  const off=composeHighlightRanges(text,spans,{showAutomatic:false});assert.equal(off.length,1);assert.equal(off[0].type,'manual');assert.equal(text.slice(off[0].start,off[0].end),'reliable conclusions');
  assert.equal(composeHighlightRanges(text,spans).length,2);
});

test('new manual colour wins only inside the overlap, preserving both old tails and automatic marks outside it',()=>{
  const text='abcdefghijklmnop';
  const ranges=composeHighlightRanges(text,[{type:'objective',quote:text},{type:'manual',quote:'abcdefghij',color:'yellow'},{type:'manual',quote:'efg',color:'green'}]);
  assert.deepEqual(ranges.map(r=>[text.slice(r.start,r.end),r.type,r.color]),[['abcd','manual','yellow'],['efg','manual','green'],['hij','manual','yellow'],['klmnop','objective',undefined]]);
});

test('exact offsets distinguish repeated phrases and restrict the highlight to its saved reading fragment',()=>{
  const text='重复短句，重复短句。',start=5;
  const span={type:'manual',quote:'重复短句',anchor:{renderId:'block~2',start,end:9,textHash:textFingerprint(text)}};
  assert.deepEqual(composeHighlightRanges(text,[span],{renderId:'block~2'}).map(r=>[r.start,r.end]),[[5,9]]);
  assert.deepEqual(composeHighlightRanges(text,[span],{renderId:'block~3'}),[]);
  assert.deepEqual(composeHighlightRanges('这段译文已经变化',[span],{renderId:'block~2'}),[]);
});

test('old cross-fragment annotations restore verified overlaps without a whole-paragraph guess',()=>{
  const quote='The selected first part ends here and the second part starts now.';
  const first='Unselected introduction. The selected first part ends here';
  const second='and the second part starts now. Unselected ending.';
  assert.equal(composeHighlightRanges(first,[{type:'manual',quote}])[0].start,25);
  const range=composeHighlightRanges(second,[{type:'manual',quote}])[0];assert.equal(second.slice(range.start,range.end),'and the second part starts now.');
  assert.deepEqual(composeHighlightRanges('Similar but unrelated words.',[{type:'manual',quote}]),[]);
});

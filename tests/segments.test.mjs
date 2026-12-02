import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitText,splitLongBlocks} from '../src/segments.mjs';

const sentence = (n) => `This is sentence number ${n} with a few words to give it some length.`;

test('short text is left untouched',()=>{
  assert.deepEqual(splitText('A short paragraph.'),['A short paragraph.']);
  assert.deepEqual(splitText(''),['']);
});

test('long text is cut on sentence boundaries without exceeding the cap',()=>{
  const text=Array.from({length:24},(_,i)=>sentence(i+1)).join(' ');
  const parts=splitText(text,{max:400});
  assert.ok(parts.length>1,'long text must be split');
  for(const part of parts){
    assert.ok(part.length<=400,`part over the cap: ${part.length}`);
    assert.match(part,/\.$/,'每个分段都以句号结束，不会从句子中间切断');
  }
  assert.equal(parts.join(' '),text,'分段拼回去必须与原文一致');
});

test('long text with no detectable sentence boundary is cut on spaces',()=>{
  const text='word '.repeat(200).trim();
  const parts=splitText(text,{max:300});
  assert.ok(parts.length>1);
  for(const part of parts) assert.ok(part.length<=300,`hard-split part too long: ${part.length}`);
  assert.equal(parts.join(' '),text);
});

test('a tiny tail is merged back into the previous part',()=>{
  const text=`${sentence(1)} ${sentence(2)} Short tail.`;
  const parts=splitText(text,{max:190});
  assert.ok(parts.length>=1);
  assert.ok(parts[parts.length-1].length>40,'末段不会被拆成一个孤立的短碎片');
  assert.equal(parts.join(' '),text);
});

test('splitLongBlocks keeps ids stable and leaves figures and furniture alone',()=>{
  const long=Array.from({length:30},(_,i)=>sentence(i+1)).join(' ');
  const blocks=[
    {id:'a',kind:'title',page:1,text:'A title'},
    {id:'b',kind:'text',page:1,text:long},
    {id:'c',kind:'figure',page:1,text:'fig.png'},
    {id:'d',kind:'text',page:2,text:'Short paragraph.'},
    {id:'e',kind:'text',page:2,text:long,repeat:true},
  ];
  const out=splitLongBlocks(blocks,{max:400});
  const parts=out.filter(b=>b.id==='b'||b.id.startsWith('b~'));
  assert.ok(parts.length>1,'the long paragraph is split');
  assert.equal(parts[0].id,'b','the first part keeps the original id so notes still anchor');
  assert.deepEqual(parts.slice(1).map(b=>b.id),parts.slice(1).map((_,i)=>`b~${i+2}`));
  assert.equal(out.find(b=>b.id==='c').text,'fig.png','figures are untouched');
  assert.equal(out.find(b=>b.id==='e').text,long,'page furniture is untouched');
  assert.equal(out.filter(b=>b.page===1&&b.kind==='text').length,parts.length,'only the long block expands');
});

test('splitting does not change the article text',()=>{
  const long=Array.from({length:40},(_,i)=>sentence(i+1)).join(' ');
  const out=splitLongBlocks([{id:'x',kind:'text',page:1,text:long}],{max:500});
  assert.equal(out.map(b=>b.text).join(' '),long);
});

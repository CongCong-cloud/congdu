import {test} from 'node:test';
import assert from 'node:assert/strict';
import {splitText,splitLongBlocks,mapReadingRange} from '../electron/reading-segments.mjs';

const sentence=(index)=>`Paragraph ${index} reports a measurable effect with an independent control condition, and the replication numbers stay consistent across cohorts.`;
const longText=(count)=>Array.from({length:count},(_,i)=>sentence(i)).join(' ');

test('long paragraphs split into balanced parts instead of 900 + remainder',()=>{
  const text=longText(12);
  const parts=splitText(text,{max:900});
  assert.ok(parts.length>=2,`拆成多段（${parts.length}）`);
  const lengths=parts.map(part=>part.length);
  const mean=text.length/parts.length;
  for(const length of lengths)assert.ok(length<=900*1.15,`每段不超过上限的 1.15 倍（${length}）`);
  for(const length of lengths)assert.ok(length>=Math.min(160,mean*0.45),`没有过短的碎段（${length} vs 均值 ${Math.round(mean)}）`);
  const spread=Math.max(...lengths)-Math.min(...lengths);
  assert.ok(spread<=Math.max(200,mean*0.6),`各段长度接近（极差 ${spread}，均值 ${Math.round(mean)}）`);
});

test('balanced splitting keeps sentences intact',()=>{
  const text=longText(8);
  const parts=splitText(text,{max:600});
  for(const part of parts)assert.match(part.trim(),/[.。!！?？]$/u,'每段都以句末标点结束');
});

test('a paragraph just above the limit still yields two readable parts',()=>{
  const text=longText(3);
  const parts=splitText(text,{max:Math.floor(text.length*0.6)});
  assert.equal(parts.length,2);
  assert.ok(parts[0].length>0&&parts[1].length>0);
});

test('splitLongBlocks keeps ids stable and the first part on the original id',()=>{
  const blocks=[{id:'doc:1:1',page:1,kind:'text',text:longText(10)},{id:'doc:1:2',page:1,kind:'text',text:'short'}];
  const out=splitLongBlocks(blocks,{max:300});
  assert.equal(out[0].id,'doc:1:1');
  assert.ok(out.length>2);
  assert.ok(out.slice(1,-1).every(block=>/^doc:1:1~\d+$/.test(block.id)));
  assert.equal(out.at(-1).id,'doc:1:2');
});

test('reading and translation keep a sentence intact over a verified left-to-right column jump',()=>{
  const blocks=[
    {id:'left',page:2,kind:'text',bbox:[.086,.090,.398,.483],text:longText(12)+' A document says the items belong to the'},
    {id:'header',page:2,kind:'text',repeat:true,bbox:[.84,.04,.07,.01],text:'JOURNAL'},
    {id:'right',page:2,kind:'text',bbox:[.517,.090,.398,.164],text:'illustrated group (Fig. 2) on the right. The next sentence remains in this column.'}
  ];
  const parts=splitLongBlocks(blocks);
  assert.ok(parts.some(b=>b.text.includes('items belong to the illustrated group (Fig. 2) on the right.')));
  assert.equal(parts.find(b=>b.id==='right').text,'The next sentence remains in this column.');
  assert.equal(parts.filter(b=>b.text.includes('illustrated group')).length,1);
  assert.ok(blocks[0].text.endsWith('belong to the'),'the PDF source block is unchanged');
});

test('a sentence ending or a figure prevents joining the two columns',()=>{
  const left={id:'left',page:2,kind:'text',bbox:[.09,.09,.38,.48],text:'A complete sentence.'};
  const right={id:'right',page:2,kind:'text',bbox:[.52,.09,.38,.16],text:'lowercase heading in the other column.'};
  assert.deepEqual(splitLongBlocks([left,right]),[left,right]);
  const fragment={...left,text:'An unfinished sentence about the'};
  const figure={id:'figure',page:2,kind:'figure',bbox:[.05,.5,.9,.2],text:'figure.png'};
  assert.deepEqual(splitLongBlocks([fragment,figure,right]),[fragment,figure,right]);
});

test('cross-page continuation and split ranges round-trip to the original blocks',()=>{
  const blocks=[
    {id:'first',page:1,kind:'text',bbox:[.1,.59,.8,.3],text:longText(8)+' The result contains'},
    {id:'second',page:2,kind:'text',bbox:[.1,.1,.8,.2],text:'  repeated text in the next page.  The result contains repeated text again.'}
  ];
  const parts=splitLongBlocks(blocks,{max:300});
  const joined=parts.find(block=>block.text.includes('repeated text in the next page'));
  assert.ok(joined);
  const start=joined.text.indexOf('contains repeated');
  const end=start+'contains repeated'.length;
  assert.deepEqual(mapReadingRange(joined,start,end).map(range=>[range.page,range.blockId,range.offset]),[
    [1,'first',blocks[0].text.lastIndexOf('contains')],[2,'second',2]
  ]);
  for(const part of parts){
    if(!part.sourceRanges)continue;
    for(const range of part.sourceRanges){
      const raw=blocks.find(block=>block.id===range.blockId).text;
      assert.equal(part.text.slice(range.start,range.end),raw.slice(range.offset,range.offset+range.end-range.start));
    }
  }
});

test('a leading full-width figure can interrupt a cross-page sentence without consuming the figure',()=>{
  const before={id:'before',page:1,kind:'text',bbox:[.5,.72,.4,.19],text:'The result depends on the'};
  const figure={id:'figure',page:2,kind:'figure',bbox:[.08,.05,.83,.30],text:'figure.png',caption:'Figure 1.'};
  const after={id:'after',page:2,kind:'text',bbox:[.08,.44,.42,.18],text:'next measurement. A new sentence starts here.'};
  const [joined,kept,rest]=splitLongBlocks([before,figure,after]);
  assert.equal(joined.text,'The result depends on the next measurement.');
  assert.deepEqual(kept,figure);
  assert.equal(rest.text,'A new sentence starts here.');
  assert.deepEqual(mapReadingRange(joined,0,joined.text.length).map(r=>[r.blockId,r.page]),[['before',1],['after',2]]);
  for(const blocks of [
    [{...before,text:before.text+'.'},figure,after],
    [before,{...figure,bbox:[.08,.05,.35,.3]},after],
    [before,figure,{id:'heading',page:2,kind:'heading',text:'New section'},after],
    [before,figure,{...after,bbox:[.08,.63,.42,.18]}]
  ])assert.deepEqual(splitLongBlocks(blocks),blocks);
});

test('cross-page stitching respects list markers, headings, indentation and font changes',()=>{
  const left={id:'left',page:1,kind:'text',fontSize:10,bbox:[.08,.76,.75,.13],text:'The measurement depends on the'};
  const right={id:'right',page:2,kind:'text',fontSize:10,bbox:[.08,.11,.75,.16],text:'reference signal. The rest follows.'};
  assert.equal(splitLongBlocks([left,right])[0].text,'The measurement depends on the reference signal.');
  for(const boundary of [
    {...right,text:'a) first reading. b) second reading.'},
    {...right,text:'results and discussion: independent findings.'},
    {...right,firstIndent:1.05},
    {...right,fontSize:15}
  ])assert.deepEqual(splitLongBlocks([left,boundary]),[left,boundary]);
  const early={...left,bbox:[.08,.44,.75,.16]};
  assert.deepEqual(splitLongBlocks([early,right]),[early,right]);
});

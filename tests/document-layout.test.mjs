import {test} from 'node:test';
import assert from 'node:assert/strict';
import {classifyDocumentPages} from '../electron/document-layout.mjs';
import {cleanBlocks} from '../electron/text-clean.mjs';
import {splitLongBlocks,splitText} from '../electron/reading-segments.mjs';

const run=(str,x,y,width=90,size=10,angle=0)=>({str,width,height:size,transform:[size,angle,0,size,x,800-y]});

test('detects split running heads, angled repeated marks and publisher notices before reflow',()=>{
  const page=number=>({page:number,width:600,height:800,items:[
    run('Journal of',48,34,46),run('Imaging',98,34,35),run(String(100+number),540,776,15),
    run('Sample publisher stamp',120,340,240,28,17),
    run('Results',50,63,40),run('Identical body content is retained.',50,200,220),
    run('Figure 1. A caption near the top.',48,53,185),
    run('Downloaded from the publisher website',35,750,200),
    run('2',300,735,4,6),
    run('© The Authors 2024',45,765,170),run('Funding disclosure.',48,720,140)
  ]});
  const result=classifyDocumentPages([page(1),page(2)]);
  for(const p of result)assert.deepEqual(p.items.map(i=>i.str),[
    'Results','Identical body content is retained.','Figure 1. A caption near the top.','2','Funding disclosure.'
  ]);
});

test('document-layout cleanup does not classify repeated body text as furniture',()=>{
  const blocks=[1,2,3].map(page=>({page,kind:'text',text:'Repeated prose.',bbox:[.12,.3,.5,.02]}));
  assert.equal(cleanBlocks(blocks,{documentLayout:true}).filter(b=>!b.repeat).length,3);
});

test('only the continuing sentence moves across a page, and abbreviations do not force a break',()=>{
  const blocks=[
    {id:'before',page:2,kind:'text',text:'Completed sentence. See the illustration in',bbox:[.12,.70,.65,.18]},
    {id:'after',page:3,kind:'text',text:'the report (Fig. 2). Then read the discussion.',bbox:[.12,.10,.65,.25]}
  ];
  const output=splitLongBlocks(cleanBlocks(blocks,{documentLayout:true}));
  assert.deepEqual(output.map(b=>[b.id,b.page,b.text]),[
    ['before',2,'Completed sentence. See the illustration in the report (Fig. 2).'],
    ['after',3,'Then read the discussion.']
  ]);
  const long='A sentence '+('continues with more context '.repeat(44))+'until its end.';
  assert.deepEqual(splitText(long,{max:300}),[long]);
});

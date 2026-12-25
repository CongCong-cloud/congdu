import {test} from 'node:test';
import assert from 'node:assert/strict';
import {stripWatermarks,markRepeated,markFurniture,isPageFurniture,mergeContinuations,cleanBlocks} from '../electron/text-clean.mjs';

test('publisher stamps are removed from the start of a heading',()=>{
  assert.equal(stripWatermarks('HHS Public Access Author manuscript'),'HHS Public Access'.slice(0,0)||'');
  assert.equal(stripWatermarks('HHS Public Access'),'');
});

test('the PMC footer sentence is removed but the journal prefix stays',()=>{
  assert.equal(stripWatermarks('Cell Rep. Author manuscript; available in PMC 2022 February 22.'),'Cell Rep.');
  assert.equal(stripWatermarks('Author manuscript; available in PMC 2022 February 22.'),'');
});

test('a stamp glued onto body text is removed together with its page number',()=>{
  assert.equal(stripWatermarks('Author Manuscript2Wadsworth Center, New York State Department of Health'),'Wadsworth Center, New York State Department of Health');
  assert.equal(stripWatermarks('Author Manuscriptand reveal a coherent localization pattern'),'and reveal a coherent localization pattern');
  assert.equal(stripWatermarks(' AUTHOR   MANUSCRIPT  and more'),'and more');
});

test('ordinary text is left untouched',()=>{
  const text='Bacteria sense virus-induced genome degradation via methylated mononucleotides.';
  assert.equal(stripWatermarks(text),text);
  assert.equal(stripWatermarks(''),'');
  assert.equal(stripWatermarks(undefined),'');
});

test('markRepeated flags short blocks that repeat on three or more pages',()=>{
  const blocks=[
    {id:'a',page:1,kind:'text',text:'RESEARCH ARTICLES'},
    {id:'b',page:2,kind:'text',text:'Research  articles '},
    {id:'c',page:3,kind:'text',text:'RESEARCH ARTICLES'},
    {id:'d',page:1,kind:'text',text:'Only on one page'},
    {id:'e',page:1,kind:'text',text:'Twice only'},
    {id:'f',page:2,kind:'text',text:'Twice only'},
  ];
  const marked=markRepeated(blocks);
  assert.equal(marked.filter(b=>b.repeat).length,3);
  assert.ok(marked[0].repeat&&marked[1].repeat&&marked[2].repeat);
  assert.equal(marked[3].repeat,undefined);
  assert.equal(marked[4].repeat,undefined,'two pages is not a running head');
  assert.equal(blocks[0].repeat,undefined,'input must not be mutated');
});

test('page numbers and bullets are furniture even when they never repeat',()=>{
  for(const text of ['Page 12','page 7','P. 3','第 12 页','12','■','·','—'])
    assert.equal(isPageFurniture({page:1,kind:'text',text}),true,text);
  for(const text of ['Page numbers are unreliable in this table','12 participants were excluded','Figure 1 shows the result'])
    assert.equal(isPageFurniture({page:1,kind:'text',text}),false,text);
});

test('short text in the top or bottom margin is furniture, body text is not',()=>{
  assert.equal(isPageFurniture({page:2,kind:'text',text:'Zhu et al.',bbox:[0.1,0.05,0.1,0.01]}),true);
  assert.equal(isPageFurniture({page:2,kind:'text',text:'Downloaded from example.org',bbox:[0.1,0.94,0.4,0.01]}),true);
  assert.equal(isPageFurniture({page:2,kind:'text',text:'Body paragraph',bbox:[0.1,0.5,0.4,0.02]}),false);
  assert.equal(isPageFurniture({page:2,kind:'text',text:'Small header line',bbox:[0.1,0.06,0.3,0.010]}),true,'small type in the margin');
  assert.equal(isPageFurniture({page:2,kind:'heading',text:'Evaluate methods and limitations',bbox:[0.1,0.06,0.6,0.027]}),false,'a real section heading keeps its place');
  assert.equal(isPageFurniture({page:1,kind:'title',text:'A real title',bbox:[0.1,0.03,0.6,0.04]}),false,'the document title is kept');
  assert.equal(isPageFurniture({page:2,kind:'text',text:'x'.repeat(200),bbox:[0.1,0.02,0.6,0.02]}),false,'long margin text is kept');
});

test('markRepeated ignores long paragraphs and figures',()=>{
  const long='x'.repeat(130);
  const blocks=[
    {id:'a',page:1,kind:'text',text:long},
    {id:'b',page:2,kind:'text',text:long},
    {id:'c',page:3,kind:'text',text:long},
    {id:'d',page:1,kind:'figure',text:'Author Manuscript'},
    {id:'e',page:2,kind:'figure',text:'Author Manuscript'},
    {id:'f',page:3,kind:'figure',text:'Author Manuscript'},
  ];
  const marked=markRepeated(blocks);
  assert.ok(marked.every(b=>!b.repeat));
});

test('cleanBlocks strips stamps, drops stamp-only blocks and flags page furniture',()=>{
  const blocks=[
    {id:'1',page:1,kind:'title',text:'HHS Public Access Author manuscript'},
    {id:'2',page:1,kind:'text',text:'Author Manuscript2Wadsworth Center'},
    {id:'3',page:1,kind:'text',text:'Real body paragraph about localization.'},
    {id:'4',page:2,kind:'text',text:'Real body paragraph about localization.'},
    {id:'5',page:3,kind:'text',text:'Real body paragraph about localization.'},
    {id:'6',page:2,kind:'figure',text:'fig-1.png',caption:'Author Manuscript Figure 1'},
  ];
  const cleaned=cleanBlocks(blocks);
  assert.deepEqual(cleaned.map(b=>b.id),['2','3','4','6','5'],'the stamp-only title block is dropped and blocks follow page order');
  assert.equal(cleaned[0].text,'Wadsworth Center');
  assert.equal(cleaned[1].repeat,true,'a paragraph repeated on three pages is page furniture');
  assert.equal(cleaned.find(b=>b.id==='6').caption,'Figure 1','figure captions are cleaned, figure blocks kept');
});

test('cleanBlocks tolerates junk input',()=>{
  assert.deepEqual(cleanBlocks(null),[]);
  assert.deepEqual(cleanBlocks([]),[]);
  assert.deepEqual(cleanBlocks([null,{id:'x',page:1,kind:'text',text:'ok'}]).map(b=>b.id),['x']);
});

test('sentences split across blocks are merged back together',()=>{
  const blocks=[
    {id:'a',page:1,kind:'text',text:'the network of over 700 conserved mycobacterial proteins',bbox:[0.1,0.30,0.6,0.02]},
    {id:'b',page:1,kind:'text',text:'and reveal a coherent localization pattern',bbox:[0.1,0.325,0.6,0.02]},
    {id:'c',page:1,kind:'text',text:'for many proteins of known function.',bbox:[0.1,0.35,0.6,0.02]},
  ];
  const merged=mergeContinuations(blocks);
  assert.equal(merged.length,1);
  assert.equal(merged[0].text,'the network of over 700 conserved mycobacterial proteins and reveal a coherent localization pattern for many proteins of known function.');
  assert.equal(merged[0].id,'a','the first block keeps the id notes are anchored to');
  assert.equal(merged[0].merged,2);
  assert.equal(blocks.length,3,'input is not mutated');
});

test('mergeContinuations leaves finished sentences, new paragraphs and figures alone',()=>{
  const blocks=[
    {id:'a',page:1,kind:'text',text:'The result was significant.',bbox:[0.1,0.3,0.6,0.02]},
    {id:'b',page:1,kind:'text',text:'Another paragraph starts here',bbox:[0.1,0.33,0.6,0.02]},
    {id:'c',page:2,kind:'figure',text:'fig.png',bbox:[0.1,0.1,0.6,0.2]},
    {id:'d',page:2,kind:'text',text:'and text after a figure',bbox:[0.1,0.35,0.6,0.02]},
    {id:'e',page:3,kind:'text',text:'Starts a new sentence on page three',bbox:[0.1,0.05,0.6,0.02]},
  ];
  assert.equal(mergeContinuations(blocks).length,5,'nothing may be merged here');
});

test('a sentence continued on the next page is joined across the page break',()=>{
  const blocks=[
    {id:'a',page:3,kind:'text',text:'The pipeline compiles the',bbox:[0.1,0.88,0.6,0.02]},
    {id:'n',page:3,kind:'text',text:'Cell Rep.',bbox:[0.28,0.94,0.35,0.01]},
    {id:'z',page:4,kind:'text',text:'Zhu et al.',bbox:[0.13,0.046,0.05,0.01]},
    {id:'b',page:4,kind:'text',text:'single-cell profiles rendered by MOMIA and compared',bbox:[0.1,0.08,0.6,0.02]},
    {id:'c',page:4,kind:'text',text:'with the microscopy data.',bbox:[0.1,0.105,0.6,0.02]},
  ];
  const marked=blocks.map(b=>/Cell Rep\.|Zhu et al\./.test(b.text)?{...b,repeat:true}:b);
  const merged=mergeContinuations(marked);
  const kept=merged.filter(b=>!b.repeat);
  assert.equal(kept.length,1,'the furniture between the two halves must not stop the join');
  assert.equal(kept[0].text,'The pipeline compiles the single-cell profiles rendered by MOMIA and compared with the microscopy data.');
  assert.equal(kept[0].page,4,'the joined paragraph lives on the page where it continues');
  assert.equal(merged.filter(b=>b.repeat).length,2,'page furniture is still available for PDF selection');
});

test('mergeContinuations respects large gaps and indentation (column jumps)',()=>{
  const blocks=[
    {id:'a',page:1,kind:'text',text:'left column ends without a period',bbox:[0.05,0.8,0.4,0.02]},
    {id:'b',page:1,kind:'text',text:'right column starts a new sentence here',bbox:[0.52,0.1,0.4,0.02]},
  ];
  assert.equal(mergeContinuations(blocks).length,2);
});

test('cleanBlocks never merges a page number into the paragraph below it',()=>{
  const blocks=[
    {id:'n',page:3,kind:'text',text:'Page 3',bbox:[0.8,0.045,0.05,0.01]},
    {id:'t',page:3,kind:'text',text:'single-cell profiles rendered by MOMIA show the same pattern across all cells',bbox:[0.1,0.07,0.6,0.02]},
  ];
  const cleaned=cleanBlocks(blocks);
  assert.deepEqual(cleaned.map(b=>b.id),['n','t'],'furniture stays in the data so PDF selection still works');
  assert.equal(cleaned[0].repeat,true,'the page number is flagged');
  assert.equal(cleaned[1].text,'single-cell profiles rendered by MOMIA show the same pattern across all cells','the paragraph below is untouched');
  assert.equal(cleaned[1].repeat,undefined);
});

test('explicit publication notes preserve label punctuation and do not join body paragraphs',()=>{
 const rows=[{id:'body',page:1,kind:'text',text:'Main paragraph',bbox:[.3,.5,.6,.1]},{id:'note',page:1,kind:'publication-note',text:'Edited by:',bbox:[.08,.46,.2,.02]},{id:'author',page:1,kind:'publication-note',text:'Example Author,',bbox:[.08,.49,.2,.02]}];
 const result=cleanBlocks(rows,{documentLayout:true});assert.deepEqual(result.map(b=>[b.kind,b.text]),rows.map(b=>[b.kind,b.text]));
});

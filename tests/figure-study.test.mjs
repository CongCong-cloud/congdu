import {test} from 'node:test';
import assert from 'node:assert/strict';
import {figureInventory,figureStudyLinks,figureMentions,cachedFigureCaption,isFigureLegend} from '../src/figure-study.mjs';
const asset=(id,caption='',bbox=[.1,.2,.4,.2],page=2,kind='figure')=>({id,kind,caption,bbox,page});
const text=(id,content,bbox=[.1,.415,.4,.03],page=2)=>({id,kind:'text',text:content,bbox,page});
test('explicit adjacent same-page piped legend attached without mutating raw blocks',()=>{
 const b=asset('f'),c=text('c','FIGURE 2 | Real caption');const items=figureInventory([b,c]);
 assert.equal(items[0].caption,c.text);assert.equal(items[0].captionId,'c');assert.equal(items[0].captionAssociation,'geometry');assert.equal(b.caption,'');
});
test('caption association rejects different column, page, large gap and ordinary prose',()=>{
 for(const c of [text('c','FIGURE 2 | Caption',[.56,.415,.4,.03]),text('c','FIGURE 2 | Caption',undefined,3),text('c','FIGURE 2 | Caption',[.1,.65,.4,.03]),text('c','Figure 2 shows a result')]){
  assert.equal(figureInventory([asset('f'),c])[0].caption,'');
 }
});
test('geometry association must be unique both ways; native caption is preserved',()=>{
 const c=text('c','FIGURE 2 | Caption');
 assert.deepEqual(figureInventory([asset('f'),asset('g'),c]).map(b=>b.caption),['','']);
 assert.equal(figureInventory([asset('f'),c,text('other','FIGURE 3 | Caption')])[0].caption,'');
 assert.equal(figureInventory([asset('f','Fig. 1 Existing'),c])[0].caption,'Fig. 1 Existing');
});
const I=[asset('1','Fig. 1'),asset('2','Fig. 2'),asset('3','FIGURE 3 | Caption'),asset('s1','Supplementary Figure 1 | caption'),asset('table','Table 1',undefined,2,'table')];
const results=t=>figureStudyLinks(I,t).map(r=>[r.key,r.ids,r.status]);
test('same-number main, supplementary, and table independently indexed',()=>{
 assert.deepEqual(results('Fig. 1 and Supplementary Figure 1 and Table 1'),[['figure:1',['1'],'exact'],['figure:S1',['s1'],'exact'],['table:1',['table'],'exact']]);
});
test('panel and plural/range links preserve candidate identity',()=>{
 assert.deepEqual(results('Fig. 2A–C, Fig. 2B and Figures 1–3'),[['figure:2',['2'],'exact'],['figure:1',['1'],'exact'],['figure:3',['3'],'exact']]);
 assert.deepEqual(results('Figures 1 and 3').map(r=>r[0]),['figure:1','figure:3']);
});
test('missing supplementary never resolves to main; duplicate titles surface all exact candidates',()=>{
 assert.deepEqual(results('Supplementary Figure 2'),[['figure:S2',[],'missing']]);
 assert.deepEqual(results('Suppl. Fig. 2、补充图 1、附表 3'),[['figure:S2',[],'missing'],['figure:S1',['s1'],'exact'],['table:S3',[],'missing']]);
 const ambiguous=figureStudyLinks([...I,asset('2b','Figure 2')],'Fig. 2')[0];
 assert.equal(ambiguous.status,'ambiguous');assert.deepEqual(ambiguous.ids,['2','2b']);
});
test('guard ordinary suffixes and numerals after singular references',()=>{
 assert.deepEqual(results('stringFig 1; Fig. 2abc; Figure 1, 37 mg'),[['figure:1',['1'],'exact']]);
});
test('reverse links exclude the legend itself, non-body and ambiguous references',()=>{
 const b=asset('f'),c=text('c','FIGURE 2 | Caption'),p=text('p','See Figures 2 and 3.');
 assert.deepEqual(figureMentions([b,c,p,{...p,id:'n',kind:'publication-note'}],figureInventory([b,c,p]),'f').map(x=>x.id),['p']);
});


test('split caption cache only joins complete exact source ranges, excluding caption fragments from reverse mentions',()=>{
 const item={...asset('f','FIGURE 2 | Alpha Beta'),captionId:'c'};
 const a={id:'c',kind:'text',text:'FIGURE 2 | Alpha',sourceRanges:[{blockId:'c',offset:0,start:0,end:16}]};
 const b={id:'c~2',kind:'text',text:'Beta',sourceRanges:[{blockId:'c',offset:17,start:0,end:4}]};
 assert.equal(cachedFigureCaption(item,[a,b],{'c':'甲','c~2':'乙'}),'甲\n乙');
 assert.equal(cachedFigureCaption(item,[a,b],{'c':'甲'}),'');
 assert.equal(isFigureLegend(b,[item]),true);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {extractPage} from '../src/extract.mjs';
import {layoutPageWithVisuals} from '../src/visual-order.mjs';
const width=595,height=785;
const run=(str,x,baseline,w=236,h=9)=>({str,width:w,height:h,transform:[h,0,0,h,x,height-baseline]});

test('a 20pt gutter is separated before same-baseline text can mix across two columns',()=>{
 const items=[];
 for(let n=0;n<8;n++){items.push(run(`Left column sentence ${n}.`,51,260+n*12));items.push(run(`Right column sentence ${n}.`,307,260+n*12));}
 const blocks=extractPage(items,width,height,1),text=blocks.map(b=>b.text).join(' ');
 assert.ok(text.indexOf('Left column sentence 7.')<text.indexOf('Right column sentence 0.'));
 assert.ok(blocks.every(b=>!(b.text.includes('Left')&&b.text.includes('Right'))));
 for(let n=0;n<8;n++){assert.ok(text.includes(`Left column sentence ${n}.`));assert.ok(text.includes(`Right column sentence ${n}.`));}
});

test('single-column paragraphs and full-width titles keep their order and short lines',()=>{
 const items=[run('Full width title',51,80,480,22),run('Dear Editor,',51,130,50),...Array.from({length:6},(_,n)=>run(`A full width body sentence ${n}.`,51,150+n*12,490)),run('A short final sentence.',51,230,110)];
 const text=extractPage(items,width,height,1).map(b=>b.text).join(' ');
 assert.ok(text.startsWith('Full width title Dear Editor,'));assert.ok(text.endsWith('A short final sentence.'));
 for(let n=0;n<6;n++)assert.ok(text.includes(`A full width body sentence ${n}.`));
});

test('rotated journal banners never become words inside a paragraph',()=>{
 const items=[...Array.from({length:6},(_,n)=>run(`A body sentence ${n}.`,51,260+n*12,236)),{str:'Cell',width:29,height:16,transform:[0,16,-16,0,21,height-284]}];
 const text=extractPage(items,width,height,1).map(b=>b.text).join(' ');
 assert.ok(!text.includes('Cell'));assert.ok(text.includes('A body sentence 2.'));
});

test('baseline grouping preserves subscripts and superscripts in their horizontal text position',()=>{
 const items=[run('Hydrogen peroxide H',51,250,88),run('2',139,251.5,3.7,6),run('O',142.7,250,7),run('2',149.7,251.5,3.7,6),run(' was measured.',153.4,250,65),...Array.from({length:5},(_,n)=>run(`The assay had control ${n}.`,51,262+n*12,180))];
 const text=extractPage(items,width,height,1).map(b=>b.text).join(' ');
 assert.ok(text.includes('H₂O₂ was measured.'),text);
 const strain=extractPage([run('mc',51,250,15),run('2',66,246,3.7,6),run('155',69.7,250,16)],width,height,1);
 assert.equal(strain[0].text,'mc²155');
 assert.ok(!extractPage(items,width,height,1).some(b=>b.text==='2'));
});

test('indented paragraphs after the first indented paragraph remain separate',()=>{
 const items=[run('First paragraph begins',62,250,225),run('and finishes here.',51,262,150),run('Second paragraph begins',62,274,225),run('and finishes next.',51,286,150),run('Third paragraph begins',62,298,225),run('and finishes last.',51,310,150)];
 const blocks=extractPage(items,width,height,1);
 assert.equal(blocks.length,3);assert.ok(blocks.every(block=>block.firstIndent>1));assert.ok(blocks[0].text.startsWith('First'));assert.ok(blocks[1].text.startsWith('Second'));assert.ok(blocks[2].text.startsWith('Third'));
});

test('a full-width caption above staggered body columns does not disable column detection',()=>{
 const items=Array.from({length:12},(_,n)=>run(`Full width caption sentence ${n}.`,51,90+n*12,490,8));
 for(let n=0;n<9;n++){items.push(run(`Left body sentence ${n}.`,51,280+n*12,236,9));items.push(run(`Right body sentence ${n}.`,307,283+n*12,236,8));}
 const blocks=extractPage(items,width,height,1),text=blocks.map(b=>b.text).join(' ');
 assert.ok(text.indexOf('Left body sentence 8.')<text.indexOf('Right body sentence 0.'));
 assert.ok(blocks.every(b=>!(b.text.includes('Left body')&&b.text.includes('Right body'))));
});

test('normal word spaces in a full-width fragmented caption are not treated as a column gutter',()=>{
 const items=[];
 for(let n=0;n<7;n++){items.push(run(`Left body ${n}.`,51,300+n*12));items.push(run(`Right body ${n}.`,307,300+n*12));}
 items.push(run('The wide figure caption stays together with',51,200,244),run('its continuation on the same line.',300,200,244));
 const blocks=extractPage(items,width,height,1);
 assert.ok(blocks.some(b=>b.text==='The wide figure caption stays together with its continuation on the same line.'));
});

test('numeric scientific prose is not misclassified as a numbered section heading',()=>{
 const blocks=extractPage([run('19 are located in coding regions, and 12 of these 19 SNPs',51,250),run('are nonsynonymous mutations.',51,262)],width,height,1);
 assert.equal(blocks.length,1);assert.equal(blocks[0].kind,'text');
});

test('a full-width figure separates independently ordered column bands and keeps its caption',()=>{
 const items=[run('A spanning title',48,75,510,22),run('Fig. 1. The shared figure caption.',48,385,505,8)];
 for(let row=0;row<3;row++){
   items.push(run(`Upper left ${row}.`,48,160+row*14,238),run(`Upper right ${row}.`,312,162+row*14,226));
   items.push(run(`Lower left ${row}.`,48,465+row*14,231),run(`Lower right ${row}.`,312,467+row*14,235));
 }
 const figure={page:1,kind:'figure',text:'figure.png',bbox:[.08,.31,.83,.15]};
 const blocks=layoutPageWithVisuals(items.reverse(),width,height,1,[figure]);
 const text=blocks.map(block=>block.text).join(' ');
 for(const [before,after] of [['A spanning title','Upper left 0.'],['Upper left 2.','Upper right 0.'],
   ['Upper right 2.','figure.png'],['figure.png','Lower left 0.'],['Lower left 2.','Lower right 0.']]){
   assert.ok(text.includes(before)&&text.includes(after)&&text.indexOf(before)<text.indexOf(after),text);
 }
 assert.equal(blocks.find(block=>block.kind==='figure').caption,'Fig. 1. The shared figure caption.');
 assert.equal(blocks.filter(block=>block.kind!=='figure'&&block.text.includes('shared figure caption')).length,0);
});

test('a text reference to a figure stays in the reading flow',()=>{
 const figure={page:1,kind:'figure',text:'figure.png',bbox:[.08,.31,.83,.15]};
 const blocks=layoutPageWithVisuals([run('Figure 1 shows the original observation.',48,385,500)],width,height,1,[figure]);
 assert.equal(blocks[1].text,'Figure 1 shows the original observation.');
});

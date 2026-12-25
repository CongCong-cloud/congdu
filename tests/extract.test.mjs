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
 const power=extractPage([run('Scale 10',51,250,42),run('−3',93,246,7,6),run(' units',100,250,26)],width,height,1);
 assert.ok(power[0].text.includes('10⁻³'),power[0].text);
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

test('explicit wrapped hyphens preserve authors, compounds, locants and units',()=>{
 for(const [a,b,expected] of [['Oberley-','Deegan','Oberley-Deegan'],['well-','known','well-known'],['ROS-','mediated','ROS-mediated'],['2-','hydroxyethidium','2-hydroxyethidium'],['0.2-','μm','0.2-μm'],['inter\u00ad','national','international'],['treat-','ment','treatment'],['aqua-','culture','aquaculture'],['trans-','formation','transformation'],['one\u2011','way','one\u2011way'],['A -','B','A - B']]){
   const text=extractPage([run(a,51,250),run(b,51,262)],width,height,1).map(x=>x.text).join(' ');assert.equal(text,expected);
 }
});

test('raised comma lists and multi-run ranges retain every digit while baseline numbers remain untouched',()=>{
 const items=[run('Result.',51,250,35,9),run('1,2',86,247,10,5.6),run(' More.',99,250,38,9),
 run('Range.',51,262,35,9),run('17',86,259,6,5.6),run('–',92,259,3,5.6),run('19',95,259,6,5.6),run(' Next.',104,262,30,9),
 run('Baseline.',51,274,45,9),run('1,2',96,274,15,9),run(' Exactly.',116,274,50,9)];
 const text=extractPage(items,width,height,2).map(b=>b.text).join(' ');
 assert.match(text,/Result\.¹,²/);assert.match(text,/Range\.¹⁷–¹⁹/);assert.match(text,/Baseline\.1,2/);
});
test('publication side notes are partitioned before column extraction, not inserted between body sentences',()=>{
 const right=(s,y)=>run(s,180,y,350,9),left=(s,y,w=110,h=7)=>run(s,42,y,w,h);
 const items=[right('Sample article title',160),right('Abstract continues across upper area',190),right('Main paragraph begins here.',400),right('and ends in a continuous flow.',420),right('Last upper paragraph.',450),
 left('Cite this:',168,30),run('RSC Adv.',74,168,35,7),left('Received 1 January 2024',403),left('Accepted 2 January 2024',415),left('DOI: 10.1234/test',431),
 left('1. Introduction',482,90,14),left('Main left body sentence.',610,248,9),run('Main right column continuation.',303,610,245,9),
 left('a',655,3,4),run('School of Science, Sample University',46,658,220,7),left('E-mail: sample@example.',668,210),left('org',678,20),left('†',702,5,7),run('Electronic supplementary',50,702,100,7),run('(ESI)',155,702,20,7)];
 const blocks=extractPage(items,width,height,1),body=blocks.filter(b=>b.kind!=='publication-note').map(b=>b.text).join(' '),notes=blocks.filter(b=>b.kind==='publication-note').map(b=>b.text).join(' ');
 assert.match(body,/Main right column continuation/);assert.doesNotMatch(body,/Received|E-mail|Cite this/);assert.match(notes,/Received/);assert.match(notes,/School of Science/);assert.match(notes,/sample@example\.org/);
 const first=blocks.findIndex(b=>b.kind==='publication-note');assert.ok(first>=0&&blocks.slice(first).every(b=>b.kind==='publication-note'));
 assert.ok(blocks.filter(b=>b.kind==='publication-note').every(b=>b.bbox[0]<.285));
 assert.equal(extractPage(items,width,height,2).some(b=>b.kind==='publication-note'),false);
 const visual={page:1,kind:'figure',text:'image.png',bbox:[.40,.85,.3,.08]};
 const placed=layoutPageWithVisuals(items,width,height,1,[visual]);assert.ok(placed.findIndex(b=>b.kind==='figure')<placed.findIndex(b=>b.kind==='publication-note'));
});
test('ordinary small left-column prose without explicit publisher anchor families stays in article body',()=>{
 const items=[...Array.from({length:8},(_,i)=>run('Small left body sentence '+i,51,250+i*12,120,7)),...Array.from({length:8},(_,i)=>run('Main right paragraph '+i,307,250+i*12,236,9)),run('Received the signal and interpreted it.',51,360,150,7)];
 const blocks=extractPage(items,width,height,1);assert.ok(blocks.every(b=>b.kind!=='publication-note'));assert.ok(blocks.some(b=>b.text.includes('Received the signal')));
});

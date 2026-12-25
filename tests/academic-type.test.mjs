import test from 'node:test';
import assert from 'node:assert/strict';
import {academicFormatter,referenceNumbers} from '../src/academic-type.mjs';

const blocks=[{text:'Quercus robur and E. coli',id:'a'},{text:'References',id:'b'},
  ...[1,2,3,5].map(n=>({text:'['+n+'] Author '+n,id:'r'+n,page:2}))];
const format=academicFormatter(blocks);
function parts(text,id='a'){
  const spans=format(text,id);
  assert.ok(spans.every((span,i)=>span.start>=0&&span.end<=text.length&&span.start<span.end&&(!i||span.start>=spans[i-1].end)));
  return spans.map(s=>s.kind+'='+text.slice(s.start,s.end));
}
test('species names leave identifiers, adjacent Chinese and ambiguous names intact',()=>{
  assert.deepEqual(parts('观察E. coli K12、Homo sapiens与Q. robur。'),['species=E. coli','species=Homo sapiens','species=Q. robur']);
  assert.deepEqual(parts('The test group. A. sample and Bacillus strains. Fig. 2B, K12, BRCA1, H1N1'),[]);
});
test('basic chemical notation, explicit powers, units and already raised digits',()=>{
  assert.deepEqual(parts('H2O CO2 Ca2+ NAD+ OD600 Kd'),['sub=2','sub=2','sup=2+','sup=+','sub=600','sub=d']);
  assert.deepEqual(parts('10^{-3} x_i'),['syntax=^{','sup=-3','syntax=}','syntax=_','sub=i']);
  assert.deepEqual(parts('m6A x² H₂O μm−1 ± 2 °C'),['sup=6','native=²','native=₂','symbol=μ','sup=−1','symbol=±','symbol=°']);
  assert.deepEqual(parts('ID_123abc sample_1 https://example.org/CO2?q=x_1 C++ 2024-03-12 10-20'),[]);
});
test('only matching bibliography numbers qualify, not figure or equation numbers',()=>{
  assert.deepEqual(referenceNumbers('[1–3, 5]'),[1,2,3,5]);
  assert.deepEqual(parts('Earlier work [1–3, 5] and other studies (2) 报道（3）。'),['cite=[1–3, 5]','cite=(2)','cite=（3）']);
  assert.deepEqual(parts('Fig. (2) Eq. (1) 公式（3）(2024) 见[7] [1–99] x[1]'),[]);
  assert.deepEqual(parts('[1] Other [2]', 'r1'),[]);
  assert.deepEqual(academicFormatter([])('Sample [1]','z'),[]);
});

test('references heading joined to first entry still resolves the source citation',()=>{
  for(const text of ['References [1] First entry.','参考文献： [1] 第一条','Bibliography 1. First entry.']){
    const render=academicFormatter([{id:'ref',text,page:3}]);
    assert.equal(render('Text [1]','body')[0]?.kind,'cite');
    assert.deepEqual(render(text,'ref'),[]);
  }
});

test('polyatomic ions keep atom counts low and the entire charge raised',()=>{
  assert.deepEqual(parts('SO42− PO43- HPO4^2− H2PO4^-'),['sub=4','sup=2−','sub=4','sup=3-','sub=4','syntax=^','sup=2−','sub=2','sub=4','syntax=^','sup=-']);
  assert.deepEqual(parts('CO3^{2-} NO3− NH4+ OH-'),['sub=3','syntax=^{','sup=2-','syntax=}','sub=3','sup=−','sub=4','sup=+','sup=-']);
  assert.deepEqual(parts('SO4²⁻ HPO4: 2−; H2PO4'),['sub=4','native=²⁻','sub=4','symbol=−','sub=2','sub=4']);
});
test('ion rule leaves URL and identifier charge strings alone',()=>{
  for(const s of ['modelSO42-','SO42-Test','https://example.test/PO43-','10.12345/SO42-','AB_PO43-ID'])assert.deepEqual(parts(s),[]);
});

test('complete native superscript citations get links without changing powers or partial ranges',()=>{
 assert.deepEqual(parts('The result.¹–³ Another study,² More text.⁵'),['native-cite=¹–³','native-cite=²','native-cite=⁵']);
 assert.deepEqual(parts('10³ H₂O cm² (x+y)² The result.¹–99 and text.⁷'),['native=³','native=₂','native=²','native=²','native=¹','native=⁷']);
 assert.deepEqual(parts('The citation.¹ and [2]','r1'),['native=¹']);
});

test('bare numbered journal references do not turn equation or list numbers into citations',()=>{
 const rows=['References','1 A. Author.','2 B. Author.','3 C. Author.','4 D. Author.'].map((text,i)=>({id:'b'+i,text,page:9}));
 const f=academicFormatter(rows),text='Equation (eqn (1)–(3)). (2) A list. Results.³ Then [4].';
 const marks=f(text,'body').filter(x=>x.kind==='cite'||x.kind==='native-cite');
 assert.deepEqual(marks.map(x=>[x.kind,text.slice(x.start,x.end)]),[['native-cite','³'],['cite','[4]']]);
});

test('grouped citations after scientific prose punctuation link fully, but powers and publication notes do not',()=>{
 const text='Units L⁻¹.¹,² Radicals HO˙.¹–³ Powers x².¹,² Film H₂O⁺² and x³.¹';
 const citationsOnly=format(text,'a').filter(x=>x.kind==='native-cite');
 assert.deepEqual(citationsOnly.map(x=>[text.slice(x.start,x.end),x.refs]),[['¹,²','1,2'],['¹–³','1,2,3']]);
 const noteFormatter=academicFormatter([...blocks,{id:'note',kind:'publication-note',text:'Publication note.¹,²'}]);
 assert.equal(noteFormatter('Publication note.¹,²','note').filter(x=>x.kind==='native-cite').length,0);
});

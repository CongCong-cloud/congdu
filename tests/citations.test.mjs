import {test} from 'node:test';
import assert from 'node:assert/strict';
import {toCsv,toBibtex,toRis,exportFilename,buildCitations,normalizeExportList,splitAuthors,EXPORT_FORMATS} from '../electron/citations.mjs';

const papers=[
  {title:'Deep residual learning for image recognition',authors:'Kaiming He, Xiangyu Zhang, Shaoqing Ren',year:'2016',published:'2016-06-27',doi:'10.1109/CVPR.2016.90',journal:'IEEE Conference on Computer Vision',issn:'1063-6919',url:'https://doi.org/10.1109/CVPR.2016.90',abstract:'We present a residual learning framework.',provider:'Crossref',jif:{value:5.2,year:2025,eligibility:'pass'}},
  {title:'Attention is all you need',authors:'Ashish Vaswani; Noam Shazeer',year:'2017',doi:'',journal:'NeurIPS',url:'https://arxiv.org/abs/1706.03762',abstract:'',provider:'Europe PMC'},
];
const meta={query:'deep learning review',searchedAt:'2026-10-26',fromDate:'2025-10-26',toDate:'2026-10-26',providers:['Crossref','Europe PMC']};

test('csv export starts with BOM, header row and one line per paper',()=>{
  const csv=toCsv(papers,meta);
  assert.ok(csv.startsWith('\ufeff'),'csv must carry a BOM for Excel');
  const lines=csv.replace('\ufeff','').trimEnd().split('\r\n');
  assert.equal(lines.length,3);
  assert.match(lines[0],/^序号,标题,作者,期刊,发表日期,年份,DOI,ISSN,链接,摘要可用,影响因子,来源,检索词,检索日期,证据类型$/);
  assert.match(lines[1],/^1,Deep residual learning/);
  assert.match(lines[1],/10\.1109\/CVPR\.2016\.90/);
  assert.match(lines[1],/2026-10-26/);
  assert.match(lines[1],/外部元数据\+摘要/);
  assert.match(lines[2],/外部元数据（未读取全文）/);
  assert.match(lines[2],/,否,/,'missing abstract must be reported as 否');
});

test('csv quotes commas and quotes and blocks formula injection',()=>{
  const csv=toCsv([
    {title:'=HYPERLINK("http://x","t")',authors:'Smith, John',doi:'10.1/"q"',url:'https://e.test/a'},
    {title:'Normal title',authors:'',url:'https://e.test/b'},
  ],{query:'x'});
  const lines=csv.replace('\ufeff','').trimEnd().split('\r\n');
  assert.match(lines[1],/"'=HYPERLINK\(""http:\/\/x"",""t""\)"/,'formula-looking title must be neutralised and quoted');
  assert.match(lines[1],/"Smith, John"/);
  assert.match(lines[1],/"10\.1\/""q"""/);
  assert.equal(lines[2].split(',')[1],'Normal title');
});

test('csv keeps missing metadata empty instead of inventing values',()=>{
  const csv=toCsv([{title:'Only a title',url:'https://e.test/c'}],{query:''});
  const row=csv.replace('\ufeff','').trimEnd().split('\r\n')[1].split(',');
  assert.equal(row[1],'Only a title');
  assert.equal(row[6],'','DOI stays empty when the source has none');
  assert.equal(row[4],'','publication date stays empty when unknown');
});

test('bibtex produces one article per paper, joins authors with and, keeps provenance',()=>{
  const bib=toBibtex(papers,meta);
  assert.equal((bib.match(/@article\{/g)??[]).length,2);
  assert.match(bib,/author = \{Kaiming He and Xiangyu Zhang and Shaoqing Ren\}/);
  assert.match(bib,/title = \{Deep residual learning for image recognition\}/);
  assert.match(bib,/doi = \{10\.1109\/CVPR\.2016\.90\}/);
  assert.match(bib,/note = \{[^}]*检索词：deep learning review/);
  assert.match(bib,/note = \{[^}]*影响因子：5\.2 · 2025 年表 · 符合条件/);
  assert.match(bib,/note = \{[^}]*影响因子：未核实/);
  assert.doesNotMatch(bib,/journal = \{\}/,'empty fields must be omitted');
});

test('bibtex escapes special characters and de-duplicates keys',()=>{
  const bib=toBibtex([
    {title:'Deep learning one',authors:'Doe, Jane',year:'2020',journal:'J_DOE',url:'https://e.test/1'},
    {title:'Deep learning two',authors:'Doe, Jane',year:'2020',journal:'J_DOE',url:'https://e.test/2'},
  ],{query:'q'});
  assert.match(bib,/title = \{Deep learning one\}/);
  const keys=[...bib.matchAll(/@article\{([^,]+),/g)].map((m)=>m[1]);
  assert.equal(keys.length,2);
  assert.notEqual(keys[0],keys[1],'duplicate keys must be suffixed');
  assert.equal(keys[0],'doe2020deep');
  assert.equal(keys[1],'doe2020deepb','the second colliding key gets a stable suffix');
  const special=toBibtex([{title:'A & B: 100% of_x {y}',authors:'Doe, Jane',year:'2020',journal:'J_DOE',url:'https://e.test/3'}],{query:'q'});
  assert.match(special,/title = \{A \\& B: 100\\% of\\_x \\\{y\\\}\}/);
  assert.match(special,/journal = \{J\\_DOE\}/);
});

test('ris export uses JOUR records, repeated AU lines and omitted absent fields',()=>{
  const ris=toRis(papers,meta);
  assert.equal((ris.match(/TY  - JOUR/g)??[]).length,2);
  assert.equal((ris.match(/ER  - /g)??[]).length,2);
  assert.equal((ris.match(/AU  - /g)??[]).length,5);
  assert.match(ris,/DO  - 10\.1109\/CVPR\.2016\.90/);
  assert.match(ris,/AB  - We present a residual learning framework\./);
  assert.equal((ris.match(/DO  - /g)??[]).length,1,'entry without DOI must not emit a DO line');
  assert.equal((ris.match(/AB  - /g)??[]).length,1,'entry without abstract must not emit an AB line');
  assert.match(ris,/N1  - 来源：Crossref；检索词：deep learning review；检索日期：2026-10-26；影响因子：5\.2/);
});

test('list normalisation de-duplicates by DOI or title and drops unusable rows',()=>{
  const entries=normalizeExportList([
    {title:'Same paper',doi:'10.1/ABC',url:'https://e.test/a'},
    {title:'Same paper again',doi:'10.1/abc',url:'https://e.test/b'},
    {title:'Same paper',doi:'',url:'https://e.test/c'},
    {title:'',doi:'10.1/empty',url:'https://e.test/d'},
  ],{query:'q'});
  assert.equal(entries.length,1);
  assert.equal(entries[0].title,'Same paper');
});

test('author parsing accepts comma and semicolon lists',()=>{
  assert.deepEqual(splitAuthors('Kaiming He, Xiangyu Zhang'),['Kaiming He','Xiangyu Zhang']);
  assert.deepEqual(splitAuthors('Ashish Vaswani; Noam Shazeer'),['Ashish Vaswani','Noam Shazeer']);
  assert.deepEqual(splitAuthors(''),[]);
});

test('filename is sanitised, dated and typed per format',()=>{
  assert.equal(exportFilename({query:'a/b:c*d?',searchedAt:'2026-10-26'},'csv'),'a_b_c_d_-2026-10-26.csv');
  assert.equal(exportFilename({query:'',searchedAt:'2026-10-26'},'bibtex'),'文献清单-2026-10-26.bib');
  assert.equal(exportFilename({query:'q',searchedAt:'2026-10-26'},'ris'),'q-2026-10-26.ris');
  assert.deepEqual(Object.keys(EXPORT_FORMATS).sort(),['bibtex','csv','ris']);
});

test('buildCitations rejects unknown formats, empty lists and oversized lists',()=>{
  assert.throws(()=>buildCitations(papers,meta,'docx'),/不支持的导出格式/);
  assert.throws(()=>buildCitations([],meta,'csv'),/没有可导出的文献条目/);
  assert.throws(()=>buildCitations(Array.from({length:201},(_,i)=>({title:'T'+i,url:'https://e.test/'+i})),meta,'csv'),/一次最多导出 200 条/);
  const built=buildCitations(papers,meta,'json'==='x'?'csv':'ris');
  assert.equal(built.count,2);
  assert.equal(built.format,'ris');
  assert.match(built.filename,/\.ris$/);
});

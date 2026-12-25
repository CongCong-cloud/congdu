import {test} from 'node:test';
import assert from 'node:assert/strict';
import {asksForWholePaper,selectReadingCoverage,localSourceContext,READING_COVERAGE_LIMIT} from '../electron/reading-coverage.mjs';
import {questionPresets} from '../src/reading-assistant.mjs';
const doc={id:'paper',title:'Coverage sample'};
const make=(id,kind,page,text,caption='')=>({id,kind,page,text,caption});
const prose=(name,n=350)=>name+' '+('evidence data and experimental controls. ').repeat(n);
function example(){return [
 make('t','title',1,'Paper'),make('authors','text',1,'Ada Smith, Bob Jones'),
 make('a','text',1,prose('abstract candidate',30)),make('i','heading',1,'Introduction'),
 make('i1','text',1,prose('background',30)),make('m','heading',2,'2. Materials and methods'),
 make('m1','text',2,prose('methods first')),make('m2','text',3,prose('methods second')),
 make('r','heading',4,'Results'),make('r1','text',4,prose('results first')),make('fig','figure',4,'random-img.png','Figure 1. Evidence of controls '+prose('caption',5)),
 make('r2','text',5,prose('results later')),make('r3','text',6,prose('results last')),
 make('d','heading',7,'Discussion'),make('d1','text',7,prose('discussion')),
 make('c','heading',8,'Conclusions'),make('c1','text',8,prose('conclusion',12)),
 make('ref','heading',8,'References'),make('ref1','text',8,prose('bibliography'))
]}
test('overview intent distinguishes targeted questions and literature-search plans',()=>{
 assert.deepEqual(questionPresets.map(p=>asksForWholePaper(p.prompt)),[true,true,true,true,true,false,false]);
 for(const q of ['总结这篇论文','整篇论文分析','Summarize this paper','概括本文。'])assert.equal(asksForWholePaper(q),true,q);
 for(const q of ['这篇论文的实验如何测量氧化应激？','总结这篇论文的实验方法','这篇论文核心科学问题是什么？','总结这篇论文并联网搜索最新文献','检索提纲与综述框架'])assert.equal(asksForWholePaper(q),false,q);
});
test('section sampling retains every major actual section, original locations and capped serialized context',()=>{
 const blocks=example(),r=selectReadingCoverage(blocks,doc);
 for(const s of ['首页摘要候选（无独立标题）','引言/研究背景','材料与方法','结果','讨论','结论','图表题注'])assert.ok(r.sections.includes(s),s);
 const context=r.sources.map((s,i)=>localSourceContext({...s,id:i+1})).join('\n\n');
 assert.ok(context.length<=READING_COVERAGE_LIMIT);assert.equal(context.length,r.characters);assert.ok(r.sources.length<=10);
 for(const s of r.sources){const block=blocks.find(b=>b.id===s.block_id);assert.equal(s.page,block.page);assert.equal(s.doc_id,doc.id);assert.ok((block.caption||block.text).trim().startsWith(s.text));assert.ok(!s.block_id.startsWith('ref'));assert.ok(s.text.length<=2000)}
 assert.ok(r.sources.some(s=>s.block_id==='fig'&&s.text.startsWith('Figure 1.')));
});
test('no invented abstract/conclusion when headings are missing, and short standalone title excluded',()=>{
 const blocks=[make('title','title',1,'Untitled'),make('meta','publication-note',1,prose('publisher')),make('one','text',1,prose('body')),make('two','text',2,prose('body later')),make('three','text',4,prose('body last'))];
 const r=selectReadingCoverage(blocks,doc,500);
 assert.ok(r.characters<=500);assert.ok(r.sources.every(s=>['one','two','three'].includes(s.block_id)));assert.deepEqual(r.sections,['未标注章节片段']);
 assert.equal(selectReadingCoverage([],doc).sources.length,0);
});
test('figure-text caption and combined results heading classified without fake conclusion',()=>{
 const blocks=[make('t','title',1,'Title'),make('a','heading',1,'Abstract'),make('ab','text',1,prose('abstract',10)),make('res','heading',2,'3. Results and discussion'),make('rr','text',2,prose('results',20)),make('cap','text',2,'FIGURE 2 | '+prose('actual caption',10)),make('end','heading',4,'References'),make('b','text',5,prose('references'))];
 const r=selectReadingCoverage(blocks,doc);
 assert.ok(r.sections.includes('摘要'));assert.ok(r.sections.includes('结果与讨论'));assert.ok(r.sections.includes('图表题注'));assert.ok(!r.sections.includes('结论'));assert.equal(r.sources.find(s=>s.section==='图表题注').block_id,'cap');
});

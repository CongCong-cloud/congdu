import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {ResearchService} from '../electron/research.mjs';
import {ReadingQAService} from '../electron/reading-qa.mjs';
import {readingAnswerSystem,readingNeedsSearch,asksAboutPaper} from '../electron/reading-answer.mjs';

const guide=()=>fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url));

test('reading answers explicitly allow general knowledge and keep old refusal messages from setting the scope',()=>{
  const prompt=readingAnswerSystem('2026-11-18','A paper about phage defence');
  assert.ok(prompt.includes('回答范围不受当前论文、文献库或给定片段限制'));
  assert.ok(prompt.includes('用户只输入一个术语时'));
  assert.ok(prompt.includes('历史回答中关于'));
  assert.ok(prompt.includes('不编造论文'));
});

test('latest research requests can trigger search without a search verb while concept questions and offline requests do not',()=>{
  assert.equal(readingNeedsSearch('氧化应激状态'),false);
  assert.equal(readingNeedsSearch('氧化应激的最新研究进展有哪些？'),true);
  assert.equal(readingNeedsSearch('不要联网，解释目前的研究观点'),false);
  assert.equal(asksAboutPaper('氧化应激状态'),false);
  assert.equal(asksAboutPaper('这篇论文是怎样测量氧化应激的？'),true);
});

async function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-reading-qa-'));
  const library=await Library.open(root),calls=[];
  const client={completion:async(messages,requestId,purpose)=>{calls.push({messages,requestId,purpose});return `第 ${calls.length} 次回答`;}};
  const research=new ResearchService({library,client,fetcher:async()=>{throw new Error('阅读问答不应在此时联网检索');}});
  const doc=library.importFile(guide());
  library.saveBlocks(doc.id,[{page:1,text:'Phage defence islands encode restriction-modification systems and abortive infection.',kind:'text',bbox:[.1,.2,.5,.1]}],1);
  return {root,library,research,doc,calls,qa:new ReadingQAService({library,research})};
}

test('a Chinese concept question receives an open prompt instead of random English paper fragments',async()=>{
  const f=await fixture();
  try{
    const answer=await f.qa.ask({docId:f.doc.id,question:'氧化应激状态',requestId:'concept'});
    assert.equal(answer.citations.length,0,'unrelated zero-score fallback samples are not evidence');
    assert.ok(f.calls[0].messages[0].content.includes('通用知识'));
    assert.ok(f.calls[0].messages.at(-1).content.includes('仍可依据通用知识回答'));
    assert.ok(!f.calls[0].messages.at(-1).content.includes('Phage defence islands'));
    const followup=await f.qa.ask({docId:f.doc.id,question:'这篇论文的 phage defence 是什么？',requestId:'paper'});
    assert.ok(followup.citations.some(c=>c.doc_id===f.doc.id));
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('a reading question reuses the open research pipeline with the current paper as context',async()=>{
  const f=await fixture();
  try{
    const block=f.library.blocks(f.doc.id)[0];
    const anchor={page:1,quote:'Phage defence islands',target:'source',block_id:block.id,rect:[.1,.2,.3,.03]};
    const manual=f.library.saveNote({doc_id:f.doc.id,block_id:block.id,page:1,quote:'手动摘录',content:'手写批注',color:'yellow'});
    const first=await f.qa.ask({docId:f.doc.id,question:'这篇论文里 phage defence 指的是什么？',requestId:'r1',anchor});
    assert.deepEqual(first.anchor,anchor);
    assert.equal(f.qa.history(f.doc.id)[0].id,first.id);
    assert.deepEqual(f.qa.history(f.doc.id)[0].anchor,anchor);
    assert.equal(first.answer,'第 1 次回答');
    assert.ok(typeof first.method==='string'&&first.method.length>0,'the answer keeps the retrieval method line');
    assert.ok(first.citations.some(c=>c.block_id&&c.page===1),'citations keep the in-paper block and page');
    const prompt=f.calls[0].messages[0].content;
    assert.ok(!/仅根据|只根据|仅使用给出的论文片段/.test(prompt),'the prompt no longer restricts the model to the paper');
    assert.ok(f.calls[0].messages.at(-1).content.includes('Phage defence islands'),'focused blocks of the reading paper reach the model');
    const key=`readingQA.conversation.${f.doc.id}`,conversationId=f.library.setting(key);
    assert.ok(conversationId,'the reading conversation id is persisted per document');
    const second=await f.qa.ask({docId:f.doc.id,question:'那它的实验证据可靠吗？',requestId:'r2',excerpt:'第 1 次回答'});
    assert.equal(second.answer,'第 2 次回答');
    assert.equal(second.anchor,null);
    const notes=f.library.notes(f.doc.id);
    assert.equal(notes.length,3);
    assert.deepEqual(notes.find(note=>note.id===manual.id),manual);
    const firstNote=notes.find(note=>note.id==='qa-'+first.id);
    assert.equal(firstNote.quote,anchor.quote);
    assert.equal(firstNote.block_id,block.id);
    assert.match(firstNote.content,/• 第 1 次回答/);
    assert.match(notes.find(note=>note.id==='qa-'+second.id).content,/• 第 2 次回答/);
    assert.equal(f.library.setting(key),conversationId,'a follow-up continues the same conversation');
    assert.equal(f.research.get(conversationId).turns.length,2);
    assert.ok(f.calls[1].messages.some(m=>m.role==='assistant'),'the follow-up carries the previous turn as history');
    assert.match(f.calls[1].messages.at(-1).content,/用户圈选的先前回答.*\n第 1 次回答/);
    assert.deepEqual(f.qa.history(f.doc.id).map(turn=>turn.question),['这篇论文里 phage defence 指的是什么？','那它的实验证据可靠吗？']);
    await assert.rejects(f.qa.ask({docId:f.doc.id,question:'x'.repeat(4001),requestId:'r3'}),/4000/);
    await assert.rejects(f.qa.ask({docId:'missing-doc',question:'问题',requestId:'r4'}));
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('online stays enabled, external sources map to clickable citations and a stale conversation is replaced',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-reading-qa-unit-')),library=await Library.open(root);
  try{
    const doc=library.importFile(guide()),calls=[];let existing=null;
    const research={
      get(id){if(existing===null||id!==existing)throw new Error('研究对话不存在。');return {id,turns:[]};},
      create(){existing='new-conversation';return {id:existing};},
      ask:async input=>{calls.push(input);return {answer:'回答',method:'已联网检索 phage，本轮取得 2 条新候选文献',sources:[{id:1,kind:'local',doc_id:doc.id,block_id:'b1',page:2,title:'论文',text:'本地片段'},{id:2,kind:'external',url:'https://doi.org/10.1/x',title:'外部文献',abstract:'',page:null}]};}
    };
    library.setSetting(`readingQA.conversation.${doc.id}`,'missing-conversation');
    const result=await new ReadingQAService({library,research}).ask({docId:doc.id,question:'它讲了什么？',requestId:'r1'});
    assert.equal(calls[0].online,true,'reading questions may use online literature search');
    assert.equal(calls[0].contextDocId,doc.id);
    assert.equal(calls[0].conversationId,'new-conversation','an unreadable conversation id is replaced');
    assert.equal(library.setting(`readingQA.conversation.${doc.id}`),'new-conversation');
    assert.equal(result.method,'已联网检索 phage，本轮取得 2 条新候选文献');
    const [local,external]=result.citations;
    assert.equal(local.block_id,'b1');assert.equal(local.page,2);assert.equal(local.text,'本地片段');assert.equal(local.url,undefined);
    assert.equal(external.kind,'external');assert.equal(external.url,'https://doi.org/10.1/x');assert.equal(external.title,'外部文献');
    assert.equal(external.text,'仅检索到文献条目，未读取全文。','an entry without an abstract still explains what it is');
  }finally{library.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('reparsing repeated quotes remaps notes, highlights and the question to its original page and region',async()=>{
  const f=await fixture();
  try{
    const doc=f.doc.id;
    const line=(page,y,text)=>({page,text,kind:'text',bbox:[.1,y,.75,.04]});
    const first=line(1,.16,'A repeated phrase belongs to the first entry.');
    const wanted=line(1,.58,'A repeated phrase belongs to the second entry.');
    const other=line(2,.58,wanted.text);
    f.library.saveBlocks(doc,[first,wanted,other],2,'pdfjs-layout-v10');
    const original=f.library.blocks(doc)[1];
    const quote='repeated phrase';
    const {textFingerprint}=await import('../electron/highlight-anchors.mjs');
    const start=original.text.indexOf(quote),end=start+quote.length,textHash=textFingerprint(original.text);
    const sources=[{blockId:original.id,page:1,start,end,textHash}];
    const anchor={renderId:original.id,start,end,textHash};
    f.library.saveNote({doc_id:doc,page:1,block_id:original.id,quote,content:'My note'});
    f.library.addHighlights(doc,{segments:[{block_id:original.id,page:1,quote,anchor,sources}]});
    await f.qa.ask({docId:doc,question:'请解释这个引用',requestId:'reparse-test',anchor:{page:1,quote,target:'source',block_id:original.id,anchor,sources}});
    f.library.saveBlocks(doc,[line(1,.07,'New text preceding the rest.'),first,wanted,other],2,'pdfjs-layout-v10');
    const updated=f.library.blocks(doc).find(b=>b.page===1&&b.bbox[1]===.58);
    assert.notEqual(updated.id,original.id);
    assert.ok(f.library.notes(doc).every(note=>note.block_id===updated.id&&note.page===1));
    const span=f.library.highlights(doc)[0],answer=f.qa.history(doc)[0];
    assert.equal(span.anchor.renderId,updated.id);
    assert.equal(span.sources[0].blockId,updated.id);
    assert.equal(answer.anchor.anchor.renderId,updated.id);
    assert.equal(answer.anchor.sources[0].blockId,updated.id);
    f.library.saveBlocks(doc,[first,other],2,'pdfjs-layout-v10');
    // A duplicate quote with incompatible context and region is not reliable.
    assert.equal(f.qa.history(doc)[0].answer,answer.answer);
    assert.equal(f.qa.history(doc)[0].anchor.unresolved,true);
    assert.equal(f.library.notes(doc).find(note=>note.content==='My note').block_id,null);
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('page correction preserves other pages and supports rebinding all three types without deleting original excerpts',async()=>{
  const f=await fixture();
  try{
    const doc=f.doc.id,original='The old sentence must remain in the annotations.';
    const replacement='This corrected sentence now carries all three annotations.';
    const line=(page,text)=>({page,text,kind:'text',bbox:[.12,.3,.64,.04]});
    f.library.saveBlocks(doc,[line(1,original),line(2,'Second page is independent.')],2,'pdfjs-layout-v10');
    const [first,second]=f.library.blocks(doc);
    const note=f.library.saveNote({doc_id:doc,page:1,block_id:first.id,quote:original,content:'My original note'});
    const span=f.library.addHighlights(doc,{segments:[{block_id:first.id,page:1,quote:original}],color:'#b9dcff'}).added[0];
    const answer=await f.qa.ask({docId:doc,question:'请解释这个引用',requestId:'page-review-qa',anchor:{page:1,quote:original,block_id:first.id}});
    f.library.savePageCorrection(doc,1,[{...first,text:replacement},{...line(1,'An omitted sentence, added by hand.'),id:''}]);
    const [,added,unchanged]=f.library.blocks(doc);
    assert.deepEqual(unchanged,second);
    assert.equal(added.bbox[3],0,'manually entered material only has a page position');
    const unlocated=f.library.highlights(doc)[0];
    assert.ok(unlocated.blockId.startsWith('unresolved:'));
    assert.equal(f.library.notes(doc).find(n=>n.id===note.id).needs_review,1);
    assert.equal(f.qa.history(doc)[0].anchor.unresolved,true);

    const segment={block_id:first.id,page:1,quote:replacement,target:'source'};
    f.library.rebindAnnotation(doc,{kind:'note',id:note.id},segment);
    f.library.rebindAnnotation(doc,{kind:'highlight',id:unlocated.blockId,quote:unlocated.quote,created:unlocated.created},segment);
    f.library.rebindAnnotation(doc,{kind:'question',id:answer.id},segment);
    assert.equal(f.library.notes(doc).find(n=>n.id===note.id).quote,original);
    assert.ok(f.library.notes(doc).every(n=>n.block_id===first.id&&!n.needs_review));
    assert.equal(f.library.highlights(doc)[0].originalQuote,original);
    assert.equal(f.library.highlights(doc)[0].color,span.color);
    assert.equal(f.qa.history(doc)[0].anchor.originalQuote,original);
    assert.equal(f.qa.history(doc)[0].answer,answer.answer);
    f.library.saveBlocks(doc,[line(1,replacement),line(2,second.text)],2,'pdfjs-layout-v10');
    assert.ok(f.library.notes(doc).every(n=>n.block_id===first.id&&!n.needs_review));
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('completed layout pages and an incomplete reparse survive a library restart',async()=>{
  const f=await fixture();
  let library=f.library;
  try{
    const doc=f.doc.id;
    library.startLayoutJob(doc);
    const p={page:2,text:'Cached content from a completed page.',kind:'text',bbox:[.1,.2,.5,.1]};
    library.saveLayoutPage(doc,2,[p]);
    library.saveLayoutPage(doc,3,[]);
    const textPage={page:1,width:600,height:800,items:[{str:'Text extracted before the interruption'}]};
    library.saveLayoutText(doc,textPage);
    library.close();
    library=await Library.open(f.root);
    assert.equal(library.layoutResuming(doc),true);
    assert.deepEqual(library.readLayoutPages(doc),{2:[p],3:[]});
    assert.deepEqual(library.readLayoutText(doc),{1:textPage});
    assert.equal(library.blocks(doc).length,1,'the old layout is still readable before final commit');
    library.finishLayoutJob(doc);
    assert.equal(library.layoutResuming(doc),false);
    assert.deepEqual(library.readLayoutText(doc),{});
    library.startLayoutJob(doc);
    assert.deepEqual(library.readLayoutPages(doc),{});
  }finally{library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('short selected passages reach the reading model even for an elliptical follow-up',async()=>{
  const f=await fixture();
  try{
    const docId=f.doc.id,source='Diffraction broadens the peak.';
    f.library.saveBlocks(docId,[
      {page:1,kind:'text',text:'A longer and unrelated introductory paragraph only describes how the paper was organised for the experiment.',bbox:[.1,.1,.7,.05]},
      {page:1,kind:'text',text:source,bbox:[.1,.6,.7,.05]}
    ],1,'pdfjs-layout-v10');
    const b=f.library.blocks(docId)[1];
    const result=await f.qa.ask({docId,requestId:'short-quote',question:'为什么会这样？',anchor:{page:1,quote:'峰变宽了',target:'translation',block_id:b.id}});
    assert.equal(result.citations[0].block_id,b.id);
    assert.equal(result.citations[0].text,source);
    assert.ok(f.calls[0].messages.at(-1).content.includes(source));
  }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('an explicitly offline reading preset prevents literature search despite a search-related question',async()=>{
 const f=await fixture();
 try{
   const answer=await f.qa.ask({docId:f.doc.id,question:'请为这篇论文制定最新研究的文献检索策略和综述提纲',requestId:'offline-preset',online:false});
   assert.equal(f.calls.length,1,'one answer completion, no search-planning completion');
   assert.ok(!answer.method.includes('已联网检索'));
   assert.ok(f.calls[0].messages.at(-1).content.includes('未发起在线检索'));
 }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

test('whole-paper overview balances real sections under the focused evidence cap with one local-model call; anchor stays targeted',async()=>{
 const f=await fixture();
 try{
  const make=(page,kind,text,bbox)=>({page,kind,text,bbox});
  const long=(x)=>x+' '+('Experimental data with controls and documented results. ').repeat(70);
  const rows=[
   make(1,'title','Study title',[.1,.04,.8,.05]),
   make(1,'heading','Abstract',[.1,.1,.8,.03]),make(1,'text',long('ABSTRACT DATA'),[.1,.14,.8,.17]),
   make(1,'heading','Introduction',[.1,.32,.8,.03]),make(1,'text',long('BACKGROUND DATA'),[.1,.36,.8,.2]),
   make(2,'heading','Materials and methods',[.1,.05,.8,.04]),make(2,'text',long('METHOD FOCAL MARKER'),[.1,.1,.8,.3]),
   make(2,'heading','Results',[.1,.42,.8,.04]),make(2,'text',long('RESULT DATA'),[.1,.48,.8,.26]),
   make(2,'text','FIGURE 1 | Controls and result evidence.',[.1,.75,.8,.06]),
   make(3,'heading','Discussion',[.1,.05,.8,.04]),make(3,'text',long('DISCUSSION DATA'),[.1,.1,.8,.26]),
   make(3,'heading','Conclusions',[.1,.38,.8,.04]),make(3,'text',long('CONCLUSION DATA'),[.1,.43,.8,.26]),
   make(3,'heading','References',[.1,.72,.8,.04]),make(3,'text',long('BIBLIOGRAPHY MUST STAY OUT'),[.1,.77,.8,.12])
  ];
  f.library.saveBlocks(f.doc.id,rows,3);
  const first=await f.qa.ask({docId:f.doc.id,question:'请总结这篇论文。',requestId:'overview',online:true});
  assert.equal(f.calls.length,1,'one model answer request, no automated online planning');
  assert.match(first.method,/真实章节抽样/);assert.match(first.method,/摘要.*引言.*材料与方法.*结果.*讨论.*结论/);
  const user=f.calls[0].messages.at(-1).content,evidence=user.split('可选参考资料：\n')[1].split('\n\n在线检索状态：')[0];
  assert.ok(evidence.length<=8000);assert.ok(!evidence.includes('BIBLIOGRAPHY MUST STAY OUT'));assert.match(evidence,/FIGURE 1/);
  const stored=f.library.blocks(f.doc.id);
  for(const cite of first.citations){const b=stored.find(x=>x.id===cite.block_id);assert.ok(b);assert.equal(cite.page,b.page);assert.ok(b.text.startsWith(cite.text));}
  const focal=stored.find(x=>x.text.startsWith('METHOD FOCAL MARKER'));const second=await f.qa.ask({docId:f.doc.id,question:'总结这篇论文。',requestId:'anchored',online:false,anchor:{page:focal.page,block_id:focal.id,quote:'METHOD FOCAL MARKER',target:'source'}});
  assert.equal(f.calls.length,2);assert.equal(second.citations[0].block_id,focal.id);assert.ok(!second.method.includes('章节抽样'));
 }finally{f.library.close();fs.rmSync(f.root,{recursive:true,force:true});}
});

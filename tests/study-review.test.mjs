import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {Library} from '../electron/library.mjs';
import {StudyCards,reviewPlan} from '../electron/study-review.mjs';

test('study cards keep their source, deduplicate the same term, and persist each rating once',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-study-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const library=await Library.open(folder);
  library.db.run("INSERT INTO documents(id,hash,title,filename,pages,created) VALUES ('doc','hash','Fixture','paper.pdf',2,'2026-12-02')");
  library.db.run("INSERT INTO blocks(id,doc_id,page,kind,text,bbox,position) VALUES ('block','doc',2,'text','Recovery is evaluated using a reference group.','[]',1)");
  let received;
  const cards=new StudyCards(library,{async completion(messages,id,purpose){
    received={messages,id,purpose};
    return '```json\n{"front":"如何评估 recovery？","back":"使用参照组。"}\n```';
  }});
  const input={docId:'doc',page:2,term:'Recovery',blockId:'block'};
  const word=cards.addWord(input);
  assert.equal(word.card.context,'Recovery is evaluated using a reference group.');
  assert.equal(word.card.front,'Recovery');
  assert.equal(cards.addWord({...input,term:'recovery'}).duplicate,true);
  const draft=await cards.suggest(input);
  assert.equal(received.purpose,'qa');
  assert.deepEqual(JSON.parse(received.messages[1].content),{term:'Recovery',page:2,excerpt:word.card.context});
  const concept=cards.addConcept({...input,...draft});
  assert.equal(concept.card.kind,'concept');
  assert.equal(cards.list().length,2);
  const plan=cards.preview({id:word.card.id});
  assert.equal(plan.good.interval_days,5);
  const attempt={id:word.card.id,attempt:'one',grade:'good',dueAt:word.card.due_at};
  const reviewed=cards.grade(attempt);
  assert.equal(reviewed.interval_days,5);
  assert.equal(cards.grade(attempt).due_at,reviewed.due_at);
  assert.throws(()=>cards.grade({...attempt,attempt:'two'}),/尚未到/);
  const reopened=await Library.open(folder);
  assert.equal(new StudyCards(reopened,{}).get(word.card.id).due_at,reviewed.due_at);
  assert.equal(reopened.one('SELECT count(*) AS count FROM study_reviews').count,1);
  reopened.db.close();
  library.db.close();
});

test('short retry leaves the cross-day plan intact, and later reviews apply the public policy',()=>{
  const now=new Date(2026,11,2,12,0);
  const first=reviewPlan({},'hard',now);
  assert.equal(first.interval_days,2);
  assert.equal(Date.parse(first.retry_at)-now.valueOf(),20*60000);
  const sameDay=reviewPlan(first,'good',new Date(first.retry_at));
  assert.equal(sameDay.retry_at,null);
  assert.equal(sameDay.long_due_at,first.long_due_at);
  assert.equal(sameDay.half_life,first.half_life);
  const good=reviewPlan({},'good',now);
  const next=reviewPlan(good,'good',new Date(good.long_due_at));
  assert.equal(next.interval_days,14);
  assert.ok(next.half_life>good.half_life);
  const lapse=reviewPlan(good,'again',new Date(good.long_due_at));
  assert.equal(lapse.difficulty,good.difficulty+2);
  assert.ok(lapse.interval_days<next.interval_days);
});

test('word details keep one exact source sentence and preserve manual roles',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-study-meaning-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const library=await Library.open(folder);
  t.after(()=>library.db.close());
  library.db.run("INSERT INTO documents(id,hash,title,filename,pages,created) VALUES ('doc','hash','Fixture','paper.pdf',1,'2026-12-02')");
  library.db.run("INSERT INTO blocks(id,doc_id,page,kind,text,bbox,position) VALUES ('block','doc',1,'text','Gene expression was measured in the cultures. A second measurement followed.','[]',1)");
  const requests=[];
  const cards=new StudyCards(library,{completion(messages,id,purpose){
    return new Promise(resolve=>requests.push({messages,purpose,resolve}));
  }});
  const answer=(term,meaning)=>JSON.stringify({meaning,ipa:'/test/',sourceTranslation:'原文译文',
    definitions:[{pos:'名词',meanings:['含义一','含义二']}],
    examples:[{text:`We discussed ${term}.`,translation:'我们讨论了这个词。'},
      {text:`They studied ${term}.`,translation:'他们研究了这个词。'}]});
  const word=cards.addWord({docId:'doc',page:1,blockId:'block',term:'expression'}).card;
  const first=cards.enrichWord(word.id);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(cards.enrichWord(word.id),first);
  assert.equal(cards.list()[0].definition_pending,true);
  assert.equal(cards.get(word.id).back,'');
  assert.deepEqual(JSON.parse(requests[0].messages[1].content),
    {term:'expression',page:1,excerpt:'Gene expression was measured in the cultures. A second measurement followed.',
      originalSentence:'Gene expression was measured in the cultures.'});
  assert.equal(requests[0].purpose,'qa');
  cards.edit({id:word.id,front:word.front,back:'基因在培养物中的表达'});
  requests[0].resolve(answer('expression','基因表达'));
  const enriched=await first;
  assert.equal(enriched.back,'基因在培养物中的表达');
  assert.deepEqual(enriched.word_details.definitions,[{pos:'名词',meanings:['含义一','含义二']}]);
  assert.equal(enriched.word_details.examples.length,2);
  assert.equal(enriched.word_details.sentence,'Gene expression was measured in the cultures.');
  const extra=cards.addWord({docId:'doc',page:1,blockId:'block',term:'cultures'}).card;
  const failed=cards.enrichWord(extra.id);
  await new Promise(resolve=>setImmediate(resolve));
  requests[1].resolve('null');
  await assert.rejects(failed,/未返回可用/);
  assert.equal(cards.get(extra.id).back,'');
  const later=cards.enrichWord(extra.id);
  await new Promise(resolve=>setImmediate(resolve));
  requests[2].resolve(answer('cultures','实验中的培养物'));
  assert.equal((await later).back,'实验中的培养物');
});

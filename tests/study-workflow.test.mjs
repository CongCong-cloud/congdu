import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import initSqlJs from 'sql.js';
import {Library} from '../electron/library.mjs';
import {StudyCards} from '../electron/study-review.mjs';
import {DeviceSyncServer} from '../electron/device-sync.mjs';
import {readZoteroImport,saveZoteroImport} from '../electron/zotero-import.mjs';
import {createStudyDictionary} from '../electron/study-dictionary.mjs';
import {wordCardContent} from '../electron/word-card.mjs';

const sample=fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url));
async function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-workflow-'));
  const library=await Library.open(root);
  t.after(()=>{library.close();fs.rmSync(root,{recursive:true,force:true});});
  return library;
}

test('card sync reuses local document IDs, merges edits and persists each rating once',async t=>{
  const desktop=await fixture(t),phone=await fixture(t);
  const a=desktop.importFile(sample),b=phone.importFile(sample);
  assert.notEqual(a.id,b.id);
  const left=new StudyCards(desktop,{}),right=new StudyCards(phone,{});
  const leftServer=new DeviceSyncServer({library:desktop,study:()=>left,protect:x=>x,unprotect:x=>x});
  const word=left.addWord({docId:a.id,page:1,term:'paper',meaning:'已有解释'}).card;
  const sent=await leftServer.command({action:'study-read'});
  assert.equal(right.applyStudySync(sent.cards).changed,1);
  assert.equal(right.applyStudySync(sent.cards).changed,0);
  const other=right.list()[0];
  assert.equal(other.doc_id,b.id);
  right.grade({id:other.id,attempt:'phone-review',grade:'good',dueAt:other.due_at});
  left.edit({id:word.id,front:'paper',back:'电脑补充的解释'});
  const rated=right.syncPage().cards;
  await leftServer.command({action:'study-write',cards:rated});
  await leftServer.command({action:'study-write',cards:rated});
  assert.equal(desktop.one('SELECT count(*) AS total FROM study_reviews').total,1);
  right.applyStudySync((await leftServer.command({action:'study-read'})).cards);
  assert.equal(right.get(other.id).due_at,left.get(word.id).due_at);
  assert.equal(right.get(other.id).back,'电脑补充的解释');
  assert.ok(right.get(other.id).first_reviewed_at);
});

test('chapter card preview rejects invented sources and keeps exact page anchors',async t=>{
  const library=await fixture(t),doc=library.importFile(sample);
  library.saveBlocks(doc.id,[
    {id:'heading',page:1,kind:'heading',text:'Methods',bbox:[0,0,1,.1]},
    {id:'source',page:1,kind:'text',text:'The control group received water. The beakers were clean.',bbox:[0,.2,1,.3]}
  ],1,'fixture');
  const cards=new StudyCards(library,{async completion(messages){
    const {blocks}=JSON.parse(messages[1].content);
    const {blockId}=blocks.find(block=>block.text.startsWith('The control'));
    return JSON.stringify({cards:[
      {blockId,front:'The control group received […].',back:'water',quote:'The control group received water.'},
      {blockId,front:'An invented […].',back:'result',quote:'An invented result.'}
    ]});
  }});
  const chapter=cards.chapterList(doc.id).find(item=>item.title==='Methods');
  const draft=await cards.suggestChapter({docId:doc.id,chapterId:chapter.id,mode:'cloze',count:5});
  assert.equal(draft.cards.length,1);
  assert.deepEqual(cards.saveChapter(draft),{added:1,duplicates:0});
  const card=cards.list()[0];
  assert.equal(cards.sourceAnchor(card.id).quote,'The control group received water.');
  assert.equal(cards.sourceAnchor(card.id).page,1);
  const second=await cards.suggestChapter({docId:doc.id,chapterId:chapter.id,mode:'cloze',count:5});
  assert.deepEqual(cards.saveChapter(second),{added:0,duplicates:1});
});

test('WordNet supplies senses and the model can select a known sense ID',async()=>{
  const lookup=createStudyDictionary(async bucket=>JSON.parse(await fs.promises.readFile(new URL(`../public/wordnet/${bucket}.json`,import.meta.url),'utf8')));
  const senses=await lookup('ache');
  assert.ok(senses.some(item=>item.pos==='名词'));
  assert.ok(senses.some(item=>item.pos==='动词'));
  const entry=senses[0];
  const output=wordCardContent(JSON.stringify({definitions:[],dictionarySenses:[
    {id:entry.id,meaning:'隐痛'},{id:'fabricated',meaning:'不应出现'}
  ],contextSenseId:entry.id,examples:[
    {text:'I felt an ache in my shoulder.',translation:'我的肩膀隐隐作痛。'},
    {text:'My legs ache after the hike.',translation:'徒步后我的腿很疼。'}
  ]}),'ache','',senses);
  assert.deepEqual(output.details.definitions,[{pos:entry.pos,meanings:['隐痛']}]);
  assert.deepEqual(output.details.contextSense,{pos:entry.pos,meaning:'隐痛'});
});

test('Zotero preview classifies local PDFs and retains nested collection membership',async t=>{
  const library=await fixture(t),directory=path.join(library.root,'zotero');
  const stored=path.join(directory,'storage','PDF00001');
  fs.mkdirSync(stored,{recursive:true});
  fs.copyFileSync(sample,path.join(stored,'sample.pdf'));
  const SQL=await initSqlJs(),db=new SQL.Database();
  db.run(`CREATE TABLE itemAttachments(itemID,parentItemID,linkMode,contentType,path);
    CREATE TABLE items(itemID,key);CREATE TABLE itemData(itemID,fieldID,valueID);
    CREATE TABLE fields(fieldID,fieldName);CREATE TABLE itemDataValues(valueID,value);
    CREATE TABLE deletedItems(itemID);CREATE TABLE collections(collectionID,collectionName,parentCollectionID);
    CREATE TABLE collectionItems(collectionID,itemID);
    INSERT INTO itemAttachments VALUES (2,1,0,'application/pdf','storage:sample.pdf'),(3,1,0,'application/pdf','storage:missing.pdf');
    INSERT INTO items VALUES(2,'PDF00001'),(3,'PDF00002');
    INSERT INTO fields VALUES(1,'title');INSERT INTO itemData VALUES(1,1,1);
    INSERT INTO itemDataValues VALUES(1,'Fixture from Zotero');
    INSERT INTO collections VALUES(1,'Parent',NULL),(2,'Child',1);INSERT INTO collectionItems VALUES(2,1);`);
  fs.writeFileSync(path.join(directory,'zotero.sqlite'),db.export());db.close();
  const draft=await readZoteroImport(directory,new Set());
  assert.deepEqual(draft.entries.map(row=>row.state),['new','missing']);
  assert.deepEqual(await saveZoteroImport(library,draft,{token:draft.token,ids:['2']}),{added:1,duplicates:0,errors:[]});
  assert.deepEqual(library.collections().map(row=>row.name),['Zotero / Parent','Zotero / Parent / Child']);
  assert.equal(library.collections()[1].parent_id,library.collections()[0].id);
  assert.equal(library.list()[0].collection_ids.length,2);
  const repeated=await readZoteroImport(directory,new Set(library.list().map(row=>row.hash)));
  assert.equal(repeated.entries[0].state,'existing');
  assert.equal((await saveZoteroImport(library,repeated,{token:repeated.token,ids:['2']})).duplicates,1);
  assert.equal(library.list().length,1);
});

test('batch folder assignment is atomic and the root counts each document once',async t=>{
  const library=await fixture(t);
  const other=path.join(library.root,'other.pdf');
  fs.writeFileSync(other,Buffer.concat([fs.readFileSync(sample),Buffer.from('\n% second fixture\n')]));
  const docs=[library.importFile(sample),library.importFile(other)];
  const top=library.addCollection('论文',0),child=library.addCollection('方法',0,top.id);
  assert.throws(()=>library.addCollection('第三层',0,child.id),/二级目录/);
  assert.throws(()=>library.addCollection('方法',0,top.id),/同名/);
  assert.throws(()=>library.addDocumentsToCollection([docs[0].id,'missing'],child.id),/文献不存在/);
  assert.equal(library.collections().find(row=>row.id===child.id).count,0);
  const ids=docs.map(doc=>doc.id);
  assert.deepEqual(library.addDocumentsToCollection(ids,child.id),{count:2});
  library.addDocumentsToCollection([ids[0]],top.id);
  assert.equal(library.collections().find(row=>row.id===top.id).count,2);
  library.remove(ids[0]);
  assert.equal(library.collections().find(row=>row.id===child.id).count,1);
  library.removeCollection(top.id);
  assert.equal(library.collections().length,0);
  assert.equal(library.list().length,1);
});

test('difficult card totals count distinct forgotten reviews only',async t=>{
  const lib=await fixture(t),doc=lib.importFile(sample),study=new StudyCards(lib,{});
  const word=study.addWord({docId:doc.id,page:1,term:'paper',meaning:'论文'}).card;
  assert.equal(study.list()[0].again_count,0);
  const entry={id:word.id,attempt:'one-forgotten',grade:'again',dueAt:word.due_at};
  study.grade(entry);study.grade(entry);
  assert.equal(study.list()[0].again_count,1);
});

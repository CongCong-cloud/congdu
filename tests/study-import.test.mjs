import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {decodeStudyText,parseStudyText} from '../electron/study-import.mjs';
import {Library} from '../electron/library.mjs';
import {StudyCards} from '../electron/study-review.mjs';

const sample=`版本：2026 | UTF-8
使用方式：这是待导入内容。
━━━━━━━━ 第一章：示例 ━━━━━━━━
001 ★ 为什么要设参照组？｜用于比较。
002 ◆ 重复测量是什么？｜对同一对象多次测量。
━━━━━━━━ 第二章：自测 ━━━━━━━━
A01 应怎样比较？（参考001—002）
A02 缺少来源的题（999）
# 参考资料
此处是文献列表。`;

test('text imports split numbered pairs, strip markers, and resolve self-test references',()=>{
  const parsed=parseStudyText(sample);
  assert.equal(parsed.cards.length,3);
  assert.equal(parsed.skipped,1);
  assert.deepEqual(parsed.cards[0],{id:'4',line:4,chapter:'第一章：示例',mode:'pair',front:'为什么要设参照组？',back:'用于比较。'});
  assert.equal(parsed.cards[2].mode,'reference');
  assert.match(parsed.cards[2].back,/参考 001[\s\S]*用于比较[\s\S]*参考 002/);
  const other=parseStudyText('# 标题\nQ: 问题一\nA: 答案一\n第二行\n\n| 问题 | 答案 |\n| --- | --- |\n| 问题二 | 答案二 |');
  assert.deepEqual(other.cards.map(row=>row.back),['答案一\n第二行','答案二']);
  assert.equal(parseStudyText('参照组：用于对比').cards[0].front,'参照组');
  const utf16=Buffer.concat([Buffer.from([0xff,0xfe]),Buffer.from('问题｜答案\r\n','utf16le')]);
  assert.equal(decodeStudyText(utf16),'问题｜答案\n');
});

test('an existing study library keeps its review log and deduplicates imported cards',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-file-import-'));
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}));
  const library=await Library.open(folder);
  library.db.run(`
    INSERT INTO documents(id,hash,title,filename,pages,created) VALUES ('doc','hash','Previous','old.pdf',2,'2026-12-01');
    CREATE TABLE study_cards(
      id TEXT PRIMARY KEY,doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,block_id TEXT,page INTEGER NOT NULL,
      kind TEXT NOT NULL,term TEXT NOT NULL,term_key TEXT NOT NULL,front TEXT NOT NULL,back TEXT NOT NULL,context TEXT NOT NULL,
      created TEXT NOT NULL,due_at TEXT NOT NULL,retry_at TEXT,long_due_at TEXT,long_reviewed_at TEXT,half_life REAL NOT NULL DEFAULT 0,
      difficulty INTEGER NOT NULL DEFAULT 0,interval_days INTEGER NOT NULL DEFAULT 0);
    INSERT INTO study_cards(id,doc_id,page,kind,term,term_key,front,back,context,created,due_at)
      VALUES ('old','doc',2,'concept','old','old','之前的题','之前的答案','','2026-12-01','2026-12-02');
    CREATE TABLE study_reviews(
      attempt TEXT PRIMARY KEY,card_id TEXT NOT NULL REFERENCES study_cards(id) ON DELETE CASCADE,
      grade TEXT NOT NULL,reviewed_at TEXT NOT NULL,previous_due_at TEXT NOT NULL,
      elapsed_days INTEGER,interval_days INTEGER NOT NULL,long_due_at TEXT NOT NULL,retry_at TEXT,due_at TEXT NOT NULL);
    INSERT INTO study_reviews VALUES ('existing','old','good','2026-12-01','2026-12-01',NULL,1,'2026-12-02',NULL,'2026-12-02');
  `);
  const cards=new StudyCards(library,{});
  assert.equal(cards.get('old').front,'之前的题');
  assert.equal(library.one('SELECT card_id FROM study_reviews WHERE attempt=?',['existing']).card_id,'old');
  assert.equal(library.one('PRAGMA foreign_keys').foreign_keys,1);
  const first=cards.scanImport('notes.txt',Buffer.from(sample));
  const selection=first.cards.slice(0,2);
  selection[0]={...selection[0],front:'改写后的题'};
  const result=cards.saveImport({token:first.token,cards:selection});
  assert.equal(result.added,2);
  const second=cards.scanImport('renamed.txt',Buffer.from(sample));
  const repeat=cards.saveImport({token:second.token,cards:second.cards});
  assert.deepEqual(repeat,{importId:result.importId,added:1,duplicates:2});
  const imported=cards.list().filter(card=>card.import_id===result.importId);
  assert.equal(imported.length,3);
  assert.equal(imported[0].doc_title,'notes.txt');
  assert.equal(imported[0].front,'改写后的题');
  assert.equal(imported[0].doc_id,null);
  const attempt={id:imported[0].id,attempt:'new',grade:'good',dueAt:imported[0].due_at};
  assert.equal(cards.grade(attempt).interval_days,5);
  const reopened=await Library.open(folder);
  const after=new StudyCards(reopened,{});
  assert.equal(after.list().length,4);
  assert.equal(after.get(imported[0].id).interval_days,5);
  assert.deepEqual(reopened.all('PRAGMA foreign_key_check'),[]);
  reopened.db.close();library.db.close();
});

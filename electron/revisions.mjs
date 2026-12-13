import {createHash} from 'node:crypto';
import {splitLongBlocks} from './reading-segments.mjs';
import {cacheKey} from './models.mjs';
import {matchedTerms} from './terms.mjs';
export function initRevisions(lib){
  lib.db.run(`CREATE TABLE IF NOT EXISTS translation_revisions(
    doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    block_id TEXT NOT NULL, source_hash TEXT NOT NULL, target TEXT NOT NULL, text TEXT NOT NULL,
    PRIMARY KEY(doc_id,target,block_id,source_hash))`);
}
const hash=text=>createHash('sha256').update(text).digest('hex');
const language=c=>c.target||'简体中文';
export function overrides(lib,config,docId){
  if(!docId||!lib.one("SELECT name FROM sqlite_master WHERE type='table' AND name='translation_revisions'"))return new Map();
  const rows=lib.all('SELECT block_id,source_hash,text FROM translation_revisions WHERE doc_id=? AND target=?',[docId,language(config)]);
  return new Map(rows.map(r=>[r.block_id+'|'+r.source_hash,r.text]));
}
export const lookup=(map,id,text)=>map.size?map.get(id+'|'+hash(text)):undefined;
export function revision(lib,config,{docId,blockId,source,expected,value}){
  const block=splitLongBlocks(lib.blocks(docId)).find(b=>b.id===blockId);
  if(!block||source!==(['figure','table'].includes(block.kind)?block.caption:block.text)||!source||lib.inTrash(docId))throw Error('原文位置已变化，请重新打开文献。');
  const current=lookup(overrides(lib,config,docId),blockId,source);
  const original=lib.cacheGet(cacheKey(config,source));
  if(value===undefined)return {current,original,terms:matchedTerms(config,source)};
  if((current??original??'')!==expected)throw Error('译文已变化，请重新打开修订窗口。');
  const args=[docId,blockId,hash(source),language(config)];
  if(value===null)lib.db.run('DELETE FROM translation_revisions WHERE doc_id=? AND block_id=? AND source_hash=? AND target=?',args);
  else{
    if(typeof value!=='string'||!value.trim()||value.length>32000)throw Error('译文需为 1 至 32000 字。');
    lib.db.run('INSERT OR REPLACE INTO translation_revisions VALUES(?,?,?,?,?)',[...args,value.trim()]);
  }
  lib.flush();
  return {text:value===null?original||'':value.trim()};
}

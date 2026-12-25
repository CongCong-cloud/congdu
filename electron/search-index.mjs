import {createHash,randomUUID} from 'node:crypto';
import {cacheKey} from './models.mjs';

// A missing trigram rules out a document. Possible matches always go through
// the same substring test as unindexed searches, including for Chinese text.
export function fingerprint(texts){
  const bytes=texts.reduce((sum,text)=>sum+text.length,0);
  const bits=new Uint8Array(bytes<6000?512:bytes<24000?2048:bytes<100000?8192:16384);
  for(const text of texts)scan(text,bits,true);
  return bits;
}
function scan(text,bits,write){
  for(let i=2;i<text.length;i++){
    let h=Math.imul(text.charCodeAt(i-2),0x1f123bb5)^Math.imul(text.charCodeAt(i-1),0x5bd1e995)^Math.imul(text.charCodeAt(i),0x9e3779b1);
    h^=h>>>16;
    const byte=(h>>>3)&(bits.length-1),mask=1<<(h&7);
    if(write)bits[byte]|=mask;
    else if(!(bits[byte]&mask))return false;
  }
  return true;
}
export const possible=(key,bits)=>scan(key,bits,false);
const states=new WeakMap();
function prepare(lib){
  let state=states.get(lib);
  if(state)return state;
  lib.db.run(`CREATE TABLE IF NOT EXISTS search_filter_v1(
    doc_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
    version TEXT NOT NULL, token TEXT NOT NULL, bits BLOB NOT NULL)`);
  if(!lib.one("SELECT 1 FROM sqlite_master WHERE name='search_translation_keys'")){
    lib.db.run('DELETE FROM search_filter_v1');
    for(const event of ['INSERT','UPDATE','DELETE'])lib.db.run('DROP TRIGGER IF EXISTS filter_v1_translations_'+event);
    lib.db.run('CREATE TABLE search_translation_keys(cache_key TEXT,doc_id TEXT REFERENCES search_filter_v1(doc_id) ON DELETE CASCADE, PRIMARY KEY(cache_key,doc_id)) WITHOUT ROWID');
    lib.db.run('CREATE INDEX search_keys_doc ON search_translation_keys(doc_id)');
  }
  for(const table of ['blocks','corrected_pages','notes','translation_revisions','translations']){
    if(!lib.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",[table]))continue;
    for(const event of ['INSERT','UPDATE','DELETE']){
      // A translation cache key may be shared by papers with identical sentences.
      const keys=event==='UPDATE'?'OLD.cache_key,NEW.cache_key':(event==='INSERT'?'NEW':'OLD')+'.cache_key';
      const condition=table==='translations'?' WHERE doc_id IN (SELECT doc_id FROM search_translation_keys WHERE cache_key IN ('+keys+'))':event==='UPDATE'?' WHERE doc_id IN (OLD.doc_id,NEW.doc_id)':
        ' WHERE doc_id='+(event==='INSERT'?'NEW':'OLD')+'.doc_id';
      lib.db.run(`CREATE TRIGGER IF NOT EXISTS filter_v1_${table}_${event} AFTER ${event} ON ${table}
        BEGIN DELETE FROM search_filter_v1${condition}; END`);
    }
  }
  lib.db.run(`CREATE TRIGGER IF NOT EXISTS filter_v1_parser AFTER UPDATE OF parser ON documents
    BEGIN DELETE FROM search_filter_v1 WHERE doc_id=NEW.id; END`);
  state={cache:new Map(),size:0};states.set(lib,state);
  return state;
}
export function searchVersion(config){
  return createHash('sha256').update(JSON.stringify(['v1',cacheKey(config,''),config.localTerms])).digest('hex');
}
function remember(state,token,rows){
  const size=rows.reduce((n,r)=>n+192+4*r[1].length,0);
  const budget=32*1024*1024;
  if(size>budget)return;
  while(state.size+size>budget){
    const oldest=state.cache.keys().next().value;
    state.size-=state.cache.get(oldest).size;
    state.cache.delete(oldest);
  }
  state.cache.set(token,{rows,size});state.size+=size;
}
export function indexedRows(lib,id,version,key,build){
  let state,row;
  try{
    state=prepare(lib);
    row=lib.one('SELECT token,bits FROM search_filter_v1 WHERE doc_id=? AND version=?',[id,version]);
    if(row){
      const cached=state.cache.get(row.token);
      if(cached){
        state.cache.delete(row.token);state.cache.set(row.token,cached);
        return cached.rows;
      }
      if(!possible(key,row.bits))return [];
    }
  }catch{return build();}
  const keys=row?undefined:new Set();
  const rows=build(keys);
  try{
    const token=row?.token||randomUUID();
    if(!row){
      const bits=fingerprint(rows.map(r=>r[1].toLowerCase()));
      lib.db.run('SAVEPOINT filter_build');
      try{
        lib.db.run('INSERT OR REPLACE INTO search_filter_v1 VALUES(?,?,?,?)',[id,version,token,bits]);
        const insert=lib.db.prepare('INSERT INTO search_translation_keys VALUES(?,?)');
        try{for(const k of keys)insert.run([k,id]);}finally{insert.free();}
        lib.db.run('RELEASE filter_build');
      }catch(err){
        lib.db.run('ROLLBACK TO filter_build');lib.db.run('RELEASE filter_build');throw err;
      }
    }
    remember(state,token,rows);
  }catch{/* A cache write failure must not hide search results. */}
  return rows;
}

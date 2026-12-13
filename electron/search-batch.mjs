import {overrides,lookup} from './revisions.mjs';
import {splitLongBlocks} from './reading-segments.mjs';
import {cacheKey} from './models.mjs';
import {catalogText} from './library-index.mjs';

export function cachedBlocks(lib,config,blocks){
  const result=Object.create(null);
  const edits=overrides(lib,config,blocks[0]?.doc_id);
  if(!edits.size&&!lib.one('SELECT 1 AS found FROM translations LIMIT 1'))return result;
  const statement=lib.db.prepare('SELECT text FROM translations WHERE cache_key=?');
  try{
    for(const b of blocks){
      const value=['figure','table'].includes(b.kind)?b.caption:b.text;
      if(!value)continue;
      const edited=lookup(edits,b.id,value);
      if(edited){result[b.id]=edited;continue;}
      statement.bind([cacheKey(config,value)]);
      if(statement.step())result[b.id]=statement.get()[0];
      statement.reset();
    }
  }finally{statement.free();}
  return result;
}

export async function searchBatch(lib,config,ids,query){
  if(!Array.isArray(ids)||ids.length>20||ids.some(id=>typeof id!=='string'||id.length>200)||typeof query!=='string'||!query.trim()||query.length>2000)throw Error('请检查搜索范围和关键词长度');
  const key=query.trim().toLowerCase(),hits=[];
  let errors=0;
  for(const id of ids){
    try{
      const paper=lib.get(id);
      if(lib.inTrash(id))continue;
      function match(kind,value,page,block){
        if(!value)return;
        const i=value.toLowerCase().indexOf(key);
        if(i>=0)hits.push([id,kind,value.slice(Math.max(0,i-44),i+key.length+70),Math.min(44,i),page,block]);
      }
      match('文献',catalogText(paper));
      const blocks=splitLongBlocks(lib.blocks(id)),translations=cachedBlocks(lib,config,blocks);
      for(const b of blocks){
        match('原文',b.caption||b.text,b.page,b.id);
        match('译文',translations[b.id],b.page,b.id);
      }
      for(const n of lib.notes(id))match('笔记',[n.quote,n.content].join(' '),n.page,n.block_id);
    }catch{errors++;}
    await new Promise(resolve=>setImmediate(resolve));
  }
  return {hits,errors};
}

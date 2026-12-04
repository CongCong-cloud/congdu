import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import initSqlJs from 'sql.js';

const maximumPdf=100*1024*1024;
let sqlEngine;
const query=(db,sql)=>{
  const statement=db.prepare(sql),rows=[];
  try{while(statement.step())rows.push(statement.getAsObject());return rows;}
  finally{statement.free();}
};
const inside=(base,file)=>{
  const relative=path.relative(base,file);
  return relative&&!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);
};

async function attachmentPath(root,row){
  try{
    if(typeof row.path!=='string')return null;
    let file;
    if(row.path.startsWith('storage:')&&/^[A-Z\d]{8}$/i.test(row.key)){
      const name=row.path.slice(8);
      if(!name||path.basename(name)!==name)return null;
      file=await fs.promises.realpath(path.join(root,'storage',row.key,name));
      if(!inside(root,file))return null;
    }else if(row.linkMode===2&&path.isAbsolute(row.path)&&!row.path.startsWith('\\\\')){
      file=await fs.promises.realpath(row.path);
      if(file.startsWith('\\\\'))return null;
    }else return null;
    const stat=await fs.promises.stat(file);
    return stat.isFile()&&stat.size>0&&stat.size<=maximumPdf?{file,size:stat.size,mtime:stat.mtimeMs}:null;
  }catch{return null;}
}

async function pdfHash(file){
  const hash=createHash('sha256');
  for await(const chunk of fs.createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}

export async function readZoteroImport(root,existingHashes){
  root=await fs.promises.realpath(root);
  const file=path.join(root,'zotero.sqlite');
  const wal=await fs.promises.stat(file+'-wal').catch(()=>null);
  if(wal?.size>32)throw Error('Zotero 还有未写入数据库的修改。请关闭 Zotero，再重新扫描。');
  const size=(await fs.promises.stat(file)).size;
  if(size>250*1024*1024)throw Error('Zotero 数据库超过当前预览支持的 250 MB。');
  sqlEngine??=initSqlJs();
  const SQL=await sqlEngine,db=new SQL.Database(await fs.promises.readFile(file));
  let rows,groups,members;
  try{
    rows=query(db,`SELECT a.itemID, a.parentItemID, a.linkMode, a.path, i.key,
      COALESCE((SELECT v.value FROM itemData d JOIN fields f USING(fieldID) JOIN itemDataValues v USING(valueID)
        WHERE d.itemID=COALESCE(a.parentItemID,a.itemID) AND f.fieldName='title' LIMIT 1),'') AS title
      FROM itemAttachments a JOIN items i USING(itemID)
      WHERE (a.contentType='application/pdf' OR lower(a.path) LIKE '%.pdf')
      AND NOT EXISTS (SELECT 1 FROM deletedItems x WHERE x.itemID IN (a.itemID,a.parentItemID))
      ORDER BY a.itemID`);
    groups=query(db,'SELECT collectionID,collectionName,parentCollectionID FROM collections ORDER BY collectionName,collectionID');
    members=query(db,'SELECT itemID,collectionID FROM collectionItems');
  }finally{db.close();}
  const byId=new Map(groups.map(group=>[group.collectionID,group]));
  function fullPath(group){
    const chain=[],known=new Set();
    while(group&&!known.has(group.collectionID)){
      known.add(group.collectionID);chain.unshift(String(group.collectionName));group=byId.get(group.parentCollectionID);
    }
    return chain;
  }
  const collections=groups.map(group=>({id:group.collectionID,path:fullPath(group)}));
  const memberships=new Map();
  for(const {itemID,collectionID} of members){
    if(!byId.has(collectionID))continue;
    if(!memberships.has(itemID))memberships.set(itemID,[]);
    memberships.get(itemID).push(collectionID);
  }
  const entries=[];
  for(const row of rows){
    const file=await attachmentPath(root,row);
    const digest=file?await pdfHash(file.file).catch(()=>null):null;
    entries.push({
      id:String(row.itemID),title:row.title?.trim()||path.basename(row.path||'PDF 附件'),
      groups:[...new Set([...(memberships.get(row.itemID)??[]),...(memberships.get(row.parentItemID)??[])])],
      file:digest?file:null,hash:digest,state:!digest?'missing':existingHashes.has(digest)?'existing':'new'
    });
  }
  return {root,collections,entries,token:randomUUID()};
}

export async function saveZoteroImport(library,draft,input){
  if(!draft||draft.token!==input?.token||!Array.isArray(input.ids)||!input.ids.length)throw Error('导入预览已失效，请重新扫描。');
  const selected=new Set(input.ids);
  const entries=draft.entries.filter(row=>selected.has(row.id)&&row.file);
  if(entries.length!==selected.size)throw Error('导入选择无效，请重新预览。');
  const groups=new Map(draft.collections.map(group=>[group.id,group.path]));
  const collections=new Map(library.collections().map(group=>[group.name,group.id]));
  const errors=[];
  let added=0,duplicates=0;
  for(const row of entries){
    try{
      const current=await fs.promises.stat(row.file.file);
      if(current.size!==row.file.size||current.mtimeMs!==row.file.mtime||await pdfHash(row.file.file)!==row.hash)throw Error('附件已修改，请重新扫描。');
      const doc=library.importFile(row.file.file);
      if(doc.duplicate)duplicates++;
      else {added++;library.update(doc.id,{title:row.title});}
      const paths=new Set();
      for(const id of row.groups){
        const pieces=groups.get(id)??[];
        for(let depth=1;depth<=pieces.length;depth++)paths.add(['Zotero',...pieces.slice(0,depth)].join(' / '));
      }
      library.transaction(()=>{
        for(const name of paths){
          if(!collections.has(name)){
            const id=randomUUID();
            const parts=name.split(' / ');
            const parent=parts.length>2?collections.get(parts.slice(0,2).join(' / ')):null;
            library.db.run('INSERT INTO collections(id,name,sort,created,parent_id) VALUES(?,?,0,?,?)',
              [id,name,new Date().toISOString(),parent??null]);
            collections.set(name,id);
          }
          library.db.run('INSERT OR IGNORE INTO document_collections(doc_id,collection_id) VALUES(?,?)',[doc.id,collections.get(name)]);
        }
      });
    }catch(error){errors.push(`${row.title} · ${error.message}`);}
  }
  return {added,duplicates,errors};
}

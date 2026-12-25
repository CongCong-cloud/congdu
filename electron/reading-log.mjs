export function initLog(lib){
  lib.db.run(`CREATE TABLE IF NOT EXISTS reading_pages(
    doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
    page INTEGER NOT NULL, visited TEXT, bookmark TEXT, marked TEXT, PRIMARY KEY(doc_id,page));
    CREATE INDEX IF NOT EXISTS reading_pages_recent ON reading_pages(visited);`);
}
export function recordPage(lib,{docId,page,total,label}){
  const doc=lib.get(docId);
  if(lib.inTrash(docId)||doc.source_type!=='pdf'||!Number.isInteger(page)||page<1||page>Math.min(10000,doc.pages||total||1))
    throw Error('当前页不可用');
  const now=new Date().toISOString();
  if(label===undefined){
    const last=lib.one('SELECT visited FROM reading_pages WHERE doc_id=? AND page=?',[docId,page]);
    if(last?.visited&&Date.now()-Date.parse(last.visited)<5000)return;
    lib.db.run('INSERT INTO reading_pages(doc_id,page,visited) VALUES(?,?,?) ON CONFLICT(doc_id,page) DO UPDATE SET visited=excluded.visited',[docId,page,now]);
    if(!lib.cacheTimer)lib.cacheTimer=setTimeout(()=>{try{lib.flush();}catch(e){console.warn('无法保存阅读记录',e.message);}},3000);
  }else{
    if(label!==null&&(typeof label!=='string'||label.length>120))throw Error('书签名最多 120 字');
    if(label===null)lib.db.run('UPDATE reading_pages SET bookmark=NULL,marked=NULL WHERE doc_id=? AND page=?',[docId,page]);
    else lib.db.run('INSERT INTO reading_pages(doc_id,page,bookmark,marked) VALUES(?,?,?,?) ON CONFLICT(doc_id,page) DO UPDATE SET bookmark=excluded.bookmark,marked=excluded.marked',[docId,page,label.trim()||'第 '+page+' 页',now]);
    lib.flush();
  }
}
export function logRows(lib,tab,docId){
  const source=' FROM reading_pages r JOIN documents d ON r.doc_id=d.id WHERE d.id NOT IN (SELECT doc_id FROM recycle_bin)';
  if(tab==='书签'&&typeof docId==='string')return lib.all('SELECT r.page,r.bookmark AS text'+source+
    ' AND r.doc_id=? AND bookmark IS NOT NULL ORDER BY r.page',[docId]);
  if(tab==='书签')return lib.all('SELECT r.doc_id,r.page,r.bookmark AS text,r.marked AS stamp,d.title'+source+' AND bookmark IS NOT NULL ORDER BY marked DESC');
  if(tab==='历史')return lib.all('SELECT r.doc_id,r.page,r.visited AS stamp,d.title'+source+' AND visited IS NOT NULL ORDER BY visited DESC LIMIT 300');
  if(tab==='进度')return lib.all('SELECT r.doc_id,d.title,d.pages,COUNT(*) AS seen,MAX(visited) AS stamp, (SELECT page FROM reading_pages x WHERE x.doc_id=r.doc_id AND x.visited IS NOT NULL ORDER BY visited DESC LIMIT 1) AS page'+source+' AND visited IS NOT NULL AND r.page<=d.pages GROUP BY r.doc_id ORDER BY stamp DESC');
  if(tab!=='批注')throw Error('未知分类');
  const rows=lib.all("SELECT n.doc_id,d.title,n.page,n.created AS stamp,n.content AS text,n.quote,'笔记' AS kind FROM notes n JOIN documents d ON n.doc_id=d.id WHERE d.id NOT IN (SELECT doc_id FROM recycle_bin)");
  for(const {id,title,highlights} of lib.all("SELECT id,title,highlights FROM documents WHERE highlights IS NOT NULL AND id NOT IN (SELECT doc_id FROM recycle_bin)")){
    let spans;
    try{spans=JSON.parse(highlights);}catch{continue;}
    if(!Array.isArray(spans))continue;
    for(const s of spans){
      if(s?.type!=='manual'||!s.quote)continue;
      const page=s.page||s.sources?.[0]?.page||lib.one('SELECT page FROM blocks WHERE doc_id=? AND id=?',[id,String(s.blockId).split('~')[0]])?.page;
      rows.push({doc_id:id,title,page:page||null,stamp:s.created||'',text:s.quote,kind:s.target==='translation'?'译文画线':'原文画线'});
    }
  }
  return rows.sort((a,b)=>String(b.stamp).localeCompare(String(a.stamp)));
}

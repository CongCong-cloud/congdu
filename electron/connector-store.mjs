import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
const digest=s=>crypto.createHash('sha256').update(s).digest('hex');
const clean=(v,max=2000)=>String(v??'').replace(/\u0000/g,'').trim().slice(0,max);
export function captureUrl(value){const u=new URL(value);if(!['http:','https:'].includes(u.protocol)||u.username||u.password||u.href.length>4096)throw new Error('仅支持 HTTP/HTTPS 文献网址。');return u.href;}
export function normalizeCapture(item){
 if(!item||typeof item!=='object'||!clean(item.title,1000))throw new Error('文献标题不能为空。');
 const url=item.url?captureUrl(item.url):'',doi=clean(item.DOI||item.doi,300).replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,'').toLowerCase();
 const creators=(Array.isArray(item.creators)?item.creators:[]).slice(0,100).map(c=>({firstName:clean(c.firstName,100),lastName:clean(c.lastName||c.name,200),creatorType:clean(c.creatorType||'author',40)}));
 return {itemType:clean(item.itemType||'webpage',50),title:clean(item.title,1000),url,DOI:doi,creators,date:clean(item.date,100),publicationTitle:clean(item.publicationTitle||item.bookTitle,500),abstractNote:clean(item.abstractNote,20000),volume:clean(item.volume,100),issue:clean(item.issue,100),pages:clean(item.pages,100),ISBN:clean(item.ISBN,200),ISSN:clean(item.ISSN,200),publisher:clean(item.publisher,500),language:clean(item.language,100),accessDate:clean(item.accessDate||new Date().toISOString(),100),extra:clean(item.extra,6000),attachments:(Array.isArray(item.attachments)?item.attachments:[]).slice(0,20).map(a=>({url:(()=>{try{return captureUrl(a&&a.url);}catch{return '';}})(),title:clean(a&&a.title,300),mimeType:clean(a&&a.mimeType,100)})).filter(a=>a.url),tags:(Array.isArray(item.tags)?item.tags:[]).slice(0,100).map(t=>clean(typeof t==='string'?t:t.tag,100)).filter(Boolean)};
}
export class ConnectorStore{
 constructor(library,onChange=()=>{}){
  this.library=library;this.onChange=onChange;
  library.db.run(`CREATE TABLE IF NOT EXISTS connector_items(identity TEXT PRIMARY KEY,doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE);
   CREATE TABLE IF NOT EXISTS connector_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated TEXT NOT NULL);
   CREATE TABLE IF NOT EXISTS connector_attachments(id TEXT PRIMARY KEY,doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,title TEXT NOT NULL,type TEXT NOT NULL,path TEXT NOT NULL,url TEXT NOT NULL);`);library.flush();
 }
 session(id,create=false){if(typeof id!=='string'||!id||id.length>120||!/^[\w-]+$/.test(id))throw new Error('采集会话标识不正确。');const found=this.library.one('SELECT data FROM connector_sessions WHERE id=?',[id]);if(found)return JSON.parse(found.data);if(!create)throw new Error('采集会话不存在，请重新保存。');return {id,items:{},target:this.library.setting('connector.target','L1'),tags:[],note:''};}
 resolveSession(id){
  try{return this.session(id);}catch{
    const last=this.library.setting('connector.lastSession');
    if(typeof last==='string'&&last&&last!==id)return this.session(last);
    throw new Error('采集会话不存在，请重新保存。');
  }
 }
 saveSession(s){this.library.db.run('INSERT OR REPLACE INTO connector_sessions VALUES(?,?,?)',[s.id,JSON.stringify(s),new Date().toISOString()]);this.library.db.run('DELETE FROM connector_sessions WHERE id NOT IN (SELECT id FROM connector_sessions ORDER BY updated DESC LIMIT 100)');this.library.flush();}
 selected(){const col=this.library.setting('connector.target','L1'),collections=this.library.collections(),selected=collections.find(c=>'C'+c.id===col);return {id:selected?col:'L1',name:selected?.name||'聪读文献库',libraryID:1,libraryEditable:true,filesEditable:true,targets:[{id:'L1',name:'聪读文献库',level:0,filesEditable:true},...collections.map(c=>({id:'C'+c.id,name:c.name,level:1,filesEditable:true}))],tags:{1:[]}};}
 ingest(item,{keepExisting=false}={}){const metadata=normalizeCapture(item),identity=metadata.DOI?'doi:'+metadata.DOI:metadata.url?'url:'+metadata.url:'title:'+metadata.title.toLowerCase();let row=this.library.one('SELECT doc_id FROM connector_items WHERE identity=?',[identity]),docId=row?.doc_id;
  if(docId&&keepExisting)return this.library.get(docId);
  if(!docId){docId=crypto.randomUUID();this.library.db.run('INSERT INTO documents(id,hash,title,filename,created,parser,source_type,metadata) VALUES(?,?,?,?,?,?,?,?)',[docId,'meta-'+digest(identity),metadata.title,metadata.title.slice(0,180)+'.html',new Date().toISOString(),'connector','metadata',JSON.stringify(metadata)]);this.library.db.run('INSERT INTO connector_items VALUES(?,?)',[identity,docId]);}
  else{const prior=JSON.parse(this.library.get(docId).metadata||'{}');this.library.db.run('UPDATE documents SET title=?,metadata=? WHERE id=?',[metadata.title,JSON.stringify({...prior,...metadata}),docId]);}
  this.library.flush();return this.library.get(docId);
 }
 saveItems(data){
  if(!Array.isArray(data.items)||!data.items.length||data.items.length>100)throw new Error('请一次保存 1–100 条文献。');
  const checked=data.items.map(i=>({raw:i,metadata:normalizeCapture(i)}));
  // Zotero 协议里 sessionID 可选：搜索结果页直接保存单条时不带会话，这里自动补一个临时会话。
  const provided=typeof data.sessionID==='string'&&/^[\w-]{1,120}$/.test(data.sessionID);
  const sessionID=provided?data.sessionID:'auto-'+crypto.randomUUID();
  const s=this.session(sessionID,true),result=[];
  for(const {raw,metadata} of checked){const doc=this.ingest(metadata);const key=clean(raw.id||crypto.randomUUID(),120);s.items[key]=doc.id;this.applyTarget(doc.id,s.target);if(metadata.tags.length)this.library.update(doc.id,{tags:metadata.tags.join(', ')});result.push({id:key,title:doc.title,docId:doc.id});if((metadata.attachments??[]).some(a=>/pdf/i.test(String(a.mimeType||a.url||''))))void this.fetchPdf(doc.id).catch(()=>{});}
  this.saveSession(s);this.library.setSetting('connector.lastSession',s.id);this.onChange();return {items:result};
 }
 applyTarget(id,target){if(target==='L1')return;if(typeof target!=='string'||!target.startsWith('C'))throw new Error('采集分区不正确。');this.library.setDocumentCollection(id,target.slice(1),true);}
 update(data){const s=this.resolveSession(data.sessionID),target=String(data.target||s.target);if(!this.selected().targets.some(t=>t.id===target))throw new Error('目标分区已不存在。');
  s.noteIds??={};const tags=Array.isArray(data.tags)?data.tags.map(t=>clean(typeof t==='string'?t:t.tag,100)):clean(data.tags,2000).split(/[,，]/).map(t=>t.trim()).filter(Boolean);
  for(const id of new Set(Object.values(s.items))){if(s.target!==target&&s.target?.startsWith('C'))this.library.setDocumentCollection(id,s.target.slice(1),false);this.applyTarget(id,target);this.library.update(id,{tags:tags.join(', ')});
   const note=clean(data.note,20000).replace(/<br\s*\/?\s*>/gi,'\n').replace(/<[^>]*>/g,'');if(s.note!==note){if(s.noteIds[id])this.library.deleteNote(s.noteIds[id]);s.noteIds[id]=note?this.library.saveNote({doc_id:id,block_id:null,page:1,quote:'',content:note,color:'yellow'}).id:null;}}
  s.target=target;s.tags=tags;s.note=clean(data.note,20000);this.library.setSetting('connector.target',target);this.saveSession(s);this.onChange();return {};
 }
 attach(data,buffer,metadata,standalone=false){
  let s=this.session(data.sessionID,true);
  const parentKey=String(metadata.parentItemID??'');
  let docId=standalone?null:(s.items[parentKey]??null);
  if(!docId&&!standalone){
    // 扩展带来的会话可能对不上（搜索结果页单条保存、会话 ID 不一致）：
    // 先回落到「最近一次采集会话」，再退到唯一能定位的条目，最后才按独立 PDF 导入。
    const lastId=this.library.setting('connector.lastSession');
    if(typeof lastId==='string'&&lastId&&lastId!==s.id){
      try{
        const last=this.session(lastId);
        if(last.items[parentKey]){docId=last.items[parentKey];s=last;}
        else{
          const known=[...new Set(Object.values(last.items).filter(Boolean))];
          if(known.length===1){docId=known[0];s=last;}
        }
      }catch{}
    }
    if(!docId){
      const known=[...new Set(Object.values(s.items).filter(Boolean))];
      if(known.length===1)docId=known[0];
      else standalone=true;
    }
  }
  const type=clean(metadata.contentType,100)||'application/octet-stream';
  if(type==='application/pdf'){
   if(!buffer.subarray(0,1024).includes(Buffer.from('%PDF-')))throw new Error('下载结果不是 PDF，可能需要先在浏览器登录。');
   const dir=path.join(this.library.root,'captures','incoming');fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,crypto.randomUUID()+'.pdf');fs.writeFileSync(file,buffer);
   try{
    if(!docId){const doc=this.library.importFile(file);docId=doc.id;s.items.standalone=docId;this.library.update(docId,{title:clean(metadata.title,1000)||'浏览器 PDF'});}
    else{
     const hash=digest(buffer),duplicate=this.library.one('SELECT id FROM documents WHERE hash=?',[hash]);
     if(duplicate&&duplicate.id!==docId){const old=docId;const md=this.library.get(old).metadata;this.library.db.run('UPDATE connector_items SET doc_id=? WHERE doc_id=?',[duplicate.id,old]);this.library.db.run('UPDATE documents SET metadata=? WHERE id=?',[md,duplicate.id]);for(const [k,v] of Object.entries(s.items))if(v===old)s.items[k]=duplicate.id;for(const c of this.library.list().find(d=>d.id===old)?.collection_ids??[])this.library.setDocumentCollection(duplicate.id,c,true);this.library.db.run('UPDATE notes SET doc_id=? WHERE doc_id=?',[duplicate.id,old]);this.library.db.run('UPDATE connector_attachments SET doc_id=? WHERE doc_id=?',[duplicate.id,old]);for(const saved of this.library.all('SELECT id,data FROM connector_sessions')){const prior=JSON.parse(saved.data);let changed=false;for(const [k,v] of Object.entries(prior.items))if(v===old){prior.items[k]=duplicate.id;changed=true;}if(changed)this.library.db.run('UPDATE connector_sessions SET data=? WHERE id=?',[JSON.stringify(prior),saved.id]);}this.library.db.run('DELETE FROM documents WHERE id=?',[old]);docId=duplicate.id;}
     else{fs.copyFileSync(file,path.join(this.library.root,'files',hash+'.pdf'));this.library.db.run("UPDATE documents SET hash=?,source_type='pdf',parser='pending',filename=? WHERE id=?",[hash,clean(metadata.title,180)||'浏览器文献.pdf',docId]);}
    }
   }finally{fs.rmSync(file,{force:true});}
  }else{
   if(!docId){const doc=this.ingest({title:metadata.title||'浏览器附件',url:metadata.url,itemType:'attachment'});docId=doc.id;s.items.standalone=docId;}
  }
  const id=crypto.randomUUID(),dir=path.join(this.library.root,'captures',docId);fs.mkdirSync(dir,{recursive:true});const extension=type==='application/pdf'?'.pdf':type==='text/html'?'.html':type==='application/epub+zip'?'.epub':'.bin';const file=path.join(dir,id+extension);fs.writeFileSync(file,buffer);
  this.library.db.run('INSERT INTO connector_attachments VALUES(?,?,?,?,?,?)',[id,docId,clean(metadata.title,1000)||'附件',type,file,metadata.url?captureUrl(metadata.url):'']);this.applyTarget(docId,s.target);this.saveSession(s);this.onChange();return {canRecognize:false,docId,id};
 }
  // 依据条目保存的链接（扩展给的附件地址、DOI 开放获取、arXiv、PMC）直接下载 PDF 并入同一文献。
  async resolvePdfUrls(metadata){
    const list=[];
    for(const attachment of metadata.attachments??[]){
      const url=String(attachment?.url||'');
      if(!url)continue;
      if(/pdf/i.test(String(attachment.mimeType||''))||/\.pdf($|\?)/i.test(url))list.push({url,label:attachment.title||'原网页 PDF'});
    }
    const doi=String(metadata.DOI||'');
    if(doi){
      if(/^10\.48550\/arxiv\./i.test(doi)){const id=doi.split('arXiv.').pop();list.push({url:'https://arxiv.org/pdf/'+id,label:'arXiv'});}
      list.push({url:'https://api.openalex.org/works/doi:'+encodeURIComponent(doi),label:'OpenAlex',resolve:true});
    }
    const pmc=/PMC\d{4,9}/.exec(String(metadata.extra||'')+' '+String(metadata.url||''));
    if(pmc)list.push({url:'https://europepmc.org/articles/'+pmc[0]+'?pdf=render',label:'Europe PMC'});
    return list;
  }
  commitPdf(docId,buffer,title,url){
    const hash=digest(buffer),duplicate=this.library.one('SELECT id FROM documents WHERE hash=?',[hash]);
    if(duplicate&&duplicate.id!==docId){
      const metadata=this.library.get(docId).metadata;
      this.library.db.run('UPDATE documents SET metadata=? WHERE id=?',[metadata,duplicate.id]);
      for(const collection of this.library.list().find(d=>d.id===docId)?.collection_ids??[])this.library.setDocumentCollection(duplicate.id,collection,true);
      this.library.db.run('UPDATE connector_items SET doc_id=? WHERE doc_id=?',[duplicate.id,docId]);
      this.library.db.run('UPDATE connector_attachments SET doc_id=? WHERE doc_id=?',[duplicate.id,docId]);
      this.library.db.run('DELETE FROM documents WHERE id=?',[docId]);
      this.library.flush();this.onChange();
      return duplicate.id;
    }
    fs.mkdirSync(path.join(this.library.root,'files'),{recursive:true});
    fs.writeFileSync(path.join(this.library.root,'files',hash+'.pdf'),buffer);
    this.library.db.run("UPDATE documents SET hash=?,source_type='pdf',parser='pending',filename=? WHERE id=?",[hash,clean(title,180)||'浏览器文献.pdf',docId]);
    if(!this.library.one("SELECT id FROM connector_attachments WHERE doc_id=? AND type='application/pdf'",[docId])){
      let safeUrl='';try{safeUrl=url?captureUrl(url):'';}catch{}
      this.library.db.run('INSERT INTO connector_attachments VALUES(?,?,?,?,?,?)',[crypto.randomUUID(),docId,clean(title,1000)||'PDF','application/pdf',path.join(this.library.root,'files',hash+'.pdf'),safeUrl]);
    }
    this.library.flush();this.onChange();
    return docId;
  }
  async fetchPdf(docId,{fetcher=globalThis.fetch,timeoutMs=25000,maxBytes=60*1024*1024}={}){
    const doc=this.library.get(docId);
    const metadata=JSON.parse(doc.metadata||'{}');
    const candidates=await this.resolvePdfUrls(metadata);
    if(!candidates.length)throw new Error('这条记录没有可直接下载的 PDF 链接。请在浏览器打开原文后重新采集，或手动导入 PDF。');
    const errors=[];
    for(const candidate of candidates){
      let url=candidate.url;
      try{
        const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeoutMs);
        let response=await fetcher(url,{signal:controller.signal,redirect:'follow',headers:{'User-Agent':'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36'}});
        clearTimeout(timer);
        if(candidate.resolve){
          if(!response.ok)throw new Error('HTTP '+response.status);
          const payload=await response.json();
          url=payload?.best_oa_location?.pdf_url||payload?.primary_location?.pdf_url||payload?.open_access?.oa_url||'';
          if(!url)throw new Error('该 DOI 没有开放获取 PDF');
          response=await fetcher(url,{redirect:'follow',headers:{'User-Agent':'Mozilla/5.0'}});
        }
        if(!response.ok){errors.push(candidate.label+'：HTTP '+response.status);continue;}
        const length=Number(response.headers.get('content-length')||0);
        if(length>maxBytes){errors.push(candidate.label+'：文件过大');continue;}
        const buffer=Buffer.from(await response.arrayBuffer());
        if(!buffer.subarray(0,1024).includes(Buffer.from('%PDF-'))){errors.push(candidate.label+'：返回的不是 PDF（可能需要登录）');continue;}
        const saved=this.commitPdf(docId,buffer,metadata.title||doc.title,url);
        return {ok:true,docId:saved,source:candidate.label,url,bytes:buffer.length};
      }catch(error){errors.push(candidate.label+'：'+String(error?.message||error).slice(0,80));}
    }
    throw new Error('没能自动下载 PDF：'+errors.join('；'));
  }
 snapshot(data){const s=this.session(data.sessionID,true);if(!Object.keys(s.items).length){const d=this.ingest({title:data.title||data.url,url:data.url,itemType:'webpage'});s.items['1']=d.id;this.applyTarget(d.id,s.target);this.saveSession(s);this.onChange();}return {};}
 singleFile(data){if(typeof data.snapshotContent!=='string'||data.snapshotContent.length>40*1024*1024)throw new Error('网页快照内容无效或过大。');const s=this.resolveSession(data.sessionID);
  // 会话里可能有多条：优先挑 URL 与网页快照一致的那条，避免快照挂到别的条目上。
  const url=String(data.url||'');
  const candidates=Object.keys(s.items);
  if(!candidates.length)throw new Error('网页条目不存在。');
  let parent=candidates[0];
  if(url){
    const matched=candidates.find((key)=>{try{return String(JSON.parse(this.library.get(s.items[key]).metadata||'{}').url||'')===url;}catch{return false;}});
    if(matched)parent=matched;
  }return this.attach({...data,sessionID:s.id},Buffer.from(data.snapshotContent),{parentItemID:parent,contentType:'text/html',title:data.title||'网页快照',url:data.url||''});}
 details(id){const doc=this.library.get(id);const attachments=this.library.all('SELECT id,title,type,url FROM connector_attachments WHERE doc_id=?',[id]);const snapshot=this.library.one("SELECT path FROM connector_attachments WHERE doc_id=? AND type='text/html' ORDER BY rowid DESC LIMIT 1",[id]);return {doc,metadata:JSON.parse(doc.metadata||'{}'),attachments,snapshot:snapshot?fs.readFileSync(snapshot.path,'utf8'):''};}
 attachment(id){const row=this.library.one('SELECT * FROM connector_attachments WHERE id=?',[id]);if(!row)throw new Error('附件不存在。');return row;}
}

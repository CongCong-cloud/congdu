import {fillFirstPage,metadata} from './library-index.mjs';
import {readingAnchorRemapper} from './remap-reading-anchors.mjs';
import {normalizeSourceAnchors} from './highlight-anchors.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import initSqlJs from 'sql.js';
import {cleanBlocks,stripWatermarks} from './text-clean.mjs';
import {DOCUMENT_LAYOUT_PARSER} from './document-layout.mjs';
import {normalizeQuestionAnchor} from './reading-qa-notes.mjs';
import {baseBlockId} from './block-ids.mjs';

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
export class Library {
  static async open(root) {
    const SQL = await initSqlJs();
    fs.mkdirSync(path.join(root,'files'),{recursive:true});
    const dbPath=path.join(root,'library.sqlite'),backupPath=dbPath+'.bak';
    // 打开时若主库损坏/无法读取，退回上一次的备份，避免静默变成空库。
    let db;
    const load=(file)=>{const buffer=fs.readFileSync(file);const candidate=new SQL.Database(buffer);candidate.exec('SELECT count(*) FROM sqlite_master');return candidate;};
    if(fs.existsSync(dbPath)){
      try{db=load(dbPath);}catch{
        if(fs.existsSync(backupPath)){db=load(backupPath);try{fs.copyFileSync(backupPath,dbPath);}catch{}}
        else throw new Error('文献库文件无法读取，且没有可用备份。请保留该文件以便恢复。');
      }
    }else if(fs.existsSync(backupPath)){
      db=load(backupPath);
    }else{
      db=new SQL.Database();
    }
    return new Library(root, db);
  }
  constructor(root,db){
    this.root=root;this.db=db;
    db.run(`PRAGMA foreign_keys=ON;
      CREATE TABLE IF NOT EXISTS documents(id TEXT PRIMARY KEY,hash TEXT UNIQUE NOT NULL,title TEXT NOT NULL,filename TEXT NOT NULL,pages INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL,last_opened TEXT,page INTEGER NOT NULL DEFAULT 1,favorite INTEGER NOT NULL DEFAULT 0,tags TEXT NOT NULL DEFAULT '',parser TEXT NOT NULL DEFAULT 'pending',error TEXT NOT NULL DEFAULT '');
      CREATE TABLE IF NOT EXISTS evidence_drafts(doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,question_id TEXT NOT NULL,data TEXT NOT NULL,PRIMARY KEY(doc_id,question_id));
      CREATE TABLE IF NOT EXISTS evidence_rows(doc_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,content TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS recycle_bin(doc_id TEXT PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,removed_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS blocks(id TEXT PRIMARY KEY,doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,page INTEGER NOT NULL,kind TEXT NOT NULL,text TEXT NOT NULL,bbox TEXT NOT NULL,position INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS block_document ON blocks(doc_id,page,position);
      CREATE TABLE IF NOT EXISTS notes(id TEXT PRIMARY KEY,doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,block_id TEXT,page INTEGER NOT NULL,quote TEXT NOT NULL,content TEXT NOT NULL,color TEXT NOT NULL,created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS research_notes(id TEXT PRIMARY KEY,conversation_id TEXT NOT NULL,answer_turn_id TEXT NOT NULL,document_title TEXT NOT NULL,quote TEXT NOT NULL,created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS corrected_pages(doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,page INTEGER NOT NULL,PRIMARY KEY(doc_id,page));
      CREATE TABLE IF NOT EXISTS translations(cache_key TEXT PRIMARY KEY,doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,text TEXT NOT NULL,created TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS collections(id TEXT PRIMARY KEY,name TEXT NOT NULL,sort INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL,
        parent_id TEXT REFERENCES collections(id) ON DELETE CASCADE);
      CREATE TABLE IF NOT EXISTS document_collections(doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,PRIMARY KEY(doc_id,collection_id));
      CREATE TABLE IF NOT EXISTS vocab(id TEXT PRIMARY KEY,doc_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,block_id TEXT,page INTEGER NOT NULL,word TEXT NOT NULL,sentence TEXT NOT NULL DEFAULT '',meaning TEXT NOT NULL DEFAULT '',created TEXT NOT NULL);
      PRAGMA user_version=1;`);
    // Figures keep the caption printed in the original document.
    const blockColumns=db.exec('PRAGMA table_info(blocks)')[0]?.values.map(row=>row[1])??[];
    if(!blockColumns.includes('caption'))db.run("ALTER TABLE blocks ADD COLUMN caption TEXT NOT NULL DEFAULT ''");
    if(!blockColumns.includes('font_size'))db.run('ALTER TABLE blocks ADD COLUMN font_size REAL');
    if(!blockColumns.includes('first_indent'))db.run('ALTER TABLE blocks ADD COLUMN first_indent REAL');
    if(!db.exec('PRAGMA table_info(notes)')[0]?.values.some(row=>row[1]==='needs_review'))db.run('ALTER TABLE notes ADD COLUMN needs_review INTEGER NOT NULL DEFAULT 0');
    if(!db.exec('PRAGMA table_info(notes)')[0]?.values.some(row=>row[1]==='anchor_quote'))db.run("ALTER TABLE notes ADD COLUMN anchor_quote TEXT NOT NULL DEFAULT ''");
    if(!db.exec('PRAGMA table_info(notes)')[0]?.values.some(row=>row[1]==='answer_turn_id'))db.run('ALTER TABLE notes ADD COLUMN answer_turn_id TEXT');
    const docColumns=db.exec('PRAGMA table_info(documents)')[0]?.values.map(row=>row[1])??[];
    if(!docColumns.includes('highlights'))db.run("ALTER TABLE documents ADD COLUMN highlights TEXT NOT NULL DEFAULT ''");
    if(!docColumns.includes('source_type'))db.run("ALTER TABLE documents ADD COLUMN source_type TEXT NOT NULL DEFAULT 'pdf'");
    if(!docColumns.includes('metadata'))db.run("ALTER TABLE documents ADD COLUMN metadata TEXT NOT NULL DEFAULT '{}'");
    if(!db.exec('PRAGMA table_info(collections)')[0]?.values.some(row=>row[1]==='parent_id')){
      db.run('ALTER TABLE collections ADD COLUMN parent_id TEXT REFERENCES collections(id) ON DELETE CASCADE');
      const known=new Map(this.all('SELECT id,name FROM collections').map(row=>[row.name,row.id]));
      for(const [name,id] of known){
        const parts=name.split(' / ');
        if(parts[0]!=='Zotero'||parts.length<3)continue;
        const parent=known.get(parts.slice(0,2).join(' / '));
        if(parent)db.run('UPDATE collections SET parent_id=? WHERE id=?',[parent,id]);
      }
    }
    db.run('CREATE INDEX IF NOT EXISTS notes_document_created ON notes(doc_id,created)');
    db.run('CREATE INDEX IF NOT EXISTS collections_parent ON collections(parent_id)');
    db.run('CREATE INDEX IF NOT EXISTS document_collections_by_folder ON document_collections(collection_id,doc_id)');
    this.flush();
  }
  all(sql,args=[]){const s=this.db.prepare(sql);try{s.bind(args);const rows=[];while(s.step())rows.push(s.getAsObject());return rows;}finally{s.free();}}
  one(sql,args=[]){return this.all(sql,args)[0]??null;}
  flush(){clearTimeout(this.cacheTimer);this.cacheTimer=null;const file=path.join(this.root,'library.sqlite'),tmp=file+'.tmp',backup=file+'.bak';const data=this.db.export();this.db.run('PRAGMA foreign_keys=ON');fs.writeFileSync(tmp,Buffer.from(data));try{if(fs.existsSync(file))fs.copyFileSync(file,backup);}catch{}fs.renameSync(tmp,file);}
  transaction(fn){
    this.db.run('BEGIN');
    let result;
    try{result=fn();this.db.run('COMMIT');}
    catch(error){try{this.db.run('ROLLBACK');}catch{}throw error;}
    // Export happens after commit. A failed write must retain its original error.
    this.flush();
    return result;
  }
  trash(id){
    this.get(id);
    this.db.run('INSERT OR IGNORE INTO recycle_bin VALUES(?,?)',[id,now()]);
    this.flush();return true;
  }
  trashList(){return this.all('SELECT d.id,d.hash,d.title,r.removed_at FROM recycle_bin r JOIN documents d ON d.id=r.doc_id ORDER BY r.removed_at DESC');}
  inTrash(id){return !!this.one('SELECT 1 FROM recycle_bin WHERE doc_id=?',[id]);}
  restore(id){this.get(id);this.db.run('DELETE FROM recycle_bin WHERE doc_id=?',[id]);this.flush();return true;}
  purge(id){if(!this.inTrash(id))throw Error('文献不在回收站');this.remove(id);return true;}
  list(){return this.all(`SELECT d.*,(SELECT COUNT(*) FROM notes n WHERE n.doc_id=d.id) AS note_count,
      (SELECT group_concat(c.collection_id) FROM document_collections c WHERE c.doc_id=d.id) AS collection_ids
      FROM documents d WHERE d.id NOT IN (SELECT doc_id FROM recycle_bin) ORDER BY COALESCE(last_opened,created) DESC`).map(row=>({...row,collection_ids:row.collection_ids?String(row.collection_ids).split(','):[]}));}
  // 自定义分区（一篇文献可以同时属于多个分区）
  collections(){return this.all(`SELECT c.*,
    (SELECT COUNT(DISTINCT dc.doc_id) FROM document_collections dc JOIN collections member ON member.id=dc.collection_id
      WHERE member.id=c.id OR member.parent_id=c.id) AS count
    FROM collections c ORDER BY c.sort,c.name`);}
  addCollection(name,sort,parentId=null){
    const title=String(name??'').replace(/\s+/g,' ').trim().slice(0,40);
    if(!title)throw new Error('请填写分区名称。');
    if(parentId){
      const parent=this.one('SELECT parent_id FROM collections WHERE id=?',[parentId]);
      if(!parent||parent.parent_id)throw new Error('二级目录只能建在一级分区下。');
    }
    if(this.one('SELECT id FROM collections WHERE name=? AND parent_id IS ?',[title,parentId]))throw new Error('该层已存在同名分区。');
    const row={id:`col_${id()}`,name:title,sort:Number.isFinite(sort)?sort:0,created:now(),parent_id:parentId};
    this.db.run('INSERT INTO collections(id,name,sort,created,parent_id) VALUES(?,?,?,?,?)',[row.id,row.name,row.sort,row.created,row.parent_id]);
    this.flush();
    return row;
  }
  renameCollection(id,name){
    const title=String(name??'').replace(/\s+/g,' ').trim().slice(0,40);
    if(!title)throw new Error('请填写分区名称。');
    const row=this.one('SELECT parent_id FROM collections WHERE id=?',[id]);
    if(!row)throw new Error('分区不存在。');
    if(this.one('SELECT id FROM collections WHERE name=? AND id<>? AND parent_id IS ?',[title,id,row.parent_id]))throw new Error('该层已存在同名分区。');
    this.db.run('UPDATE collections SET name=? WHERE id=?',[title,id]);
    this.flush();
    return {ok:true};
  }
  removeCollection(id){this.db.run('DELETE FROM collections WHERE id=?',[id]);this.flush();return {ok:true};}
  setDocumentCollection(docId,collectionId,member){
    this.get(docId);
    if(!this.one('SELECT id FROM collections WHERE id=?',[collectionId]))throw new Error('分区不存在。');
    if(member)this.db.run('INSERT OR IGNORE INTO document_collections(doc_id,collection_id) VALUES(?,?)',[docId,collectionId]);
    else this.db.run('DELETE FROM document_collections WHERE doc_id=? AND collection_id=?',[docId,collectionId]);
    this.flush();
    return {ok:true};
  }
  addDocumentsToCollection(documentIds,collectionId){
    if(!Array.isArray(documentIds)||!documentIds.length||documentIds.length>10000)throw Error('请选中 1 至 10000 篇文献。');
    if(!this.one('SELECT id FROM collections WHERE id=?',[collectionId]))throw Error('分区不存在。');
    const selected=[...new Set(documentIds)];
    return this.transaction(()=>{
      for(const docId of selected)this.get(docId);
      const statement=this.db.prepare('INSERT OR IGNORE INTO document_collections(doc_id,collection_id) VALUES(?,?)');
      try{for(const docId of selected)statement.run([docId,collectionId]);}
      finally{statement.free();}
      return {count:selected.length};
    });
  }
  get(docId){const d=this.one('SELECT * FROM documents WHERE id=?',[docId]);if(!d)throw new Error('文献不存在，可能已经被移除。');return d;}
  file(docId){const d=this.get(docId);return path.join(this.root,'files',d.hash+'.pdf');}
  importFile(file){
    const stat=fs.statSync(file);if(!stat.isFile()||stat.size>100*1024*1024)throw new Error('请选择不超过 100 MB 的 PDF 文件。');
    const buffer=fs.readFileSync(file);if(!buffer.subarray(0,1024).includes(Buffer.from('%PDF-')))throw new Error('文件内容不是有效的 PDF。');
    const hash=crypto.createHash('sha256').update(buffer).digest('hex');const existing=this.one('SELECT * FROM documents WHERE hash=?',[hash]);
    if(existing){if(this.inTrash(existing.id))throw Error('文献已在回收站，请先恢复。');return {...existing,duplicate:true};}
    const docId=id();const filename=path.basename(file);const title=filename.replace(/\.pdf$/i,'');const dest=path.join(this.root,'files',hash+'.pdf');
    fs.writeFileSync(dest,buffer);
    try{this.db.run('INSERT INTO documents(id,hash,title,filename,created) VALUES(?,?,?,?,?)',[docId,hash,title,filename,now()]);this.flush();}catch(e){fs.rmSync(dest,{force:true});throw e;}
    return this.get(docId);
  }
  update(docId,patch){
    const d=this.get(docId);const fields=[];const args=[];
    for(const key of ['title','tags','favorite','page','last_opened','error'])if(Object.hasOwn(patch,key)){
      let value=patch[key];
      if(key==='favorite')value=value?1:0;
      else if(key==='page'){value=Math.max(1,Math.min(d.pages||1,Math.trunc(Number(value)||1)));}
      else if(typeof value!=='string'||value.length>2000)throw new Error('文献信息格式不正确。');
      fields.push(`${key}=?`);args.push(value);
    }
    if(fields.length){this.db.run(`UPDATE documents SET ${fields.join(',')} WHERE id=?`,[...args,docId]);this.flush();}return this.get(docId);
  }
  rawBlocks(docId){
    return this.all('SELECT * FROM blocks WHERE doc_id=? ORDER BY page,position',[docId]).map(({font_size,first_indent,...b})=>({...b,bbox:JSON.parse(b.bbox),...(font_size>0?{fontSize:font_size}:{}),...(first_indent>0?{firstIndent:first_indent}:{})}));
  }
  blocks(docId){
    const document=this.get(docId);
    const blocks=this.rawBlocks(docId);
    const corrected=new Set(this.all('SELECT page FROM corrected_pages WHERE doc_id=?',[docId]).map(row=>row.page));
    return cleanBlocks(blocks.map(b=>corrected.has(b.page)?{...b,corrected:true}:b),{documentLayout:document.parser===DOCUMENT_LAYOUT_PARSER||document.parser==='pdfjs-layout-v9'});
  }
  enrich(paper,blocks){
    if(paper.source_type!=='pdf')return null;
    const added=fillFirstPage(paper,blocks);
    if(!Object.keys(added).length)return null;
    const meta=metadata(paper);
    if(!Object.keys(meta).length&&paper.metadata&&paper.metadata.trim()!=='{}')return null;
    this.db.run('UPDATE documents SET metadata=? WHERE id=?',[JSON.stringify({...meta,...added}),paper.id]);
    return added;
  }
  enrichExisting(){
    const changes=[];
    const docs=this.all("SELECT id,title,source_type,metadata FROM documents WHERE source_type='pdf' AND id NOT IN (SELECT doc_id FROM recycle_bin)");
    this.db.run('BEGIN');
    try{
      for(const doc of docs){
        const added=this.enrich(doc,this.all('SELECT page,kind,text FROM blocks WHERE doc_id=? AND page=1 ORDER BY position',[doc.id]));
        if(added)changes.push({id:doc.id,title:doc.title,added});
      }
      this.db.run('COMMIT');
    }catch(e){this.db.run('ROLLBACK');throw e;}
    if(changes.length)this.flush();
    return changes;
  }
  saveBlocks(docId,blocks,pages,parser='pdfjs-basic-v1',title,onlyPage=null){
    this.get(docId);if(!Number.isInteger(pages)||pages<1||pages>1000||!Array.isArray(blocks)||blocks.length>50000)throw new Error('PDF 页数或内容超出第一版支持范围（最多 1000 页）。');
    const originals=onlyPage===null?new Map():new Map(this.correctionPage(docId,onlyPage).map(b=>[b.id,b]));
    const used=new Set();
    const checked=blocks.map((b,i)=>{
      if(!Number.isInteger(b.page)||b.page<1||b.page>pages||typeof b.text!=='string'||b.text.length>50000||!Array.isArray(b.bbox)||b.bbox.length!==4||!b.bbox.every(Number.isFinite))throw new Error('段落数据格式不正确。');
      const original=originals.get(b.id);
      if(onlyPage!==null&&(b.page!==onlyPage||(b.id&&(!original||used.has(b.id)))||(['figure','table'].includes(b.kind)&&(!original||b.text!==original.text||b.kind!==original.kind))))throw new Error('页面已变化，请重新打开纠错。');
      used.add(b.id);
      return {id:onlyPage===null?`${docId}:${b.page}:${i}`:original?.id??`${docId}:${b.page}:edit-${id()}`,page:b.page,text:onlyPage!==null||b.kind==='table'||b.kind==='publication-note'?b.text:stripWatermarks(b.text),kind:['table','figure','heading','title','byline','publication-note'].includes(b.kind)?b.kind:'text',bbox:onlyPage===null?b.bbox:original?.bbox??[0,0,1,0],position:i,fontSize:Number.isFinite(b.fontSize)&&b.fontSize>0?b.fontSize:null,firstIndent:Number.isFinite(b.firstIndent)&&b.firstIndent>0?b.firstIndent:null,caption:typeof b.caption==='string'?(onlyPage===null?stripWatermarks(b.caption.slice(0,4000)):b.caption.slice(0,4000)):''};
    });
    // Replacing a parser must not leave stale block IDs pointing at unrelated text.
    return this.transaction(()=>{
      const notes=this.all('SELECT id,page,quote,anchor_quote,block_id,needs_review FROM notes WHERE doc_id=?',[docId]).filter(note=>onlyPage===null||note.page===onlyPage);
      const oldBlocks=this.blocks(docId);
      if(onlyPage===null){
        this.db.run('DELETE FROM blocks WHERE doc_id=?',[docId]);
        this.db.run('DELETE FROM corrected_pages WHERE doc_id=?',[docId]);
      }else{
        this.db.run('DELETE FROM blocks WHERE doc_id=? AND page=?',[docId,onlyPage]);
        this.db.run('INSERT OR IGNORE INTO corrected_pages VALUES(?,?)',[docId,onlyPage]);
      }
      const s=this.db.prepare('INSERT INTO blocks(id,doc_id,page,kind,text,bbox,position,caption,font_size,first_indent) VALUES(?,?,?,?,?,?,?,?,?,?)');
      try{for(const b of checked)s.run([b.id,docId,b.page,b.kind,b.text,JSON.stringify(b.bbox),b.position,b.caption,b.fontSize,b.firstIndent]);}finally{s.free();}
      if(onlyPage===null)this.enrich(this.get(docId),checked);
      if(onlyPage===null)this.db.run('UPDATE documents SET pages=?,parser=?,error=?,title=COALESCE(?,title) WHERE id=?',[pages,parser,checked.length?'':'没有提取到可选文字，可能是扫描件。请使用增强解析。',title?.trim()?.slice(0,1000)||null,docId]);
      const highlights=this.highlights(docId);
      const conversation=this.setting('readingQA.conversation.'+docId);
      const questions=conversation?this.all('SELECT a.turn_id,a.anchor FROM reading_qa_anchors a JOIN research_turns t ON t.id=a.turn_id WHERE t.conversation_id=?',[conversation]):[];
      if(notes.length||highlights.length||questions.length){
        const mapper=readingAnchorRemapper(oldBlocks,this.blocks(docId));
        for(const note of notes){
          if(!note.block_id&&!note.needs_review)continue;
          const blockId=mapper.note(note);
          this.db.run('UPDATE notes SET block_id=?,needs_review=? WHERE id=?',[blockId,+!blockId,note.id]);
        }
        if(highlights.length)this.db.run('UPDATE documents SET highlights=? WHERE id=?',[JSON.stringify(highlights.flatMap(span=>onlyPage===null||span.page===onlyPage||span.sources?.some(s=>s.page===onlyPage)?mapper.highlight(span):[span])),docId]);
        for(const row of questions){
          const previous=JSON.parse(row.anchor);
          if(onlyPage!==null&&previous.page!==onlyPage&&!previous.sources?.some(s=>s.page===onlyPage))continue;
          const anchor=mapper.question(previous);
          this.db.run('UPDATE reading_qa_anchors SET anchor=? WHERE turn_id=?',[JSON.stringify(anchor),row.turn_id]);
          this.db.run('UPDATE notes SET block_id=?,needs_review=? WHERE id=? AND doc_id=?',[anchor.block_id??null,+!!anchor.unresolved,'qa-'+row.turn_id,docId]);
        }
      }
      return this.get(docId);
    });
  }
  correctionPage(docId,page){
    const doc=this.get(docId);
    if(doc.parser==='pending'||!Number.isInteger(page)||page<1||page>doc.pages)throw new Error('这一页尚未完成解析。');
    const blocks=this.blocks(docId).filter(block=>block.page===page&&!block.repeat);
    const raw=this.rawBlocks(docId).filter(block=>block.page===page);
    const localIds=new Set(raw.map(block=>block.id));
    if(blocks.some(block=>block.merged&&!localIds.has(block.id)))return cleanBlocks(raw,{documentLayout:true});
    return blocks;
  }
  savePageCorrection(docId,page,blocks){
    const doc=this.get(docId);
    if(!Number.isInteger(page))throw new Error('页码不正确。');
    return this.saveBlocks(docId,blocks,doc.pages,doc.parser,undefined,page);
  }
  layoutCacheDir(docId){
    const doc=this.get(docId);
    return path.join(this.root,'page-layout',doc.id,doc.hash,DOCUMENT_LAYOUT_PARSER);
  }
  readLayoutPages(docId){
    const dir=this.layoutCacheDir(docId),pages={};
    if(!fs.existsSync(dir))return pages;
    for(const file of fs.readdirSync(dir)){
      const match=/^([1-9]\d{0,3})\.json$/.exec(file);
      if(!match)continue;
      try{
        const blocks=JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
        if(Array.isArray(blocks)&&blocks.every(b=>b?.page===Number(match[1])&&typeof b.text==='string'&&Array.isArray(b.bbox)&&
          (b.kind!=='figure'||(/^[0-9a-f-]{36}\.png$/.test(b.text)&&fs.existsSync(path.join(this.figureDir(docId),b.text))))))pages[Number(match[1])]=blocks;
      }catch{ /* A damaged page will be recalculated. */ }
    }
    return pages;
  }
  saveLayoutPage(docId,page,blocks){
    const dir=this.layoutCacheDir(docId);
    if(!Number.isInteger(page)||page<1||page>1000||!Array.isArray(blocks)||blocks.length>50000||blocks.some(b=>b?.page!==page))throw new Error('页面缓存格式不正确。');
    this.writeLayoutCache(dir,page+'.json',blocks);
  }
  readLayoutText(docId){
    const dir=path.join(this.layoutCacheDir(docId),'text'),pages={};
    if(!fs.existsSync(dir))return pages;
    for(const name of fs.readdirSync(dir)){
      if(!/^[1-9][0-9]{0,3}[.]json$/.test(name))continue;
      try{
        const page=JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
        if(name===page.page+'.json'&&page.width>0&&page.height>0&&Array.isArray(page.items))pages[page.page]=page;
      }catch{ /* Only reuse complete text snapshots. */ }
    }
    return pages;
  }
  saveLayoutText(docId,page){
    const dir=path.join(this.layoutCacheDir(docId),'text');
    if(!Number.isInteger(page?.page)||page.page<1||page.page>1000||!(page.width>0&&page.height>0)||!Array.isArray(page.items))throw new Error('页面文字缓存格式不正确。');
    this.writeLayoutCache(dir,page.page+'.json',page);
  }
  writeLayoutCache(dir,name,value){
    fs.mkdirSync(dir,{recursive:true});
    const temp=path.join(dir,id()+'.tmp');
    try{fs.writeFileSync(temp,JSON.stringify(value));fs.renameSync(temp,path.join(dir,name));}
    finally{fs.rmSync(temp,{force:true});}
  }
  startLayoutJob(docId){
    const dir=this.layoutCacheDir(docId);
    fs.rmSync(dir,{recursive:true,force:true});
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(path.join(dir,'resume'),'');
  }
  layoutResuming(docId){return fs.existsSync(path.join(this.layoutCacheDir(docId),'resume'));}
  finishLayoutJob(docId){
    const dir=this.layoutCacheDir(docId);
    fs.rmSync(path.join(dir,'resume'),{force:true});
    fs.rmSync(path.join(dir,'text'),{recursive:true,force:true});
  }
  notes(docId){this.get(docId);return this.all('SELECT * FROM notes WHERE doc_id=? ORDER BY created DESC',[docId]);}
  allNotes(){
    const reading=this.all(`SELECT n.*, d.title AS document_title
      FROM notes n JOIN documents d ON d.id=n.doc_id WHERE d.id NOT IN (SELECT doc_id FROM recycle_bin)
      ORDER BY n.created DESC, n.rowid DESC`);
    const research=this.all("SELECT *,'' AS doc_id,NULL AS block_id,0 AS page,'' AS content,'blue' AS color FROM research_notes ORDER BY created DESC,rowid DESC");
    return [...reading,...research].sort((a,b)=>b.created.localeCompare(a.created));
  }
  saveAnswerExcerpt({docId,conversationId,turnId,quote,page}={}){
    if(typeof quote!=='string'||!quote.trim()||quote.length>20000)throw new Error('请选择不超过 20000 字的回答片段。');
    const owner=docId?this.setting('readingQA.conversation.'+this.get(docId).id):conversationId;
    const turn=this.one('SELECT c.title FROM research_turns t JOIN research_conversations c ON t.conversation_id=c.id WHERE t.id=? AND c.id=?',[turnId,owner??null]);
    if(!turn)throw new Error('找不到对应的问答。');
    if(docId){
      const doc=this.get(docId),target=Math.min(Math.max(1,doc.pages),Math.max(1,Number.isInteger(page)?page:doc.page));
      return this.saveNote({doc_id:docId,page:target,quote:quote.trim(),content:'',color:'blue'},turnId);
    }
    const noteId=id();
    this.db.run('INSERT INTO research_notes VALUES(?,?,?,?,?,?)',[noteId,owner,turnId,turn.title,quote.trim(),now()]);
    this.flush();
    return this.one('SELECT * FROM research_notes WHERE id=?',[noteId]);
  }
  saveNote(note,answerTurnId=null){
    const d=this.get(note.doc_id);
    if(typeof note.content!=='string'||note.content.length>20000||typeof note.quote!=='string'||note.quote.length>20000||!(note.content.trim()||note.quote.trim()))throw new Error('请输入笔记内容或选中一段原文。');
    if(!Number.isInteger(note.page)||note.page<1||note.page>Math.max(1,d.pages))throw new Error('笔记页码不正确。');
    // 阅读分段使用 `${原id}~2` 形式的派生 id，笔记仍锚到底层块。
    const blockId=baseBlockId(note.block_id);
    if(blockId&&!this.one('SELECT id FROM blocks WHERE id=? AND doc_id=?',[blockId,d.id]))throw new Error('段落已变化，请重新选择。');
    const noteId=id();this.db.run('INSERT INTO notes(id,doc_id,block_id,page,quote,content,color,created,answer_turn_id) VALUES(?,?,?,?,?,?,?,?,?)',[noteId,d.id,blockId||null,note.page,note.quote,note.content,['yellow','green','blue'].includes(note.color)?note.color:'yellow',now(),answerTurnId]);this.flush();return this.one('SELECT * FROM notes WHERE id=?',[noteId]);
  }
  deleteNote(noteId){this.db.run('DELETE FROM notes WHERE id=?',[noteId]);this.db.run('DELETE FROM research_notes WHERE id=?',[noteId]);this.flush();}
  // 生词：阅读中划出来的单词，单独成表，写进 Obsidian 档案的「## 生词」节。
  vocab(docId){this.get(docId);return this.all('SELECT * FROM vocab WHERE doc_id=? ORDER BY created ASC',[docId]);}
  addVocab(input){
    const d=this.get(input?.doc_id);
    const word=String(input?.word??'').trim().replace(/\s+/g,' ');
    if(!word)throw new Error('请先选中一个单词。');
    if(word.length>120)throw new Error('选中的内容太长，生词请只保留单词或短语。');
    const page=Number.isInteger(input?.page)&&input.page>=1?Math.min(input.page,Math.max(1,d.pages)):1;
    const blockId=baseBlockId(input?.block_id);
    const sentence=String(input?.sentence??'').trim().slice(0,2000);
    const meaning=String(input?.meaning??'').trim().slice(0,2000);
    const existing=this.one('SELECT * FROM vocab WHERE doc_id=? AND lower(word)=lower(?)',[d.id,word]);
    if(existing){
      this.db.run('UPDATE vocab SET sentence=?,meaning=?,page=?,block_id=? WHERE id=?',[sentence||existing.sentence,meaning||existing.meaning,page,blockId||existing.block_id,existing.id]);
      this.flush();
      return this.one('SELECT * FROM vocab WHERE id=?',[existing.id]);
    }
    const vocabId=id();this.db.run('INSERT INTO vocab VALUES(?,?,?,?,?,?,?,?)',[vocabId,d.id,blockId||null,page,word,sentence,meaning,now()]);this.flush();
    return this.one('SELECT * FROM vocab WHERE id=?',[vocabId]);
  }
  setVocabMeaning(vocabId,meaning){
    this.db.run('UPDATE vocab SET meaning=? WHERE id=?',[String(meaning??'').slice(0,2000),vocabId]);this.flush();
    return this.one('SELECT * FROM vocab WHERE id=?',[vocabId]);
  }
  deleteVocab(vocabId){
    const row=this.one('SELECT doc_id FROM vocab WHERE id=?',[vocabId]);
    this.db.run('DELETE FROM vocab WHERE id=?',[vocabId]);this.flush();
    return row?.doc_id??null;
  }
  // 汇总用：所有文献的生词连同文献标题一起取出。
  allVocab(){return this.all(`SELECT v.*,d.title AS doc_title FROM vocab v JOIN documents d ON d.id=v.doc_id WHERE d.id NOT IN (SELECT doc_id FROM recycle_bin) ORDER BY lower(v.word) ASC,v.created ASC`);}
  // 研究页的「能动手」层：所有改动与危险命令先落在这里等用户确认。
  agentChanges(turnId){
    const sql=turnId?'SELECT * FROM agent_changes WHERE turn_id=? ORDER BY created ASC':'SELECT * FROM agent_changes WHERE status=? ORDER BY created ASC';
    return this.all(sql,turnId?[turnId]:['pending']);
  }
  highlights(docId){const row=this.one('SELECT highlights FROM documents WHERE id=?',[docId]);if(!row||!row.highlights)return [];try{const parsed=JSON.parse(row.highlights);return Array.isArray(parsed)?parsed:[];}catch{return [];}}
  // 手写涂改：按文档保存笔画，坐标归一化到页面/正文区域（0–1），换缩放不影响位置。
  ink(docId){
    this.db.run(`CREATE TABLE IF NOT EXISTS ink(id TEXT PRIMARY KEY,doc_id TEXT NOT NULL,data TEXT NOT NULL,updated TEXT NOT NULL)`);
    const row=this.one('SELECT data FROM ink WHERE id=?',[docId]);
    if(!row||!row.data)return [];
    try{const parsed=JSON.parse(row.data);return Array.isArray(parsed)?parsed:[];}catch{return [];}
  }
  saveInk(docId,strokes){
    const doc=this.get(docId);
    this.db.run(`CREATE TABLE IF NOT EXISTS ink(id TEXT PRIMARY KEY,doc_id TEXT NOT NULL,data TEXT NOT NULL,updated TEXT NOT NULL)`);
    const clean=(Array.isArray(strokes)?strokes:[]).slice(-4000).map(stroke=>{
      if(!stroke||typeof stroke!=='object')return null;
      const points=Array.isArray(stroke.points)?stroke.points.filter(p=>Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1)).slice(0,4000):[];
      if(points.length<1)return null;
      const mode=stroke.mode==='reflow'?'reflow':'pdf';
      const page=Number.isInteger(stroke.page)?Math.min(Math.max(1,stroke.page),Math.max(1,doc.pages)):1;
      return {id:String(stroke.id??'').slice(0,60)||`s${Date.now()}`,mode,page,color:/^#[0-9a-f]{6}$/i.test(String(stroke.color??''))?String(stroke.color):'#e0483d',width:Math.min(24,Math.max(1,Number(stroke.width)||3)),points};
    }).filter(Boolean);
    this.db.run('INSERT INTO ink(id,doc_id,data,updated) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated',[docId,docId,JSON.stringify(clean),now()]);
    this.flush();
    return clean;
  }
  setHighlights(docId,spans){this.get(docId);const clean=Array.isArray(spans)?spans.filter(s=>s&&typeof s.blockId==='string'&&typeof s.quote==='string'&&typeof s.type==='string').slice(0,2000):[];this.db.run('UPDATE documents SET highlights=? WHERE id=?',[JSON.stringify(clean),docId]);this.flush();return clean;}
  // 手动高亮：与自动分析（研究目标/方法/结论）共用 documents.highlights，用 type='manual' 区分并保留颜色。
  // target 区分原文与译文：两者互不影响，各自按所选文字定位。
  async addHighlight(docId,input={}){
    const result=this.addHighlights(docId,{segments:[input],color:input.color});
    return {...result,added:result.added[0]};
  }
  addHighlights(docId,input){
    const added=this.makeHighlights(docId,input);
    let spans=this.highlights(docId);
    for(const item of added){
      spans=spans.filter(old=>!(old.type==='manual'&&old.blockId===item.blockId&&old.quote===item.quote&&(old.target??'source')===item.target&&(!old.anchor||!item.anchor||JSON.stringify(old.anchor)===JSON.stringify(item.anchor))&&(!old.rects||!item.rects||JSON.stringify(old.rects)===JSON.stringify(item.rects))));
      spans.push(item);
    }
    if(spans.length>2000)throw new Error('当前文献高亮记录过多，请先移除部分标记。');
    this.setHighlights(docId,spans);return {spans:this.highlights(docId),added};
  }
  makeHighlights(docId,{segments,color}={}){
    const doc=this.get(docId);
    if(!Array.isArray(segments)||!segments.length||segments.length>100)throw new Error('请选中 1–100 个段落内的文字。');
    const created=now(),added=[];let selectedChars=0;
    // Validate every fragment before saving any of them.
    for(const part of segments){
      const text=String(part.quote??'').replace(/\s+/g,' ').trim();selectedChars+=text.length;
      if(!text)throw new Error('请先选中要标注的文字。');
      if(text.length>4000||selectedChars>32000)throw new Error('选区过长，请分次高亮。');
      const blockId=baseBlockId(String(part.block_id??''));
      if(blockId&&!this.one('SELECT id FROM blocks WHERE id=? AND doc_id=?',[blockId,docId]))throw new Error('段落已变化，请重新选择。');
      const page=Number.isInteger(part.page)?part.page:1;if(page<1||page>Math.max(1,doc.pages))throw new Error('页码不正确。');
      const tone=String(color??part.color??'');
      const item={blockId:blockId||`page:${page}`,type:'manual',quote:text,color:/^#[0-9a-f]{6}$/i.test(tone)?tone:'#ffe58a',page,target:part.target==='translation'?'translation':'source',created};
      if(part.anchor){
        const a=part.anchor;
        if(typeof a.renderId!=='string'||baseBlockId(a.renderId)!==blockId||!Number.isInteger(a.start)||!Number.isInteger(a.end)||a.start<0||a.end<=a.start||a.end>16000||!/^\d{1,5}:[0-9a-f]{8}$/.test(String(a.textHash??'')))throw new Error('选区定位已失效，请重新选择文字。');
        item.anchor={renderId:a.renderId,start:a.start,end:a.end,textHash:a.textHash};
      }
      const sources=normalizeSourceAnchors(part.sources).filter(a=>a.page<=doc.pages);
      if(item.target==='source'&&sources.length)item.sources=sources;
      if(part.rects){
        if(!Array.isArray(part.rects)||part.rects.length>400||!part.rects.length)throw new Error('PDF 选区范围不正确。');
        item.rects=part.rects.map(r=>{if(!Array.isArray(r)||r.length!==4||r.some(n=>!Number.isFinite(n)||n<0||n>1)||r[2]<=0||r[3]<=0||r[0]+r[2]>1.001||r[1]+r[3]>1.001)throw new Error('PDF 选区范围不正确。');return r;});
      }
      added.push(item);
    }
    return added;
  }

  rebindAnnotation(docId,item,segment){
    const doc=this.get(docId);
    const [placement]=this.makeHighlights(docId,{segments:[segment]});
    const rawId=baseBlockId(segment.block_id);
    const block=rawId&&this.one('SELECT id,page FROM blocks WHERE id=? AND doc_id=? AND page=?',[rawId,docId,segment.page]);
    if(!block)throw new Error('请在重排正文或译文中圈选关联位置。');
    const missing=()=>{throw new Error('此标记已变化，请重新打开标记核对。');};
    if(item.kind==='note'){
      const note=this.one('SELECT needs_review FROM notes WHERE id=? AND doc_id=?',[item.id,docId]);
      if(!note?.needs_review)missing();
      this.db.run('UPDATE notes SET block_id=?,page=?,anchor_quote=?,needs_review=0 WHERE id=? AND doc_id=?',[block.id,block.page,placement.quote,item.id,docId]);
    }else if(item.kind==='highlight'){
      const spans=this.highlights(docId);
      const index=spans.findIndex(s=>s.type==='manual'&&s.blockId.startsWith('unresolved:')&&s.blockId===item.id&&s.quote===item.quote&&s.created===item.created);
      if(index<0)missing();
      const old=spans[index];
      if((old.target??'source')!==placement.target)throw new Error('请圈选与原标记相同语言的文字。');
      spans[index]={...placement,color:old.color,created:old.created,originalQuote:old.originalQuote??old.quote};
      this.db.run('UPDATE documents SET highlights=? WHERE id=?',[JSON.stringify(spans),docId]);
    }else if(item.kind==='question'){
      const conversation=this.setting('readingQA.conversation.'+docId);
      const row=conversation&&this.one('SELECT a.anchor FROM reading_qa_anchors a JOIN research_turns t ON t.id=a.turn_id WHERE t.conversation_id=? AND a.turn_id=?',[conversation,item.id]);
      const old=row&&JSON.parse(row.anchor);
      if(!old?.unresolved)missing();
      const anchor=normalizeQuestionAnchor(segment,doc.pages);
      if(!anchor||anchor.target!==old.target)throw new Error('请圈选与原标记相同语言的文字。');
      return this.transaction(()=>{
        this.db.run('UPDATE reading_qa_anchors SET anchor=? WHERE turn_id=?',[JSON.stringify({...anchor,originalQuote:old.originalQuote??old.quote}),item.id]);
        this.db.run('UPDATE notes SET block_id=?,page=?,anchor_quote=?,needs_review=0 WHERE id=? AND doc_id=?',[block.id,block.page,anchor.quote,'qa-'+item.id,docId]);
      });
    }else missing();
    this.flush();
  }

  removeHighlight(docId,{block_id,quote,page}={}){
    this.get(docId);
    const blockId=baseBlockId(String(block_id??''));const text=String(quote??'').replace(/\s+/g,' ').trim();
    const spans=this.highlights(docId).filter(s=>!(s.type==='manual'&&s.blockId===(blockId||`page:${page??1}`)&&(!text||s.quote===text)));
    this.setHighlights(docId,spans);
    return this.highlights(docId);
  }
  remove(docId){const file=this.file(docId);this.db.run('DELETE FROM documents WHERE id=?',[docId]);this.flush();fs.rmSync(file,{force:true});fs.rmSync(path.join(this.root,'figures',docId),{recursive:true,force:true});fs.rmSync(path.join(this.root,'captures',docId),{recursive:true,force:true});fs.rmSync(path.join(this.root,'page-layout',docId),{recursive:true,force:true});}
  figureDir(docId){return path.join(this.root,'figures',docId);}
  saveFigure(docId,dataUrl){
    this.get(docId);
    const match=/^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl??''));if(!match)throw new Error('图片数据格式不正确。');
    const bytes=Buffer.from(match[1],'base64');if(!bytes.length||bytes.length>8*1024*1024)throw new Error('图片大小超出限制。');
    const dir=this.figureDir(docId);fs.mkdirSync(dir,{recursive:true});const name=`${id()}.png`;fs.writeFileSync(path.join(dir,name),bytes);return name;
  }
  readFigure(docId,name){
    const safe=/^[0-9a-f-]{36}\.png$/.test(String(name??''));if(!safe)throw new Error('图片名称不正确。');
    const file=path.join(this.figureDir(docId),name);if(!fs.existsSync(file))throw new Error('图片不存在。');return fs.readFileSync(file);
  }
  setting(key,fallback=null){const row=this.one('SELECT value FROM settings WHERE key=?',[key]);return row?JSON.parse(row.value):fallback;}
  setSetting(key,value){this.db.run('INSERT OR REPLACE INTO settings VALUES(?,?)',[key,JSON.stringify(value)]);this.flush();}
  cacheGet(key){return this.one('SELECT text FROM translations WHERE cache_key=?',[key])?.text??null;}
  cacheSet(key,docId,text){this.db.run('INSERT OR REPLACE INTO translations VALUES(?,?,?,?)',[key,docId,text,now()]);
    // Only recomputable translations may wait. A normal save or close flushes everything.
    if(!this.cacheTimer)this.cacheTimer=setTimeout(()=>{
      try{this.flush();}catch(error){console.warn('译文缓存写入失败',error.code);}
    },350);
  }
  exportMarkdown(docId){const d=this.get(docId);return `# ${d.title}\n\n标签：${d.tags||'无'}\n\n`+this.notes(docId).map(n=>`## 第 ${n.page} 页\n\n${n.quote?'> '+n.quote.replace(/\n/g,'\n> ')+'\n\n':''}${n.content}\n`).join('\n');}
  close(){this.flush();this.db.close();}
}

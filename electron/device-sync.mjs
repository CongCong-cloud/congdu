import {exchangeEvidence} from './evidence-server.mjs';
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import crypto from 'node:crypto';
import {open,seal,toBase64,connectionCode} from './sync-protocol.mjs';
import {captureDocuments,mergeDocument,rememberApplied,validateDocument,SYNC_FIELDS} from './sync-merge.mjs';
const hashPattern=/^[a-f0-9]{64}$/;const CHUNK=512*1024,MAX_PDF=100*1024*1024;
export class DeviceSyncServer{
  constructor({library,protect,unprotect,onChange=()=>{},study=()=>null,onStudyChange=()=>{},port=23124,host='0.0.0.0'}){
    this.library=library;this.protect=protect;this.unprotect=unprotect;this.onChange=onChange;this.port=port;this.host=host;this.server=null;this.replays=new Map();this.lastSync=null;this.lastError='';
    this.study=study;this.onStudyChange=onStudyChange;
    this.device=library.setting('deviceSyncId')||crypto.randomUUID();if(!library.setting('deviceSyncId'))library.setSetting('deviceSyncId',this.device);
    this.state=library.setting('deviceSyncState')||{};this.uploads=path.join(library.root,'device-sync-incoming');fs.mkdirSync(this.uploads,{recursive:true});
  }
  addresses(){return [...new Set(Object.values(os.networkInterfaces()).flat().filter(n=>n&&n.family==='IPv4'&&!n.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address)).map(n=>n.address))].sort((a,b)=>Number(b.startsWith('192.168.'))-Number(a.startsWith('192.168.')));}
  status(){return {enabled:!!this.server,addresses:this.addresses(),port:this.port,lastSync:this.lastSync,lastError:this.lastError,device:this.device};}
  async start(){
    if(this.server)return this.status();
    const stored=this.library.setting('deviceSyncKey');this.key=stored?this.unprotect(stored):toBase64(crypto.randomBytes(32));
    if(!stored)this.library.setSetting('deviceSyncKey',this.protect(this.key));
    const server=http.createServer((req,res)=>this.handle(req,res));server.requestTimeout=30000;server.headersTimeout=10000;server.maxConnections=16;
    await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(this.port,this.host,resolve);});this.server=server;this.port=server.address().port;this.library.setSetting('deviceSyncEnabled',true);return this.status();
  }
  async stop(){if(this.server){const s=this.server;this.server=null;s.closeAllConnections?.();await new Promise(resolve=>s.close(resolve));}this.library.setSetting('deviceSyncEnabled',false);return this.status();}
  close(){this.server?.closeAllConnections?.();this.server?.close();this.server=null;}
  code(){if(!this.server)throw Error('请先开启手机同步');const addresses=this.addresses();if(!addresses.length)throw Error('未找到局域网地址，请连接 Wi-Fi');return connectionCode({v:1,id:this.device,addresses,port:this.port,key:this.key});}
  async rotate(){await this.stop();this.library.setSetting('deviceSyncKey',this.protect(toBase64(crypto.randomBytes(32))));return this.start();}
  capture(){
    const docs=this.library.list().filter(d=>(d.source_type||'pdf')==='pdf'&&fs.existsSync(this.library.file(d.id))).map(d=>({...d,notes:this.library.notes(d.id),highlights:this.library.highlights(d.id)}));
    const retained=this.library.trashList().map(d=>d.hash);
    const wire=captureDocuments(docs,this.state,this.device,Date.now(),retained);this.library.setSetting('deviceSyncState',this.state);return {device:this.device,documents:wire,excluded:[...new Set([...(this.state.hiddenDocs||[]),...retained])],studySync:!!this.study()};
  }
  apply(documents,freshHashes=[]){
    if(!Array.isArray(documents)||documents.length>5000)throw Error('文献清单超出范围');documents.forEach(validateDocument);
    const current=new Map(this.capture().documents.map(d=>[d.hash,d]));const fresh=new Set(freshHashes),changes=[];
    for(const incoming of documents){const local=this.library.one('SELECT * FROM documents WHERE hash=?',[incoming.hash]);if(!local||this.library.inTrash(local.id)||this.state.hiddenDocs?.includes(incoming.hash))continue;const merged=mergeDocument(fresh.has(incoming.hash)?null:current.get(incoming.hash),incoming,this.state);if(merged)changes.push({local,merged});}
    this.library.transaction(()=>{
      for(const {local,merged} of changes){
        const fields=SYNC_FIELDS.map(k=>merged.fields[k].value);this.library.db.run('UPDATE documents SET title=?,tags=?,favorite=?,page=?,pages=? WHERE id=?',[...fields,merged.pages,local.id]);
        const blocks=this.library.blocks(local.id);
        for(const note of merged.notes){const existing=this.library.one('SELECT doc_id FROM notes WHERE id=?',[note.id]);if(existing&&existing.doc_id!==local.id)throw Error('笔记标识与其他文献冲突');const match=blocks.find(b=>b.page===note.page&&note.quote&&b.text.includes(note.quote));this.library.db.run('INSERT OR REPLACE INTO notes(id,doc_id,block_id,page,quote,content,color,created) VALUES(?,?,?,?,?,?,?,?)',[note.id,local.id,match?.id||null,note.page,note.quote,note.content,note.color,note.created||new Date().toISOString()]);}
        const automatic=this.library.highlights(local.id).filter(s=>s.type!=='manual');
        const highlights=merged.highlights.map(s=>{const match=blocks.find(b=>b.page===s.page&&(s.target==='translation'?s.sourceQuote&&b.text.includes(s.sourceQuote.slice(0,100)):b.text.includes(s.quote)));return {...s,blockId:match?.id||'page:'+s.page,...(match&&s.target!=='translation'?{anchor:{renderId:match.id,start:match.text.indexOf(s.quote),end:match.text.indexOf(s.quote)+s.quote.length}}:{})};});
        this.library.db.run('UPDATE documents SET highlights=? WHERE id=?',[JSON.stringify([...automatic,...highlights]),local.id]);rememberApplied(this.state,merged);
      }
      this.library.db.run('INSERT OR REPLACE INTO settings(key,value) VALUES(?,?)',['deviceSyncState',JSON.stringify(this.state)]);
    });this.onChange();return this.capture();
  }
  getFile(hash){if(!hashPattern.test(hash))throw Error('文件标识不正确');const d=this.library.one('SELECT id FROM documents WHERE hash=?',[hash]);if(!d)throw Error('文献不存在');return this.library.file(d.id);}
  async command(message){
    switch(message.action){
      case 'evidence-exchange':return exchangeEvidence(this.library,message);
      case 'manifest':return this.capture();
      case 'merge':return this.apply(message.documents);
      case 'study-read':return this.study()?.syncPage(message.after)??{cards:[],next:null};
      case 'study-write':{
        const result=this.study()?.applyStudySync(message.cards)??{changed:0};
        if(result.changed)this.onStudyChange();
        return result;
      }
      case 'file-info':{const file=this.getFile(message.hash);return {bytes:fs.statSync(file).size};}
      case 'file-read':{const file=this.getFile(message.hash),size=fs.statSync(file).size,offset=Number(message.offset);if(!Number.isInteger(offset)||offset<0||offset>size)throw Error('文件偏移不正确');const buffer=Buffer.alloc(Math.min(CHUNK,size-offset)),fd=fs.openSync(file,'r');let count;try{count=fs.readSync(fd,buffer,0,buffer.length,offset);}finally{fs.closeSync(fd);}return {offset,data:buffer.subarray(0,count).toString('base64'),bytes:size};}
      case 'file-status':{if(!hashPattern.test(message.hash))throw Error('文件标识不正确');const file=path.join(this.uploads,message.hash+'.part');return {offset:fs.existsSync(file)?fs.statSync(file).size:0};}
      case 'file-write':{
        if(!hashPattern.test(message.hash)||typeof message.data!=='string'||message.data.length>CHUNK*1.4||!Number.isInteger(message.offset)||message.offset<0||!Number.isInteger(message.bytes)||message.bytes<1||message.bytes>MAX_PDF)throw Error('文件分块格式不正确');
        const file=path.join(this.uploads,message.hash+'.part'),data=Buffer.from(message.data,'base64'),size=fs.existsSync(file)?fs.statSync(file).size:0;
        if(data.length>CHUNK||message.offset+data.length>message.bytes)throw Error('文件分块超出范围');
        if(message.offset===size)fs.appendFileSync(file,data);else if(message.offset>size)throw Error('文件分块缺失，请重试');else{const saved=fs.readFileSync(file).subarray(message.offset,message.offset+data.length);if(!saved.equals(data))throw Error('重传分块不一致，请重新同步');}
        return {offset:fs.statSync(file).size};
      }
      case 'file-finish':{
        const doc=validateDocument(message.document),file=path.join(this.uploads,doc.hash+'.part');if(!fs.existsSync(file))throw Error('文件尚未上传');
        if(this.state.hiddenDocs?.includes(doc.hash)||this.library.trashList().some(d=>d.hash===doc.hash)){fs.rmSync(file,{force:true});return {ignored:true};}
        const bytes=fs.readFileSync(file);if(bytes.length>MAX_PDF||crypto.createHash('sha256').update(bytes).digest('hex')!==doc.hash){fs.rmSync(file,{force:true});throw Error('PDF 校验失败，请重试');}
        const existing=this.library.one('SELECT id FROM documents WHERE hash=?',[doc.hash]),imported=this.library.importFile(file);
        if(!existing)this.library.db.run('UPDATE documents SET filename=? WHERE id=?',[path.basename(doc.filename.replaceAll('\\','/')),imported.id]);
        this.apply([doc],existing?[]:[doc.hash]);fs.rmSync(file,{force:true});return {ok:true};
      }
      default:throw Error('未知同步操作');
    }
  }
  async handle(req,res){
    res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json');
    if(req.method!=='POST'||req.url!=='/sync'){res.writeHead(404);res.end('{}');return;}
    try{
      const chunks=[];let length=0;for await(const chunk of req){length+=chunk.length;if(length>8*1024*1024)throw Error('同步数据超出范围');chunks.push(chunk);}
      const packet=JSON.parse(Buffer.concat(chunks).toString('utf8')),message=await open(packet,this.key,this.device);
      if(!message||Math.abs(Date.now()-message.at)>300000||typeof message.requestId!=='string'||this.replays.has(packet.iv))throw Error('同步请求已过期，请重试');
      for(const [key,at] of this.replays)if(Date.now()-at>600000)this.replays.delete(key);this.replays.set(packet.iv,Date.now());
      let reply;try{reply={ok:true,data:await this.command(message),requestId:message.requestId};this.lastSync=new Date().toISOString();this.lastError='';}catch(e){this.lastError=e.message;reply={ok:false,error:e.message,requestId:message.requestId};}
      res.end(JSON.stringify(await seal(reply,this.key,this.device)));
    }catch(_){res.writeHead(401);res.end('{"error":"设备未配对、请求过期或数据无效"}');}
  }
}

import http from 'node:http';
import crypto from 'node:crypto';
import {ConnectorStore} from './connector-store.mjs';
const sha=s=>crypto.createHash('sha256').update(s).digest('hex');
const extensionOrigin=value=>/^(?:chrome-extension:\/\/[a-p]{32}|moz-extension:\/[\da-f-]{36})$/.test(value??'');
const idString=v=>typeof v==='string'&&v.length<=120&&/^[\w-]+$/.test(v);
export class ConnectorServer{
 constructor({library,onChange=()=>{},onError=null,port=23120,version='0.8.9'}){this.log=onError;this.library=library;this.port=port;this.version=version;this.store=new ConnectorStore(library,onChange);this.pairCode=null;this.expires=0;this.attempts=0;this.error='';}
 status(){return {running:!!this.server?.listening,port:this.port,error:this.error,version:this.version,clients:this.library.setting('connector.clients',[]).map(({hash,...rest})=>rest)};}
 beginPairing(){this.pairCode=String(crypto.randomInt(100000,1000000));this.expires=Date.now()+300000;this.attempts=0;return {...this.status(),code:this.pairCode,expires:this.expires};}
 revoke(id){this.library.setSetting('connector.clients',this.library.setting('connector.clients',[]).filter(c=>c.id!==id));return this.status();}
 async start(){if(this.server)return this.status();this.server=http.createServer((req,res)=>void this.route(req,res));this.server.requestTimeout=120000;this.server.headersTimeout=10000;this.server.maxConnections=16;
  await new Promise(resolve=>{this.server.once('error',e=>{this.error=e.code==='EADDRINUSE'?'采集端口 23120 已被占用，请关闭其他聪读实例后重新打开。':'浏览器采集服务无法启动。';resolve();});this.server.listen(this.port,'127.0.0.1',()=>{this.port=this.server.address().port;resolve();});});return this.status();
 }
 close(){this.server?.closeAllConnections();this.server?.close();this.server=null;}
 async read(req,max=4*1024*1024){if(Number(req.headers['content-length'])>max)throw Object.assign(new Error('采集内容过大。'),{status:413});const chunks=[];let size=0;for await(const c of req){size+=c.length;if(size>max)throw Object.assign(new Error('采集内容过大。'),{status:413});chunks.push(c);}return Buffer.concat(chunks);}
 async route(req,res){
  const reply=(status,value)=>{if(res.destroyed)return;res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Zotero-Version','8.0.0');res.setHeader('X-Congdu-Version',this.version);res.end(JSON.stringify(value));};
  try{
   if(req.headers.host!==`127.0.0.1:${this.port}`)return reply(403,{error:'请求地址不允许。'});
   const origin=req.headers.origin||req.headers['x-congdu-origin'];if(!extensionOrigin(origin))return reply(403,{error:'仅允许配套浏览器扩展访问。'});
   res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');res.setHeader('Access-Control-Allow-Headers','Content-Type, X-Zotero-Version, X-Zotero-Connector-API-Version, X-Congdu-Token, X-Congdu-Origin, X-Metadata');res.setHeader('Access-Control-Expose-Headers','X-Zotero-Version, X-Congdu-Version');res.setHeader('Access-Control-Allow-Private-Network','true');
   if(req.method==='OPTIONS'){res.statusCode=204;res.end();return;}
   const u=new URL(req.url,`http://127.0.0.1:${this.port}`);
   if(req.method==='GET'&&u.pathname==='/congdu/status')return reply(200,{app:'Congdu',version:this.version});
   if(req.method!=='POST'&&req.method!=='GET')return reply(405,{error:'不支持的请求方法。'});
   if(u.pathname==='/congdu/pair'&&req.method==='POST'){
    const data=JSON.parse((await this.read(req,4096)).toString());this.attempts++;
    if(!this.pairCode||Date.now()>this.expires||this.attempts>5||String(data.code)!==this.pairCode)return reply(403,{error:'配对码不正确、已过期或尝试过多，请在聪读中重新生成。'});
    const token=crypto.randomBytes(32).toString('hex'),clients=this.library.setting('connector.clients',[]).filter(c=>c.origin!==origin);clients.push({id:crypto.randomUUID(),hash:sha(token),origin,name:String(data.name||'浏览器').slice(0,100),created:new Date().toISOString()});this.library.setSetting('connector.clients',clients.slice(-10));this.pairCode=null;return reply(200,{token,app:'Congdu',version:this.version});
   }
   const token=String(req.headers['x-congdu-token']??'');if(!/^[\da-f]{64}$/.test(token)||!this.library.setting('connector.clients',[]).some(c=>c.origin===origin&&c.hash===sha(token)))return reply(403,{error:'尚未与聪读配对，请右键扩展图标，打开“选项”并输入聪读中的配对码。'});
   if(!u.pathname.startsWith('/connector/'))return reply(404,{error:'接口不存在。'});
   const method=u.pathname.slice('/connector/'.length),binary=['saveAttachment','saveStandaloneAttachment'].includes(method);
   const raw=await this.read(req,binary?100*1024*1024:method==='saveSingleFile'?45*1024*1024:4*1024*1024);
   const data=binary?{}:raw.length?JSON.parse(raw.toString('utf8')):{};
   let result;
   switch(method){
    case 'ping':result={prefs:{downloadAssociatedFiles:true,automaticSnapshots:true,reportActiveURL:false,supportsTagsAutocomplete:true,canUserAddNote:true,googleDocsAddAnnotationEnabled:false,googleDocsCitationExplorerEnabled:false},app:'Congdu'};break;
    case 'getSelectedCollection':result=this.store.selected();break;
    case 'saveItems':result=this.store.saveItems(data);break;
    case 'saveSnapshot':result=this.store.snapshot(data);break;
    case 'saveSingleFile':result=this.store.singleFile(data);break;
    case 'saveAttachment':case 'saveStandaloneAttachment':{
     const sessionID=u.searchParams.get('sessionID');if(!idString(sessionID))throw new Error('采集会话标识不正确。');
     let metadata;try{metadata=JSON.parse(String(req.headers['x-metadata']??''));}catch{throw new Error('附件信息无效。');}
     if(typeof metadata.title==='string'&&metadata.title.startsWith('=?UTF-8?Q?')){try{const encoded=metadata.title.replace(/^=\?UTF-8\?Q\?/i,'').replace(/\?=$/,'').replace(/_/g,' ');metadata.title=Buffer.from(encoded.replace(/=([\da-f]{2})/gi,(_,h)=>String.fromCharCode(parseInt(h,16))),'binary').toString('utf8');}catch{metadata.title='附件';}}
     result=this.store.attach({sessionID},raw,metadata,method==='saveStandaloneAttachment');break;
    }
    case 'updateSession':result=this.store.update(data);break;
    case 'hasAttachmentResolvers':result=false;break;
    case 'getRecognizedItem':result=null;break;
    case 'getClientHostnames':result=[];break;
    case 'delaySync':result={};break;
    case 'sessionProgress':result={done:true,items:[]};break;
    default:return reply(404,{error:'此功能尚不由聪读提供。'});
   }
   reply(['saveItems','saveSnapshot','saveAttachment','saveStandaloneAttachment','saveSingleFile'].includes(method)?201:200,result);
  }catch(e){const message=e instanceof SyntaxError?'采集请求格式不正确。':e.message||'保存失败，请重试。';try{this.log?.(new URL(req.url,'http://127.0.0.1').pathname,message);}catch{}reply(e.status||400,{error:message});}
 }
}

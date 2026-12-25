import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';

// One encrypted file per paper, outside library exports and device sync.
export function readerDrafts(root,crypto,delay=250,category='drafts'){
  const valid=v=>category==='plans'?Number.isInteger(v?.from)&&v.from>=1&&Number.isInteger(v.to)&&v.to>=v.from&&typeof v.captions==='boolean':
    category==='session'?typeof v?.id==='string'&&Array.isArray(v.tabs):typeof v?.noteText==='string'&&typeof v.question==='string';
  const dir=path.join(root,'reader-'+category),pending=new Map();
  function file(id){
    if(typeof id!=='string'||!id||id.length>200)throw Error('无效的文献编号');
    return path.join(dir,createHash('sha256').update(id).digest('hex')+'.bin');
  }
  function read(id){
    const dest=file(id);
    if(pending.has(id))return pending.get(id).value;
    if(!fs.existsSync(dest))return null;
    const data=JSON.parse(crypto.decryptString(fs.readFileSync(dest)));
    if(data.id!==id||data.v!==1||!valid(data.value))throw Error('草稿格式错误');
    return data.value;
  }
  function flush(id){
    const item=pending.get(id);
    if(!item)return;
    clearTimeout(item.timer);
    pending.delete(id);
    const dest=file(id),tmp=dest+'.'+randomUUID()+'.tmp';
    try{
      if(item.value===null)fs.rmSync(dest,{force:true});
      else{
        if(!crypto.isEncryptionAvailable())throw Error('本机加密不可用');
        const bytes=crypto.encryptString(JSON.stringify({id,v:1,value:item.value}));
        fs.mkdirSync(dir,{recursive:true});
        fs.writeFileSync(tmp,bytes,{flag:'wx'});
        fs.renameSync(tmp,dest);
      }
      item.resolve(true);
    }catch(e){item.reject(e);try{fs.rmSync(tmp,{force:true});}catch{}}
  }
  function put(id,value){
    file(id);
    if(value!==null&&(!valid(value)||Buffer.byteLength(JSON.stringify(value))>1024*1024))throw Error('草稿格式无效或超过 1 MB');
    let item=pending.get(id);
    if(!item){
      item={};
      item.done=new Promise((resolve,reject)=>Object.assign(item,{resolve,reject}));
      pending.set(id,item);
      item.timer=setTimeout(()=>flush(id),delay);
    }
    item.value=value;
    if(value===null||delay===0)flush(id);
    return item.done;
  }
  return {read,put,flushAll(){for(const id of pending.keys())flush(id);}};
}

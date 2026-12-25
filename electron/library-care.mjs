import fs from 'node:fs/promises';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';

async function digest(file,signal){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file,{signal}))hash.update(chunk);
  return hash.digest('hex');
}
function expected(root,doc){
  if(doc.source_type!=='pdf'||!(/^[a-f0-9]{64}$/.test(doc.hash)))throw Error('文献没有有效的 PDF 校验值');
  return path.join(root,'files',doc.hash+'.pdf');
}
async function checkDirectory(root){
  const dir=path.join(root,'files');
  if((await fs.realpath(dir))!==dir)throw Error('请检查文献库 files 文件夹，不能使用链接目录。');
}
export async function inspectLibrary(lib,{deep=false,progress=()=>{},signal}={}){
  const docs=lib.all("SELECT d.id,d.title,d.hash,d.source_type,d.parser,d.error FROM documents d LEFT JOIN recycle_bin r ON d.id=r.doc_id WHERE r.doc_id IS NULL AND d.source_type='pdf'");
  const root=await fs.realpath(lib.root),issues=[];
  let checked=0;
  if(docs.length)await checkDirectory(root);
  progress({checked,total:docs.length});
  for(const doc of docs){
    signal?.throwIfAborted();
    let kind;
    try{
      const file=expected(root,doc),stat=await fs.lstat(file);
      if(!stat.isFile())kind='异常路径';
      else if(!stat.size)kind='空文件';
      else if(deep&&await digest(file,signal)!==doc.hash)kind='校验不符';
      else if(doc.error)kind='解析异常';
      else if(doc.parser==='pending')kind='待解析';
    }catch(error){
      signal?.throwIfAborted();
      kind=error.code==='ENOENT'?'缺少 PDF':'读取失败';
    }
    if(kind)issues.push({id:doc.id,title:doc.title,kind});
    checked++;
    if(deep||checked%20===0||checked===docs.length)progress({checked,total:docs.length});
  }
  return {checked,issues,deep};
}
export async function restoreMissing(lib,id,source){
  const doc=lib.get(id),root=await fs.realpath(lib.root);
  if(lib.inTrash(id))throw Error('请先从回收站恢复文献');
  const dest=expected(root,doc);
  await checkDirectory(root);
  const tmp=dest+'.'+randomUUID()+'.tmp';
  try{
    await fs.copyFile(source,tmp,fs.constants.COPYFILE_EXCL);
    if(await digest(tmp)!==doc.hash)throw Error('校验值不匹配，请选择导入时的同一份 PDF。');
    if(lib.get(id).hash!==doc.hash||lib.inTrash(id))throw Error('文献已经变化，请重新检查。');
    await checkDirectory(root);
    // A link creates the new name atomically and fails if a file already exists.
    await fs.link(tmp,dest);
  }catch(e){
    if(e.code==='EEXIST')throw Error('目标文件已存在，未覆盖。');
    throw e;
  }finally{await fs.rm(tmp,{force:true}).catch(()=>{});}
  return true;
}

const day=86400000;
export function backupSchedule(lib,save,clock=Date.now){
  const key='windowsBackupSchedule';
  let running=false;
  function status(){
    const current=lib.setting(key,null);
    return {running,enabled:!!current,...current};
  }
  async function run(folder,days){
    if(running)throw Error('已有定时备份正在进行。');
    if(![1,7,30].includes(days))throw Error('请选择有效的备份间隔。');
    running=true;
    try{
      const target=await fs.realpath(folder);
      if(path.relative(folder,target)!=='')throw Error('请选择真实目录作为备份位置。');
      const result=await save(target);
      const proof=await digest(path.join(result.target,'manifest.json'));
      lib.setSetting(key,{folder:target,days,last:clock(),lastPath:result.target,count:result.documents,proof});
    }finally{running=false;}
    return status();
  }
  async function tick(){
    const task=lib.setting(key,null);
    if(!task||running||clock()<task.last+day*task.days||clock()<(task.retry||0))return;
    try{
      // Do not write to a different removable drive that reused a drive letter.
      const manifest=path.join(task.lastPath,'manifest.json');
      if(await digest(manifest)!==task.proof)throw Error('上次备份清单有变化，请重新选择目录。');
      await run(task.folder,task.days);
    }
    catch(e){lib.setSetting(key,{...task,error:e.code==='ENOENT'?'找不到上次备份，请连接原磁盘或重新选择目录。':e.message,retry:clock()+3600000});}
  }
  function disable(){
    if(running)throw Error('请等待当前备份结束。');
    lib.setSetting(key,null);
    return status();
  }
  return {run,tick,status,disable};
}

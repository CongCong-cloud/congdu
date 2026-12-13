import fs from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import path from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import initSqlJs from 'sql.js';

async function digest(file){
  const hash=createHash('sha256');
  for await(const chunk of createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
function inside(root,file){
  const relative=path.relative(root,file);
  return !path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep);
}
export async function backupLibrary(library,folder){
  const root=await fs.realpath(library.root),base=await fs.realpath(folder);
  if(inside(root,base))throw Error('请选择聪读数据目录之外的文件夹');
  const created=new Date().toISOString();
  const target=path.join(base,'聪读备份-'+created.replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,6));
  const partial=target+'.partial';
  const SQL=await initSqlJs();
  library.flush();
  const docs=library.all('SELECT id,hash,source_type FROM documents');
  const copy=new SQL.Database(library.db.export());
  library.db.run('PRAGMA foreign_keys=ON');
  let bytes;
  try{
    copy.run('PRAGMA secure_delete=ON');
    copy.run('DELETE FROM settings');
    if(copy.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='connector_sessions'").length)
      copy.run('DELETE FROM connector_sessions');
    copy.run('VACUUM');
    if(copy.exec('PRAGMA integrity_check')[0].values[0][0]!=='ok')throw Error('数据库完整性检查未通过');
    bytes=copy.export();
  }finally{copy.close();}
  const files=[];
  async function save(relative,expected){
    const from=path.join(root,relative),to=path.join(partial,relative);
    if(!inside(root,from)||!inside(partial,to)||!inside(root,await fs.realpath(from)))throw Error('文件超出文献库目录');
    if(!(await fs.lstat(from)).isFile())throw Error('不支持的文件类型');
    const sha256=expected||await digest(from);
    await fs.mkdir(path.dirname(to),{recursive:true});
    await fs.copyFile(from,to,fs.constants.COPYFILE_EXCL);
    if(await digest(to)!==sha256)throw Error('校验失败 '+relative);
    files.push({path:relative,sha256});
  }
  async function include(dir){
    let entries;
    try{entries=await fs.readdir(path.join(root,dir),{withFileTypes:true});}
    catch(e){if(e.code==='ENOENT')return;throw e;}
    for(const entry of entries){
      if(entry.isSymbolicLink())throw Error('备份不支持链接文件');
      const relative=path.join(dir,entry.name);
      if(entry.isDirectory())await include(relative);else await save(relative);
    }
  }
  await fs.mkdir(partial);
  try{
    const database=path.join(partial,'library.sqlite');
    await fs.writeFile(database,bytes);
    const sha256=createHash('sha256').update(bytes).digest('hex');
    if(await digest(database)!==sha256)throw Error('数据库文件校验失败');
    files.push({path:'library.sqlite',sha256});
    for(const doc of docs){
      if(!/^[a-zA-Z0-9_-]+$/.test(doc.id))throw Error('文献编号异常');
      if(doc.source_type==='pdf'){
        if(!/^[a-f0-9]{64}$/.test(doc.hash))throw Error('文献摘要异常');
        await save(path.join('files',doc.hash+'.pdf'),doc.hash);
      }
      for(const name of ['figures','captures'])await include(path.join(name,doc.id));
    }
    await fs.writeFile(path.join(partial,'manifest.json'),JSON.stringify({created,documents:docs.length,files},null,2));
    await fs.rename(partial,target);
    return {target,documents:docs.length,files:files.length};
  }catch(e){
    await fs.rm(partial,{recursive:true,force:true}).catch(()=>{});
    throw e;
  }
}

export async function restoreCopy(library,backup,folder){
  const root=await fs.realpath(library.root),base=await fs.realpath(folder),source=await fs.realpath(backup);
  if(inside(root,base)||inside(source,base))throw Error('请选择当前文献库与备份目录之外的目标位置。');
  const manifest=JSON.parse(await fs.readFile(path.join(source,'manifest.json'),'utf8'));
  if(!Array.isArray(manifest.files)||!manifest.files.length)throw Error('备份清单为空');
  const target=path.join(base,'聪读恢复-'+randomUUID()),partial=target+'.partial';
  await fs.mkdir(partial);
  try{
    const saved=new Map();
    for(const file of manifest.files){
      const relative=String(file.path).replace(/\\/g,'/');
      if(!/^(?:library\.sqlite|files\/[a-f0-9]{64}\.pdf|(?:figures|captures)\/[a-zA-Z0-9_-]+\/[^<>:"|?*\x00-\x1F]+)$/.test(relative)
        ||relative.split('/').some(part=>!part||/[. ]$/.test(part))||!/^([a-f0-9]{64})$/.test(file.sha256))throw Error('备份清单路径或摘要无效');
      const from=path.join(source,relative),to=path.join(partial,relative);
      if(!inside(source,await fs.realpath(from))||!inside(partial,to)||!(await fs.lstat(from)).isFile())throw Error('文件路径不属于备份');
      await fs.mkdir(path.dirname(to),{recursive:true});
      await fs.copyFile(from,to,fs.constants.COPYFILE_EXCL);
      if(await digest(to)!==file.sha256)throw Error('校验失败 '+relative);
      saved.set(relative,file.sha256);
    }
    const SQL=await initSqlJs(),database=path.join(partial,'library.sqlite');
    const db=new SQL.Database(await fs.readFile(database));
    try{
      if(db.exec('PRAGMA integrity_check')[0].values[0][0]!=='ok')throw Error('数据库完整性检查未通过');
      const docs=db.exec("SELECT hash,source_type FROM documents")[0]?.values||[];
      if(docs.length!==manifest.documents)throw Error('备份文献数不一致');
      for(const [hash,type] of docs)if(type==='pdf'&&saved.get('files/'+hash+'.pdf')!==hash)throw Error('备份缺少所需 PDF');
      if(db.exec('SELECT 1 FROM settings LIMIT 1').length)throw Error('备份含非预期账户配置');
      if(db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name='connector_attachments'").length){
        for(const [id,docId,old] of db.exec('SELECT id,doc_id,path FROM connector_attachments')[0]?.values||[]){
          const name=path.basename(old),file='files/'+name,capture='captures/'+docId+'/'+name;
          const relative=saved.has(capture)?capture:file;
          if(!saved.has(relative))throw Error('缺少附件 '+name);
          db.run('UPDATE connector_attachments SET path=? WHERE id=?',[path.join(target,relative),id]);
        }
        await fs.writeFile(database,db.export());
      }
    }finally{db.close();}
    await fs.rename(partial,target);
    return {target,documents:manifest.documents,files:saved.size};
  }catch(e){await fs.rm(partial,{recursive:true,force:true}).catch(()=>{});throw e;}
}


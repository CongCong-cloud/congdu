import {filterRows,annotationsMarkdown} from './annotation-export.mjs';
import {initLog,logRows,recordPage} from './reading-log.mjs';
import {initRevisions,revision,overrides,lookup} from './revisions.mjs';
import {cachedBlocks,searchBatch} from './search-batch.mjs';
import {fetchCatalog,citationLinks,termReview} from './catalog-actions.mjs';
import {inspectLibrary,restoreMissing,backupSchedule} from './library-care.mjs';
import {backupLibrary,restoreCopy} from './library-backup.mjs';
import {prompts,questions as defaultEvidenceColumns} from './evidence-core.mjs';
import {normalizeTerms} from './terms.mjs';
import {ConnectorServer} from './connector-server.mjs';
import {DeviceSyncServer} from './device-sync.mjs';
import {captureUrl} from './connector-store.mjs';
import {recognizeImage} from './ocr.mjs';
import {app,BrowserWindow,dialog,ipcMain,protocol,net,safeStorage,session,shell,clipboard} from 'electron';
import path from 'node:path';
import fs from 'node:fs';
import {readerKey} from './reader-key.mjs';
import {readerDrafts} from './reader-drafts.mjs';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFile,spawn} from 'node:child_process';
import {speakStudyText} from './study-speech.mjs';
import {readZoteroImport,saveZoteroImport} from './zotero-import.mjs';
import {createStudyDictionary} from './study-dictionary.mjs';
import crypto from 'node:crypto';
import {Library} from './library.mjs';
import {ModelClient,normalizeSettings,validateSettings,retrieve} from './models.mjs';
import {analyzeDocument} from './highlights.mjs';
import {ResearchService,collectAcrossLibrary} from './research.mjs';
import {ReadingQAService} from './reading-qa.mjs';
import {LITERATURE_SITES,searchLiterature,literatureUrl,externalUrl,mergePaper,normalizePaper} from './literature.mjs';
import {ChatGPTAuth} from './chatgpt-auth.mjs';
import {TranslationService} from './translation.mjs';
import {TranslationHighlightService} from './translation-highlights.mjs';
import {keyId,parseKeys,withKey,withoutKey,parseMemory,rememberProvider} from './model-keys.mjs';
import {EXPORT_FORMATS,buildCitations} from './citations.mjs';
import {baseBlockId} from './block-ids.mjs';
import {splitLongBlocks} from './reading-segments.mjs';
import {DOCUMENT_LAYOUT_PARSER} from './document-layout.mjs';
import {ObsidianSync} from './obsidian.mjs';
import {AgentRunner} from './agent.mjs';
import {StudyCards} from './study-review.mjs';
import {MAX_STUDY_IMPORT_BYTES} from './study-import.mjs';
import {electronGitHubFetch,GitHubUpdates} from './github-updates.mjs';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
app.setName('聪读');
// Retain the 0.1 data location so renaming never hides an existing library.
app.setPath('userData',path.resolve(process.env.CONGDU_DATA_DIR||process.env.PAPERDESK_DATA_DIR||path.join(app.getPath('appData'),'PaperDesk')));
protocol.registerSchemesAsPrivileged([{scheme:'paperdesk',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
const devUrl=process.env.PAPERDESK_DEV==='1'?'http://127.0.0.1:5173':null;
// Obsidian 里的 congdu://open?doc=…&block=…&page=… 链接由系统唤起本应用。
if(!process.env.CONGDU_DATA_DIR&&!process.env.PAPERDESK_DATA_DIR){
  if(process.defaultApp)app.setAsDefaultProtocolClient('congdu',process.execPath,[path.resolve(root,'electron','main.mjs')]);
  else app.setAsDefaultProtocolClient('congdu');
}
let win,library,client,chatgpt,research,readingQA,translator,translationHighlights,connector,obsidian,agent,deviceSync,studyCards,updates;let parserProcess=null;let pendingLink=null;let applyingUpdate=false;
function parseCongduLink(raw){
  try{
    const url=new URL(String(raw??'').trim());
    if(url.protocol!=='congdu:')return null;
    const doc=url.searchParams.get('doc')||'';
    if(!doc)return null;
    return {doc,block:url.searchParams.get('block')||'',page:Number(url.searchParams.get('page')||0)||0};
  }catch{return null;}
}
function focusMain(){if(!win)return;if(win.isMinimized())win.restore();win.show();win.focus();}
function routeCongduLink(raw){
  const target=parseCongduLink(raw);
  if(!target)return false;
  focusMain();
  if(win&&!win.webContents.isLoading())win.webContents.send('congdu:open',target);
  else pendingLink=target;
  return true;
}
const translationConfig=()=>({...readConfig(),localTerms:library.setting('learningPrefs',{}).terms});
const readConfig=()=>{const config=normalizeSettings(library.setting('model',{}));if(config.provider==='chatgpt')config.accountId=chatgpt?.status().activeId??'';return config;};
// 密钥按「服务 + 地址」分别保存：切换服务只切换当前使用的那把，不会把别的服务踢掉。
function readKeyMap(){
  const map=parseKeys(library.setting('modelKeys'));
  const legacy=library.setting('modelKey');
  if(legacy&&!map[keyId(readConfig())]){map[keyId(readConfig())]=legacy;library.setSetting('modelKeys',JSON.stringify(map));}
  return map;
}
function encryptedKeyFor(config=readConfig()){return readKeyMap()[keyId(config)]??'';}
function readKey(config=readConfig()){const encrypted=encryptedKeyFor(config);if(!encrypted)return '';try{return safeStorage.decryptString(Buffer.from(encrypted,'base64'));}catch{throw new Error('密钥无法解密，请在模型设置中重新填写。');}}
function providerMemory(){return parseMemory(library.setting('providerMemory'));}
function settingsPayload(config=readConfig()){return {...config,hasKey:!!encryptedKeyFor(config),remembered:providerMemory()};}
function boundedString(value,max=100){if(typeof value!=='string'||!value||value.length>max)throw new Error('请求参数格式不正确。');return value;}
function handle(channel,fn){ipcMain.handle(channel,async(event,...args)=>{
  const source=event.senderFrame?.url??'';
  if(event.sender!==win?.webContents||!source.startsWith(devUrl?devUrl+'/':'paperdesk://app/'))throw new Error('请求来源不允许。');
  try{return {ok:true,data:await fn(...args)};}catch(error){console.error(`[${channel}] ${error.message}`);return {ok:false,error:error.message||'操作失败，请重试。'};}
});}
function pythonRun(args,{timeout=3000}={}){
  return new Promise((resolve,reject)=>{
    const executable=process.env.PAPERDESK_PYTHON||'py';
    const child=spawn(executable,args,{windowsHide:true,stdio:['ignore','pipe','pipe'],env:{...process.env,PYTHONIOENCODING:'utf-8'}});
    let out='',err='';let settled=false;
    const timer=setTimeout(()=>{child.kill();done(new Error('解析任务超时。'));},timeout);
    const done=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);error?reject(error):resolve(result);};
    child.stdout.on('data',b=>{out+=b.toString('utf8');if(out.length>30*1024*1024){child.kill();done(new Error('解析结果过大。'));}});
    child.stderr.on('data',b=>{err=(err+b.toString('utf8')).slice(-3000);});
    child.on('error',()=>done(new Error('未找到 Python。请安装 Python，或设置 PAPERDESK_PYTHON。')));
    child.on('close',code=>code===0?done(null,out):done(new Error(err.includes('No module named')?'尚未安装 Docling。请按照使用说明配置增强解析环境。':'增强解析失败，请检查 Python/Docling 安装和模型文件。')));
    if(timeout>3000)parserProcess=child;
  });
}
function registerHandlers(){
  handle('device-sync:status',()=>deviceSync.status());
  handle('device-sync:start',()=>deviceSync.start());
  handle('device-sync:stop',()=>deviceSync.stop());
  handle('device-sync:rotate',()=>deviceSync.rotate());
  handle('device-sync:pairing',()=>({code:deviceSync.code()}));
  handle('device-sync:copy-code',()=>{clipboard.writeText(deviceSync.code());return true;});
  handle('connector:status',()=>connector.status());
  handle('connector:pairing',()=>connector.beginPairing());
  handle('connector:revoke',id=>connector.revoke(boundedString(id)));
  handle('capture:fetchPdf',id=>connector.store.fetchPdf(boundedString(id)));
  handle('literature:save',items=>{
    if(!Array.isArray(items)||!items.length||items.length>50)throw new Error('请选择 1–50 条文献。');
    const papers=items.map(normalizePaper);
    const saved=papers.map(p=>{
      const doc=connector.store.ingest({
        itemType:'journalArticle',title:p.title,url:p.url,DOI:p.doi,
        date:p.published||p.year,publicationTitle:p.journal,ISSN:p.issn,
        abstractNote:p.abstract,creators:p.authors.split(',').map(name=>name.trim()).filter(Boolean).map(lastName=>({lastName}))
      },{keepExisting:true});
      return {url:p.url,id:doc.id};
    });
    connector.store.onChange();
    return saved;
  });
  handle('capture:details',id=>connector.store.details(boundedString(id)));
  handle('capture:open',url=>shell.openExternal(captureUrl(url)));
  handle('capture:download',async id=>{const attachment=connector.store.attachment(boundedString(id));const extension=path.extname(attachment.path);const name=(attachment.title||'附件').replace(/[<>:"/\\|?*]/g,'_').slice(0,150)+extension;const result=await dialog.showSaveDialog(win,{defaultPath:name});if(result.canceled)return false;fs.copyFileSync(attachment.path,result.filePath);return true;});
  let backingUp=false,scan=null,progress=null;
  handle('care:check',async deep=>{
    if(scan)throw Error('检查正在进行');
    scan=new AbortController();progress={checked:0,total:0};
    try{return await inspectLibrary(library,{deep:deep===true,progress:value=>{progress=value;},signal:scan.signal});}
    catch(e){if(scan.signal.aborted)return null;throw e;}
    finally{scan=null;progress=null;}
  });
  handle('care:cancel',()=>{scan?.abort();return true;});
  handle('care:restore',async id=>{
    id=boundedString(id);
    const choice=await dialog.showOpenDialog(win,{title:'选择与导入时完全相同的 PDF',properties:['openFile'],filters:[{name:'PDF',extensions:['pdf']}]});
    if(choice.canceled||!choice.filePaths.length)return false;
    return restoreMissing(library,id,choice.filePaths[0]);
  });
  const schedule=backupSchedule(library,async folder=>{
    if(backingUp)throw Error('已有备份正在进行');
    backingUp=true;
    try{return await backupLibrary(library,folder);}
    finally{backingUp=false;}
  });
  handle('care:status',()=>({...schedule.status(),progress}));
  handle('care:disable',()=>schedule.disable());
  handle('care:enable',async days=>{
    if(backingUp)throw Error('已有备份正在进行');
    const choice=await dialog.showOpenDialog(win,{title:'选择定期备份位置（包含回收站，文件未加密）',properties:['openDirectory','createDirectory']});
    if(choice.canceled||!choice.filePaths.length)return null;
    return schedule.run(choice.filePaths[0],days);
  });
  const due=()=>{if(!backingUp&&library)void schedule.tick().catch(e=>console.warn('定期备份未完成',e.message));};
  const initial=setTimeout(due,30000),period=setInterval(due,15*60000);
  app.once('before-quit',()=>{clearTimeout(initial);clearInterval(period);scan?.abort();});
  handle('library:backup',async()=>{
    if(backingUp)throw Error('已有备份正在进行');
    backingUp=true;
    try{
      const choice=await dialog.showOpenDialog(win,{title:'选择文献库备份位置（包含回收站，文件未加密）',properties:['openDirectory','createDirectory']});
      if(choice.canceled||!choice.filePaths.length)return null;
      return await backupLibrary(library,choice.filePaths[0]);
    }finally{backingUp=false;}
  });
  let preview=null;
  handle('library:termReview',()=>termReview(library,translationConfig()));
  handle('library:links',()=>citationLinks(library));
  handle('library:preview',async id=>{
    const paper=library.get(boundedString(id));
    const result=await fetchCatalog(paper);
    preview={...result,id,metadata:paper.metadata,token:crypto.randomUUID()};
    return {...result,token:preview.token};
  });
  handle('library:apply',token=>{
    if(!preview||preview.token!==token||library.get(preview.id).metadata!==preview.metadata||library.inTrash(preview.id))throw Error('文献信息已变化，请重新查询');
    const metadata={...JSON.parse(preview.metadata||'{}'),...preview.fields};
    library.db.run('UPDATE documents SET metadata=? WHERE id=?',[JSON.stringify(metadata),preview.id]);
    library.flush();preview=null;return true;
  });
  let restoredPath='';
  handle('library:openCopy',async()=>{
    if(!restoredPath||!fs.existsSync(path.join(restoredPath,'library.sqlite')))throw Error('请先恢复副本。');
    const child=spawn(process.execPath,app.isPackaged?[]:[root],{detached:true,stdio:'ignore',windowsHide:true,
      env:{...process.env,CONGDU_DATA_DIR:restoredPath,CONGDU_RESTORED:'1',CONGDU_CONNECTOR_PORT:'0'}});
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});
    child.unref();return true;
  });
  handle('library:restoreCopy',async()=>{
    if(backingUp)throw Error('备份或恢复正在进行');
    backingUp=true;
    try{
      const source=await dialog.showOpenDialog(win,{title:'选择自己创建的备份目录（含 manifest.json）',properties:['openDirectory']});
      if(source.canceled)return null;
      const dest=await dialog.showOpenDialog(win,{title:'选择恢复副本存放位置（将新建目录）',properties:['openDirectory','createDirectory']});
      if(dest.canceled)return null;
      const result=await restoreCopy(library,source.filePaths[0],dest.filePaths[0]);
      restoredPath=result.target;
      return result;
    }finally{backingUp=false;}
  });
  handle('library:enrich',()=>library.enrichExisting());
  handle('library:searchBatch',({ids,query})=>searchBatch(library,translationConfig(),ids,query));
  handle('library:searchBlocks',id=>splitLongBlocks(library.blocks(boundedString(id))));
  const readerRoot=library.root;
  const stores=(process.platform==='win32'?readerKey(readerRoot):Promise.resolve(safeStorage)).then(key=>{
    const drafts=readerDrafts(readerRoot,key),session=readerDrafts(readerRoot,key,200,'session'),plans=readerDrafts(readerRoot,key,0,'plans');
    app.once('before-quit',()=>{drafts.flushAll();session.flushAll();});
    return {drafts,session,plans};
  });
  stores.catch(()=>console.warn('阅读草稿加密暂不可用'));
  handle('reader:planRead',async id=>(await stores).plans.read(boundedString(id)));
  handle('reader:planWrite',async(id,plan)=>{
    id=boundedString(id);
    const {plans}=await stores;
    if(plan!==null){
      const paper=library.get(id);
      if(!paper||library.inTrash(id))throw Error('文献已移除');
      plan={from:plan.from,to:plan.to,captions:plan.captions};
    }
    return plans.put(id,plan);
  });
  handle('reader:resume',async()=>(await stores).session.read('last'));
  handle('reader:snapshot',async snapshot=>(await stores).session.put('last',snapshot));
  handle('reader:draftRead',async id=>(await stores).drafts.read(boundedString(id)));
  handle('reader:draftWrite',async(id,data)=>{
    id=boundedString(id);
    if(data!==null&&!library.get(id))throw Error('文献已移除');
    return (await stores).drafts.put(id,data);
  });
  handle('library:list',()=>library.list());
  handle('learning:read',()=>library.setting('learningPrefs',{terms:[],threshold:3}));
  handle('learning:write',(input,previous)=>{
    if(previous&&JSON.stringify(previous)!==JSON.stringify(library.setting('learningPrefs',{terms:[],threshold:3})))throw Error('学习设置已同步更新，请重新打开后修改。');
    library.setSetting('learningPrefs',{terms:normalizeTerms(input.terms),threshold:Math.min(10,Math.max(1,Math.floor(Number(input.threshold)||3)))});return true;
  });
  handle('evidence:ai',input=>client.completion(prompts(input),crypto.randomUUID(),'qa'));
  handle('draft:read',id=>library.all('SELECT data FROM evidence_drafts WHERE doc_id=?',[boundedString(id)]).map(r=>JSON.parse(r.data)));
  handle('draft:put',(id,items)=>{
    library.get(boundedString(id));
    if(!Array.isArray(items)||items.length>8)throw Error('候选数量异常');
    library.transaction(()=>{
      for(const item of items){
        const key=boundedString(item.key),value=boundedString(JSON.stringify(item),20000);
        if(!item.cell?.source?.quote||item.cell.state!=='待核对')throw Error('无效候选');
        library.db.run('INSERT OR REPLACE INTO evidence_drafts VALUES(?,?,?)',[id,key,value]);
      }
    });
    return true;
  });
  handle('draft:clear',ids=>{
    if(!Array.isArray(ids))throw Error('请指定文献');
    library.transaction(()=>{for(const id of ids)library.db.run('DELETE FROM evidence_drafts WHERE doc_id=?',[boundedString(id)]);});return true;
  });
  handle('evidence:read',()=>({
    columns:library.setting('evidenceColumns'),
    rows:Object.fromEntries(library.all('SELECT doc_id,content FROM evidence_rows').map(r=>[r.doc_id,JSON.parse(r.content)]))
  }));
  handle('evidence:write',(id,text,previous)=>{
    if(previous){
      const current=id?library.one('SELECT content FROM evidence_rows WHERE doc_id=?',[boundedString(id)])?.content??JSON.stringify({cells:{},active:false})
        :JSON.stringify(library.setting('evidenceColumns',defaultEvidenceColumns));
      if(previous!==current)throw Error('证据表已被更新，请重新打开再修改。');
    }
    const value=JSON.parse(boundedString(text,4000000));
    if(id===''){
      if(!Array.isArray(value)||!value.length||value.some(c=>!c?.id||!c.name))throw Error('问题列无效');
      library.setSetting('evidenceColumns',value);
    }else{
      library.get(boundedString(id));
      if(!value?.cells||typeof value.active!=='boolean')throw Error('文献记录无效');
      library.transaction(()=>{
        library.db.run('INSERT OR REPLACE INTO evidence_rows VALUES(?,?)',[id,text]);
        for(const key of Object.keys(value.cells))library.db.run('DELETE FROM evidence_drafts WHERE doc_id=? AND question_id=?',[id,key]);
      });
    }
    return true;
  });
  handle('evidence:export',async(format,text,kind)=>{
    if(!['md','tsv'].includes(format))throw Error('导出格式无效');
    boundedString(text,32000000);
    const result=await dialog.showSaveDialog(win,{defaultPath:(kind==='comparison'?'结论对比报告.':'跨文献证据表.')+format,filters:[{name:format==='md'?'Markdown':'制表符分隔表格',extensions:[format]}]});
    if(result.canceled)return false;
    fs.writeFileSync(result.filePath,(format==='tsv'?'\uFEFF':'')+text,'utf8');return true;
  });
  const importPaths=paths=>{
    if(!Array.isArray(paths)||!paths.length||paths.length>100)throw new Error('请一次导入 1–100 个 PDF 文件。');
    if(paths.some(file=>typeof file!=='string'||!file||file.length>32768||file.includes('\0')||!path.isAbsolute(file)))throw new Error('无法读取拖入文件的位置，请从文件资源管理器拖入本地 PDF。');
    return [...new Set(paths)].map(file=>{try{if(path.extname(file).toLowerCase()!=='.pdf')throw new Error('仅支持 PDF 文件。');return {document:library.importFile(file)};}catch(e){return {error:`${path.basename(file)}：${e.message}`};}});
  };
  handle('library:import',async()=>{const result=await dialog.showOpenDialog(win,{properties:['openFile','multiSelections'],filters:[{name:'PDF 文献',extensions:['pdf']}]});return result.canceled?[]:importPaths(result.filePaths);});
  handle('library:import-paths',importPaths);
  let zoteroDraft=null,zoteroBusy=false;
  handle('zotero:open',async()=>{
    if(zoteroBusy)throw Error('正在处理 Zotero 文献，请稍候。');
    zoteroBusy=true;
    try{
      const result=await dialog.showOpenDialog(win,{title:'选择 Zotero 数据目录',defaultPath:path.join(app.getPath('home'),'Zotero'),properties:['openDirectory']});
      if(result.canceled)return null;
      if(!fs.existsSync(path.join(result.filePaths[0],'zotero.sqlite')))throw Error('请选择包含 zotero.sqlite 的 Zotero 数据目录。');
      zoteroDraft=await readZoteroImport(result.filePaths[0],new Set(library.list().map(doc=>doc.hash)));
      const {token,collections,entries}=zoteroDraft;
      return {token,collections,entries:entries.map(({id,title,groups,state})=>({id,title,groups,state}))};
    }finally{zoteroBusy=false;}
  });
  handle('zotero:save',async input=>{
    if(zoteroBusy)throw Error('正在处理 Zotero 文献，请稍候。');
    zoteroBusy=true;
    try{
      const result=await saveZoteroImport(library,zoteroDraft,input);
      if(!result.errors.length)zoteroDraft=null;
      return result;
    }finally{zoteroBusy=false;}
  });
  handle('library:demo',()=>library.importFile(path.join(root,'assets','reading-guide.pdf')));
  handle('library:pdf',async id=>fs.promises.readFile(library.file(boundedString(id))));
  handle('library:blocks',(id)=>library.blocks(boundedString(id)));
  handle('library:correction-page',(id,page)=>library.correctionPage(boundedString(id),page));
  handle('library:save-page-correction',(id,page,blocks)=>library.savePageCorrection(boundedString(id),page,blocks));
  handle('library:rebind-annotation',(id,item,segment)=>library.rebindAnnotation(boundedString(id),item,segment));
  handle('layout:read',id=>library.readLayoutPages(boundedString(id)));
  handle('layout:read-text',id=>library.readLayoutText(boundedString(id)));
  handle('layout:save-text',(id,page)=>library.saveLayoutText(boundedString(id),page));
  handle('layout:save',(id,page,blocks)=>library.saveLayoutPage(boundedString(id),page,blocks));
  handle('layout:begin',id=>library.startLayoutJob(boundedString(id)));
  handle('layout:resuming',id=>library.layoutResuming(boundedString(id)));
  handle('layout:finish',id=>library.finishLayoutJob(boundedString(id)));
  handle('library:save-blocks',(id,blocks,pages,title)=>library.saveBlocks(boundedString(id),blocks,pages,DOCUMENT_LAYOUT_PARSER,title));
  handle('images:recognize',async({docId,dataUrl}={})=>{library.get(boundedString(docId));return recognizeImage(dataUrl);});
  handle('library:figure-save',(id,dataUrl)=>library.saveFigure(boundedString(id),dataUrl));
  handle('library:figure',(id,name)=>library.readFigure(boundedString(id),boundedString(name,80)));
  handle('library:update',(id,patch)=>library.update(boundedString(id),patch??{}));
  handle('library:remove',id=>{boundedString(id);translator?.cancelAll();client.cancelAll();return library.trash(id);});
  handle('library:trashList',()=>library.trashList());
  handle('library:restore',id=>library.restore(boundedString(id)));
  handle('library:purge',async id=>{id=boundedString(id);
    if(!library.inTrash(id))throw Error('文献不在回收站');
    const {drafts,plans}=await stores.catch(()=>({drafts:readerDrafts(readerRoot,safeStorage),plans:readerDrafts(readerRoot,safeStorage,0,'plans')}));
    await Promise.all([drafts.put(id,null),plans.put(id,null)]);
    return library.purge(id);});
  handle('parser:reparse-confirm',async id=>{const d=library.get(boundedString(id));const result=await dialog.showMessageBox(win,{type:'question',buttons:['取消','重新解析'],defaultId:0,cancelId:0,message:`重新解析“${d.title}”？`,detail:'会重新提取段落与插图，并按原页、引文和位置重新定位已有标记。无法可靠匹配的标记可在“标记核对”中重新关联。重新解析会覆盖本篇的手动页面纠错。'});return result.response===1;});
  handle('notes:list',id=>library.notes(boundedString(id)));
  handle('reading:log',(tab,docId)=>logRows(library,tab,docId));
  handle('reading:record',input=>recordPage(library,input));
  handle('notes:list-all',()=>library.allNotes());
  handle('notes:save',note=>library.saveNote(note??{}));
  handle('notes:save-answer-excerpt',input=>library.saveAnswerExcerpt({docId:input?.docId?boundedString(input.docId):undefined,conversationId:input?.conversationId?boundedString(input.conversationId):undefined,turnId:boundedString(input?.turnId),quote:input?.quote,page:input?.page}));
  handle('notes:delete',id=>library.deleteNote(boundedString(id)));
  handle('collections:list',()=>library.collections());
  handle('collections:add',input=>library.addCollection(boundedString(input?.name,40),Number(input?.sort)||0,
    input?.parent_id==null?null:boundedString(input.parent_id)));
  handle('collections:rename',input=>library.renameCollection(boundedString(input?.id),boundedString(input?.name,40)));
  handle('collections:remove',id=>library.removeCollection(boundedString(id)));
  handle('collections:set',input=>library.setDocumentCollection(boundedString(input?.doc_id),boundedString(input?.collection_id),!!input?.member));
  handle('collections:batch-add',input=>{
    if(!Array.isArray(input?.document_ids)||input.document_ids.length>10000)throw Error('文献选择格式无效。');
    return library.addDocumentsToCollection(input.document_ids.map(id=>boundedString(id)),boundedString(input.collection_id));
  });
  handle('reading:export',async({query,docId})=>{
    if(typeof query!=='string'||query.length>2000)throw Error('筛选词过长');
    if(docId)library.get(boundedString(docId));
    const rows=filterRows(logRows(library,'批注'),docId,query);
    if(!rows.length)throw Error('没有可导出的批注');
    const dest=await dialog.showSaveDialog(win,{defaultPath:'聪读批注.md',filters:[{name:'Markdown',extensions:['md']}]});
    if(dest.canceled)return 0;
    await fs.promises.writeFile(dest.filePath,annotationsMarkdown(rows),'utf8');
    return rows.length;
  });
  handle('notes:export',async(id)=>{const d=library.get(boundedString(id));const result=await dialog.showSaveDialog(win,{defaultPath:d.title.replace(/[<>:"/\\|?*]/g,'_')+'-笔记.md',filters:[{name:'Markdown',extensions:['md']}]});if(result.canceled)return false;fs.writeFileSync(result.filePath,library.exportMarkdown(id),'utf8');return true;});
  handle('models:settings',()=>settingsPayload());
  handle('models:save-settings',input=>{
    const config=validateSettings(input??{});
    translator?.cancelAll();client.cancelAll();
    // 每个服务的密钥各自保留；只有显式勾选「清除已保存的密钥」才会删掉当前服务这把。
    let keys=readKeyMap();const id=keyId(config);
    if(input.clearKey)keys=withoutKey(keys,id);
    if(typeof input.apiKey==='string'&&input.apiKey.trim()){
      if(input.apiKey.length>5000||!safeStorage.isEncryptionAvailable())throw new Error('系统密钥加密不可用，未保存密钥。');
      keys=withKey(keys,id,safeStorage.encryptString(input.apiKey.trim()).toString('base64'));
    }
    library.setSetting('modelKeys',JSON.stringify(keys));
    library.setSetting('providerMemory',JSON.stringify(rememberProvider(providerMemory(),config,!!keys[id])));
    library.setSetting('model',config);
    return settingsPayload(config);
  });
  handle('app:version',()=>app.getVersion());
  handle('updates:status',()=>updates.state);
  handle('updates:check',()=>updates.check());
  handle('updates:download',()=>updates.download());
  handle('updates:apply',applyGitHubUpdate);
  handle('updates:auto-download',enabled=>{
    if(!updates.enabled||typeof enabled!=='boolean')throw new Error('自动下载设置无效。');
    library.setSetting('autoDownloadUpdates',enabled);
    updates.set({autoDownload:enabled});
    if(enabled&&updates.state.phase==='available')void updates.download();
    return updates.state;
  });
  handle('models:list',()=>client.models());
  handle('models:translation-stats',()=>translator.stats());
  handle('models:translation-budget-status',()=>translator.budgetStatus());
  handle('models:translation-budget-limit',limit=>translator.setBudgetLimit(limit));
  handle('models:translation-budget-reset',()=>translator.resetBudget());
  handle('models:cached-translations',id=>{
    return cachedBlocks(library,translationConfig(),splitLongBlocks(library.blocks(boundedString(id))));
  });
  handle('models:cancel',requestId=>{boundedString(requestId);research?.cancel(requestId);translator?.cancel(requestId);translationHighlights?.cancel(requestId);client.cancel(requestId);});
  handle('auth:status',()=>chatgpt.status());
  handle('auth:cancel',()=>chatgpt.cancel());
  handle('auth:login',async(clientId=null)=>{
    if(clientId!==null)boundedString(clientId,500);
    const status=await chatgpt.login(clientId);translator?.cancelAll();client.cancelAll();
    let config={...readConfig(),provider:'chatgpt',apiMode:'responses',baseUrl:'https://api.openai.com/v1',allowRemote:true,model:'',translationModel:'',qaModel:''};
    library.setSetting('model',validateSettings(config));let models=[],modelError='';
    if(status.planEnabled)try{models=await client.models();config.model=models[0]?.id??'';library.setSetting('model',validateSettings(config));}catch(error){modelError=error.message;}
    return {status,settings:settingsPayload(),models,modelError};
  });
  handle('auth:logout',async()=>{translator?.cancelAll();client.cancelAll();const result=await chatgpt.logout();const config=readConfig();if(config.provider==='chatgpt')library.setSetting('model',validateSettings({...config,model:'',translationModel:'',qaModel:''}));return {...result,settings:settingsPayload()};});
  handle('auth:usage',()=>shell.openExternal('https://chatgpt.com/settings/usage'));
  handle('auth:acknowledge',()=>chatgpt.acknowledgeWelcome());
  handle('models:revision',input=>revision(library,translationConfig(),input));
  handle('models:translate',async({docId,blockId,text,requestId,refresh=false,automatic=false})=>{
    library.get(boundedString(docId));boundedString(text,16000);
    // 阅读分段（长段按句子拆开）使用 `${原id}~2` 这样的派生 id，校验时回到底层块。
    const blockKey=baseBlockId(blockId);
    if(blockKey&&!library.one('SELECT id FROM blocks WHERE id=? AND doc_id=?',[blockKey,docId]))throw new Error('段落不存在。');
    const edit=blockId&&lookup(overrides(library,translationConfig(),docId),blockId,text);
    if(edit){
      if(refresh)throw Error('该段已有人工修订，请先在修订窗口恢复机器译文。');
      translator.recordManualHit();return {text:edit,cached:true};
    }
    return translator.translate({docId,text,requestId,refresh:refresh===true,automatic:automatic===true});
  });
  handle('library:highlights',id=>library.highlights(boundedString(id)));
  handle('highlights:align-translation',input=>{
    const docId=boundedString(input?.docId),blockId=boundedString(input?.blockId),requestId=boundedString(input?.requestId);
    const translation=boundedString(input?.translation,32000);
    library.get(docId);
    const block=splitLongBlocks(library.blocks(docId)).find(b=>b.id===blockId);
    if(!block)throw new Error('段落不存在。');
    const spans=library.highlights(docId).filter(s=>s.blockId===blockId||s.blockId===baseBlockId(blockId));
    return translationHighlights.align({docId,blockId,source:['figure','table'].includes(block.kind)?(block.caption??''):block.text,translation,spans,requestId});
  });
  handle('highlights:add',async input=>{
    const docId=boundedString(input?.doc_id);
    const result=Array.isArray(input?.segments)?library.addHighlights(docId,input):library.addHighlight(docId,input??{});
    obsidian.touch(docId);return result;
  });
  handle('ink:get',id=>library.ink(boundedString(id)));
  handle('ink:save',input=>library.saveInk(boundedString(input?.doc_id),input?.strokes));
  handle('highlights:remove',async input=>{const docId=boundedString(input?.doc_id);const result=library.removeHighlight(docId,input??{});obsidian.touch(docId);return result;});
  handle('vocab:list',id=>library.vocab(boundedString(id)));
  handle('vocab:add',async input=>{const docId=boundedString(input?.doc_id);const row=library.addVocab(input??{});obsidian.touch(docId);return row;});
  handle('vocab:remove',async id=>{const docId=library.deleteVocab(boundedString(id));if(docId)obsidian.touch(docId);return docId??null;});
  handle('study:list',()=>studyCards.list());
  handle('study:open-import',async()=>{
    const selection=await dialog.showOpenDialog(win,{title:'导入复习卡片',properties:['openFile'],
      filters:[{name:'文本卡片',extensions:['txt','md','markdown','tsv']}]});
    if(selection.canceled||!selection.filePaths[0])return null;
    const source=selection.filePaths[0];
    if(!/\.(txt|md|markdown|tsv)$/i.test(source))throw new Error('请选择 TXT、Markdown 或 TSV 文件。');
    const file=await fs.promises.open(source,'r');
    try{
      const buffer=Buffer.alloc(MAX_STUDY_IMPORT_BYTES+1);
      let total=0;
      while(total<buffer.length){
        const {bytesRead}=await file.read(buffer,total,buffer.length-total,null);
        if(!bytesRead)break;
        total+=bytesRead;
      }
      return studyCards.scanImport(path.basename(source),buffer.subarray(0,total));
    }finally{await file.close();}
  });
  handle('study:save-import',input=>studyCards.saveImport(input));
  const notifyStudyChanged=()=>{if(win&&!win.isDestroyed())win.webContents.send('study:changed');};
  const enrichStudyWord=(id,refresh=false)=>{
    const result=studyCards.enrichWord(id,refresh);
    notifyStudyChanged();
    return result.finally(notifyStudyChanged);
  };
  handle('study:add-word',input=>{
    const saved=studyCards.addWord(input),config=readConfig();
    const pending=!saved.card.word_details&&!!(config.qaModel||config.model);
    if(pending)void enrichStudyWord(saved.card.id).catch(()=>{});
    return {...saved,pending};
  });
  handle('study:enrich-word',(id,refresh)=>enrichStudyWord(boundedString(id),refresh===true));
  handle('study:word-source',id=>studyCards.wordSource(boundedString(id)));
  handle('study:source-anchor',id=>studyCards.sourceAnchor(boundedString(id)));
  handle('study:chapters',id=>studyCards.chapterList(boundedString(id)));
  handle('study:suggest-chapter',input=>studyCards.suggestChapter(input));
  handle('study:save-chapter',input=>studyCards.saveChapter(input));
  handle('study:speak',value=>speakStudyText(boundedString(value,4000)));
  handle('study:suggest',input=>studyCards.suggest(input));
  handle('study:add-concept',input=>studyCards.addConcept(input));
  handle('study:edit',input=>studyCards.edit(input));
  handle('study:preview',input=>studyCards.preview(input));
  handle('study:grade',input=>studyCards.grade(input));
  handle('models:analyze',async(id,force=false)=>{const docId=boundedString(id);const result=await analyzeDocument({library,client},docId,force===true);obsidian.touch(docId);return result;});
  handle('models:ask',input=>readingQA.ask({docId:boundedString(input?.docId),question:boundedString(input?.question,4000),requestId:boundedString(input?.requestId),excerpt:input?.excerpt,anchor:input?.anchor,page:input?.page,online:input?.online!==false}));
  handle('models:reading-history',id=>readingQA.history(boundedString(id)));
  handle('research:search',question=>collectAcrossLibrary(library,boundedString(question,4000),{matchingOnly:true}));
  handle('research:conversations',()=>research.list());
  handle('research:create',()=>research.create());
  handle('research:conversation',id=>research.get(id));
  handle('research:jobs',id=>research.jobs.list(boundedString(id)));
  handle('research:ask',input=>research.ask(input??{}));
  handle('research:resume',input=>research.resume(input??{}));
  // 研究页的「能动手」层：工具循环 + 待确认改动队列。
  handle('agent:run',input=>agent.run(input??{}));
  handle('agent:cancel',requestId=>{agent.cancel(boundedString(requestId,100));return true;});
  handle('agent:changes',turnId=>library.agentChanges(turnId?boundedString(turnId,100):''));
  handle('agent:apply',id=>agent.applyChange(boundedString(id,100)));
  handle('agent:discard',id=>agent.discardChange(boundedString(id,100)));
  handle('research:export',async input=>{
    const {papers,meta,format}=input??{};
    if(!Object.hasOwn(EXPORT_FORMATS,format))throw new Error('不支持的导出格式，请选择 CSV、BibTeX 或 RIS。');
    const list=Array.isArray(papers)?papers:[];
    if(list.length>200)throw new Error('一次最多导出 200 条文献。');
    const text=(value,max)=>typeof value==='string'?value.slice(0,max):'';
    const clean={query:text(meta?.query,300),searchedAt:text(meta?.searchedAt,20),fromDate:text(meta?.fromDate,10),toDate:text(meta?.toDate,10),providers:Array.isArray(meta?.providers)?meta.providers.slice(0,8):[]};
    const {filename,content,count}=buildCitations(list,clean,format);
    const result=await dialog.showSaveDialog(win,{defaultPath:path.join(app.getPath('documents'),filename),filters:[{name:EXPORT_FORMATS[format].label,extensions:[EXPORT_FORMATS[format].ext]}]});
    if(result.canceled||!result.filePath)return {saved:false,count};
    fs.writeFileSync(result.filePath,content,'utf8');
    return {saved:true,count,path:result.filePath};
  });
  handle('jcr:status',()=>research.metrics.status());
  handle('jcr:preview',async()=>{
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'JCR CSV 数据表',extensions:['csv','tsv','txt']}]});
    return result.canceled?null:research.metrics.previewFile(result.filePaths[0]);
  });
  handle('jcr:commit',input=>research.metrics.commit(input??{}));
  handle('jcr:year',year=>research.metrics.selectYear(year));
  handle('jcr:remove',async id=>{
    boundedString(id);const data=research.metrics.status().imports.find(i=>i.id===id);if(!data)throw new Error('数据表不存在。');
    const result=await dialog.showMessageBox(win,{type:'question',buttons:['取消','移除数据表'],defaultId:0,cancelId:0,message:`移除“${data.filename}”？`,detail:'已完成回答与研究任务中的指标快照会保留。'});
    return result.response===1?research.metrics.remove(id):research.metrics.status();
  });
  handle('literature:sites',()=>LITERATURE_SITES.map(({id,name})=>({id,name})));
  const discoveryRequests=new Map();
  handle('literature:cancel',requestId=>discoveryRequests.get(boundedString(requestId,80))?.abort());
  handle('literature:search',async(query,requestId)=>{
    if(requestId!==undefined)boundedString(requestId,80);
    if(discoveryRequests.has(requestId))throw new Error('检索正在进行。');
    const controller=new AbortController(),found=new Map();
    if(requestId)discoveryRequests.set(requestId,controller);
    try{
      const result=await searchLiterature(query,(url,options)=>net.fetch(url,options),{
        signal:controller.signal,timeoutMs:10000,onProgress:update=>{
          if(!requestId||!win||win.isDestroyed()||controller.signal.aborted)return;
          for(const paper of update.papers??[])mergePaper(found,paper);
          win.webContents.send('literature:progress',{requestId,provider:update.provider,status:update.status,count:update.papers?.length,warning:update.warning,papers:research.metrics.annotate([...found.values()])});
        }
      });
      return {...result,papers:research.metrics.annotate(result.papers)};
    }finally{if(requestId)discoveryRequests.delete(requestId);}
  });
  handle('literature:open-site',({site,query}={})=>shell.openExternal(literatureUrl(site,query)));
  handle('literature:open',url=>shell.openExternal(externalUrl(url)));
  handle('obsidian:status',()=>obsidian.status());
  handle('obsidian:settings',()=>obsidian.config());
  handle('obsidian:save-settings',patch=>obsidian.saveSettings(patch??{}));
  handle('obsidian:pick-vault',async()=>{
    const result=await dialog.showOpenDialog(win,{title:'选择 Obsidian vault 目录',properties:['openDirectory']});
    return result.canceled||!result.filePaths[0]?null:result.filePaths[0];
  });
  handle('obsidian:ensure',id=>obsidian.ensure(boundedString(id),false));
  handle('obsidian:sync',id=>obsidian.ensure(boundedString(id),true));
  handle('obsidian:log',()=>obsidian.status().log);
  handle('parser:status',async()=>{try{await pythonRun(['-c','import docling; print("ready")']);return true;}catch{return false;}});
  handle('parser:enhance',async(id)=>{
    boundedString(id);if(parserProcess&&parserProcess.exitCode===null)throw new Error('已有文献正在增强解析。');
    const original=library.get(id);const out=await pythonRun([path.join(root,'scripts','docling_extract.py'),library.file(id)],{timeout:600000});
    parserProcess=null;const result=JSON.parse(out);const existing=library.get(id);if(existing.hash!==original.hash)throw new Error('文献已变化。');
    return library.saveBlocks(id,result.blocks,result.pages,'docling',null);
  });
}

async function applyGitHubUpdate(){
  if(applyingUpdate||updates.state.phase!=='ready'||!updates.readyFile)throw new Error('请先下载并验证更新。');
  applyingUpdate=true;
  try{
    const installation=path.dirname(process.execPath);
    const sibling=path.join(path.dirname(installation),'.congdu-stage-'+crypto.randomUUID());
    const helper=path.join(updates.folder,'apply-update.ps1');
    const program=path.join(process.env.SystemRoot??'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
    const script=await fs.promises.readFile(path.join(root,'scripts','apply-update.ps1'),'utf8');
    await fs.promises.writeFile(helper,'\ufeff'+script,'utf8');
    const common=['-NoLogo','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',helper];
    const identity=['-InstallRoot',installation,'-Stage',sibling,'-Version',updates.asset.version];
    await new Promise((resolve,reject)=>execFile(program,[...common,'-Mode','Prepare',...identity,
      '-Archive',updates.readyFile,'-Digest',updates.asset.sha256],{windowsHide:true,cwd:updates.folder,timeout:180000},
    error=>error?reject(new Error('无法准备更新。请检查安装目录的写入权限和剩余空间。')):resolve()));
    const helperProcess=spawn(program,[...common,'-Mode','Apply',...identity,'-OldPid',String(process.pid),
      '-LogFile',path.join(updates.folder,'apply.log')],{cwd:updates.folder,windowsHide:true,detached:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{helperProcess.once('spawn',resolve);helperProcess.once('error',reject);});
    helperProcess.unref();
    setImmediate(()=>app.quit());
    return true;
  }finally{applyingUpdate=false;}
}

async function start(){
  library=await Library.open(app.getPath('userData'));initRevisions(library);initLog(library);
  deviceSync=new DeviceSyncServer({library,port:Number(process.env.CONGDU_DEVICE_SYNC_PORT)||23124,protect:key=>{if(!safeStorage.isEncryptionAvailable())throw Error('系统加密不可用，无法开启同步');return safeStorage.encryptString(key).toString('base64');},unprotect:value=>safeStorage.decryptString(Buffer.from(value,'base64')),onChange:()=>win?.webContents.send('device-sync:changed'),
    study:()=>studyCards,onStudyChange:()=>win?.webContents.send('study:changed')});
  if(library.setting('deviceSyncEnabled'))await deviceSync.start().catch(()=>{});
  connector=new ConnectorServer({library,version:app.getVersion(),port:process.env.CONGDU_CONNECTOR_PORT?Number(process.env.CONGDU_CONNECTOR_PORT):23120,onChange:()=>win?.webContents.send('connector:changed'),onError:(route,message)=>{
    // 采集失败时把原因写进日志，便于排查（不含令牌与正文）。
    try{const file=path.join(library.root,'connector.log');const line=new Date().toISOString()+' '+String(route)+' '+String(message).slice(0,300)+'\n';const prior=fs.existsSync(file)?fs.readFileSync(file,'utf8').slice(-20000):'';fs.writeFileSync(file,(prior+line).slice(-40000),'utf8');}catch{}
  }});
  await connector.start();
  chatgpt=new ChatGPTAuth({
    readStore:()=>{const encrypted=library.setting('chatgptAccounts');if(!encrypted)return null;try{return JSON.parse(safeStorage.decryptString(Buffer.from(encrypted,'base64')));}catch{throw new Error('本机 ChatGPT 授权记录无法读取，请检查当前 Windows 用户。');}},
    writeStore:value=>{if(!safeStorage.isEncryptionAvailable())throw new Error('系统密钥加密不可用，无法保存 ChatGPT 授权。');library.setSetting('chatgptAccounts',safeStorage.encryptString(JSON.stringify(value)).toString('base64'));},
    readHost:()=>library.setting('chatgptHostId'),writeHost:host=>library.setSetting('chatgptHostId',host),
    openBrowser:url=>shell.openExternal(url),fetcher:(url,options)=>net.fetch(url,options),
  });
  client=new ModelClient(readConfig,force=>readConfig().provider==='chatgpt'?chatgpt.accessToken(force):readKey(),(url,options)=>net.fetch(url,options));
  const dictionaryFolder=path.join(root,app.isPackaged?'dist':'public','wordnet');
  const dictionary=createStudyDictionary(async bucket=>JSON.parse(await fs.promises.readFile(path.join(dictionaryFolder,bucket+'.json'),'utf8')));
  studyCards=new StudyCards(library,client,dictionary);
  updates=new GitHubUpdates({
    version:app.getVersion(),
    enabled:app.isPackaged&&process.platform==='win32'&&process.arch==='x64'&&
      !process.env.CONGDU_DATA_DIR&&!process.env.PAPERDESK_DATA_DIR&&path.basename(process.execPath)==='聪读.exe',
    folder:path.join(app.getPath('userData'),'updates'),
    autoDownload:library.setting('autoDownloadUpdates')===true,
    fetcher:(url,options)=>electronGitHubFetch(net,url,options),
    changed:state=>{if(win&&!win.isDestroyed())win.webContents.send('updates:changed',state);}
  });
  translator=new TranslationService({library,client,getConfig:translationConfig,onBudgetChange:status=>{if(win&&!win.isDestroyed())win.webContents.send('models:translation-budget-changed',status);}});
  translationHighlights=new TranslationHighlightService({library,client});
  obsidian=new ObsidianSync({library,translator});
  research=new ResearchService({library,client,fetcher:(url,options)=>net.fetch(url,options)});
  readingQA=new ReadingQAService({library,research});
  // AgentRunner adds tool-trace columns to the research tables created above.
  agent=new AgentRunner({library,client,obsidian});
  protocol.handle('paperdesk',async(request)=>{
    const url=new URL(request.url);if(url.host!=='app')return new Response('Forbidden',{status:403});
    let pathname;try{pathname=decodeURIComponent(url.pathname);}catch{return new Response('Bad request',{status:400});}
    const base=path.join(root,'dist');const file=path.resolve(base,'.'+pathname);
    if(!file.startsWith(base+path.sep)||!fs.existsSync(file)||!fs.statSync(file).isFile())return new Response('Not found',{status:404});
    const response=await net.fetch(pathToFileURL(file).href);const headers=new Headers(response.headers);
    headers.set('Content-Security-Policy',"default-src 'self'; script-src 'self'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data: blob:; connect-src 'self'; object-src 'none'; frame-src 'none'; base-uri 'none';");
    return new Response(response.body,{status:response.status,headers});
  });
  session.defaultSession.setPermissionRequestHandler((_webContents,_permission,callback)=>callback(false));
  win=new BrowserWindow({width:1480,height:960,minWidth:1050,minHeight:720,title:'聪读',backgroundColor:'#eef3f6',autoHideMenuBar:true,show:false,webPreferences:{preload:path.join(root,'electron','preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  win.webContents.on('will-navigate',(event,url)=>{if(url!==win.webContents.getURL())event.preventDefault();});
  if(process.env.CONGDU_RESTORED==='1'){
    win.on('page-title-updated',e=>e.preventDefault());
    win.setTitle('聪读 · 恢复副本 · '+app.getPath('userData'));
  }
  win.once('ready-to-show',()=>win.show());
  win.webContents.on('did-finish-load',()=>{
    if(pendingLink){win.webContents.send('congdu:open',pendingLink);pendingLink=null;}
    const cold=process.argv.find(value=>String(value).startsWith('congdu://'));
    if(cold)routeCongduLink(cold);
    if(process.argv.includes('--sync-obsidian')){syncAllObsidian().finally(()=>app.quit());}
  });
  registerHandlers();await win.loadURL(devUrl??'paperdesk://app/index.html');
  if(updates.enabled){
    setTimeout(()=>void updates.check(),5000).unref();
    setInterval(()=>void updates.check(),6*60*60*1000).unref();
  }
}

async function syncAllObsidian(){
  try{
    const papers=library.list();
    for(const paper of papers){
      try{
        const result=await obsidian.ensure(paper.id,true);
        obsidian.log('info',`批量同步：${paper.title} → ${result?.path??''}`,paper.id);
      }catch(error){
        obsidian.log('error',`批量同步失败：${paper.title}：${error.message}`,paper.id);
      }
    }
    try{
      const libraryResult=await obsidian.updateVocabLibrary();
      if(libraryResult?.ok)obsidian.log('info',`生词本：${libraryResult.path}（${libraryResult.words} 个词）`);
    }catch(error){
      obsidian.log('error',`生词本更新失败：${error.message}`);
    }
  }catch(error){
    obsidian?.log('error',`批量同步中断：${error.message}`);
  }
}
const lock=app.requestSingleInstanceLock();
if(!lock)app.quit();else{
  app.on('second-instance',(_event,argv)=>{
    if(win){if(win.isMinimized())win.restore();win.show();win.focus();}
    const link=(argv||[]).find(value=>String(value).startsWith('congdu://'));
    if(link)routeCongduLink(link);
  });
  app.on('open-url',(event,url)=>{event.preventDefault();routeCongduLink(url);});
  app.whenReady().then(start).catch(error=>{dialog.showErrorBox('聪读启动失败',error.message);app.quit();});
  app.on('window-all-closed',()=>app.quit());
  app.on('before-quit',()=>{deviceSync?.close();agent?.cancelAll();obsidian?.cancel();connector?.close();research?.cancelAll();translator?.cancelAll();translationHighlights?.cancelAll();client?.cancelAll();chatgpt?.cancel();parserProcess?.kill();library?.close();library=null;});
}

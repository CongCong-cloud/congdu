import {_electron} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {launchEnv} from './launch-env.mjs';
import {questionPresets} from '../src/reading-assistant.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-online-default-')),out=process.env.PAPERDESK_SCREENSHOTS;
fs.mkdirSync(out,{recursive:true});
const files=[];
for(const title of ['Scope Alpha','Scope Beta']){
 const pdf=await PDFDocument.create();for(let i=1;i<=2;i++)pdf.addPage([600,800]).drawText(title+' page '+i,{x:60,y:700,size:18});
 const file=path.join(data,title+'.pdf');fs.writeFileSync(file,await pdf.save());files.push(file);
}
const modelCalls=[];let rejectModel=false;
const service=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'scope-mock'}]}));
 let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw),planning=(body.messages?.[0]?.content??'').includes('文献检索词转换器');
 modelCalls.push({planning,body});
 if(rejectModel){res.statusCode=503;return res.end(JSON.stringify({error:{message:'isolated expected fixture failure'}}));}
 const content=planning?JSON.stringify({query:'DNA repair oxidative stress',limit:2,fromDate:'',toDate:'',minImpactFactor:null}):'【联网范围本地测试答复】已按输入及提供来源完成。[1]';
 res.end(JSON.stringify({choices:[{message:{content}}]}));
});await new Promise(r=>service.listen(0,'127.0.0.1',r));
let app,w,checks=0;
const wait=async(f,msg,ms=20000)=>{for(let i=0;i<ms;i+=100){if(await f())return;await new Promise(r=>setTimeout(r,100))}throw Error(msg)};
const btn=n=>w.getByRole('button',{name:n,exact:true}),scope=()=>w.getByLabel('允许联网检索文献'),question=()=>w.getByLabel('文献问题');
const draft=id=>w.evaluate(id=>window.paperdesk.readerDraftRead(id),id).then(r=>r.data);
const hits=()=>app.evaluate(()=>globalThis.__congduSearchFixtureHits.slice());
const history=id=>w.evaluate(id=>window.paperdesk.readingHistory(id),id).then(r=>r.data);
const show=async name=>{await w.waitForTimeout(300);await w.locator('.tools-panel').screenshot({path:path.join(out,name+'.png')})};
async function open(p){
 if(await btn('返回文献库').isVisible()){await btn('返回文献库').click();await w.locator('.library-footer').waitFor();}
 const title=await w.evaluate(async id=>(await window.paperdesk.list()).data.find(p=>p.id===id).title,p.id);
 await w.locator('.paper-open').filter({hasText:title}).click();await question().waitFor();
 await w.locator('.pdf-scroll,.reflow-scroll').first().waitFor();await w.waitForTimeout(550);
}
async function home(){await btn('返回文献库').click();await w.locator('.library-footer').waitFor()}
async function resetRenderer(){await w.reload();await w.locator('.library-footer').waitFor()}
async function send(id,query){const current=(await history(id)).length;await question().fill(query);await btn('发送问题').click();await wait(async()=>(await history(id)).length===current+1,'answer saved for '+query);await wait(async()=>await question().inputValue()===''&&await scope().isEnabled(),'question cleared');return (await history(id)).at(-1)}
try{
 app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_DATA_DIR:data,CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
 w=await app.firstWindow();w.setDefaultTimeout(20000);await w.locator('.library-footer').waitFor();
 // Intercept all off-machine fetches inside this test EXE before search.
 // Actual provider routing runs, but the returned data never leaves this computer.
 await app.evaluate(({net,dialog,BrowserWindow},files)=>{
  const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(1280,840);
  dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});
  const original=net.fetch.bind(net);globalThis.__congduSearchFixtureHits=[];
  net.fetch=async(value,options)=>{
   const u=new URL(typeof value==='string'?value:value.url??String(value));
   if(u.protocol==='file:'||['localhost','127.0.0.1','[::1]'].includes(u.hostname))return original(value,options);
   const allowed=['api.crossref.org','www.ebi.ac.uk','eutils.ncbi.nlm.nih.gov','export.arxiv.org','api.semanticscholar.org','api.openalex.org'];
   if(!allowed.includes(u.hostname))return Response.json({fixture:'blocked unrelated network in isolated test'},{status:403});
   globalThis.__congduSearchFixtureHits.push({hostname:u.hostname,path:u.pathname,query:u.search});
   const title='Mock literature candidate for scope routing';
   if(u.hostname==='api.crossref.org')return Response.json({message:{items:[{DOI:'10.9999/scope-fixture',title:[title],published:{'date-parts':[[2026,1,1]]}}]}});
   if(u.hostname==='www.ebi.ac.uk')return Response.json({nextCursorMark:'*',resultList:{result:[{doi:'10.9999/scope-fixture',title,abstractText:'Only an isolated mock search result.'}]}});
   if(u.pathname.endsWith('esearch.fcgi'))return Response.json({esearchresult:{idlist:['123']}});
   if(u.pathname.endsWith('esummary.fcgi'))return Response.json({result:{123:{title,authors:[{name:'Mock Author'}],articleids:[{idtype:'doi',value:'10.9999/scope-fixture'}],pubdate:'2026 Jan 1',sortpubdate:'2026/01/01 00:00'}}});
   if(u.hostname==='export.arxiv.org')return new Response('<feed/>');
   if(u.hostname==='api.semanticscholar.org')return Response.json({data:[]});
   if(u.hostname==='api.openalex.org')return Response.json({results:[]});
   return Response.json({fixture:'unknown provider'},{status:404});
  };
 },files);
 await w.evaluate(()=>{localStorage.setItem('congdu.autoTranslate','off');localStorage.setItem('congdu.outlineOpen','0')});
 const imported=await w.evaluate(async()=>{const result=await window.paperdesk.importFiles();for(const {document:p} of result.data){await window.paperdesk.saveBlocks(p.id,[1,2].map(page=>({page,kind:'text',text:p.title+' DNA repair and oxidative stress. Local source text identifies evidence and experimental controls.',bbox:[.1,.2,.75,.08]})),2,p.title)}return result});
 const [a,b]=imported.data.map(x=>x.document);await resetRenderer();await open(a);
 assert.equal(await scope().isChecked(),true,'new document defaults online');checks++;await show('scope-default-on');
 await btn('模型设置').click();await w.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');await w.getByLabel('模型名称',{exact:true}).fill('scope-mock');await btn('保存设置').click();await w.locator('.settings-dialog').waitFor({state:'detached'});
 const start=modelCalls.length,searchStart=(await hits()).length;
 for(const preset of questionPresets){await question().fill('');await btn(preset.title).click();assert.equal(await question().inputValue(),preset.prompt);assert.equal(await scope().isChecked(),true);checks++}
 await w.waitForTimeout(400);assert.equal(modelCalls.length,start);assert.equal((await hits()).length,searchStart);await show('scope-preset-default-on');
 await scope().uncheck();await wait(async()=>(await draft(a.id))?.onlineChoice==='disabled','explicit scope persisted');
 await open(b);assert.equal(await scope().isChecked(),true,'new other document does not inherit offline');checks++;
 await open(a);assert.equal(await scope().isChecked(),false);assert.equal(await question().inputValue(),questionPresets.at(-1).prompt);checks++;
 await question().fill('');await btn('总结论文').click();assert.equal(await scope().isChecked(),false,'preset must not override user choice');checks++;await show('scope-explicit-off');
 const offlineBefore=modelCalls.length,hitsBefore=(await hits()).length;
 const off=await send(a.id,'搜索关于DNA修复的2篇文献（隔离测试）');
 assert.equal(modelCalls.length,offlineBefore+1);assert.ok(!modelCalls.at(-1).planning);assert.equal((await hits()).length,hitsBefore);assert.ok(!off.method.startsWith('已联网检索'));assert.equal(await scope().isChecked(),true,'new question defaults enabled after successful offline response');checks+=4;
 const onlineBefore=modelCalls.length,onlineHits=(await hits()).length;
 const on=await send(a.id,'检索关于DNA修复的2篇文献（隔离测试）');
 assert.equal(modelCalls.length,onlineBefore+2);assert.ok(modelCalls[onlineBefore].planning);assert.ok(!modelCalls[onlineBefore+1].planning);
 const simulated=(await hits()).slice(onlineHits);
 assert.ok(simulated.length>=6);assert.ok(simulated.every(x=>!x.query.includes('Local source text')),'provider requests carry planned query, not full document text');
 assert.match(on.method,/已联网检索 DNA repair oxidative stress/);assert.ok(on.citations.some(c=>c.kind==='external'&&c.url.includes('scope-fixture')));assert.equal(await scope().isChecked(),true);checks+=5;await show('scope-confirmed-search-mock');
 // An empty composer explicitly set offline also survives reopening.
 await scope().uncheck();await wait(async()=>(await draft(a.id))?.onlineChoice==='disabled','empty offline draft saved');await home();await resetRenderer();await open(a);
 assert.equal(await scope().isChecked(),false);assert.equal(await question().inputValue(),'');checks++;
 // Failed request retains the draft/explicit choice, rather than reopening online.
 rejectModel=true;await question().fill('解释隔离测试故障');await btn('发送问题').click();await w.locator('.research-error').waitFor();rejectModel=false;
 assert.equal(await scope().isChecked(),false);assert.equal(await question().inputValue(),'解释隔离测试故障');await wait(async()=>(await draft(a.id))?.onlineChoice==='disabled','failed draft offline persisted');checks++;
 await send(a.id,'解释隔离测试故障');assert.equal(await scope().isChecked(),true);checks++;
 // Legacy data: known previous preset default false migrates on; a
 // custom pending old off question remains off. A new explicit marker
 // wins even if its text matches a preset.
 await home();
 const legacy=p=>({noteText:'',selected:null,quote:'',question:p,questionAnchor:null,answerExcerpt:'',online:false});
 await w.evaluate(async({a,b,legacyA,legacyB})=>{await window.paperdesk.readerDraftWrite(a,legacyA);await window.paperdesk.readerDraftWrite(b,legacyB)},{a:a.id,b:b.id,legacyA:legacy(questionPresets[0].prompt),legacyB:legacy('手工输入的离线检索问题')});
 await resetRenderer();await open(a);assert.equal(await scope().isChecked(),true);assert.equal(await question().inputValue(),questionPresets[0].prompt);checks++;
 await open(b);assert.equal(await scope().isChecked(),false);assert.equal(await question().inputValue(),'手工输入的离线检索问题');checks++;await scope().check();assert.equal(await scope().isChecked(),true);checks++;
 console.log(JSON.stringify({actual:true,checks,presets:7,presetModelHttp:0,presetSearchHttp:0,offlineAnswerModelHttp:1,offlineSearchHttp:0,onlinePlanModelHttp:1,onlineAnswerModelHttp:1,onlineSimulatedProviderHttp:simulated.length,explicitClosePersists:true,defaultAfterSend:true,failedRetryPreserved:true,legacyPresetMigrated:true,legacyManualPreserved:true,legacyManualReenabled:true,realExternalSearchHttp:0}));
}catch(e){if(w&&!w.isClosed())await show('scope-failure').catch(()=>{});throw e}
finally{if(app)await app.close();await new Promise(r=>service.close(r))}

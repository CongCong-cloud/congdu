import {createRequire} from 'node:module';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-multi-flow-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/multi-source');fs.mkdirSync(shots,{recursive:true});
const requests=[];let app;
const server=http.createServer(async(req,res)=>{let text='';for await(const c of req)text+=c;const body=JSON.parse(text);requests.push(body);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:body.messages[0].content.includes('检索词转换器')?JSON.stringify({query:'phage defense',limit:6}):'六个来源均已返回候选文献，以下仅依据元数据与摘要。[1] [2] [3] [4] [5] [6]'}}]}));});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
try{
 app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
 const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(30000);await page.getByRole('heading',{name:'我的文献库',exact:true}).waitFor();console.log('multi-source: launched');
 await app.evaluate(({net})=>{
  const original=net.fetch.bind(net);globalThis.__multiCalls=[];
  net.fetch=async(input,options)=>{
   const u=new URL(typeof input==='string'?input:input.url);if(!['api.crossref.org','www.ebi.ac.uk','eutils.ncbi.nlm.nih.gov','export.arxiv.org','api.semanticscholar.org','api.openalex.org'].includes(u.hostname))return original(input,options);
   globalThis.__multiCalls.push({url:u.href,authorization:options.headers.Authorization??null});
   if(u.hostname==='api.crossref.org')return Response.json({message:{items:[{title:['Crossref evidence'],DOI:'10.1/crossref'}]}});
   if(u.hostname==='www.ebi.ac.uk')return Response.json({nextCursorMark:'next',resultList:{result:[{title:'Europe PMC evidence',doi:'10.1/pmc',abstractText:'PMC abstract'}]}});
   if(u.pathname.endsWith('esearch.fcgi'))return Response.json({esearchresult:{idlist:['123']}});
   if(u.pathname.endsWith('esummary.fcgi'))return Response.json({result:{123:{title:'PubMed evidence',articleids:[{idtype:'doi',value:'10.1/pubmed'}]}}});
   if(u.hostname==='export.arxiv.org')return new Response('<feed><entry><id>http://arxiv.org/abs/2601.12345v1</id><title>arXiv evidence</title><summary>Preprint abstract.</summary><published>2026-01-01</published></entry></feed>');
   if(u.hostname==='api.semanticscholar.org')return Response.json({next:6,data:[{title:'Semantic evidence',paperId:'abc',externalIds:{DOI:'10.1/semantic'},abstract:'Semantic abstract'}]});
   if(u.hostname==='api.openalex.org')return Response.json({results:[{title:'OpenAlex evidence',doi:'https://doi.org/10.1/openalex'}]});
   throw new Error('Unexpected network request '+u.hostname);
  };
 });
 await page.evaluate(async base=>{const r=await window.paperdesk.saveSettings({provider:'local',baseUrl:base+'/v1',apiMode:'chat',model:'default-fixture',qaModel:'selected-qa-fixture',translationModel:'',maxOutputTokens:1000,target:'简体中文',allowRemote:false});if(!r.ok)throw new Error(r.error);},'http://127.0.0.1:'+server.address().port);
 await page.getByRole('button',{name:'模型设置',exact:true}).click();await page.getByLabel('模型名称',{exact:true}).waitFor();await page.getByRole('button',{name:'保存设置',exact:true}).click();console.log('multi-source: configured');await page.getByRole('button',{name:'研究',exact:true}).click();
 await page.getByLabel('文献检索词').fill('phage defense');await page.getByRole('button',{name:'检索',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length===6,null,{timeout:30000});console.log('multi-source: direct results ready');
 assert.equal((await app.evaluate(()=>globalThis.__multiCalls)).length,7);
 await page.getByLabel('研究问题').fill('查找6篇噬菌体防御文献');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===1,null,{timeout:30000});console.log('multi-source: chat ready');
 const turn=await page.evaluate(async()=>{const cs=await window.paperdesk.researchConversations();const c=await window.paperdesk.researchConversation(cs.data[0].id);return c.data.turns[0];});
 assert.equal(turn.sources.length,6);assert.equal(Object.keys(turn.search.providerStates).length,6);assert.ok(Object.values(turn.search.providerStates).every(s=>s.status==='completed'));
 assert.equal(requests.length,2);assert.ok(requests.every(r=>r.model==='selected-qa-fixture'));assert.ok(requests[1].messages.at(-1).content.includes('OpenAlex evidence'));
 assert.ok((await app.evaluate(()=>globalThis.__multiCalls)).every(c=>!c.authorization));
 await page.locator('.research-online-audit summary').click();await page.screenshot({path:path.join(shots,'six-source-research.png')});
 assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,sources:6,selectedQaModel:true,directSearch:true,modelPlannedSearch:true,providerAudit:true,modelCalls:requests.length,screenshots:shots}));
}finally{await app?.close();await new Promise(r=>server.close(r));}

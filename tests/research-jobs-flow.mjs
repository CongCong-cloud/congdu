import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {execFileSync} from 'node:child_process';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-job-flow-'));
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/research-jobs');fs.mkdirSync(screenshots,{recursive:true});
let app,plans=0,answers=0,providerRequests=0,failAnswer=true,holdPmc=true,releasePmc,holdAnswer=false,releaseAnswer;
const errors=[];
const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url.startsWith('/crossref')){providerRequests++;res.end(JSON.stringify({message:{items:[{DOI:'10.1234/one',title:['Resistance mechanisms: candidate one'],published:{'date-parts':[[2026,9,1]]},'container-title':['Mechanism Journal']}]}}));return;}
  if(req.url.startsWith('/pmc')){
    providerRequests++;if(holdPmc)await new Promise(r=>{releasePmc=r;});
    res.end(JSON.stringify({nextCursorMark:'page2',resultList:{result:[{doi:'10.1234/ONE',title:'Resistance mechanisms: candidate one',abstractText:'Controlled experiments measured drug resistance.',pubYear:'2026'},{doi:'10.1234/two',title:'Resistance mechanisms: candidate two',pubYear:'2026'}]}}));return;
  }
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);let content;
  if(body.messages[0].content.includes('检索词转换器')){plans++;content=JSON.stringify({query:'tuberculosis resistance mechanisms',limit:2,fromDate:'',toDate:'',minImpactFactor:5});}
  else{
    answers++;if(holdAnswer)await new Promise(r=>{releaseAnswer=r;});
    if(failAnswer){res.statusCode=503;res.end('{}');return;}
    content='已依据保存的两条候选文献生成回答。IF 待核实，尚未读取全文。[1] [2]';
  }
  res.end(JSON.stringify({choices:[{message:{content}}]}));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
async function launch(){
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('heading',{name:'我的文献库'}).waitFor();
  await app.evaluate(({net},base)=>{const original=net.fetch.bind(net);net.fetch=(input,options)=>{const u=new URL(typeof input==='string'?input:input.url);return original(u.hostname==='api.crossref.org'?base+'/crossref'+u.search:u.hostname==='www.ebi.ac.uk'?base+'/pmc'+u.search:input,options);};},base);
  return page;
}
async function openResearch(page){await page.getByRole('button',{name:'研究',exact:true}).click();await page.getByLabel('研究对话记录').waitFor();}
try{
  let page=await launch();await page.getByRole('button',{name:'模型设置',exact:true}).click();await page.getByLabel('服务地址',{exact:true}).fill(base+'/v1');await page.getByLabel('模型名称',{exact:true}).fill('jobs-fixture');await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await openResearch(page);await page.getByLabel('研究问题').fill('检索近一年结核耐药机制文献，IF≥5，2篇');await page.getByRole('button',{name:'发送',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.research-job')?.textContent.includes('Crossref 已返回 1 条候选文献'));
  await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length===1);
  assert.match(await page.locator('.literature-result').innerText(),/Mechanism Journal/);
  assert.match(await page.locator('.research-thinking').innerText(),/检索文献来源/);
  await page.screenshot({path:path.join(screenshots,'partial-evidence.png')});holdPmc=false;releasePmc();
  await page.getByRole('alert').waitFor();await page.locator('.research-job').getByText('处理失败',{exact:true}).waitFor();
  await page.waitForFunction(()=>!document.querySelector('.research-thinking')&&document.querySelectorAll('.literature-result').length===2);
  assert.equal(await page.locator('.research-turn').count(),0);assert.match(await page.locator('.research-job').innerText(),/2 条来源已保存/);assert.match(await page.locator('.literature-result').first().innerText(),/IF 待核实/);
  const conversationId=await page.getByLabel('研究对话记录').inputValue();
  const failedJob=await page.evaluate(async id=>(await window.paperdesk.researchConversation(id)).data.jobs[0],conversationId);
  await page.screenshot({path:path.join(screenshots,'failed-evidence.png')});await app.close();app=null;
  page=await launch();await openResearch(page);await page.locator('.research-job').getByText('处理失败',{exact:true}).waitFor();
  await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length===2);failAnswer=false;
  await page.getByRole('button',{name:'继续此任务',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===1&&!document.querySelector('.research-thinking'));
  assert.equal(plans,1);assert.equal(providerRequests,2);assert.equal(answers,2);assert.equal(await page.locator('.research-job').count(),0);
  const duplicate=await page.evaluate(async id=>window.paperdesk.researchResume({jobId:id,requestId:'duplicate-after-success'}),failedJob.id);assert.equal(duplicate.ok,true);assert.equal(answers,2);
  // Simulate a process exit during a new answer. This is an isolated test profile.
  holdAnswer=true;await page.getByLabel('研究问题').fill('再查找2篇耐药机制文献');await page.getByRole('button',{name:'发送',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.research-job header span')?.textContent==='生成回答');
  await page.screenshot({path:path.join(screenshots,'answering-evidence.png')});
  const child=app.process(),exited=once(child,'exit');
  if(process.platform==='win32')execFileSync('taskkill.exe',['/PID',String(child.pid),'/T','/F'],{windowsHide:true,stdio:'pipe'});else child.kill('SIGKILL');
  await exited;app=null;holdAnswer=false;releaseAnswer?.();
  page=await launch();await openResearch(page);await page.locator('.research-job').getByText('上次未完成',{exact:true}).waitFor();
  assert.match(await page.locator('.research-job').innerText(),/2 条来源已保存/);await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length===2);
  await page.screenshot({path:path.join(screenshots,'interrupted-evidence.png')});
  await page.getByRole('button',{name:'继续此任务',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===2&&!document.querySelector('.research-thinking'));
  assert.equal(plans,2);assert.equal(providerRequests,4);assert.equal(answers,4);assert.deepEqual(errors,[]);
  await page.screenshot({path:path.join(screenshots,'resumed-answer.png')});
  console.log(JSON.stringify({passed:true,independentCandidateResults:true,providerProgress:true,modelFailureKeepsEvidence:true,restartAndResume:true,hardExitRecovery:true,noRepeatedSearchOnPreparedResume:true,idempotentCompletion:true,plans,providerRequests,answers,screenshots}));
}finally{
  releasePmc?.();releaseAnswer?.();await app?.close();server.closeAllConnections();await new Promise(r=>server.close(r));
}

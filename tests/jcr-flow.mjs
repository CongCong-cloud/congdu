import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-jcr-flow-'));
const fixture=path.join(data,'fixture-jcr-2025.csv');
fs.writeFileSync(fixture,'Journal name,ISSN,eISSN,2025 JIF,5 Year JIF\nFixture Journal A,0028-0836,1476-4687,5.2,99\nFixture Journal B,0140-6736,1474-547X,4.9,99');
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/jcr');fs.mkdirSync(screenshots,{recursive:true});
let app;const requests=[],opened=[],errors=[];
const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url.startsWith('/crossref')){res.end(JSON.stringify({message:{items:[['10.1234/a','Candidate A','1476-4687'],['10.1234/b','Candidate B','0140-6736'],['10.1234/c','Candidate C','0036-8075']].map(([DOI,title,issn])=>({DOI,title:[title],ISSN:[issn],published:{'date-parts':[[2026,9,1]]},'container-title':['Fixture journal']}))}}));return;}
  if(req.url.startsWith('/pmc')){res.end(JSON.stringify({resultList:{result:[]}}));return;}
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);requests.push(body.messages);
  const planning=body.messages[0].content.includes('检索词转换器'),content=planning?JSON.stringify({query:'tuberculosis resistance',limit:3,minImpactFactor:5}):'依照导入的 2025 年 JCR 表，1 篇符合 IF≥5，1 篇不符合，1 篇待核实。候选条目还需核对研究主题。[1]';
  res.end(JSON.stringify({choices:[{message:{content}}]}));
});await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`;
async function launch(){
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));await page.getByRole('heading',{name:'我的文献库'}).waitFor();
  await app.evaluate(({net,dialog,shell},{base,fixture})=>{
    const original=net.fetch.bind(net);net.fetch=(input,options)=>{const u=new URL(typeof input==='string'?input:input.url);return original(u.hostname==='api.crossref.org'?base+'/crossref'+u.search:u.hostname==='www.ebi.ac.uk'?base+'/pmc'+u.search:input,options);};
    dialog.showOpenDialog=async()=>({canceled:false,filePaths:[fixture]});dialog.showMessageBox=async()=>({response:1});globalThis.__jcrOpened=[];shell.openExternal=async url=>{globalThis.__jcrOpened.push(url);};
  },{base,fixture});return page;
}
try{
  let page=await launch();await page.getByRole('button',{name:'模型设置',exact:true}).click();await page.getByLabel('服务地址',{exact:true}).fill(base+'/v1');await page.getByLabel('模型名称',{exact:true}).fill('jcr-fixture');await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await page.getByRole('button',{name:'研究',exact:true}).click();await page.locator('.jcr-panel>summary').click();
  await page.getByRole('button',{name:'打开 JCR ↗',exact:true}).click();await page.getByRole('button',{name:'国科大 SEP ↗',exact:true}).click();
  opened.push(...await app.evaluate(()=>globalThis.__jcrOpened));assert.deepEqual(opened,['https://jcr.clarivate.com/','https://sep.ucas.ac.cn/']);
  await page.getByRole('button',{name:'导入 JCR CSV',exact:true}).click();await page.locator('.jcr-preview-table').waitFor();
  assert.equal(await page.getByLabel('JIF 数据年份',{exact:true}).inputValue(),'2025');assert.equal(await page.getByLabel('年度 JIF 列').locator('option').count(),1);
  await page.screenshot({path:path.join(screenshots,'jcr-preview.png')});await page.getByRole('button',{name:'确认导入',exact:true}).click();await page.getByLabel('JIF 匹配年份').waitFor();assert.equal(await page.getByLabel('JIF 匹配年份').inputValue(),'2025');
  await page.getByLabel('研究问题').fill('检索耐药机制文献，IF≥5，3篇');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===1&&!document.querySelector('.research-thinking'));
  await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length===3);
  assert.match(await page.locator('.research-if-filter').innerText(),/符合 1 · 不符合 1 · 待核实 1/);
  await page.getByLabel('仅显示本轮 IF 符合条目').check();assert.equal(await page.locator('.literature-result').count(),1);assert.match(await page.locator('.literature-result').innerText(),/Candidate A/);assert.match(await page.locator('.literature-result').innerText(),/导入表 JIF 2025：5.2/);assert.match(await page.locator('.literature-result').innerText(),/fixture-jcr-2025.csv/);
  assert.ok(requests.at(-1).at(-1).content.includes('IF筛选状态：pass'));assert.ok(requests.at(-1).at(-1).content.includes('IF筛选状态：fail'));assert.ok(requests.at(-1).at(-1).content.includes('待核实'));
  const id=await page.getByLabel('研究对话记录').inputValue();const snapshot=await page.evaluate(async id=>(await window.paperdesk.researchConversation(id)).data.turns[0],id);assert.deepEqual(snapshot.search.metricSummary,{year:2025,pass:1,fail:1,pending:1});
  await page.locator('.jcr-panel>summary').click();await page.screenshot({path:path.join(screenshots,'jcr-filtered.png')});await app.close();app=null;
  page=await launch();await page.getByRole('button',{name:'研究',exact:true}).click();await page.locator('.jcr-panel>summary').click();await page.getByLabel('JIF 匹配年份').waitFor();assert.equal(await page.getByLabel('JIF 匹配年份').inputValue(),'2025');
  const before=await page.evaluate(async id=>(await window.paperdesk.researchConversation(id)).data.turns[0],id);assert.deepEqual(before.sources,snapshot.sources);
  await page.getByRole('button',{name:'移除此表',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.jcr-panel>summary')?.textContent.includes('尚未导入'));
  const after=await page.evaluate(async id=>(await window.paperdesk.researchConversation(id)).data.turns[0],id);assert.deepEqual(after.sources,snapshot.sources);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,csvPreview:true,annualYearDetection:true,ignoresFiveYearJif:true,issnMatch:true,passFailPending:true,ifFilter:true,sourceProvenance:true,restartPersistence:true,removeKeepsHistoricalSnapshot:true,officialLinks:opened,screenshots}));
}finally{await app?.close();server.closeAllConnections();await new Promise(r=>server.close(r));}

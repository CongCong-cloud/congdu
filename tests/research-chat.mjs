import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-research-chat-'));
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/research');fs.mkdirSync(screenshots,{recursive:true});
const sent=[],opened=[];let failNext=false,slowNext=false,app;
const server=http.createServer(async(req,res)=>{
  if(req.url.startsWith('/crossref')){assert.equal(req.headers.authorization,undefined);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({message:{items:[{DOI:'10.1234/test',title:['Fixture paper on phage defense'],author:[{given:'A',family:'Researcher'}],published:{'date-parts':[[2026]]}}]}}));return;}
  if(req.url.startsWith('/pmc')){assert.equal(req.headers.authorization,undefined);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({resultList:{result:[{doi:'10.1234/test',title:'Fixture paper on phage defense',pubYear:'2026',abstractText:'This test abstract describes evidence and its limitations.'},{id:'123',source:'MED',title:'Another test paper',pubYear:'2025'}]}}));return;}
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);sent.push(body);const number=sent.length,fail=failNext,slow=slowNext;failNext=false;slowNext=false;
  if(slow)await new Promise(resolve=>setTimeout(resolve,600));res.setHeader('Content-Type','application/json');if(fail){res.statusCode=503;res.end('{}');return;}
  res.end(JSON.stringify({choices:[{message:{content:`**第 ${number} 次模型回答**\n结合本轮提供的证据说明研究方法与局限。${body.messages.at(-1).content.includes('[1]')?' [1]':''}\n- 追问需要核对新的来源。`}}]}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
async function launch(){app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});const page=await app.firstWindow();await page.getByRole('heading',{name:'我的文献库'}).waitFor();return page;}
async function patchNetwork(){await app.evaluate(({net,shell},base)=>{const original=net.fetch.bind(net);net.fetch=(input,options)=>{const url=new URL(typeof input==='string'?input:input.url);if(url.hostname==='api.crossref.org')return original(base+'/crossref'+url.search,options);if(url.hostname==='www.ebi.ac.uk')return original(base+'/pmc'+url.search,options);return original(input,options);};globalThis.__researchOpened=[];shell.openExternal=async url=>{globalThis.__researchOpened.push(url);};},base);}
try{
  let page=await launch();const errors=[];page.on('pageerror',e=>errors.push(e.message));await patchNetwork();
  await page.getByRole('button',{name:'模型设置',exact:true}).click();await page.getByLabel('服务地址',{exact:true}).fill(base+'/v1');await page.getByLabel('模型名称',{exact:true}).fill('research-fixture');await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await page.getByRole('button',{name:'研究',exact:true}).click();await page.getByLabel('研究对话记录').waitFor();
  let expected=0;
  async function send(text){await page.getByLabel('研究问题').fill(text);await page.getByRole('button',{name:'发送',exact:true}).click();expected++;await page.waitForFunction(n=>document.querySelectorAll('.research-turn').length===n,expected);await page.waitForFunction(()=>!document.querySelector('.research-thinking'));}
  await send('如何设计一个可靠的实验？');await send('如何设计一个可靠的实验？');assert.equal(sent.length,2);assert.ok(sent[1].messages.some(m=>m.role==='assistant'&&m.content.includes('第 1 次模型回答')));assert.ok(sent[0].messages.at(-1).content.includes('没有本地或外部'));
  const firstId=await page.getByLabel('研究对话记录').inputValue();
  await page.getByRole('button',{name:'新对话',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===0);expected=0;
  await page.getByLabel('文献检索词').fill('phage & NAD+');await page.getByRole('button',{name:'检索',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length===2);
  assert.match(await page.locator('.literature-result').first().innerText(),/Crossref \/ Europe PMC/);
  for(const name of ['PubMed','Europe PMC','Crossref','arXiv','Google Scholar','Semantic Scholar','OpenAlex','中国知网','万方'])await page.locator('.research-site-links').getByRole('button',{name,exact:true}).click();
  opened.push(...await app.evaluate(()=>globalThis.__researchOpened));assert.equal(opened.length,9);assert.ok(opened.every(url=>new URL(url).protocol==='https:'));assert.ok(opened.every(url=>decodeURIComponent(url.replace(/\+/g,'%20')).includes('phage & NAD+')));
  await page.locator('.literature-result').first().getByRole('button',{name:'加入对话',exact:true}).click();await send('这篇文献的摘要能支持什么判断？');assert.equal(sent[2].messages.length,2);assert.ok(sent[2].messages.at(-1).content.includes('Fixture paper on phage defense'));assert.ok(sent[2].messages.at(-1).content.includes('未读取全文'));
  await send('它有哪些局限，还需要什么实验证据？');assert.ok(sent[3].messages.some(m=>m.role==='assistant'&&m.content.includes('第 3 次模型回答')));assert.ok(sent[3].messages.at(-1).content.includes('Fixture paper on phage defense'));
  await page.locator('.research-turn').last().locator('.research-turn-papers > summary').click();await page.locator('.research-turn').last().getByRole('button',{name:'打开来源',exact:true}).first().click();assert.equal((await app.evaluate(()=>globalThis.__researchOpened)).at(-1),'https://doi.org/10.1234/test');
  await page.screenshot({path:path.join(screenshots,'research-chat.png')});
  failNext=true;await page.getByLabel('研究问题').fill('失败后重试的问题');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByRole('alert').waitFor();assert.equal(await page.locator('.research-turn').count(),2);assert.equal(await page.getByLabel('研究问题').inputValue(),'失败后重试的问题');await send('失败后重试的问题');assert.equal(sent.length,6);
  slowNext=true;await page.getByLabel('研究问题').fill('取消的问题');await page.getByRole('button',{name:'发送',exact:true}).click();await page.getByRole('button',{name:'取消生成',exact:true}).click();await page.waitForFunction(()=>!document.querySelector('.research-thinking'));assert.equal(await page.locator('.research-turn').count(),3);
  await page.getByLabel('研究对话记录').selectOption(firstId);await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===2);expected=2;
  await page.getByRole('button',{name:/^全部文献/}).click();await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.block-region').length>0);await page.getByRole('button',{name:'返回文献库',exact:true}).click();await page.getByRole('button',{name:'研究',exact:true}).click();
  await page.getByLabel('研究对话记录').selectOption(firstId);await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===2);await send('evidence: 请根据本地文献继续解释');assert.ok(sent.at(-1).messages.at(-1).content.includes('本地全文片段'));
  await page.locator('.research-turn').last().locator('summary').filter({hasText:'文献库原文片段'}).click();await page.locator('.research-turn').last().locator('.research-source').first().click();await page.locator('.reader-top').waitFor();await page.getByRole('button',{name:'返回文献库',exact:true}).click();await page.getByLabel('研究对话记录').waitFor();
  await app.close();app=null;page=await launch();page.on('pageerror',e=>errors.push(e.message));await page.getByRole('button',{name:'研究',exact:true}).click();await page.getByLabel('研究对话记录').selectOption(firstId);await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===3);
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,multiTurn:true,everyQuestionCallsModel:true,emptyLibrary:true,externalSearch:true,doiDedup:true,websiteEntrances:9,externalFollowups:true,newConversationIsolation:true,cancelAndRetry:true,sourceNavigation:true,restartPersistence:true,modelRequests:sent.length,screenshots}));
}finally{await app?.close();await new Promise(resolve=>server.close(resolve));}

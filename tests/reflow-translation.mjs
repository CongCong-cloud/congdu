import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-reflow-'));
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/reflow');fs.mkdirSync(screenshots,{recursive:true});
let app,failNext=false,requests=0,inflight=0,maxInflight=0;
const server=http.createServer(async(req,res)=>{
  if(req.url==='/v1/models'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{id:'translation-test'}]}));return;}
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);requests++;inflight++;maxInflight=Math.max(maxInflight,inflight);
  const fail=failNext;failNext=false;await new Promise(resolve=>setTimeout(resolve,100));inflight--;
  res.setHeader('Content-Type','application/json');
  if(fail){res.statusCode=503;res.end('{}');return;}
  const source=body.messages.at(-1).content;
  res.end(JSON.stringify({choices:[{message:{content:'测试译文：这是对应原文段落的中文翻译。 '+source.slice(0,65)}}]}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const endpoint=`http://127.0.0.1:${server.address().port}/v1`;
async function launch(){
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});return app.firstWindow();
}
try{
  let page=await launch();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('43 个内容块'));
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.getByLabel('自动翻译可见段落').uncheck();
  await page.getByRole('button',{name:'模型设置',exact:true}).click();
  await page.getByLabel('服务地址',{exact:true}).fill(endpoint);await page.getByLabel('模型名称',{exact:true}).fill('translation-test');
  await page.getByRole('button',{name:'保存设置',exact:true}).click();
  let paragraph=page.locator('.reflow-block').filter({hasText:'Reading a research paper is an active process.'}).first();
  failNext=true;await paragraph.getByRole('button',{name:'翻译',exact:true}).click();
  await paragraph.getByRole('alert').waitFor();assert.equal(await paragraph.locator('.inline-translation').count(),0);
  await paragraph.getByRole('button',{name:'重试翻译',exact:true}).click();await paragraph.locator('.inline-translation').waitFor();assert.equal(requests,2);
  await paragraph.getByRole('button',{name:'重新翻译',exact:true}).click();await page.getByText('段落译文已就绪',{exact:true}).waitFor();
  await page.waitForFunction(()=>!document.querySelector('.reflow-translation-toolbar progress'));assert.equal(requests,3);
  await page.getByRole('button',{name:'全文翻译',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.inline-translation').length>=3);
  await page.getByRole('button',{name:'停止全文翻译',exact:true}).click();
  await page.waitForTimeout(250);const stopped=requests,completed=await page.locator('.inline-translation').count();assert.ok(completed>=3&&completed<43);
  await page.waitForTimeout(200);assert.equal(requests,stopped,'cancel must stop scheduling new paragraphs');
  await app.close();app=null;page=await launch();page.on('pageerror',e=>errors.push(e.message));
  await page.locator('.paper-open').first().click();await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(n=>document.querySelectorAll('.inline-translation').length>=n,completed);assert.equal(requests,stopped,'restoring cached translations must not call the model');
  const restored=await page.locator('.inline-translation').count();
  failNext=true;await page.getByRole('button',{name:'全文翻译',exact:true}).click();await page.getByText(/全文翻译已暂停/).waitFor();
  assert.ok(await page.locator('.inline-translation').count()>=restored,'completed paragraphs stay available when a sibling request fails');assert.equal(await page.locator('.reflow-translation-error').count(),1);
  await page.getByRole('button',{name:'全文翻译',exact:true}).click();await page.getByText('全文翻译完成',{exact:true}).waitFor({timeout:30000});
  assert.equal(await page.locator('.inline-translation').count(),34,'all body blocks translate; the three page numbers and the six repeated page-furniture blocks do not');assert.equal(await page.locator('.reflow-translation-error').count(),0);
  const finished=requests;await page.getByRole('button',{name:'全文翻译',exact:true}).click();await page.getByText('全文译文已就绪',{exact:true}).waitFor();assert.equal(requests,finished);
  await page.screenshot({path:path.join(screenshots,'paragraphs.png')});
  await page.getByRole('button',{name:'模型设置',exact:true}).click();await page.getByLabel('模型名称',{exact:true}).fill('translation-test-new');await page.getByRole('button',{name:'保存设置',exact:true}).click();
  assert.equal(await page.locator('.inline-translation').count(),0,'changing models must not display stale translations');
  await page.getByRole('button',{name:'全文翻译',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.inline-translation').length>=1);
  await page.getByRole('button',{name:'返回文献库'}).click();await page.locator('.paper-open').first().click();await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length===34);await page.waitForTimeout(300);const navigated=requests;await page.waitForTimeout(250);assert.equal(requests,navigated,'navigation must cancel the queue');
  assert.deepEqual(errors,[]);assert.ok(maxInflight>=2&&maxInflight<=4,'whole-document calls use the shared bounded slots (peak '+maxInflight+')');
  console.log(JSON.stringify({passed:true,paragraphTranslation:true,retry:true,forceRetranslate:true,wholeDocument:34,cancelAndResume:true,restartCache:true,modelIsolation:true,navigationCancel:true,requests,maxInflight,screenshots}));
}finally{await app?.close();await new Promise(resolve=>server.close(resolve));}

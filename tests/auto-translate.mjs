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
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-auto-'));
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/auto');fs.mkdirSync(screenshots,{recursive:true});
let app,failNext=false;const sources=[];let inflight=0,maxInflight=0;
const server=http.createServer(async(req,res)=>{
  if(req.url==='/v1/models'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{id:'translation-test'}]}));return;}
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);
  const source=body.messages.at(-1).content;sources.push(source);inflight++;maxInflight=Math.max(maxInflight,inflight);
  const fail=failNext;failNext=false;await new Promise(resolve=>setTimeout(resolve,90));inflight--;
  res.setHeader('Content-Type','application/json');
  if(fail){res.statusCode=503;res.end('{}');return;}
  res.end(JSON.stringify({choices:[{message:{content:'自动翻译测试译文：'+source.slice(0,40)}}]}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const endpoint=`http://127.0.0.1:${server.address().port}/v1`;
async function launch(){
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});return app.firstWindow();
}
// Paragraphs actually inside the reading viewport, using the same margins as the app.
async function visibleTexts(page){return page.evaluate(()=>{const root=document.querySelector('.reflow-scroll'),box=root.getBoundingClientRect(),toolbar=document.querySelector('.reflow-translation-toolbar')?.getBoundingClientRect(),top=Math.max(box.top,toolbar?.bottom??box.top);return [...root.querySelectorAll('.reflow-block')].filter(el=>{const r=el.getBoundingClientRect();return el.dataset.repeat!=='true'&&r.bottom>top+8&&r.top<box.bottom-12;}).map(el=>el.querySelector('p')?.textContent??'').filter(Boolean);});}
// Visible paragraphs, the four paragraphs the app looks ahead, and what is translated.
async function coverage(page){return page.evaluate(()=>{const root=document.querySelector('.reflow-scroll'),box=root.getBoundingClientRect(),toolbar=document.querySelector('.reflow-translation-toolbar')?.getBoundingClientRect(),top=Math.max(box.top,toolbar?.bottom??box.top);const els=[...document.querySelectorAll('.reflow-block')];const usable=el=>el.dataset.repeat!=='true'&&(el.querySelector('p')?.textContent??'').trim().length>3;const vis=els.filter(el=>{const r=el.getBoundingClientRect();return usable(el)&&r.bottom>top+8&&r.top<box.bottom-12;});const last=els.indexOf(vis[vis.length-1]);const ahead=els.slice(last+1).filter(usable).slice(0,4);return {visible:vis.length,ahead:ahead.length,translatedAhead:ahead.filter(el=>el.querySelector('.inline-translation')).length,translated:els.filter(el=>el.querySelector('.inline-translation')).length};});}
async function blockTexts(page){return page.evaluate(()=>[...document.querySelectorAll('.reflow-block p')].map(p=>p.textContent??''));}
const prefix=text=>text.slice(0,30);
// Wait until automatic translation has nothing in flight and its debounce has elapsed.
async function settle(page){await page.waitForFunction(()=>!document.querySelector('.reflow-block-actions.translating'),null,{timeout:25000});await page.waitForTimeout(700);}

try{
  let page=await launch();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('43 个内容块'));
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length===34);
  const toggle=page.getByLabel('自动翻译可见段落');
  assert.equal(await toggle.isChecked(),true,'auto translation is on by default');
  await page.waitForTimeout(600);assert.equal(sources.length,0,'no model request before a model is configured');
  const initialVisible=await visibleTexts(page);assert.ok(initialVisible.length>0);
  await page.getByRole('button',{name:'模型设置',exact:true}).click();
  await page.getByLabel('服务地址',{exact:true}).fill(endpoint);await page.getByLabel('模型名称',{exact:true}).fill('translation-test');
  await page.getByRole('button',{name:'保存设置',exact:true}).click();
  // With a model configured, the paragraph on screen is translated without any click.
  await page.locator('.inline-translation').first().waitFor({timeout:20000});
  assert.ok(sources.length>=1,'the visible paragraph is translated automatically');
  assert.ok(initialVisible[0].startsWith(prefix(sources[0])),'translation starts with the paragraph at the top of the screen');
  await settle(page);
  const firstPass=await coverage(page);
  assert.ok(firstPass.visible>=1,'something is on screen');
  assert.ok(firstPass.translated>firstPass.visible,'auto translation also covers the paragraphs just below the screen');
  assert.ok(firstPass.ahead>=1&&firstPass.translatedAhead>=Math.min(2,firstPass.ahead),'the next four paragraphs are translated ahead of scrolling');
  assert.ok(await page.locator('.inline-translation').count()<14,'only the visible part plus a short look-ahead is translated');
  // Scrolling translates the newly visible region and leaves earlier text alone.
  const translatedBefore=await page.locator('.inline-translation').count();
  const before=sources.length;
  await page.locator('.reflow-block').nth(28).scrollIntoViewIfNeeded();
  await page.waitForFunction(n=>document.querySelectorAll('.inline-translation').length>n,translatedBefore,{timeout:25000});
  assert.ok(sources.length>before,'scrolling triggers translations for the new region');
  const texts=await blockTexts(page);const indexOf=source=>texts.findIndex(text=>text.startsWith(prefix(source)));
  assert.ok(sources.slice(before).some(source=>indexOf(source)>=20),'the scrolled-to paragraphs are the ones translated');
  assert.ok(sources.slice(before).every(source=>indexOf(source)<0||indexOf(source)>=20),'paragraphs left above the viewport are not translated again');
  await settle(page);
  await page.screenshot({path:path.join(screenshots,'auto-translate.png')});
  // Turning the switch off stops automatic work, even after scrolling.
  await toggle.uncheck();await page.waitForTimeout(300);
  const pausedRequests=sources.length,pausedTranslations=await page.locator('.inline-translation').count();
  await page.locator('.reflow-block').nth(8).scrollIntoViewIfNeeded();await page.waitForTimeout(1200);
  assert.equal(sources.length,pausedRequests,'switching auto translation off stops requests');
  assert.equal(await page.locator('.inline-translation').count(),pausedTranslations,'switching off does not add translations');
  await toggle.check();
  await page.waitForFunction(n=>document.querySelectorAll('.inline-translation').length>n,pausedTranslations,{timeout:25000});
  await settle(page);
  // A failing request pauses automatic mode instead of retrying forever.
  // Scroll to a paragraph that has not been translated yet: the look-ahead may
  // already have covered the paragraphs near the previous position.
  const pending=await page.evaluate(()=>{const els=[...document.querySelectorAll('.reflow-block')];const idx=els.findIndex(el=>el.dataset.repeat!=='true'&&!el.querySelector('.inline-translation')&&(el.querySelector('p')?.textContent??'').trim().length>3);return idx;});
  assert.ok(pending>=0,'some paragraph is still waiting to be translated');
  failNext=true;await page.locator('.reflow-block').nth(pending).scrollIntoViewIfNeeded();
  await page.locator('.toast').filter({hasText:'自动翻译已暂停'}).waitFor({timeout:30000});
  assert.equal(await toggle.isChecked(),false,'an error pauses automatic translation');
  const stopped=sources.length;await page.waitForTimeout(900);assert.equal(sources.length,stopped,'a paused auto mode does not keep retrying');
  // Cached translations come back after a restart without new model calls.
  await app.close();app=null;page=await launch();page.on('pageerror',e=>errors.push(e.message));
  await page.locator('.paper-open').first().click();await page.waitForFunction(()=>document.querySelectorAll('.block-region').length>0);
  await page.getByRole('button',{name:'重排',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length===34);
  assert.equal(await page.getByLabel('自动翻译可见段落').isChecked(),false,'the paused switch state survives a restart');
  const cached=await page.locator('.inline-translation').count();assert.ok(cached>=1,'cached translations are restored');
  const afterRestart=sources.length;await page.waitForTimeout(800);assert.equal(sources.length,afterRestart,'restored paragraphs are not translated again');
  assert.deepEqual(errors,[]);assert.ok(maxInflight>=2&&maxInflight<=4,'automatic paragraphs use the shared bounded slots (peak '+maxInflight+')');
  console.log(JSON.stringify({passed:true,visiblePlusFour:true,firstParagraphFirst:true,followScroll:true,switchPauses:true,errorPauses:true,statePersists:true,restartCache:cached,requests:sources.length,maxInflight,screenshots}));
}finally{await app?.close();await new Promise(resolve=>server.close(resolve));}

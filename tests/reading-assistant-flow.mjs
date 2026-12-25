import {_electron} from 'playwright';
import {launchEnv} from './launch-env.mjs';
import http from 'node:http';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
import {questionPresets} from '../src/reading-assistant.mjs';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-assistant-')),out=process.env.PAPERDESK_SCREENSHOTS;
const files=['rsc-2022-d2ra00199c.pdf','frontiers-2017-00105.pdf'].map(n=>path.join(process.env.PAPERDESK_REAL_SAMPLES,n));
const calls=[];const service=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'assistant-fixture'}]}));
 let raw='';for await(const part of req)raw+=part;
 const body=JSON.parse(raw);calls.push(body);
 res.end(JSON.stringify({choices:[{message:{content:'【本地答译测试】'+(body.messages?.at(-1)?.content??'').slice(0,180)}}]}));
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
let app,w,checks=0;
const btn=n=>w.getByRole('button',{name:n,exact:true});
const progress=()=>w.getByRole('progressbar',{name:'实时阅读进度',exact:true});
const value=async()=>{const v=await progress().getAttribute('aria-valuenow');return v===null?null:Number(v)};
const wait=async(check,msg,ms=15000)=>{for(let t=0;t<ms;t+=100){if(await check())return;await new Promise(r=>setTimeout(r,100))}throw Error(msg)};
const shot=async name=>{await w.waitForTimeout(350);const b64=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(b64,'base64'));};
const size=async(width,height,z=1)=>{await app.evaluate(({BrowserWindow},{width,height,z})=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(width,height);win.webContents.setZoomFactor(z)},{width,height,z});await w.waitForTimeout(900)};
async function launch(){
 app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_DATA_DIR:data,CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
 w=await app.firstWindow();w.setDefaultTimeout(20000);await w.locator('.library-footer').waitFor();
}
async function scrollEdge(end){
 await w.waitForTimeout(850);
 await w.evaluate(end=>{const s=document.querySelector('.reading-area .pdf-scroll,.reading-area .reflow-scroll');s.scrollTop=end?s.scrollHeight:0},end);
 await wait(async()=>{if(await value()===(end?100:0))return true;await w.evaluate(end=>{const s=document.querySelector('.reading-area .pdf-scroll,.reading-area .reflow-scroll');s.scrollTop=end?s.scrollHeight:0},end);return false},'progress edge '+end);
 checks++;
}
async function scrollWithin(page,fraction){
 await w.evaluate(({page,fraction})=>{const s=document.querySelector('.reading-area .pdf-scroll,.reading-area .reflow-scroll'),slot=s.querySelector('.pdf-page-slot[data-page-number="'+page+'"],section[data-page="'+page+'"]'),r=slot.getBoundingClientRect(),v=s.getBoundingClientRect();s.scrollTop+=r.top-v.top+r.height*fraction-28},{page,fraction});
 await w.waitForTimeout(700);
 const independent=await w.evaluate(()=>{
  const s=document.querySelector('.reading-area .pdf-scroll,.reading-area .reflow-scroll'),v=s.getBoundingClientRect(),pos=v.top+28,items=[...s.querySelectorAll('.pdf-page-slot[data-page-number],section[data-page]')],target=items.find(x=>x.getBoundingClientRect().bottom>pos)||items.at(-1),r=target.getBoundingClientRect();
  return {page:Number(target.dataset.pageNumber??target.dataset.page),ratio:Math.max(0,Math.min(1,(pos-r.top)/r.height)),total:Number(document.querySelector('.page-controls>span').textContent.replace(/\D/g,'')),atEnd:s.scrollHeight-s.clientHeight-s.scrollTop<=1,atStart:s.scrollTop<=1};
 });
 const expected=independent.atEnd?100:independent.atStart?0:Math.min(99,Math.max(1,Math.round(100*(independent.page-1+independent.ratio)/independent.total)));
 await wait(async()=>await value()===expected,'geometry percent expected '+expected+' actual '+await value());
 checks++;return expected;
}
async function open(id,title){
 if(await btn('返回文献库').isVisible())await btn('返回文献库').click();
 await w.locator('.paper-open').filter({hasText:title}).click();
 await progress().waitFor();await wait(async()=>await value()!==null,'read progress');
 await wait(async()=>{const r=await w.evaluate(id=>window.paperdesk.blocks(id),id);return r.ok&&r.data.length>100},'real parsed blocks',45000);
 await w.locator('.tool-tabs button').filter({hasText:'AI 问答'}).waitFor();
 assert.equal(await w.locator('.tool-tabs button').count(),2);
 assert.equal(await w.locator('.tool-tabs button.active').textContent(),'AI 问答');
 checks++;
}
try{
 await launch();await size(1440,880);
 await w.evaluate(()=>{localStorage.setItem('congdu.autoTranslate','off');localStorage.setItem('congdu.outlineOpen','0')});
 await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:files})},files);
 const imported=await w.evaluate(()=>window.paperdesk.importFiles());assert.equal(imported.data.length,2);
 const papers=imported.data.map(x=>x.document);
 await w.reload();await w.locator('.library-footer').waitFor();
 const [a,b]=papers;const currentTitle=id=>w.evaluate(async id=>(await window.paperdesk.list()).data.find(p=>p.id===id).title,id);await open(a.id,a.title);
 await scrollEdge(false);const originalBlock=w.locator('.pdf-sheet[data-page-number="1"] .block-region').first();await originalBlock.focus();await originalBlock.press('Enter');await btn('选段翻译').click();assert.ok(await w.getByRole('dialog',{name:'选段翻译'}).locator('.source-quote').textContent());await btn('关闭选段翻译').click();checks++;const a1=await scrollWithin(2,.22),a2=await scrollWithin(2,.74);assert.ok(a2>a1,'within-page progress must move');await shot('assistant-light-mid');
 await scrollEdge(true);await shot('assistant-pdf-end');await scrollEdge(false);
 await scrollWithin(3,.26);const before=await value();await btn('放大').click();await w.waitForTimeout(1000);assert.ok(Math.abs(await value()-before)<=12);
 await btn('重排').click();await w.locator('.reflow-block').first().waitFor();await w.getByLabel('重点高亮').uncheck();await w.waitForTimeout(900);
 assert.ok(Math.abs(await value()-before)<20,'mode change stays near the current document page');checks+=2;
 await scrollEdge(false);const r1=await scrollWithin(3,.15),r2=await scrollWithin(3,.8);assert.ok(r2>r1);await scrollEdge(true);await scrollEdge(false);
 // Actual local mock configuration (no external network). Automatic translation is off.
 await btn('模型设置').click();await w.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');await w.getByLabel('模型名称',{exact:true}).fill('assistant-fixture');await btn('保存设置').click();await w.locator('.settings-dialog').waitFor({state:'detached'});
 const question=w.getByLabel('文献问题'),scope=w.getByLabel('允许联网检索文献');
 assert.equal(await w.locator('.assistant-preset').count(),7);const pre=calls.length;
 for(const preset of questionPresets){await question.fill('');await btn(preset.title).click();assert.equal(await question.inputValue(),preset.prompt);assert.equal(await scope.isChecked(),true);checks++}
 await w.waitForTimeout(700);assert.equal(calls.length,pre,'preset clicks do not generate model requests');await shot('assistant-preset-draft');
 // An explicit user choice, not implicit preset behavior, survives draft reopening.
 await scope.uncheck();await w.waitForTimeout(400);assert.equal(await scope.isChecked(),false);
 await btn('返回文献库').click();await w.locator('.library-footer').waitFor();await w.locator('.paper-open').filter({hasText:await currentTitle(a.id)}).click();await question.waitFor();
 await wait(async()=>await question.inputValue()===questionPresets.at(-1).prompt,'restored preset draft');assert.equal(await scope.isChecked(),false);checks++;
 await question.fill('');await btn('总结论文').click();assert.equal(await scope.isChecked(),false,'preset must respect explicit offline selection');await question.press('End');await question.press('Space');await question.fill((await question.inputValue())+'请列出证据。');const finalQuestion=await question.inputValue();
 assert.ok(finalQuestion.endsWith('请列出证据。'));await btn('发送问题').click();await w.locator('.reader-answer-text').last().waitFor();
 assert.equal(calls.length,pre+1,'confirmed preset sends one local answer request');
 assert.ok(calls.at(-1).messages.at(-1).content.includes(finalQuestion.trim())&&calls.at(-1).messages.at(-1).content.includes('未发起在线检索'));assert.equal(await scope.isChecked(),true,'a fresh question defaults to allowing search');checks++;
 // Preserve the selected-block translation workflow separately from AI chat.
 await btn('重排').click();await w.locator('.reflow-block').first().waitFor();
 const block=w.locator('.reflow-block[data-block-id] > p').filter({hasText:/[A-Za-z]{5}/}).nth(6);await block.scrollIntoViewIfNeeded();await block.click();
 const translation=btn('选段翻译');await wait(async()=>await translation.isEnabled(),'selected block enables manual translate');
 await translation.click();const dlg=w.getByRole('dialog',{name:'选段翻译'});await dlg.waitFor();assert.ok(await dlg.locator('.source-quote').textContent());
 const beforeTranslation=calls.length;await btn('翻译选中内容').click();await dlg.locator('.translated-text').waitFor();assert.match(await dlg.locator('.translated-text').textContent(),/本地答译测试/);assert.equal(calls.length,beforeTranslation+1);
 await btn('翻译选中内容').click();await dlg.getByText('已读取本地译文缓存',{exact:true}).waitFor();assert.equal(calls.length,beforeTranslation+1);await shot('assistant-selected-translation');await w.keyboard.press('Escape');await dlg.waitFor({state:'detached'});checks+=2;
 // Existing per-block translate button, separate from dialog and QA.
 const inline=w.locator('.reflow-block[data-block-id]:not(.publication-note):not(.heading):not(.byline):not(.title)').filter({hasText:/[A-Za-z]{6}/}).nth(10);await inline.scrollIntoViewIfNeeded();await inline.hover();
 const inlineTranslate=inline.getByRole('button',{name:'翻译',exact:true});if(await inlineTranslate.count()){await inlineTranslate.click();await inline.locator('.inline-translation').waitFor();checks++}
 // Real range selection still opens the per-paper question draft with a source anchor.
 const quoteBlock=w.locator('.reflow-block[data-block-id]:not(.publication-note):not(.heading):not(.byline):not(.title) > p').filter({hasText:/[A-Za-z]{5}/}).nth(7);await quoteBlock.scrollIntoViewIfNeeded();
 await quoteBlock.evaluate(el=>{const range=document.createRange();range.selectNodeContents(el);const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range)});
 await quoteBlock.dispatchEvent('mouseup');const selection=w.getByRole('toolbar',{name:'选中文本操作'});await selection.waitFor();
 const callsBeforePick=calls.length;await selection.getByRole('button',{name:'提问',exact:true}).click();assert.ok((await question.inputValue()).length>5);await w.getByRole('button',{name:'移除原文关联'}).waitFor();assert.equal(calls.length,callsBeforePick);
 await w.getByRole('button',{name:'移除原文关联'}).click();await question.fill('');checks++;
 await w.locator('.tool-tabs button').filter({hasText:'笔记'}).click();await w.getByLabel('笔记内容').fill('隔离库阅读助手笔记');await btn('保存笔记').click();await w.locator('.note-card').filter({hasText:'隔离库阅读助手笔记'}).waitFor();checks++;
 // Cross-document default, previous reading position and note remain associated.
 await open(b.id,await currentTitle(b.id));await scrollEdge(false);await scrollWithin(3,.4);await shot('assistant-second-paper');
 await btn('更多阅读工具').click();await w.locator('.more-sheet').getByRole('button',{name:'深色模式',exact:true}).click();if(await w.locator('.more-sheet').isVisible())await btn('更多阅读工具').click();
 await size(1280,840,1.25);await shot('assistant-dark-125');
 const box=await progress().boundingBox();const width=await w.evaluate(()=>innerWidth);assert.ok(box.x>=0&&box.x+box.width<=width+2);
 await size(1440,880);await btn('更多阅读工具').click();await w.locator('.more-sheet').getByRole('button',{name:'深色模式',exact:true}).click();if(await w.locator('.more-sheet').isVisible())await btn('更多阅读工具').click();
 await btn('更多阅读工具').click();await w.locator('.more-sheet').getByRole('button',{name:'护眼模式',exact:true}).click();if(await w.locator('.more-sheet').isVisible())await btn('更多阅读工具').click();
 await btn('目录').click();await w.getByRole('complementary',{name:'章节目录'}).waitFor();await shot('assistant-eye-outline');checks+=2;
 await btn('目录').click();await btn('重排').click();await w.locator('.reflow-block').first().waitFor();await w.waitForTimeout(900);
 await btn('文内查找').click();await w.getByLabel('文内关键词').fill('Discussion');await w.waitForTimeout(900);assert.equal(await progress().count(),1,'search must not duplicate progress');assert.ok((await value())>=50&&(await value())<75,'search progress follows page 5 of 8');await shot('assistant-eye-search');await btn('关闭文内查找').click();await wait(async()=>await w.getByLabel('文内关键词').count()===0,'find panel close');assert.equal(await progress().count(),1);checks++;
 await scrollWithin(4,.43);const saved=await value();await w.waitForTimeout(900);await app.close();app=null;
 await launch();await btn('继续阅读').click();await progress().waitFor();await wait(async()=>await value()!==null&&Math.abs(await value()-saved)<=10,'reopen progress near saved position');checks++;
 // Emulate legacy persisted translate tab only inside the isolated test data.
 await btn('返回文献库').click();await w.locator('.library-footer').waitFor();
 await w.evaluate(async({id,tabs})=>{await window.paperdesk.readerSnapshot({id,tabs,page:2,zoom:1,mode:'pdf',tab:'translate',tools:true})},{id:b.id,tabs:[a.id,b.id]});
 await w.waitForTimeout(400);await w.reload();await btn('继续阅读').click();await w.locator('.assistant-presets').waitFor();assert.equal(await w.locator('.tool-tabs button.active').textContent(),'AI 问答');checks++;
 console.log(JSON.stringify({actual:true,realPapers:2,checks,presetCount:7,presetClickHttp:0,confirmHttp:1,selectedManualHttp:1,selectedCacheHttp:0,draftOfflineRestored:true,legacyTranslateMigrated:true,note:true,progress:{pdf:[0,a1,a2,100],reflow:[0,r1,r2,100],reopened:saved},requests:calls.length}));
}catch(e){if(w&&!w.isClosed())await shot('assistant-failure').catch(()=>{});throw e}
finally{if(app)await app.close();await new Promise(r=>service.close(r))}

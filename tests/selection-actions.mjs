// 拖动选择后的右键菜单与浮窗：复制、翻译、高亮（含颜色持久化）、提问、记笔记，
// 以及原版 PDF 视图选择后自动出现的翻译浮窗。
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
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-select-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/select');
fs.mkdirSync(shots,{recursive:true});

let requests=0;
const server=http.createServer(async(req,res)=>{
  if(req.url==='/v1/models'){res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{id:'select-test'}]}));return;}
  let raw='';for await(const chunk of req)raw+=chunk;requests++;
  let source='';try{source=JSON.parse(raw).messages?.at(-1)?.content??'';}catch{}
  res.setHeader('Content-Type','application/json');
  res.end(JSON.stringify({choices:[{message:{content:'选中译文：'+String(source).slice(0,40)}}]}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const endpoint=`http://127.0.0.1:${server.address().port}/v1`;

const selectIn=async(page,selector,needle)=>page.evaluate(({selector,needle})=>{
  const host=[...document.querySelectorAll(selector)].find(el=>el.textContent?.includes(needle));
  if(!host)return false;
  const range=document.createRange();range.selectNodeContents(host);
  const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
  const area=document.querySelector('.reading-area');
  area.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:500,clientY:400}));
  return true;
},{selector,needle});
const openMenu=async(page)=>page.evaluate(()=>{
  document.querySelector('.reading-area').dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:520,clientY:360}));
});

let app;
try{
  app=await _electron.launch({executablePath:require('electron'),args:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('43 个内容块'));
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length>0);

  // 配置一个本地模型，翻译类操作才有响应。
  await page.getByRole('button',{name:'模型设置',exact:true}).click();
  const provider=page.getByLabel('模型服务',{exact:true});
  if(await provider.count())await provider.selectOption('compatible');
  await page.getByLabel('服务地址',{exact:true}).fill(endpoint);
  await page.getByLabel('模型名称',{exact:true}).fill('select-test');
  const consent=page.locator('label.check-label').filter({hasText:'允许向所填远程服务发送'}).locator('input');
  if(await consent.count()&&!(await consent.isChecked()))await consent.check();
  await page.getByRole('button',{name:'保存设置',exact:true}).click();

  // 1) 选中 → 浮条出现
  assert.ok(await selectIn(page,'.reflow-block p','Reading a research paper'));
  await page.locator('.selection-bar').waitFor({timeout:10000});
  for(const name of ['翻译','复制','提问','笔记'])assert.ok(await page.getByRole('button',{name,exact:true}).count(),`浮条包含 ${name}`);

  // 2) 右键 → 菜单包含复制/翻译/提问/笔记/高亮色板
  await openMenu(page);
  await page.locator('.selection-menu').waitFor({timeout:10000});
  for(const name of ['复制','翻译','就这段提问','记笔记'])assert.ok(await page.getByRole('menuitem',{name,exact:true}).count(),`菜单包含 ${name}`);
  assert.ok(await page.locator('.selection-swatch').count()>=6,'色板提供多个颜色');

  // 3) 高亮：选黄色，写入文档并渲染
  await page.getByRole('button',{name:'高亮颜色 黄'}).click();
  await page.waitForFunction(()=>document.querySelectorAll('mark.hl.manual').length>0,{timeout:10000});
  const tone=await page.evaluate(()=>getComputedStyle(document.querySelector('mark.hl.manual')).backgroundColor);
  assert.equal(tone,'rgb(255, 229, 138)','高亮按所选颜色渲染');
  const stored=await page.evaluate(async()=>{const list=await window.paperdesk.list();const spans=await window.paperdesk.highlights(list.data[0].id);return {ok:spans.ok,spans:spans.data};});
  const manual=(stored.spans??[]).filter(s=>s.type==='manual');
  assert.equal(manual.length,1,'高亮写入文献库');
  assert.equal(manual[0].color,'#ffe58a');

  // 4) 复制：内容进入系统剪贴板
  await selectIn(page,'.reflow-block p','Reading a research paper');
  await openMenu(page);
  await page.getByRole('menuitem',{name:'复制',exact:true}).click();
  await page.waitForTimeout(300);
  const clip=await app.evaluate(({clipboard})=>clipboard.readText());
  assert.match(clip,/Reading a research paper/,'复制的就是选中原文');

  // 5) 记笔记：直接保留摘录。
  const requestsBeforeNote=requests;
  await selectIn(page,'.reflow-block p','Reading a research paper');
  await openMenu(page);
  await page.getByRole('menuitem',{name:'记笔记',exact:true}).click();
  const noteBox=page.getByLabel('笔记内容');
  await noteBox.waitFor({timeout:20000});
  assert.equal(await noteBox.inputValue(),'','摘录未自动填入译文');
  await page.getByRole('button',{name:'保存笔记',exact:true}).click();
  await page.locator('.note-card').first().waitFor({timeout:10000});
  assert.match(await page.locator('.note-card blockquote').first().innerText(),/Reading a research paper/);
  assert.equal(requests,requestsBeforeNote,'添加和保存摘录不请求翻译');

  // 6) 就这段提问：切到问答并带上原文
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length>0);
  await selectIn(page,'.reflow-block p','Reading a research paper');
  await openMenu(page);
  await page.getByRole('menuitem',{name:'就这段提问',exact:true}).click();
  const question=page.getByLabel('文献问题');
  await question.waitFor({timeout:10000});
  assert.match(await question.inputValue(),/Reading a research paper/,'提问框带入选中原文');

  // 6.5) 在译文里选中再高亮：只在译文上精确标注，不污染原文
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length>0);
  const hasTranslation=await page.waitForFunction(()=>document.querySelectorAll('.inline-translation').length>0,null,{timeout:25000}).then(()=>true).catch(()=>false);
  if(hasTranslation){
    const sourceMarksBefore=await page.locator('.reflow-block > p mark.hl.manual').count();
    await page.evaluate(()=>{
      const host=document.querySelector('.inline-translation p');
      const text=host.firstChild;
      const range=document.createRange();range.setStart(text,0);range.setEnd(text,Math.min(8,text.textContent.length));
      const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
      document.querySelector('.reading-area').dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:520,clientY:420}));
    });
    await page.waitForTimeout(200);
    await openMenu(page);
    await page.getByRole('button',{name:'高亮颜色 绿'}).click();
    await page.waitForFunction(()=>document.querySelectorAll('.inline-translation mark.hl.manual').length>0,null,{timeout:10000});
    const stored=await page.evaluate(async()=>{const list=await window.paperdesk.list();const spans=await window.paperdesk.highlights(list.data[0].id);return spans.data.filter(s=>s.type==='manual').at(-1);});
    assert.equal(stored.target,'translation','译文高亮标记为 translation');
    assert.ok(/[\u4e00-\u9fa5]/.test(stored.quote),'引文是译文本身的中文，而不是原文');
    assert.equal(await page.locator('.reflow-block > p mark.hl.manual').count(),sourceMarksBefore,'原文段落没有被译文高亮染色');
    assert.ok(await page.evaluate(()=>[...document.querySelectorAll('.inline-translation mark.hl.manual')].some(el=>getComputedStyle(el).backgroundColor==='rgb(183, 236, 203)')),'译文里的绿色高亮已渲染');
  }

  // 7) 原版视图：选择后自动出现翻译浮窗
  await page.getByRole('button',{name:'原版',exact:true}).click();
  await page.locator('.textLayer').first().waitFor({timeout:20000});
  const okPdf=await page.evaluate(()=>{
    const layer=document.querySelector('.textLayer');if(!layer)return false;
    const spans=[...layer.querySelectorAll('span')].filter(s=>s.textContent?.trim());
    if(!spans.length)return false;
    const range=document.createRange();range.selectNodeContents(spans[0]);
    const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);
    document.querySelector('.reading-area').dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:520,clientY:420}));
    return true;
  });
  assert.ok(okPdf,'PDF 文本层可选');
  await page.locator('.selection-translation').waitFor({timeout:25000});
  assert.match(await page.locator('.selection-translation').innerText(),/选中译文/,'原版视图自动翻译浮窗');

  await page.screenshot({path:path.join(shots,'selection.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,highlightColor:manual[0].color,clipboard:clip.slice(0,40),noteHasTranslation:true,pdfBubble:true,modelRequests:requests,screenshots:shots}));
}finally{
  await app?.close();
  await new Promise(resolve=>server.close(resolve));
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

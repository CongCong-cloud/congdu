import http from 'node:http';
let calls=[];
const service=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'test-model'}]}));
  let raw='';for await(const chunk of req)raw+=chunk;
  const payload=JSON.parse(raw),source=payload.messages?.at(-1)?.content??'';
  calls.push(source);
  const content=source==='Ocean'?'海洋':source==='Measurements'?'测量':source==='data'?'数据':source.endsWith('2.')?'第二段合并译文。':'海洋数据呈现出趋势。测量证实了这一结果。';
  if(source==='Measurements')await new Promise(r=>setTimeout(r,1000));
  res.end(JSON.stringify({choices:[{message:{content}}]}));
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
import {_electron} from 'playwright';
import {PDFDocument,PDFName,PDFString} from 'pdf-lib';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-long-'));
const file=path.join(data,'long-reading.pdf');
const pdf=await PDFDocument.create();
for(let n=1;n<=80;n++){
  const page=pdf.addPage([600,800]);
  page.drawText('Chapter '+n,{x:65,y:710,size:25});
  page.drawText('Original page '+n+' for the reading test.',{x:65,y:590,size:16});
}
const ctx=pdf.context,root=ctx.nextRef(),child=ctx.nextRef();
ctx.assign(root,ctx.obj({Type:'Outlines',Count:1,First:child,Last:child}));
ctx.assign(child,ctx.obj({Title:PDFString.of('Final chapter'),Parent:root,Dest:[pdf.getPage(79).ref,'Fit']}));
pdf.catalog.set(PDFName.of('Outlines'),root);
fs.writeFileSync(file,await pdf.save());
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||path.join(process.env.ELECTRON_OVERRIDE_DIST_PATH,"electron.exe"),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[process.cwd()],env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'},timeout:30000});
try{
  const win=await app.firstWindow();
  win.setDefaultTimeout(10000);
  await win.locator('.library-footer').waitFor();
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);
  const saved=await win.evaluate(async()=>{
    const result=await window.paperdesk.importFiles();
    const paper=result.data[0].document;
    return window.paperdesk.saveBlocks(paper.id,Array.from({length:80},(_,i)=>({kind:'text',page:i+1,text:'Ocean data show a trend. Measurements confirm result '+(i+1)+'.',bbox:[.1,.1,.5,.05]})),80,'Long reader test');
  });
  assert.ok(saved.ok,saved.error);
  await win.reload();
  await win.locator('.paper-open').first().click();

  const button=name=>win.getByRole('button',{name,exact:true});

  const shot=name=>win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,name+'.png')});
  const settings=async()=>{
    await button('排版与快捷键').click();
    return win.locator('.reader-options[open]');
  };
  const tick=ms=>win.waitForTimeout(ms);
  const block=win.locator('.reflow-block').first();
  const select=async (word,translated=false)=>block.evaluate((b,{word,translated})=>{
    const root=[...b.querySelectorAll(translated?'.inline-translation p':':scope > p')].find(el=>el.textContent.includes(word));
    const w=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
    let node;
    while((node=w.nextNode())){
      const i=node.data.indexOf(word);if(i<0)continue;
      const range=new Range();range.setStart(node,i);range.setEnd(node,i+word.length);
      const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
      root.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));return;
    }
    throw Error('word missing '+word);
  },{word,translated});
  await button('重排').click();await block.waitFor();
  await win.getByLabel('自动翻译可见段落').uncheck();
  await win.getByLabel('重点高亮').uncheck();
  await button('模型设置').click();
  await win.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');
  await button('保存并测试连接').click();
  await win.getByText('连接成功，发现 1 个模型。',{exact:true}).waitFor();
  await win.getByLabel('模型名称',{exact:true}).fill('test-model');await button('保存设置').click();
  let panel=await settings();
  await panel.getByLabel('划词即译').selectOption('原版和重排');
  await panel.getByLabel('自动隐藏阅读工具栏').check();
  await shot('reading-controls');
  await panel.getByRole('button',{name:'关闭'}).click();
  await select('Measurements');await tick(420);await select('Ocean');
  const popup=win.locator('.selection-translation p');
  await popup.filter({hasText:'海洋'}).waitFor();
  await tick(1100);
  assert.equal(await popup.innerText(),'海洋');
  await shot('instant-translation');
  await win.keyboard.press('Escape');await win.evaluate(()=>getSelection().removeAllRanges());
  await win.getByLabel('双语显示').selectOption('逐句对照');
  await block.hover();await block.getByRole('button',{name:'翻译',exact:true}).click();
  const lines=block.locator('.sentence-line');await lines.nth(3).waitFor();
  const order=await lines.evaluateAll(els=>els.sort((a,b)=>a.getBoundingClientRect().top-b.getBoundingClientRect().top).map(e=>e.textContent.trim()));
  assert.deepEqual(order,['Ocean data show a trend.','海洋数据呈现出趋势。','Measurements confirm result 1.','测量证实了这一结果。']);
  assert.deepEqual(await lines.allTextContents().then(values=>values.map(t=>t.trim())),order);
  await lines.first().hover();assert.equal(await block.locator('[data-linked]').count(),2);
  await shot('sentence-rows');
  const before=calls.length;
  await select('海洋',true);await tick(550);assert.equal(calls.length,before);
  await win.keyboard.press('Escape');await win.evaluate(()=>getSelection().removeAllRanges());
  await select('data');await popup.filter({hasText:'数据'}).waitFor();
  await win.keyboard.press('Escape');await win.evaluate(()=>getSelection().removeAllRanges());
  await select('confirm');
  await win.locator('.reading-area').evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:480,clientY:310})));
  await button('高亮颜色 黄').click();
  await block.locator('mark.hl.manual').filter({hasText:'confirm'}).waitFor();
  await win.getByLabel('双语显示').selectOption('双语');
  assert.equal(await block.locator('mark.hl.manual').innerText(),'confirm');
  await win.getByLabel('双语显示').selectOption('逐句对照');
  const second=win.locator('.reflow-block').nth(1);
  await second.hover();await second.getByRole('button',{name:'翻译',exact:true}).click();
  await win.locator('[data-paired=fallback]').first().waitFor();
  panel=await settings();
  await panel.getByLabel('划词即译').selectOption('手动翻译');
  await panel.getByRole('button',{name:'关闭'}).click();
  const count=calls.length;
  await select('trend');await tick(520);assert.equal(calls.length,count);
  await win.keyboard.press('Escape');await win.evaluate(()=>getSelection().removeAllRanges());
  const toolbar=win.locator('.reader-top');
  await win.mouse.move(690,460);await win.mouse.wheel(0,330);
  await toolbar.waitFor({state:'hidden'});await shot('bars-hidden');
  await win.locator('.reflow-block').nth(4).locator(':scope > p').evaluate(el=>{
    const range=new Range();range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);
    el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
  });
  await win.locator('.selection-bar').waitFor();assert.equal(await toolbar.isVisible(),false);
  await win.mouse.wheel(0,-100);await toolbar.waitFor();
  await win.mouse.wheel(0,360);await toolbar.waitFor({state:'hidden'});
  await win.mouse.move(600,4);await toolbar.waitFor();
  await button('原版').click();await win.locator('.pdf-scroll').waitFor();
  await win.mouse.move(700,420);await win.mouse.wheel(0,260);await toolbar.waitFor({state:'hidden'});
  await button('显示阅读工具栏').click();await toolbar.waitFor();
  panel=await settings();
  await panel.getByLabel('划词即译').selectOption('仅原版');
  await panel.getByRole('button',{name:'关闭'}).click();
  await win.locator('.textLayer span').first().waitFor();
  await win.locator('.textLayer span').first().scrollIntoViewIfNeeded();
  await win.evaluate(()=>{
    const el=[...document.querySelectorAll('.textLayer span')].find(n=>n.textContent.trim()&&n.getBoundingClientRect().width>0);
    const range=new Range();range.selectNodeContents(el);getSelection().removeAllRanges();getSelection().addRange(range);
    el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
  });
  await popup.filter({hasText:'海洋数据'}).waitFor();
  console.log(JSON.stringify({pdfSelection:true,secondSentenceMark:true,selection:true,lateReply:true,paired:true,fallback:true,manual:true,toolbar:true,calls:calls.length}));
 }catch(e){console.log(calls.slice(0,6));await (await app.firstWindow()).screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'reading-error.png')});throw e}
finally{await app.close();service.close()}

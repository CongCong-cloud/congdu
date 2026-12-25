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
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||path.join(process.env.ELECTRON_OVERRIDE_DIST_PATH,'electron.exe'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[process.cwd()],env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'},timeout:30000});
try{
  const win=await app.firstWindow();
  win.setDefaultTimeout(10000);
  await win.locator('.library-footer').waitFor();
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);
  const saved=await win.evaluate(async()=>{
    const result=await window.paperdesk.importFiles();
    const paper=result.data[0].document;
    return window.paperdesk.saveBlocks(paper.id,Array.from({length:80},(_,i)=>({kind:'heading',page:i+1,text:'Chapter '+(i+1),bbox:[.1,.1,.5,.05]})),80,'Long reader test');
  });
  assert.ok(saved.ok,saved.error);
  await win.reload();
  await win.locator('.paper-open').first().click();
  const waitPage=async n=>{
    await win.waitForFunction(n=>{
      const slot=document.querySelector('.pdf-page-slot[data-page-number="'+n+'"]');
      if(!slot?.querySelector('.textLayer span'))return false;
      const r=slot.getBoundingClientRect();
      return r.top<innerHeight&&r.bottom>150;
    },n,{timeout:8000});
    await win.waitForTimeout(300);
  };
  await waitPage(1);
  const btn=name=>win.getByRole('button',{name,exact:true});
  if(!process.env.BASELINE&&process.env.OUTLINE_TEST){
    await btn('目录').click();
    await win.getByText('Final chapter',{exact:true}).waitFor();
    await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'outline.png')});
    await win.locator('.outline-dock .outline-jump').filter({hasText:'Final chapter'}).click();
    await waitPage(80);
    await btn('显示解析标题').click();
    await win.getByLabel('筛选章节').fill('Chapter 36');
    await win.locator('.outline-dock .outline-jump').first().click();
    await waitPage(36);
    await btn('关闭目录').click();
    await btn('返回阅读位置').click();await waitPage(80);
    await btn('前进阅读位置').click();await waitPage(36);
    const number=win.getByLabel('当前页码',{exact:true});
    await number.fill('7');await number.press('Escape');
    assert.equal(await number.inputValue(),'36');
    await number.fill('47');await number.press('Enter');await waitPage(47);
    await win.keyboard.press('Alt+Shift+ArrowLeft');await waitPage(36);
    const offset=()=>win.evaluate(()=>{
      const sheet=document.querySelector('.pdf-page-slot[data-page-number="36"]').getBoundingClientRect();
      return (document.querySelector('.pdf-scroll').getBoundingClientRect().top+28-sheet.top)/sheet.height;
    });
    const start=await offset();
    await btn('放大').click();await waitPage(36);
    assert.ok(Math.abs(await offset()-start)<.02,'preserve vertical reading position on zoom');
    await btn('缩小').click();await waitPage(36);
    assert.ok(Math.abs(await offset()-start)<.02,'preserve vertical reading position on zoom reset');
    await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'reading-history.png')});
    const rail=win.getByRole('slider',{name:'阅读进度'}),box=await rail.boundingBox();
    const at=n=>win.mouse.move(box.x+(n-1)/79*box.width,box.y+box.height/2);
    await at(36);await win.mouse.down();await at(68);
    await win.locator('.rail-peek canvas:visible').waitFor();
    await win.locator('.rail-peek').getByText('Chapter 68',{exact:true}).waitFor();
    assert.equal(await number.inputValue(),'36');
    await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'rail.png')});
    await win.keyboard.press('Escape');await win.mouse.up();
    assert.equal(await number.inputValue(),'36');
    await at(36);await win.mouse.down();await at(22);await at(60);await win.mouse.up();
    await waitPage(60);
    await btn('返回阅读位置').click();await waitPage(36);
    await rail.focus();await win.keyboard.press('End');await win.keyboard.press('Enter');
    await waitPage(80);await btn('返回阅读位置').click();await waitPage(36);
  }
  const timings=[];
  if(!process.env.BASELINE){
    for(const term of ['Original page','reading test']){
      await btn('文内查找').click();
      const start=Date.now();
      await win.getByLabel('文内关键词').fill(term);
      await win.waitForFunction(()=>document.querySelector('.paper-find [role=status]')?.textContent==='1 / 80 · 第 1 页');
      timings.push(Date.now()-start);
      await btn('上一处').click();
      await waitPage(80);
      await btn('关闭文内查找').click();
      if(process.env.OUTLINE_TEST){await btn('返回阅读位置').click();await waitPage(36)}
    }
  }
  const counts=[];
  for(const n of [1,10,20,30,40,50,60,70,80,1]){
    await win.locator('.pdf-page-slot[data-page-number="'+n+'"]').evaluate(el=>el.scrollIntoView({block:'start'}));
    await waitPage(n);
    counts.push(await win.locator('.pdf-sheet canvas').count());
  }
  console.log(JSON.stringify({pages:80,rail:!!process.env.OUTLINE_TEST,history:!!process.env.OUTLINE_TEST,searchMs:timings,outline:!process.env.BASELINE&&!!process.env.OUTLINE_TEST,canvasCounts:counts}));
  if(!process.env.BASELINE)assert.ok(Math.max(...counts)<12);
}finally{await app.close();}

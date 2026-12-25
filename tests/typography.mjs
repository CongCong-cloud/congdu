const sample=[
  ['heading','Seasonal changes in coastal water temperature','近岸水温的季节变化'],
  ['text','In the shallow waters of the eastern bay, the timing of spring warming varied considerably among stations. The first sustained increase in temperature occurred in early April at sheltered sites, nearly two weeks before it was observed along the open coast (Fig. 2A).','东部海湾浅水区各站点的春季升温时间差异明显。避风站点在四月初首次出现持续升温，比开阔海岸的站点早近两周（图 2A）。'],
  ['text','To examine whether this pattern persisted across years, we compared daily observations from the same six stations. The difference was greatest on clear days with light winds. After a series of storms in late May, temperatures at the two sites converged and remained within 0.5 °C of each other for the rest of the month.','为检验这一规律是否在不同年份持续出现，我们比较了同一批六个站点的逐日观测记录。晴朗且风力较弱时，温差最为明显。五月下旬连续几场风暴过后，两处水温趋于一致，此后直到月底，温差始终保持在 0.5 °C 以内。'],
  ['text','The hourly records also revealed a brief cooling period before sunrise. This feature was difficult to distinguish in the monthly averages, which varied little across the study area.','逐小时记录还显示，日出前存在短暂的降温过程。研究区域内各站点的月均温差别很小，因而难以从月平均值中看出这一特征。']
];
import http from 'node:http';
let calls=[];
const service=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'test-model'}]}));
  let raw='';for await(const chunk of req)raw+=chunk;
  const payload=JSON.parse(raw),source=payload.messages?.at(-1)?.content??'';
  calls.push(source);
  const content=sample.find(row=>row[1]===source)?.[2]||'示例';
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
  const saved=await win.evaluate(async sample=>{
    const result=await window.paperdesk.importFiles();
    const paper=result.data[0].document;
    return window.paperdesk.saveBlocks(paper.id,sample.map(([kind,text],i)=>({kind,page:1,text,bbox:[.1,.1+i*.2,.8,.15]})),80,'Coastal observations · Typography sample');
  },sample);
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
  await button('重排').click();await block.waitFor();
  await win.getByLabel('自动翻译可见段落').uncheck();
  await win.getByLabel('重点高亮').uncheck();
  await button('模型设置').click();
  await win.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');
  await button('保存并测试连接').click();
  await win.getByText('连接成功，发现 1 个模型。',{exact:true}).waitFor();
  await win.getByLabel('模型名称',{exact:true}).fill('test-model');await button('保存设置').click();

  for(let i=0;i<sample.length;i++){
    const item=win.locator('.reflow-block').nth(i);
    await item.hover();
    await item.getByRole('button',{name:'翻译',exact:true}).click();
    await item.locator('.inline-translation').waitFor();
  }
  const paragraph=win.locator('.reflow-block').nth(1);
  const measure=()=>paragraph.evaluate(item=>{
    const a=item.querySelector(':scope > p'),b=item.querySelector('.inline-translation p');
    const source=getComputedStyle(a),zh=getComputedStyle(b);
    return {en:source.fontFamily,size:source.fontSize,leading:source.lineHeight,zh:zh.fontFamily,zhSize:zh.fontSize,
      zhLeading:zh.lineHeight,dots:zh.textDecorationStyle,indent:b.getBoundingClientRect().left-a.getBoundingClientRect().left};
  });
  const snap=async name=>{
    await win.mouse.move(20,25);
    await win.locator('.reflow-scroll').evaluate(el=>el.scrollTop=0);await tick(700);
    await win.evaluate(()=>document.fonts.ready);await shot(name);
  };
  await win.locator('.toast').waitFor({state:'hidden'});
  await snap('journal');
  const journal=await measure();console.log(journal);
  assert.ok(parseFloat(journal.size)>20&&parseFloat(journal.zhSize)>19);
  assert.ok(journal.zh.includes('Noto Serif SC'));
  assert.equal(journal.dots,'dotted');assert.ok(Math.abs(journal.indent)<1);
  let panel=await settings();
  await panel.getByLabel('译文点线').uncheck();
  assert.notEqual((await measure()).dots,'dotted');
  await panel.getByLabel('重排版式').selectOption('经典');
  await panel.getByRole('button',{name:'关闭'}).click();
  await snap('classic');console.log(await measure());
  panel=await settings();
  await panel.getByLabel('重排版式').selectOption('期刊');
  await panel.getByLabel('译文点线').check();
  await panel.getByRole('button',{name:'关闭'}).click();
  for(const [theme,mode] of [['深色模式','dark'],['护眼模式','eye'],['护眼模式','standard']]){
    await button('更多阅读工具').click();await button(theme).click();await win.keyboard.press('Escape');
    assert.equal(await win.evaluate(()=>document.documentElement.dataset.appearance),mode);
    if(mode!=='standard')await snap('journal-'+mode);
  }
  await win.keyboard.press('F8');await win.locator('.app-shell.immersive').waitFor();
  await snap('journal-focus');
  await win.keyboard.press('Escape');
  await win.getByLabel('双语显示').selectOption('逐句对照');
  await snap('journal-sentences');
  assert.equal(await paragraph.locator('.sentence-line').count(),4);
}finally{await app.close();service.close()}

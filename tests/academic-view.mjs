const sample=[
  ['heading','Species names and scientific notation','物种名称与科学符号'],
  ['text','The species index lists Escherichia coli (E. coli), Homo sapiens and Arabidopsis thaliana [1–3]. The identifiers K12 and MG1655 remain in roman type (2).','物种索引收录了 Escherichia coli（E. coli）、Homo sapiens 和 Arabidopsis thaliana [1–3]。编号 K12 和 MG1655 保留正体（2）。'],
  ['text','The glossary distinguishes H2O, CO2, Ca2+ and NAD+ from the measurement labels OD600 and Kd. Compare HPO4^2− with NH4+. The scale runs from 10^{-3} to 10^2 μm [2, 3].','术语表区分了 H2O、CO2、Ca2+ 和 NAD+ 与测量标记 OD600 和 Kd。比较 HPO4^2− 与 NH4+。刻度范围从 10^{-3} 到 10^2 μm [2, 3]。'],
  ['text','The notation x_i, α ± β, ΔT ≤ 2 °C and 5 m s−1 appears in Fig. 2A. The year (2024) is unchanged.','图 2A 中使用了 x_i、α ± β、ΔT ≤ 2 °C 和 5 m s−1。年份（2024）保持不变。'],
  ['heading','References'],['text','[1] First sample reference.'],['text','[2] Second sample reference.'],['text','[3] Third sample reference.']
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
    return window.paperdesk.saveBlocks(paper.id,sample.map(([kind,text],i)=>({kind,page:i<4?1:2,text,bbox:[.1,.1+(i%4)*.2,.8,.15]})),80,'Academic typography · Sample');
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

  for(let i=0;i<4;i++){
    const item=win.locator('.reflow-block').nth(i);
    await item.hover();
    await item.getByRole('button',{name:'翻译',exact:true}).click();
    await item.locator('.inline-translation').waitFor();
  }
  const paragraph=win.locator('.reflow-block').nth(1);
  const original=paragraph.locator(':scope > p');
  assert.equal(await original.textContent(),sample[1][1]);
  assert.deepEqual(await original.locator('i').allTextContents(),['Escherichia coli','E. coli','Homo sapiens','Arabidopsis thaliana']);
  assert.equal(await original.locator('sup.academic-citation').count(),2);
  const formula=win.locator('.reflow-block').nth(2).locator(':scope > p');
  assert.equal(await formula.textContent(),sample[2][1]);
  assert.deepEqual(await formula.locator('sub').allTextContents(),['2','2','600','d','4','4']);
  assert.deepEqual(await formula.locator('sup.academic-script').allTextContents(),['2+','+','2−','+','-3','2']);
  await win.mouse.move(15,15);await win.locator('.toast').waitFor({state:'hidden'});
  await win.locator('.reflow-scroll').evaluate(el=>el.scrollTop=0);
  await shot('academic');
  await original.locator('sup').first().hover();
  await win.locator('.desk-tip').filter({hasText:'Third sample reference'}).waitFor();
  await shot('academic-refs');
  await win.mouse.move(30,40);
  await win.evaluate(()=>Object.defineProperty(navigator.clipboard,'writeText',{value:async s=>{window.testCopy=s}}));
  const selectFormula=()=>formula.evaluate(el=>{
    const selection=getSelection(),range=new Range();range.selectNodeContents(el);
    selection.removeAllRanges();selection.addRange(range);
    el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
  });
  await selectFormula();
  await win.locator('.selection-bar').getByRole('button',{name:'复制',exact:true}).click();
  assert.equal(await win.evaluate(()=>window.testCopy),sample[2][1]);
  await selectFormula();
  await formula.evaluate(el=>el.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,clientX:540,clientY:300})));
  await button('高亮颜色 黄').click();
  await formula.locator('mark.hl.manual sub').first().waitFor();
  assert.equal(await formula.textContent(),sample[2][1]);
  const panel=await settings();
  await panel.getByLabel('学术排版').uncheck();
  assert.equal(await original.locator('i,sup').count(),0);
  assert.equal(await formula.locator('mark.hl.manual').first().textContent(),sample[2][1]);
  assert.equal(await original.textContent(),sample[1][1]);
  await panel.getByLabel('学术排版').check();
  await panel.getByRole('button',{name:'关闭'}).click();
  await win.getByLabel('双语显示').selectOption('逐句对照');
  assert.equal(await paragraph.locator('i').count(),8);
  const pairedFormula=win.locator('.reflow-block').nth(2);
  assert.equal(await pairedFormula.locator('sup.academic-script').filter({hasText:/^2−$/}).count(),2);
  await button('文内查找').click();
  await win.getByLabel('文内关键词').fill('CO2');
  await win.waitForFunction(()=>CSS.highlights.get('paper-current')?.size===1);
  console.log(JSON.stringify({species:true,formula:true,references:true,rawText:true,copy:true,highlight:true,toggle:true,paired:true,find:true}));
}finally{await app.close();service.close()}

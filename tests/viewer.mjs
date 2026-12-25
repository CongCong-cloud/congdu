import {_electron} from 'playwright';
import {Library} from '../electron/library.mjs';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {PDFDocument,rgb} from 'pdf-lib';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-viewer-'));
const file=path.join(data,'viewer.pdf');
const pdf=await PDFDocument.create();
pdf.addPage([600,800]).drawText('See Table 1 and Figure 2.',{x:60,y:650});
const table=pdf.addPage([600,800]);
const rows=[['Reading mode','Sessions','Pages','Notes'],['Original','120','814','112'],['Reflow','96','608','88'],['Comparison','42','201','73']];
rows.forEach((row,i)=>{
  table.drawRectangle({x:60,y:680-i*48,width:480,height:48,color:i===0?rgb(.15,.24,.44):i%2?rgb(.91,.94,.99):rgb(.97,.98,1)});
  row.forEach((text,j)=>table.drawText(text,{x:[80,270,380,470][j],y:697-i*48,size:15,color:i?rgb(.14,.2,.3):rgb(1,1,1)}));
});
fs.writeFileSync(file,await pdf.save());
const db=await Library.open(data);
const {id}=db.importFile(file);
const imageName=db.saveFigure(id,'data:image/png;base64,'+fs.readFileSync('public/brand-moon-sea.png').toString('base64'));
db.saveBlocks(id,[
 {page:1,kind:'text',text:'See Table 1 and Figure 2.',bbox:[.1,.1,.8,.1]},
 {page:2,kind:'table',text:'Table 1',caption:'Table 1. Reading activity by display mode (illustrative data).',bbox:[.095,.08,.81,.26]},
 {page:2,kind:'figure',text:imageName,caption:'Figure 2. Local image sample.',bbox:[.1,.45,.6,.25]}
],2,'fixture','Viewer sample');
const second=path.join(data,'other.pdf');
const comparisonPdf=await PDFDocument.load(fs.readFileSync(file));
comparisonPdf.setTitle('Comparison sample');
const comparisonPage=comparisonPdf.getPage(1);
comparisonPage.drawRectangle({x:261,y:633,width:90,height:40,color:rgb(1,.95,.7)});
comparisonPage.drawText('245',{x:270,y:649,size:15});
fs.writeFileSync(second,await comparisonPdf.save());
const other=db.importFile(second).id;
assert.notEqual(id,other);
db.saveBlocks(other,[
 {page:1,kind:'text',text:'See Table 3.',bbox:[.1,.1,.8,.1]},
 {page:2,kind:'table',text:'Table 3',caption:'Table 3. Second study.',bbox:[.095,.08,.81,.26]}
],2,'fixture','Comparison sample');
db.close();
const exe=process.env.PAPERDESK_TEST_EXECUTABLE;
const app=await _electron.launch({executablePath:exe||path.join(process.env.ELECTRON_OVERRIDE_DIST_PATH,'electron.exe'),args:exe?[]:[process.cwd()],env:{...launchEnv(data),CONGDU_DATA_DIR:data,CONGDU_CONNECTOR_PORT:'0'}});
const page=await app.firstWindow();page.setDefaultTimeout(7000);
const btn=name=>page.getByRole('button',{name,exact:true});
const shot=name=>page.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,name+'.png')});
const dialog=page.locator('.figure-viewer[open]');
const canvas=dialog.locator('canvas');
try{
  await page.locator('.paper-open').filter({hasText:'Viewer sample'}).click();
  await btn('重排').click();
  const captionSize=()=>page.locator('.reflow-table .figure-caption-text').first().evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
  await page.locator('.reflow-table .figure-caption-text').first().waitFor();
  const size=await captionSize();
  await page.locator('.reflow-table figcaption').evaluate(el=>el.scrollIntoView({block:'center'}));
  await shot('journal-caption');
  assert.ok(size>15);
  await btn('放大').click();assert.ok(await captionSize()>size);
  await btn('缩小').click();
  // Inline reference now opens the persistent study dock. The original modal remains available via figure actions.
  await page.locator('.reflow-table').first().getByRole('button',{name:'放大查看',exact:true}).click();
  await canvas.waitFor();
  assert.ok(await canvas.evaluate(c=>c.width>2000&&c.height>1000));
  await shot('table-viewer');
  await btn('识别文字').click();
  await dialog.locator('footer [role=status]').filter({hasText:/120|814|Reading/i}).waitFor({timeout:35000});
  await shot('table-ocr');
  await dialog.getByText('正文提及 1 处').click();
  await dialog.getByText('See Table 1',{exact:false}).waitFor();
  await dialog.getByLabel('图表收藏分类').selectOption('结果');
  await dialog.getByLabel('对照文献').selectOption(other);
  await canvas.nth(1).waitFor();
  await dialog.getByText('Table 3. Second study.',{exact:true}).waitFor();
  assert.ok(await canvas.nth(1).evaluate(c=>c.width>2000));
  await dialog.getByLabel('图表收藏分类').nth(1).selectOption('方法');
  await shot('comparison');
  await dialog.getByLabel('对照文献').selectOption('');
  assert.equal(await dialog.getByLabel('图表收藏分类').inputValue(),'结果');
  const dest=path.join(data,'export.html');
  await app.evaluate(({session},target)=>session.defaultSession.once('will-download',(_,item)=>item.setSavePath(target)),dest);
  await btn('导出图文').click();
  for(let i=0;i<80&&!fs.existsSync(dest);i++)await page.waitForTimeout(100);
  const html=fs.readFileSync(dest,'utf8');
  assert.ok(html.includes('data:image/png')&&html.includes('Viewer sample')&&html.includes('Reading activity'));
  await btn('放大图表').click();
  assert.equal(await btn('适应窗口').innerText(),'125%');
  await page.keyboard.press('ArrowRight');
  await dialog.getByText('Figure 2. Local image sample.',{exact:true}).waitFor();
  await canvas.waitFor();
  assert.equal(await btn('适应窗口').innerText(),'100%');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'detached'});
  await page.locator('.reflow-table canvas').first().dblclick();
  await canvas.waitFor();
  await btn('查看原页').click();
  await page.locator('.pdf-scroll').waitFor();
  await page.waitForFunction(()=>document.querySelector('[aria-label="当前页码"]').value==='2',null,{timeout:7000});
  await btn('返回文献库').click();
  await btn('图表收藏').click();
  const shelf=page.getByRole('dialog',{name:'图表收藏夹'});
  await shelf.getByText('2 项 · 共 2 项').waitFor();
  await shelf.getByLabel('筛选收藏分类').selectOption('方法');
  assert.equal(await shelf.locator('article').count(),1);
  await shelf.getByRole('checkbox').check();
  await shelf.getByLabel('筛选收藏分类').selectOption('');
  await shelf.getByLabel('搜索收藏图表').fill('reading activity');
  await shelf.getByRole('checkbox').check();
  await shelf.getByLabel('搜索收藏图表').fill('');
  await shot('saved-list');
  await btn('并排对照 2/2').click();
  await shelf.locator('canvas').nth(1).waitFor();
  await shelf.locator('canvas').first().waitFor();
  assert.match(await shelf.locator('.figure-pane footer').first().innerText(),/Second study/);
  await page.waitForFunction(()=>[...document.querySelectorAll('.figure-shelf canvas')].every(c=>c.style.visibility==='visible'));
  const colors=await shelf.locator('canvas').evaluateAll(nodes=>nodes.map(c=>Array.from(c.getContext('2d').getImageData(c.width*.57,c.height*.4,1,1).data)));
  assert.ok(colors[0][2]<200&&colors[1][2]>220,JSON.stringify(colors));
  await shot('saved-compare');
  await shelf.getByLabel('图表收藏分类').first().selectOption('');
  await page.keyboard.press('Escape');
  await shelf.getByText('1 项 · 共 1 项').waitFor();
  await btn('查看原页').click();
  await page.locator('.pdf-scroll').waitFor();
  await page.waitForFunction(()=>document.querySelector('[aria-label="当前页码"]').value==='2');
  console.log(JSON.stringify({shelf:true,captionSize:size,ocr:true,crossPaper:true,exportHtml:true,tag:true,table:true,zoom:true,localFigure:true,escape:true,doubleClick:true,backToPdf:2}));
}catch(error){await shot('viewer-error');throw error;}
finally{await app.close();}

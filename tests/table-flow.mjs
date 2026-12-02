import {createRequire} from 'node:module';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright'),{PDFDocument,StandardFonts}=require('pdf-lib'),root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-table-')),pdf=await PDFDocument.create(),font=await pdf.embedFont(StandardFonts.Helvetica);pdf.addPage([600,800]);const sheet=pdf.addPage([600,800]);
sheet.drawText('Paragraph above the table.',{x:50,y:750,font,size:10});
sheet.drawText('Table 1. Measured response values',{x:50,y:700,font,size:10});
for(let i=0;i<7;i++){
 const y=675-i*22;sheet.drawText(i?'Condition '+i:'Condition',{x:50,y,font,size:10});sheet.drawText(i?'1.234':'Ratio',{x:220,y,font,size:10});sheet.drawText(i?'98.70':'Accuracy (%)',{x:350,y,font,size:10});sheet.drawLine({start:{x:48,y:y-7},end:{x:470,y:y-7},thickness:.5});
}
sheet.drawText('Paragraph after the table, retained in reading order.',{x:50,y:450,font,size:10});
const file=path.join(data,'table.pdf');fs.writeFileSync(file,await pdf.save());const library=await Library.open(data),doc=library.importFile(file);
// Simulate an already imported v0.6.4 paper: migration must also repair it.
library.saveBlocks(doc.id,[{page:2,kind:'text',text:'Table 1. Measured response values Condition Ratio Accuracy 1.234 98.70',bbox:[.08,.1,.8,.3]}],2,'pdfjs-figure-v5');library.close();let app;
async function launch(){app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});const page=await app.firstWindow();await page.getByRole('heading',{name:'我的文献库'}).waitFor();await page.locator('.paper-open').first().click();await page.getByRole('button',{name:'重排',exact:true}).click();return page;}
try{
 let page=await launch();const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.locator('.reflow-table canvas').waitFor({timeout:30000});await page.locator('.reflow-table').scrollIntoViewIfNeeded();
 await page.waitForFunction(()=>{const c=document.querySelector('.reflow-table canvas');return c?.width>100&&c.height>100;});
 await page.waitForTimeout(200);
 const counts=await page.evaluate(async id=>{const res=await window.paperdesk.blocks(id);return {tables:res.data.filter(b=>b.kind==='table').length,text:res.data.filter(b=>b.kind==='table')[0]?.text};},doc.id);
 assert.equal(counts.tables,1);assert.match(counts.text,/Condition 6\t1.234\t98.70/);
 assert.equal(await page.locator('.reflow-block').filter({hasText:'1.234'}).count(),0,'table values are not duplicated as garbled prose');
 assert.equal(await page.locator('.reflow-block').filter({hasText:'Paragraph after'}).count(),1);
 assert.ok(await page.locator('.reflow-table canvas').evaluate(c=>{const rgba=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let ink=0;for(let i=0;i<rgba.length;i+=4)if(rgba[i]<200&&rgba[i+3])ink++;return ink>1000;}),'original table glyphs and rules are painted');
 if(process.env.PAPERDESK_SCREENSHOTS){fs.mkdirSync(process.env.PAPERDESK_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'table-in-reflow.png')});}
 await page.getByRole('button',{name:'查看原版第 2 页',exact:true}).click();await page.locator('.pdf-sheet[data-page-number="2"]').waitFor();assert.equal(await page.getByLabel('当前页码',{exact:true}).inputValue(),'2');
 await app.close();app=null;page=await launch();await page.locator('.reflow-table canvas').waitFor();assert.equal(await page.locator('.reflow-table').count(),1);assert.deepEqual(errors,[]);
 console.log(JSON.stringify({passed:true,migrateExistingPaper:true,preserveRowsAndNumbers:true,pdfCropPainted:true,noDuplicatedProse:true,originalPage:true,restart:true}));
}finally{await app?.close();}

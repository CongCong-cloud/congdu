import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
import {PDFDocument} from 'pdf-lib';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-drop-')),data=path.join(temp,'data');
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/drop');fs.mkdirSync(screenshots,{recursive:true});
const first=path.join(temp,'中文 文件.PDF');fs.copyFileSync(path.join(root,'assets/reading-guide.pdf'),first);const original=fs.readFileSync(first);
async function fixture(name){const pdf=await PDFDocument.create();pdf.setTitle(name);pdf.addPage().drawText(name);const file=path.join(temp,name+'.pdf');fs.writeFileSync(file,await pdf.save());return file;}
const second=await fixture('Second dropped paper'),third=await fixture('Third dropped paper');
const txt=path.join(temp,'not-a-pdf.txt'),invalid=path.join(temp,'broken.pdf'),large=path.join(temp,'oversized.pdf');fs.writeFileSync(txt,'plain text');fs.writeFileSync(invalid,'not a PDF');fs.closeSync(fs.openSync(large,'w'));fs.truncateSync(large,100*1024*1024+1);
let app;
async function launch(){app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});const page=await app.firstWindow();await page.getByRole('heading',{name:'我的文献库'}).waitFor();return page;}
try{
  let page=await launch();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  let cdp=await page.context().newCDPSession(page);
  async function drop(files,{preview=false}={}){
    const params={x:600,y:320,data:{items:[],files,dragOperationsMask:1}};
    await cdp.send('Input.dispatchDragEvent',{type:'dragEnter',...params});
    await page.locator('.pdf-drop-overlay').waitFor();
    if(preview)await page.screenshot({path:path.join(screenshots,'drop-overlay.png')});
    await cdp.send('Input.dispatchDragEvent',{type:'dragOver',...params});
    await cdp.send('Input.dispatchDragEvent',{type:'drop',...params});
    await page.waitForFunction(()=>!document.querySelector('.pdf-drop-overlay')&&!document.querySelector('.import-button')?.disabled);
  }
  const list=()=>page.evaluate(async()=>{const r=await window.paperdesk.list();if(!r.ok)throw new Error(r.error);return r.data;});
  await drop([first],{preview:true});assert.equal((await list()).length,1);await page.locator('.textLayer span').first().waitFor();
  for(let i=0;i<80;i++){const docs=await page.evaluate(async()=>window.paperdesk.list());if(docs.data[0]?.parser!=='pending')break;await page.waitForTimeout(400);}
  assert.deepEqual(fs.readFileSync(first),original,'import must preserve the source file');
  await drop([first]);await page.getByText('文献已在库中，已为你打开',{exact:true}).waitFor();assert.equal((await list()).length,1);
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},first);
  await page.getByRole('button',{name:'导入 PDF',exact:true}).click();await page.waitForFunction(()=>{const b=document.querySelector('[aria-label="导入 PDF"]');return !!b&&!b.disabled;});assert.equal((await list()).length,1);
  await drop([second,first]);assert.equal((await list()).length,2);await page.getByText('已处理 2 篇文献，其中 1 篇已在库中',{exact:true}).waitFor();
  await drop([third,txt,invalid]);await page.getByText(/not-a-pdf\.txt/).waitFor({timeout:20000});assert.equal((await list()).length,3);assert.match(await page.locator('.toast').innerText(),/not-a-pdf.txt.*仅支持 PDF/s);assert.match(await page.locator('.toast').innerText(),/broken.pdf.*不是有效的 PDF/s);
  const reading=await page.locator('.reader-top').innerText();await drop([large]);assert.equal((await list()).length,3);assert.match(await page.locator('.toast').innerText(),/100 MB/);assert.equal(await page.locator('.reader-top').innerText(),reading);
  const virtual=await page.evaluate(()=>window.paperdesk.importDroppedFiles([new File(['%PDF-test'],'virtual.pdf',{type:'application/pdf'})]));assert.equal(virtual.ok,false);assert.match(virtual.error,/文件资源管理器/);
  const many=await page.evaluate(()=>window.paperdesk.importDroppedFiles(Array(101).fill(null)));assert.equal(many.ok,false);assert.match(many.error,/100/);
  const url=page.url();assert.equal(await page.evaluate(()=>{const dt=new DataTransfer();dt.setData('text/uri-list','https://example.com/');return !document.querySelector('.app-shell').dispatchEvent(new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true}));}),true);assert.equal(page.url(),url);
  await cdp.send('Input.dispatchDragEvent',{type:'dragEnter',x:600,y:320,data:{items:[],files:[first],dragOperationsMask:1}});await page.locator('.pdf-drop-overlay').waitFor();await page.evaluate(()=>window.dispatchEvent(new Event('dragend')));assert.equal(await page.locator('.pdf-drop-overlay').count(),0);
  await page.getByRole('button',{name:'返回文献库'}).click();await page.screenshot({path:path.join(screenshots,'imported-library.png')});
  await app.close();app=null;page=await launch();assert.equal((await list()).length,3);assert.equal(await page.locator('.paper-row').count(),3);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,nativeFileDrop:true,libraryAndReader:true,multiple:true,unicodePath:true,duplicate:true,mixedErrors:true,oversizedRejected:true,virtualFileRejected:true,noNavigation:true,sourcePreserved:true,restartPersisted:true,screenshots}));
}finally{await app?.close();}

import {createRequire} from 'node:module';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-ocr-flow-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/ocr');fs.mkdirSync(shots,{recursive:true});
const requests=[];
const server=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;res.setHeader('Content-Type','application/json');if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'ocr-fixture'}]}));const body=JSON.parse(raw);requests.push(body);res.end(JSON.stringify({choices:[{message:{content:'研究方法：通过实验验证图中结果。'}}]}));});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));let app;
try{
 app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
 const page=await app.firstWindow(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.evaluate(async base=>{const r=await window.paperdesk.saveSettings({provider:'local',baseUrl:base+'/v1',apiMode:'chat',model:'ocr-fixture',translationModel:'',qaModel:'',maxOutputTokens:1000,target:'简体中文',allowRemote:false});if(!r.ok)throw new Error(r.error);},'http://127.0.0.1:'+server.address().port);
 await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();await page.locator('.pdf-sheet canvas').first().waitFor();
 await page.waitForFunction(()=>document.querySelector('.pdf-sheet canvas')?.width>100);
 const real=await page.evaluate(async()=>{const docs=await window.paperdesk.list(),docId=docs.data[0].id,c=document.createElement('canvas');c.width=1400;c.height=200;const ctx=c.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='black';ctx.font='60px Arial';ctx.fillText('RESEARCH METHODS 12345',35,105);return window.paperdesk.recognizeImage({docId,dataUrl:c.toDataURL()});});
 assert.equal(real.ok,true,real.error);assert.match(real.data.text.replace(/\s/g,''),/RESEARCHMETHODS12345/i);console.log(JSON.stringify({realOCR:real.data}));
 const sheet=page.locator('.pdf-sheet').first();await sheet.getByRole('button',{name:'框选图片文字',exact:true}).click();
 const overlay=sheet.getByLabel('拖动框选图片文字'),box=await overlay.boundingBox();assert.ok(box);
 await page.mouse.move(box.x+25,box.y+25);await page.mouse.down();await page.mouse.move(box.x+box.width-25,box.y+Math.min(box.height-25,380),{steps:10});await page.mouse.up();
 const dialog=page.getByRole('dialog',{name:'图片文字翻译',exact:true});await dialog.waitFor();await dialog.locator('.image-text-translation').waitFor({timeout:40000});
 assert.ok((await dialog.getByLabel('识别原文').inputValue()).length>10);assert.equal(requests.length,1);assert.ok(!JSON.stringify(requests[0]).includes('data:image'));
 await page.screenshot({path:path.join(shots,'pdf-ocr-translation.png')});
 await dialog.getByLabel('识别原文').fill('Corrected research method');await dialog.getByRole('button',{name:'翻译识别文字',exact:true}).click();await page.waitForFunction(()=>document.querySelector('.image-text-translation')?.textContent?.includes('研究方法'));assert.equal(requests.length,2);
 await dialog.getByRole('button',{name:'关闭图片文字翻译'}).click();assert.equal(await dialog.count(),0);
 // Verify the same selector is available on extracted figure images in reflow.
 const figure=await page.evaluate(async()=>{const docs=await window.paperdesk.list(),id=docs.data[0].id,c=document.createElement('canvas');c.width=900;c.height=160;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,900,160);x.fillStyle='black';x.font='48px Arial';x.fillText('IMAGE TEXT 67890',30,95);const saved=await window.paperdesk.saveFigure(id,c.toDataURL());if(!saved.ok)throw new Error(saved.error);const blocks=await window.paperdesk.blocks(id);const result=await window.paperdesk.saveBlocks(id,[...blocks.data,{page:1,kind:'figure',text:saved.data,bbox:[.1,.6,.8,.2],caption:'OCR test figure'}],3);if(!result.ok)throw new Error(result.error);return id;});
 await page.getByRole('button',{name:'返回文献库',exact:true}).click();await page.locator('.paper-open').first().click();await page.getByRole('button',{name:'重排',exact:true}).click();
 const img=page.locator('.ocr-surface').first();await img.scrollIntoViewIfNeeded();await page.waitForFunction(()=>document.querySelector('.ocr-surface img')?.naturalWidth>0);
 await img.getByRole('button',{name:'框选图片文字',exact:true}).click();const b=await img.getByLabel('拖动框选图片文字').boundingBox();await page.mouse.move(b.x+2,b.y+2);await page.mouse.down();await page.mouse.move(b.x+b.width-2,b.y+b.height-2,{steps:8});await page.mouse.up();await dialog.locator('.image-text-translation').waitFor({timeout:40000});assert.match((await dialog.getByLabel('识别原文').inputValue()).replace(/\s/g,''),/IMAGETEXT67890/i);
 await page.screenshot({path:path.join(shots,'figure-ocr-translation.png')});assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,pdfCrop:true,figureCrop:true,editableOCR:true,localRecognition:true,textOnlyModelRequests:requests.length,screenshots:shots}));
}finally{await app?.close();await new Promise(r=>server.close(r));}

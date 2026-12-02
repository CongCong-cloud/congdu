import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-long-'));
const library=await Library.open(data);
const doc=library.importFile(path.join(root,'assets/reading-guide.pdf'));
library.saveBlocks(doc.id,Array.from({length:380},(_,i)=>({page:1+Math.floor(i/28),kind:'text',text:`Paragraph ${i}. `+'Controlled experiments preserve scientific evidence and support reproducible research. '.repeat(8),bbox:[.1,.2,.8,.1]})),14,'pdfjs-figure-v5');
library.setSetting('model',{provider:'local',baseUrl:'http://127.0.0.1:11434/v1',model:'',target:'简体中文'});
library.close();
let app;const errors=[];
try{
 app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
 const page=await app.firstWindow();page.on('pageerror',e=>errors.push(e.message));
 await page.getByRole('heading',{name:'我的文献库'}).waitFor();
 await page.locator('.paper-open').first().click();await page.getByRole('button',{name:'重排',exact:true}).click();
 await page.locator('.reflow-block').first().waitFor();
 await page.waitForTimeout(600);
 const measure=()=>page.evaluate(()=>{const canvas=document.querySelector('.reflow-ink'),scroll=document.querySelector('.reflow-scroll');return {blocks:scroll.querySelectorAll('.reflow-block').length,canvasWidth:canvas.width,canvasHeight:canvas.height,scrollHeight:scroll.scrollHeight,viewportHeight:scroll.clientHeight,documentWidth:document.querySelector('.reflow-document').clientWidth};});
 const initial=await measure();console.log(JSON.stringify({stage:'initial',...initial}));
 if(process.env.PAPERDESK_SCREENSHOTS){fs.mkdirSync(process.env.PAPERDESK_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'long-initial.png')});}
 assert.ok(initial.scrollHeight>100000,'fixture exceeds a full-document canvas limit');
 assert.ok(initial.canvasWidth*initial.canvasHeight<=16000000,'ink backing bitmap must stay bounded on long articles');
 await page.getByRole('button',{name:'涂改标注',exact:true}).click();
 const box=await page.locator('.reflow-scroll').boundingBox();
 await page.mouse.move(box.x+150,box.y+150);await page.mouse.down();await page.mouse.move(box.x+210,box.y+190,{steps:10});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector('.reflow-ink').dataset.strokeCount==='1');
 const painted=()=>page.evaluate(()=>{const canvas=document.querySelector('.reflow-ink'),rgba=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;let n=0;for(let i=3;i<rgba.length;i+=4)if(rgba[i])n++;return n;});
 assert.ok(await painted()>50,'first stroke is actually painted');
 await page.evaluate(()=>{const el=document.querySelector('.reflow-scroll');el.style.scrollBehavior='auto';el.scrollTop=el.scrollHeight;});
 await page.waitForTimeout(250);
 const bottom=await measure();assert.ok(bottom.canvasWidth*bottom.canvasHeight<=16000000);
 await page.mouse.move(box.x+170,box.y+130);await page.mouse.down();await page.mouse.move(box.x+250,box.y+170,{steps:10});await page.mouse.up();
 await page.waitForFunction(()=>document.querySelector('.reflow-ink').dataset.strokeCount==='2');
 await page.waitForTimeout(250);
 assert.ok(await painted()>50,'stroke near the end is painted in the viewport');
 await page.evaluate(()=>{document.querySelector('.reflow-scroll').scrollTop=0;});await page.waitForTimeout(300);
 assert.ok(await painted()>50,'scrolling back restores the first stroke');
 await page.evaluate(()=>{const el=document.querySelector('.reflow-scroll');el.scrollTop=el.scrollHeight;});await page.waitForTimeout(250);
 await page.getByRole('button',{name:'涂改标注',exact:true}).click();
 assert.equal(await page.locator('.reflow-block').last().isVisible(),true);
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({passed:true,initial,bottom,drawAtTopAndBottom:true}));
 if(process.env.PAPERDESK_SCREENSHOTS){fs.mkdirSync(process.env.PAPERDESK_SCREENSHOTS,{recursive:true});await page.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'long-document.png')});}
}finally{await app?.close();}


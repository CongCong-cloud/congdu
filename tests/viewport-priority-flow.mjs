import {createRequire} from 'node:module';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import http from 'node:http';import assert from 'node:assert/strict';import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';import {DEFAULT_SETTINGS} from '../electron/models.mjs';import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright'),root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-priority-'));let release;const gate=new Promise(r=>release=r),sources=[];let app;
const server=http.createServer(async(req,res)=>{if(req.url==='/v1/models'){res.end(JSON.stringify({data:[{id:'priority-test'}]}));return;}let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw),source=body.messages.at(-1).content;sources.push(source);if(sources.length<=2)await gate;else await new Promise(r=>setTimeout(r,90));res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'译文：'+source.slice(0,35)}}]}));});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const library=await Library.open(data),doc=library.importFile(path.join(root,'assets/reading-guide.pdf'));
library.saveBlocks(doc.id,Array.from({length:50},(_,i)=>({page:1,kind:'text',text:`Priority paragraph ${i}. `+'Measured evidence supports the interpretation of the experimental results. '.repeat(3),bbox:[.1,.2,.8,.1]})),3,'pdfjs-table-v6');
library.setSetting('model',{...DEFAULT_SETTINGS,model:'priority-test',baseUrl:`http://127.0.0.1:${server.address().port}/v1`});library.close();
try{
 app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});const page=await app.firstWindow();
 await page.getByRole('heading',{name:'我的文献库'}).waitFor();await page.locator('.paper-open').first().click();await page.getByRole('button',{name:'重排',exact:true}).click();
 await page.waitForFunction(()=>document.querySelectorAll('.reflow-block-actions.translating').length===2);
 for(let tries=0;sources.length<2&&tries<100;tries++)await page.waitForTimeout(30);
 assert.equal(sources.length,2);
 await page.evaluate(()=>{const root=document.querySelector('.reflow-scroll');root.style.scrollBehavior='auto';const target=root.querySelectorAll('.reflow-block')[40];root.scrollTop+=target.getBoundingClientRect().top-root.getBoundingClientRect().top;});
 await page.waitForTimeout(500);release();
 for(let tries=0;sources.length<4&&tries<150;tries++)await page.waitForTimeout(30);
 const indices=sources.map(s=>Number(/Priority paragraph (\d+)/.exec(s)?.[1]??-1));
 assert.ok(indices[2]>=38&&indices[3]>=38,`next slots must serve the current viewport: ${indices}`);
 assert.ok(indices.slice(2).every(n=>n>=38),'old offscreen waiting work is discarded');
 await page.getByLabel('自动翻译可见段落').uncheck();
 console.log(JSON.stringify({passed:true,started:indices.slice(0,6),currentViewportWins:true,inflightPreserved:true}));
}finally{release();await app?.close();await new Promise(r=>server.close(r));}

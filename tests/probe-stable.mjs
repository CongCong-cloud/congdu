import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-stable-'));
let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('43 个内容块'));
  await page.getByRole('button',{name:'涂改标注',exact:true}).click();
  await page.locator('.ink-tools').waitFor();
  const box=await page.locator('.pdf-sheet').boundingBox();
  const cx=box.x+box.width/2,cy=box.y+box.height/3;
  await page.mouse.move(cx-40,cy);await page.mouse.down();await page.mouse.move(cx+40,cy+30,{steps:10});await page.mouse.up();
  await page.waitForTimeout(400);
  await page.getByRole('button',{name:'涂改标注',exact:true}).click();
  const samples=[];
  for(let i=0;i<12;i++){
    await page.waitForTimeout(120);
    samples.push(await page.evaluate(()=>{
      const back=document.querySelector('[aria-label="返回文献库"]');
      const rect=back?.getBoundingClientRect();
      const header=document.querySelector('.reader-top')?.getBoundingClientRect();
      return {x:rect?Math.round(rect.x):null,y:rect?Math.round(rect.y):null,w:rect?Math.round(rect.width):null,headerW:header?Math.round(header.width):null,headerH:header?Math.round(header.height):null,inkTools:!!document.querySelector('.ink-tools')};
    }));
  }
  console.log(JSON.stringify(samples));
  const back=page.getByRole('button',{name:'返回文献库',exact:true});
  const clicked=await back.click({timeout:4000}).then(()=>true).catch(e=>String(e.message).slice(0,120));
  console.log('click result',clicked);
}finally{await app?.close();}

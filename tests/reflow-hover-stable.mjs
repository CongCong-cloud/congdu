// 鼠标划过段落时布局不能跳动：悬停前后块高度与后续块位置必须一致
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-hover-'));

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('个内容块'),null,{timeout:30000});
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length>5,null,{timeout:30000});
  await page.mouse.move(20,20);
  await page.waitForTimeout(300);
  const before=await page.evaluate(()=>{
    const blocks=[...document.querySelectorAll('.reflow-block')].slice(2,6);
    return blocks.map(b=>({h:Math.round(b.getBoundingClientRect().height),top:Math.round(b.getBoundingClientRect().top)}));
  });
  const box=await page.evaluate(()=>{
    const b=document.querySelectorAll('.reflow-block')[2].getBoundingClientRect();
    return {x:b.left+b.width/2,y:b.top+Math.min(20,b.height/2)};
  });
  await page.mouse.move(box.x,box.y);
  await page.waitForTimeout(400);
  const after=await page.evaluate(()=>{
    const blocks=[...document.querySelectorAll('.reflow-block')].slice(2,6);
    return blocks.map(b=>({h:Math.round(b.getBoundingClientRect().height),top:Math.round(b.getBoundingClientRect().top)}));
  });
  for(let i=0;i<before.length;i+=1){
    assert.equal(after[i].h,before[i].h,`第 ${i+3} 块悬停后高度不变（${before[i].h} → ${after[i].h}）`);
    assert.equal(after[i].top,before[i].top,`第 ${i+3} 块位置不变`);
  }
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,heights:before.map(b=>b.h)}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

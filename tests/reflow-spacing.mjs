// 重排阅读的段间距应紧凑：相邻块之间不超过 20px，平均不超过 14px
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-spacing-'));

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('个内容块'),null,{timeout:30000});
  await page.getByRole('button',{name:'重排',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.reflow-block').length>5,null,{timeout:30000});
  await page.waitForTimeout(400);
  const stats=await page.evaluate(()=>{
    const blocks=[...document.querySelectorAll('.reflow-document .reflow-block')];
    const gaps=[];
    for(let i=0;i<blocks.length-1;i+=1){
      const a=blocks[i].getBoundingClientRect(),b=blocks[i+1].getBoundingClientRect();
      const labelBetween=[...document.querySelectorAll('.reflow-page-label')].some(label=>{const r=label.getBoundingClientRect();return r.top>=a.bottom-1&&r.bottom<=b.top+1;});
      gaps.push({gap:Math.round(b.top-a.bottom),acrossPage:labelBetween});
    }
    const plain=gaps.filter(g=>!g.acrossPage);
    return {count:gaps.length,max:Math.max(...plain.map(g=>g.gap)),avg:Number((plain.reduce((s,g)=>s+g.gap,0)/plain.length).toFixed(1)),pageBreaks:gaps.length-plain.length};
  });
  assert.ok(stats.count>=5,`至少测量 5 个间隔（实际 ${stats.count}）`);
  assert.ok(stats.max<=20,`相邻段最大间隔应 ≤20px（实际 ${stats.max}px）`);
  assert.ok(stats.avg<=14,`平均间隔应 ≤14px（实际 ${stats.avg}px）`);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,maxGap:stats.max,avgGap:stats.avg,samples:stats.count}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

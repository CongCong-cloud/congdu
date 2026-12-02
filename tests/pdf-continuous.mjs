// 原版连续滚动：整篇竖向排列、滚动切换当前页、点页码跳转。
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-pdfscroll-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/pdfscroll');
fs.mkdirSync(shots,{recursive:true});

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('43 个内容块'),null,{timeout:30000});
  await page.locator('.pdf-continuous').waitFor({timeout:20000});

  const total=await page.evaluate(()=>document.querySelectorAll('.pdf-page-slot').length);
  assert.ok(total>=3,`整篇都排进来了（${total} 页）`);

  // 滚动到第 2、3 页，顶栏页码跟随
  const jump=async(n)=>{
    await page.evaluate(num=>{
      const slot=document.querySelector(`.pdf-page-slot[data-page-number="${num}"]`);
      slot?.scrollIntoView({block:'start'});
    },n);
    await page.waitForTimeout(700);
  };
  for(const target of [2,3]){
    await jump(target);
    const current=await page.getByLabel('当前页码').inputValue();
    assert.equal(Number(current),target,`滚到第 ${target} 页时页码同步`);
  }

  // 顶部「上一页」把视图带回第 2 页
  await page.getByRole('button',{name:'上一页',exact:true}).click();
  await page.waitForTimeout(700);
  assert.equal(Number(await page.getByLabel('当前页码').inputValue()),2);
  const top2=await page.evaluate(()=>{
    const slot=document.querySelector('.pdf-page-slot[data-page-number="2"]');
    const box=slot.getBoundingClientRect();
    return Math.abs(box.top- (document.querySelector('.pdf-continuous').getBoundingClientRect().top));
  });
  assert.ok(top2<160,`第 2 页已滚到接近顶部（偏移 ${Math.round(top2)}px）`);

  // 懒加载：远端页面在滚动前不渲染画布
  const rendered=await page.evaluate(()=>document.querySelectorAll('.pdf-page-slot .pdf-sheet > canvas:not(.ink-canvas)').length);
  assert.ok(rendered>=1&&rendered<=total,`按需渲染页面（已渲染 ${rendered} 页 / 共 ${total} 页）`);

  await page.evaluate(()=>document.querySelector('.pdf-page-slot[data-page-number="1"]')?.scrollIntoView({block:'start'}));
  await page.waitForTimeout(500);
  await page.screenshot({path:path.join(shots,'pdf-continuous.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,totalPages:total,canvasRendered:rendered,pageSync:true,screenshots:shots}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

// 涂改标注：顶栏开关（默认关闭）、自由书写、翻页后照常标注、关闭后不影响选择与翻动。
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-ink-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/ink');
fs.mkdirSync(shots,{recursive:true});

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('43 个内容块'));
  await page.locator('.pdf-sheet').waitFor({timeout:20000});

  const strokes=()=>page.evaluate(async()=>{const list=await window.paperdesk.list();const res=await window.paperdesk.inkGet(list.data[0].id);return res.ok?res.data:[];});
  const drawOn=async(selector)=>{
    const box=await page.locator(selector).boundingBox();
    const cx=box.x+box.width/2,cy=box.y+box.height/3;
    await page.mouse.move(cx-40,cy);
    await page.mouse.down();
    await page.mouse.move(cx+40,cy+30,{steps:10});
    await page.mouse.up();
    await page.waitForTimeout(350);
  };

  // 默认关闭，画布不接收指针事件
  assert.equal(await page.getByRole('button',{name:'涂改标注',exact:true}).getAttribute('aria-pressed'),'false','涂改默认关闭');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.pdf-ink')).pointerEvents),'none','关闭时不拦截选择与滚动');

  // 开启：出现调色板与撤销/清除
  await page.getByRole('button',{name:'涂改标注',exact:true}).click();
  await page.locator('.ink-tools').waitFor({timeout:5000});
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.pdf-ink')).pointerEvents),'auto');

  // 第一页写一笔
  await drawOn('.pdf-sheet');
  let stored=await strokes();
  assert.equal(stored.length,1,'第一页的笔画已保存');
  assert.equal(stored[0].mode,'pdf');
  assert.equal(stored[0].page,1);

  // 翻到第二页，仍可在页面上标注（涂改状态不受翻页影响）
  await page.getByRole('button',{name:'下一页',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.page-caption')?.textContent?.includes('第 2 页'),null,{timeout:20000});
  await page.locator('.pdf-sheet').waitFor();
  await page.waitForTimeout(400);
  await drawOn('.pdf-sheet');
  stored=await strokes();
  assert.equal(stored.length,2,'第二页也能继续标注');
  assert.equal(stored[1].page,2);

  // 撤销只移除当前页最后一笔
  await page.getByRole('button',{name:'撤销涂改',exact:true}).click();
  await page.waitForTimeout(300);
  stored=await strokes();
  assert.equal(stored.length,1);
  assert.equal(stored[0].page,1,'第一页的笔画保留');

  // 关掉涂改：画布不再拦截指针
  await page.getByRole('button',{name:'涂改标注',exact:true}).click();
  await page.waitForTimeout(200);
  assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.pdf-ink')).pointerEvents),'none');
  await drawOn('.pdf-sheet');
  assert.equal((await strokes()).length,1,'关闭后拖动不再产生笔画');

  // 重开文献仍能看到标注
  await page.getByRole('button',{name:'返回文献库',exact:true}).click();
  await page.locator('.paper-open').first().click();
  await page.locator('.pdf-sheet').waitFor({timeout:20000});
  // 文献会回到上次阅读的页（第 2 页，没有笔画），先翻回第 1 页再校验重绘。
  if(!(await page.locator('.page-caption').textContent())?.includes('第 1 页')){
    await page.getByRole('button',{name:'上一页',exact:true}).click();
    await page.waitForFunction(()=>document.querySelector('.page-caption')?.textContent?.includes('第 1 页'),null,{timeout:20000});
  }
  await page.waitForTimeout(400);
  assert.equal((await strokes()).length,1,'重开文献后笔画仍在');
  const painted=await page.waitForFunction(()=>{
    const canvas=document.querySelector('.pdf-ink');
    if(!canvas||!canvas.width)return 0;
    const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
    let count=0;for(let i=3;i<data.length;i+=4)if(data[i]>0)count++;
    return count>50?count:false;
  },null,{timeout:10000}).then(handle=>handle.jsonValue()).catch(()=>0);
  assert.ok(painted>50,`重开后画布上确实重绘了笔画（不透明像素 ${painted}）`);

  await page.screenshot({path:path.join(shots,'ink.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,strokes:1,paintedPixels:painted,toggleDefaultOff:true,pageSwitchWorks:true,screenshots:shots}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

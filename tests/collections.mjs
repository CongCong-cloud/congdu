// 文献库自定义分区：新建、归类、筛选、取消归类、删除。
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-collections-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/collections');
fs.mkdirSync(shots,{recursive:true});

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',dialog=>{errors.push(`意外弹窗：${dialog.message()}`);void dialog.dismiss();});
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.locator('.pdf-sheet > canvas').first().waitFor({timeout:30000});
  await page.getByRole('button',{name:'返回文献库',exact:true}).click();
  await page.locator('.paper-row').first().waitFor({timeout:10000});

  // 新建两个分区
  await page.getByRole('button',{name:/新建分区/}).click();
  await page.getByLabel('分区名称').fill('方法学');
  await page.getByLabel('分区名称').press('Enter');
  await page.waitForFunction(()=>[...document.querySelectorAll('.collection-chip')].some(el=>el.textContent?.includes('方法学')),null,{timeout:10000});
  await page.getByRole('button',{name:/新建分区/}).click();
  await page.getByLabel('分区名称').fill('待读');
  await page.getByLabel('分区名称').press('Enter');
  await page.waitForFunction(()=>[...document.querySelectorAll('.collection-chip')].some(el=>el.textContent?.includes('待读')),null,{timeout:10000});

  // 把示例文献放进「方法学」
  await page.getByRole('button',{name:/^分区：/}).first().click();
  await page.locator('.collection-option').filter({hasText:'方法学'}).locator('input').check();
  await page.locator('.collection-chip').filter({hasText:'全部'}).click();
  await page.waitForTimeout(400);
  assert.equal(await page.locator('.collection-chip').filter({hasText:'方法学'}).innerText().then(t=>t.replace(/\s/g,'')),'方法学1','分区计数更新为 1');

  // 按分区筛选
  await page.locator('.collection-chip').filter({hasText:'方法学'}).click();
  assert.equal(await page.locator('.paper-row').count(),1,'分区里有 1 篇');
  await page.locator('.collection-chip').filter({hasText:'待读'}).click();
  assert.equal(await page.locator('.paper-row').count(),0,'空分区没有文献');
  await page.locator('.collection-chip').filter({hasText:'未分区'}).click();
  assert.equal(await page.locator('.paper-row').count(),0,'已归类的文献不出现在未分区');

  // 取消归类后回到未分区
  await page.locator('.collection-chip').filter({hasText:'全部'}).click();
  await page.getByRole('button',{name:/^分区：/}).first().click();
  await page.locator('.collection-option').filter({hasText:'方法学'}).locator('input').uncheck();
  await page.locator('.collection-chip').filter({hasText:'全部'}).click();
  await page.waitForTimeout(400);
  await page.locator('.collection-chip').filter({hasText:'未分区'}).click();
  assert.equal(await page.locator('.paper-row').count(),1,'取消归类后出现在未分区');

  // 删除分区
  await page.locator('.collection-chip').filter({hasText:'方法学'}).click();
  await page.getByRole('button',{name:'删除分区 方法学'}).click();
  await page.getByRole('button',{name:'删除分区',exact:true}).click();
  await page.getByRole('tab',{name:/方法学/}).waitFor({state:'detached'});
  assert.equal(await page.locator('.collection-chip').filter({hasText:'方法学'}).count(),0,'分区已删除');
  assert.equal(await page.locator('.paper-row').count(),1,'删除分区不影响文献本身');

  await page.screenshot({path:path.join(shots,'collections.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,created:2,assigned:true,filtered:true,removed:true,screenshots:shots}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

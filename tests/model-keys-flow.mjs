// 模型设置：切换服务后已保存的 API 密钥不丢，切回来仍然有效；只有勾选「清除」才删除。
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-keys-'));
const shots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/keys');
fs.mkdirSync(shots,{recursive:true});

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  const settings=()=>page.evaluate(async()=>{const result=await window.paperdesk.settings();return result.ok?result.data:null;});

  // 1) 在 DeepSeek 上保存一把密钥
  await page.getByRole('button',{name:'模型设置',exact:true}).click();
  await page.getByLabel('模型服务',{exact:true}).selectOption('deepseek');
  await page.getByLabel('DeepSeek API 密钥').fill('sk-test-deepseek-0001');
  const consent=page.locator('label.check-label').filter({hasText:'允许向所填远程服务发送'}).locator('input');
  if(await consent.count()&&!(await consent.isChecked()))await consent.check();
  await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await page.waitForTimeout(400);
  let current=await settings();
  assert.equal(current.provider,'deepseek');
  assert.equal(current.hasKey,true,'DeepSeek 密钥已保存');
  assert.equal(current.remembered?.deepseek?.hasKey,true);

  // 2) 切到自定义 API 再保存（不填密钥）
  await page.getByRole('button',{name:'模型设置',exact:true}).click();
  await page.getByLabel('模型服务',{exact:true}).selectOption('compatible');
  await page.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:11434/v1');
  await page.getByLabel('模型名称',{exact:true}).fill('local-model');
  await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await page.waitForTimeout(400);
  current=await settings();
  assert.equal(current.provider,'compatible');
  assert.equal(current.hasKey,false,'自定义服务没有密钥');
  assert.equal(current.remembered?.deepseek?.hasKey,true,'切换后 DeepSeek 的记录仍在');

  // 3) 切回 DeepSeek：密钥标记与上次的模型都回来了，不需要重新输入
  await page.getByRole('button',{name:'模型设置',exact:true}).click();
  await page.getByLabel('模型服务',{exact:true}).selectOption('deepseek');
  await page.waitForTimeout(200);
  assert.equal(await page.getByLabel('模型名称',{exact:true}).inputValue(),'deepseek-flash','切回时回填上次的模型');
  await page.waitForFunction(()=>/已加密保存/.test(document.querySelector('input[type=password]')?.getAttribute('placeholder')??''),null,{timeout:10000});
  await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await page.waitForTimeout(400);
  current=await settings();
  assert.equal(current.provider,'deepseek');
  assert.equal(current.hasKey,true,'切回来密钥依然有效');

  // 4) 显式清除：勾选后保存，密钥才被删除，且不影响其它服务
  await page.getByRole('button',{name:'模型设置',exact:true}).click();
  await page.getByLabel('模型服务',{exact:true}).selectOption('compatible');
  await page.getByLabel('模型服务',{exact:true}).selectOption('deepseek');
  await page.locator('label.check-label').filter({hasText:'清除已保存的密钥'}).locator('input').check();
  await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await page.waitForTimeout(400);
  current=await settings();
  assert.equal(current.hasKey,false,'勾选清除后密钥才删除');
  assert.equal(current.remembered?.deepseek?.hasKey,false);

  await page.screenshot({path:path.join(shots,'settings.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,deepseekKeyKeptAcrossSwitch:true,modelRestored:'deepseek-flash',clearWorks:true,screenshots:shots}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

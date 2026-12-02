import {createRequire} from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url);
const {_electron}=require('playwright');
const data=fs.mkdtempSync(path.join(process.env.PAPERDESK_SCREENSHOTS,'import-data-'));
const fixture=process.env.CONGDU_STUDY_IMPORT_FIXTURE;
const errors=[];
let app;

async function launch(){
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:launchEnv(data),timeout:40000});
  const window=await app.firstWindow();
  window.setDefaultTimeout(16000);
  window.on('pageerror',error=>errors.push(error.message));
  await window.getByRole('button',{name:'复习',exact:true}).click();
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},fixture);
  return window;
}

try{
  let window=await launch();
  await window.getByRole('button',{name:'导入文件',exact:true}).click();
  let preview=window.getByRole('dialog',{name:'预览导入卡片'});
  await preview.getByText(/识别 260 张/).waitFor();
  const first=preview.getByRole('textbox',{name:/行问题/}).first();
  assert.match(await first.inputValue(),/结核病与结核分枝杆菌有什么区别/);
  const edited='结核病与结核分枝杆菌有什么区别？（测试）';
  await first.fill(edited);
  await preview.getByLabel('预览章节').selectOption({label:'第十一章：碎片化自测（先不翻答案）'});
  await preview.getByText(/自测参考/).first().waitFor();
  assert.match(await preview.getByRole('textbox',{name:/行答案/}).first().inputValue(),/参考 004/);
  await preview.getByRole('button',{name:'取消当前章节',exact:true}).click();
  await preview.getByRole('button',{name:'导入 240 张卡片',exact:true}).waitFor();
  await preview.getByRole('button',{name:'全选当前章节',exact:true}).click();
  await window.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'import-preview.png')});
  await preview.getByRole('button',{name:'导入 260 张卡片',exact:true}).click();
  await window.getByText('260 张卡片，260 张到期',{exact:true}).waitFor();
  assert.equal(await window.getByRole('heading',{name:edited,exact:true}).count(),1);
  await window.getByRole('button',{name:'导入文件',exact:true}).click();
  preview=window.getByRole('dialog',{name:'预览导入卡片'});
  await preview.getByRole('button',{name:'导入 260 张卡片',exact:true}).click();
  await window.getByText('已导入 0 张卡片，跳过 260 张已导入卡片',{exact:true}).waitFor();
  await window.getByRole('button',{name:'开始复习',exact:true}).click();
  await window.getByRole('heading',{name:edited,exact:true}).waitFor();
  await window.getByRole('button',{name:'查看答案',exact:true}).click();
  assert.match(await window.locator('.study-card-answer').innerText(),/结核病.*疾病/);
  await window.getByRole('button',{name:/^认识/}).click();
  await window.getByText('260 张卡片，259 张到期',{exact:true}).waitFor();
  await app.close();app=null;
  window=await launch();
  await window.getByText('260 张卡片，259 张到期',{exact:true}).waitFor();
  assert.equal(await window.getByLabel('卡片来源').locator('option').count(),2);
  assert.deepEqual(errors,[]);
  console.log('PASS: actual TXT, 240 pairs + 20 references, editable preview, chapter selection, review, deduplication, restart');
}finally{
  await app?.close();
}

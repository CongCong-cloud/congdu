// 文献行右侧三个按钮（分区/收藏/删除）必须完整可见，删除按钮可点击且生效。
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-rowactions-'));

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.on('dialog',dialog=>dialog.accept());
  await page.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('.reader-bottom')?.textContent?.includes('个内容块'),null,{timeout:30000});
  await page.getByRole('button',{name:'返回文献库',exact:true}).click();
  await page.locator('.paper-row').first().waitFor({timeout:10000});

  const geometry=await page.evaluate(()=>{
    const row=document.querySelector('.paper-row');
    const table=document.querySelector('.paper-table').getBoundingClientRect();
    const buttons=[...row.querySelectorAll('.row-actions button')].map(b=>{
      const r=b.getBoundingClientRect();
      return {label:b.getAttribute('aria-label'),right:Math.round(r.right),width:Math.round(r.width),visible:r.width>0&&r.height>0};
    });
    return {buttons,tableRight:Math.round(table.right),columns:getComputedStyle(row).gridTemplateColumns};
  });
  assert.equal(geometry.buttons.length,3,'行内有分区、收藏、删除三个按钮');
  for(const button of geometry.buttons){
    assert.ok(button.visible,`${button.label} 可见`);
    assert.ok(button.right<=geometry.tableRight-4,`${button.label} 没有被表格裁掉（right=${button.right}, table=${geometry.tableRight}）`);
  }
  const trash=page.getByRole('button',{name:'移除文献',exact:true}).first();
  await trash.click();
  await page.waitForFunction(()=>document.querySelectorAll('.paper-row').length===0,null,{timeout:15000});
  assert.equal(await page.locator('.paper-row').count(),0,'删除按钮生效，条目已移除');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,buttons:geometry.buttons.map(b=>b.label),tableRight:geometry.tableRight,columns:geometry.columns}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

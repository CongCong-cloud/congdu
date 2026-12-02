// 文献库列表必须能滚动：内容高度超过容器时出现滚动，滚轮能改变 scrollTop。
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-libscroll-'));

// 先播 10 篇文献再启动应用，保证列表一定超过一屏
const library=await Library.open(data);
const seeded=library.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)));
for(let index=1;index<10;index+=1){
  library.db.run('INSERT INTO documents(id,hash,title,filename,created,page,favorite,tags,parser,pages) VALUES(?,?,?,?,?,?,?,?,?,?)',
    [`seed-${index}`,`seed-hash-${index}`,`Scroll fixture ${index}`,`fixture-${index}.pdf`,new Date().toISOString(),1,0,'','pending',3]);
}
library.flush();library.close();

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('heading',{name:'我的文献库',exact:true}).waitFor({timeout:20000});
  await page.waitForTimeout(400);
  const metrics=await page.evaluate(()=>{
    const el=document.querySelector('.library-content');
    return {rows:document.querySelectorAll('.paper-row').length,scrollHeight:el.scrollHeight,clientHeight:el.clientHeight,minHeight:getComputedStyle(el).minHeight};
  });
  assert.ok(metrics.rows>=9,`至少 9 条文献（实际 ${metrics.rows}）`);
  assert.equal(metrics.minHeight,'0px','滚动容器允许收缩（min-height:0）');
  assert.ok(metrics.scrollHeight>metrics.clientHeight+200,`内容高于容器（${metrics.scrollHeight} > ${metrics.clientHeight}）`);
  const before=await page.evaluate(()=>document.querySelector('.library-content').scrollTop);
  await page.mouse.move(700,500);
  await page.mouse.wheel(0,700);
  await page.waitForTimeout(600);
  const after=await page.evaluate(()=>document.querySelector('.library-content').scrollTop);
  assert.ok(after>before+200,`滚轮能滚动（${before} → ${after}）`);
  await page.evaluate(()=>{const el=document.querySelector('.library-content');el.scrollTop=el.scrollHeight;});
  await page.waitForTimeout(300);
  const lastVisible=await page.evaluate(()=>{
    const rows=[...document.querySelectorAll('.paper-row')];
    return rows.at(-1).getBoundingClientRect().bottom<=window.innerHeight+4;
  });
  assert.ok(lastVisible,'最后一条记录可以滚到可见位置');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,rows:metrics.rows,seeded:!!seeded,scrollHeight:metrics.scrollHeight,clientHeight:metrics.clientHeight,scrollTop:after}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
}

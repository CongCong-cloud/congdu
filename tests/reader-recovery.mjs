import {_electron} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-recover-'));
const executablePath=process.env.PAPERDESK_TEST_EXECUTABLE;
const args=executablePath?[]:[process.cwd()];
const files=[];
for(const name of ['Alpha Optics','Beta Optics']){
  const pdf=await PDFDocument.create();
  for(let n=1;n<=3;n++)pdf.addPage([600,800]).drawText(name+' page '+n,{x:60,y:700});
  const file=path.join(data,name+'.pdf');
  fs.writeFileSync(file,await pdf.save());files.push(file);
}
let app,win;
const button=name=>win.getByRole('button',{name,exact:true});
const tab=name=>win.locator('.tool-tabs button').filter({hasText:name}).click();
const saved=()=>win.getByText('草稿已暂存',{exact:true}).waitFor();
const screenshot=name=>win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,name+'.png')});
async function launch(){
  app=await _electron.launch({executablePath:executablePath||path.join(process.env.ELECTRON_OVERRIDE_DIST_PATH,'electron.exe'),args,
    env:{...launchEnv(data),CONGDU_DATA_DIR:data,CONGDU_CONNECTOR_PORT:'0'},timeout:30000});
  win=await app.firstWindow();win.setDefaultTimeout(8000);
  await win.locator('.library-footer').waitFor();
}
try{
  await launch();
  await app.evaluate(({dialog},files)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:files});},files);
  const ids=await win.evaluate(async()=>{
    const list=(await window.paperdesk.importFiles()).data;
    for(const {document:p} of list)await window.paperdesk.saveBlocks(p.id,[1,2,3].map(page=>({kind:'text',page,text:p.title+' '+page,bbox:[.1,.1,.5,.05]})),3,p.title);
    return list.map(x=>x.document.id);
  });
  assert.equal(ids.length,2);
  await win.reload();
  await win.locator('.paper-open').filter({hasText:'Alpha'}).click();
  await win.locator('.pdf-sheet canvas').first().waitFor();
  await button('下一页').click();
  await win.waitForFunction(()=>document.querySelector('[aria-label="当前页码"]').value==='2');
  await tab('笔记');
  await win.getByLabel('笔记内容').fill('Alpha-only unsaved note');
  await saved();
  await button('下一页').click();
  await win.waitForFunction(()=>document.querySelector('[aria-label="当前页码"]').value==='3');
  assert.match(await win.locator('.note-composer').innerText(),/保存在第 2 页/);
  await button('上一页').click();
  await tab('问答');
  await win.getByLabel('文献问题').fill('重启后继续提问');
  await saved();
  await button('分屏对照').click();
  await button('相关文献').click();
  await win.getByText('共同词 · optics',{exact:true}).waitFor();
  assert.equal(await win.locator('.desk-list button').count(),1);
  await screenshot('related');
  await win.locator('.desk-list button').filter({hasText:'Beta'}).first().click();
  await win.locator('.desk-preview canvas').waitFor();
  await button('对照下一页').click();
  await button('放大对照').click();
  await win.waitForFunction(()=>JSON.parse(localStorage.getItem('congdu.lastReader'))?.side?.zoom===1.25);
  await win.waitForTimeout(2200);
  const folder=path.join(data,'reader-drafts');
  const names=fs.readdirSync(folder).filter(n=>n.endsWith('.bin'));
  assert.equal(names.length,1);
  assert.equal(fs.readFileSync(path.join(folder,names[0])).includes('Alpha-only'),false);
  const storedPlan=await win.evaluate(id=>window.paperdesk.readerPlanWrite(id,{from:2,to:3,captions:true}),ids[0]);
  assert.ok(storedPlan.ok);
  const pid=await app.evaluate(()=>process.pid);
  const stopped=win.waitForEvent('close',{timeout:10000});
  process.kill(pid,'SIGKILL');
  await stopped;app=null;
  await launch();
  await button('继续阅读').waitFor();await screenshot('resume-library');
  await button('继续阅读').click();
  await win.locator('.desk-preview canvas').waitFor();
  assert.equal(await win.getByLabel('当前页码').inputValue(),'2');
  assert.equal(await win.getByLabel('对照页码').inputValue(),'2');
  await button('125%').waitFor();
  await screenshot('resume-split');
  await button('关闭对照').click();
  await button('继续翻译').waitFor();
  assert.match(await button('继续翻译').getAttribute('title'),/第 2–3 页，仅图表题注/);
  await button('取消暂停的任务').click();
  await win.waitForFunction(async id=>(await window.paperdesk.readerPlanRead(id)).data===null,ids[0]);
  assert.equal(await win.getByLabel('文献问题').inputValue(),'重启后继续提问');
  await win.getByLabel('文献问题').fill('');
  await tab('笔记');
  assert.equal(await win.getByLabel('笔记内容').inputValue(),'Alpha-only unsaved note');
  assert.match(await win.locator('.note-composer').innerText(),/保存在第 2 页/);
  await saved();await screenshot('resume-note');
  const other=await win.evaluate(id=>window.paperdesk.readerDraftRead(id),ids[1]);
  assert.equal(other.data,null);
  await button('保存笔记').click();
  await win.waitForFunction(()=>document.querySelector('[aria-label="笔记内容"]').value==='');
  await app.close();app=null;
  await launch();await button('继续阅读').click();await tab('笔记');
  assert.equal(await win.getByLabel('笔记内容').inputValue(),'');
  await win.getByText('Alpha-only unsaved note',{exact:true}).first().waitFor();
  assert.equal(fs.readdirSync(folder).filter(n=>n.endsWith('.bin')).length,0);
  await button('返回文献库').click();
  const hash=await win.evaluate(async id=>(await window.paperdesk.list()).data.find(p=>p.id===id).hash,ids[1]);
  assert.match(hash,/^[a-f0-9]{64}$/);
  const missing=path.join(data,'files',hash+'.pdf');
  fs.renameSync(missing,missing+'.hold');
  try{
    await win.locator('.paper-open').filter({hasText:'Beta'}).click();
    await button('重试打开').waitFor();await screenshot('retry-pdf');
  }finally{fs.renameSync(missing+'.hold',missing);}
  await button('重试打开').click();
  await win.locator('.pdf-sheet canvas').first().waitFor();
  console.log(JSON.stringify({relatedSplit:true,planAfterKill:true,missingFileRetry:true,mainPage:2,forcedExit:true,note:true,question:true,splitPage:2,splitZoom:1.25,isolated:true,clearedAfterSave:true}));
}catch(error){if(win&&!win.isClosed())await screenshot('resume-failure');throw error;}
finally{if(app)await app.close();}

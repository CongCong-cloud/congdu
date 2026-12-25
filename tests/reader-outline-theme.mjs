import {_electron} from 'playwright';import {launchEnv} from './launch-env.mjs';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-outline-theme-')),file=path.join(process.env.PAPERDESK_REAL_SAMPLES,'frontiers-2017-00105.pdf');
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_DATA_DIR:data,CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
try{
 const w=await app.firstWindow();w.setDefaultTimeout(20000);const button=name=>w.getByRole('button',{name,exact:true});
 await w.locator('.library-footer').waitFor();await app.evaluate(({BrowserWindow})=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(1280,840)});
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},file);
 const result=await w.evaluate(()=>window.paperdesk.importFiles());assert.ok(result.ok);await w.reload();await w.locator('.paper-open').first().click();await button('重排').click();await w.locator('.reflow-block').first().waitFor();
 await w.getByLabel('自动翻译可见段落').uncheck();await w.getByLabel('重点高亮').uncheck();
 await button('目录').click();const dock=w.getByRole('complementary',{name:'章节目录'});await dock.waitFor();await dock.getByRole('button',{name:'显示解析标题',exact:true}).waitFor();
 await button('更多阅读工具').click();await w.locator('.more-sheet').getByRole('button',{name:'护眼模式',exact:true}).click();await w.waitForFunction(()=>document.documentElement.dataset.appearance==='eye');if(await w.locator('.more-sheet').isVisible())await button('更多阅读工具').click();
 const dom=await dock.evaluate(el=>{const b=el.getBoundingClientRect(),st=getComputedStyle(el);return {x:b.x,width:b.width,height:b.height,viewport:innerWidth,bg:st.backgroundColor,color:st.color}});
 assert.ok(dom.width>=220&&dom.bg!==dom.color&&dom.x>=0&&dom.x+dom.width<=dom.viewport);
 await dock.locator('.outline-jump').filter({hasText:'Discussion'}).first().click();await w.waitForTimeout(800);
 const b64=await app.evaluate(async({BrowserWindow})=>(await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'));fs.writeFileSync(path.join(process.env.PAPERDESK_SCREENSHOTS,'outline-eye1280.png'),Buffer.from(b64,'base64'));
 await dock.getByRole('button',{name:'关闭目录',exact:true}).focus();await w.keyboard.press('Escape');await dock.waitFor({state:'detached'});assert.equal(await button('目录').getAttribute('aria-expanded'),'false');
 console.log(JSON.stringify({realPaper:true,eye:true,width:dom.viewport,keyboardClose:true,theme:dom}));
}finally{await app.close();}

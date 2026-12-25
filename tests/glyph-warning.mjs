import {_electron} from 'playwright';
import {PDFDocument} from 'pdf-lib';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-glyph-warning-'));
const file=path.join(data,'warning-sample.pdf'),pdf=await PDFDocument.create(),page=pdf.addPage([600,800]);
page.drawText('A source glyph requires manual inspection.',{x:70,y:680,size:15});fs.writeFileSync(file,await pdf.save());
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'}});
try{
 const win=await app.firstWindow();win.setDefaultTimeout(20000);
 await win.locator('.library-footer').waitFor();
 await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},file);
 const result=await win.evaluate(()=>window.paperdesk.importFiles());assert.ok(result.ok);
 const paper=result.data[0].document;
 const source='An unresolved glyph \ue100 needs a source check.';
 const saved=await win.evaluate(async({id,source})=>window.paperdesk.saveBlocks(id,[{page:1,kind:'text',text:source,bbox:[.1,.1,.8,.15]}],1,'Synthetic glyph warning'),{id:paper.id,source});assert.ok(saved.ok,saved.error);
 await win.reload();await win.locator('.paper-open').first().click();
 await win.getByRole('button',{name:'重排',exact:true}).click();
 const warning=win.locator('.glyph-warning');await warning.filter({hasText:'本页有 1 个未能确认的字形'}).waitFor();
 assert.equal(await win.locator('.reflow-block > p').first().textContent(),source);
 await win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,'unknown-glyph-warning.png')});
 await warning.getByRole('button',{name:'核对原版',exact:true}).click();await win.locator('.pdf-page-slot canvas').first().waitFor();
 console.log(JSON.stringify({warning:true,rawPreserved:true,sourceJump:true}));
}finally{await app.close();}

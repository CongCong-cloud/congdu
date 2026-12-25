import {PDFDocument,StandardFonts} from 'pdf-lib';
import {_electron} from 'playwright';
import {launchEnv} from './launch-env.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-pdf-type-'));
const file=path.join(data,'Scientific typography.pdf');
const pdf=await PDFDocument.create(),p=pdf.addPage([600,800]);
const regular=await pdf.embedFont(StandardFonts.TimesRoman);
const italic=await pdf.embedFont(StandardFonts.TimesRomanItalic);
function line(y,parts){
  let x=68;
  for(const [text,size=13,shift=0,font=regular] of parts){
    p.drawText(text,{x,y:y+shift,size,font});
    x+=font.widthOfTextAtSize(text,size);
  }
}
line(740,[['Reading scientific notation',22]]);
line(670,[['The glossary includes '],['Escherichia coli',13,0,italic],[' and the abbreviation '],['E. coli',13,0,italic],[' [1].']]);
line(620,[['This line contains H'],['2',8,-3],['O and a scale of 10'],['-3',8,5],[' units for comparison.']]);
line(570,[['Plain text labels include CO2 and Ca2+ alongside the station number 12.']]);
line(542,[['The notation legend lists HPO4^2- and NH4+ for comparison.']]);
line(515,[['References',17]]);
line(475,[['[1] Example reference. Journal of Sample Typography, 2024.']]);
fs.writeFileSync(file,await pdf.save());
const app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE,env:{...launchEnv(data),CONGDU_CONNECTOR_PORT:'0'}});
const win=await app.firstWindow();win.setDefaultTimeout(15000);
const shot=name=>win.screenshot({path:path.join(process.env.PAPERDESK_SCREENSHOTS,name+'.png')});
try{
  await win.locator('.library-footer').waitFor();
  await app.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]})},file);
  const result=await win.evaluate(()=>window.paperdesk.importFiles());
  assert.ok(result.ok);
  await win.reload();
  await win.locator('.paper-open').first().click();
  await win.locator('.pdf-sheet canvas').first().waitFor();await shot('academic-pdf');
  await win.getByRole('button',{name:'重排',exact:true}).click();
  await win.locator('.reflow-block').first().waitFor();await win.waitForTimeout(1350);
  await shot('academic-pdf-reflow');
  const text=await win.locator('.reflow-document').innerText();
  console.log(text.slice(0,600));
  assert.match(text,/H₂O/);assert.match(text,/10⁻³/);
  assert.ok(await win.locator('.academic-species').count()>=2);
  assert.ok(await win.locator('sub.academic-script').count()>=1);
  assert.ok(await win.locator('sup.academic-script').count()>=1);
  assert.ok(await win.locator('.academic-citation').count()>=1);
  const ions=win.locator('.reflow-block > p').filter({hasText:'The notation legend'}).first();
  assert.deepEqual(await ions.locator('sup.academic-script').allTextContents(),['2-','+']);
  assert.deepEqual(await ions.locator('sub.academic-script').allTextContents(),['4','4']);
  console.log('PASS PDF import and reflow');
}finally{await app.close()}

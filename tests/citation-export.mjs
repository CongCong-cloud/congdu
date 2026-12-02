// Desktop verification of the research citation export: stub the literature
// search IPC with fixed metadata and the save dialog, then export CSV / BibTeX /
// RIS from the real renderer and inspect what actually landed on disk.
import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-export-'));
const target=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-export-out-'));
const papers=[
  {kind:'external',title:'Deep learning for molecule design',authors:'Jane Doe, John Roe',year:'2024',doi:'10.1000/a1',url:'https://doi.org/10.1000/a1',abstract:'We study molecules with a graph network.',provider:'Crossref',journal:'Journal of Tests',published:'2024-05-01',issn:'1234-5678',jif:{value:6.1,year:2025,source:'jcr',filename:'jcr.csv',matchedIssn:'1234-5678',eligibility:'pass'}},
  {kind:'external',title:'Second paper without abstract',authors:'Ann Lee',year:'2023',doi:'10.1000/a2',url:'https://doi.org/10.1000/a2',abstract:'',provider:'Europe PMC',journal:'Other Journal',published:'2023-01-02'},
  {kind:'external',title:'Same first paper from the other provider',authors:'Jane Doe',year:'2024',doi:'10.1000/A1',url:'https://doi.org/10.1000/a1',abstract:'',provider:'Europe PMC'},
];
const screenshotDir=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/export');
fs.mkdirSync(screenshotDir,{recursive:true});

let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});
  await app.evaluate(({ipcMain,dialog},config)=>{
    ipcMain.removeHandler('literature:search');
    ipcMain.handle('literature:search',()=>({ok:true,data:{papers:config.papers,warnings:[]}}));
    dialog.showSaveDialog=async(win,options)=>({canceled:false,filePath:config.target+'/export-'+options.filters[0].extensions[0]+'.out'});
  },{papers,target});
  const page=await app.firstWindow();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.getByRole('button',{name:'研究',exact:true}).click();
  await page.getByLabel('文献检索词').fill('deep learning molecule');
  await page.getByRole('button',{name:'检索',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length===3,null,{timeout:30000});
  await page.getByRole('button',{name:'导出 CSV',exact:true}).waitFor();
  assert.match(await page.locator('.research-export span').textContent(),/3 条可导出/);

  async function exportAs(label){
    await page.getByRole('button',{name:`导出 ${label}`,exact:true}).click();
    await page.getByText(/已导出 \d+ 条文献到/).waitFor({timeout:30000});
    const text=await page.getByText(/已导出 \d+ 条文献到/).textContent();
    await page.getByText('已导出',{exact:false}).first().waitFor();
    return text;
  }

  const csvMessage=await exportAs('CSV');
  assert.match(csvMessage,/已导出 2 条文献到/,'duplicate DOI from the second provider must be merged');
  const csv=fs.readFileSync(path.join(target,'export-csv.out'),'utf8');
  assert.ok(csv.startsWith('\ufeff'));
  const csvLines=csv.replace('\ufeff','').trimEnd().split('\r\n');
  assert.equal(csvLines.length,3);
  assert.match(csvLines[0],/^序号,标题,作者/);
  assert.match(csvLines[1],/Deep learning for molecule design/);
  assert.match(csvLines[1],/6\.1 · 2025 年表 · 符合条件/);
  assert.match(csvLines[1],/deep learning molecule/,'the search term is recorded in every row');
  assert.match(csvLines[2],/Second paper without abstract/);

  await exportAs('BibTeX');
  const bib=fs.readFileSync(path.join(target,'export-bib.out'),'utf8');
  assert.equal((bib.match(/@article\{/g)??[]).length,2);
  assert.match(bib,/author = \{Jane Doe and John Roe\}/);
  assert.match(bib,/doi = \{10\.1000\/a1\}/);
  assert.match(bib,/note = \{[^}]*检索词：deep learning molecule/);
  assert.match(bib,/note = \{[^}]*影响因子：未核实/);

  await exportAs('RIS');
  const ris=fs.readFileSync(path.join(target,'export-ris.out'),'utf8');
  assert.equal((ris.match(/TY  - JOUR/g)??[]).length,2);
  assert.equal((ris.match(/ER  - /g)??[]).length,2);
  assert.match(ris,/AB  - We study molecules with a graph network\./);
  assert.match(ris,/N1  - [^\r\n]*检索词：deep learning molecule/);
  assert.equal((ris.match(/AB  - /g)??[]).length,1,'no abstract means no AB line');

  await page.screenshot({path:path.join(screenshotDir,'export.png')});
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,rows:2,csvBytes:csv.length,bibEntries:2,risRecords:2,message:csvMessage,target,screenshotDir}));
}finally{
  await app?.close();
  try{fs.rmSync(data,{recursive:true,force:true});}catch{}
  try{fs.rmSync(target,{recursive:true,force:true});}catch{}
}

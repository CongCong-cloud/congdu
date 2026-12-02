import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-literature-live-'));
const screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/literature-live');fs.mkdirSync(screenshots,{recursive:true});
let app;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});const page=await app.firstWindow();await page.getByRole('button',{name:'研究',exact:true}).click();await page.getByLabel('文献检索词').fill('phage defense');await page.getByRole('button',{name:'检索',exact:true}).click();
  await page.waitForFunction(()=>document.querySelectorAll('.literature-result').length>0||document.querySelector('.research-discovery [role="alert"]'),null,{timeout:45000});
  if(await page.locator('.research-discovery [role="alert"]').count())throw new Error(await page.locator('.research-discovery [role="alert"]').innerText());
  const results=await page.locator('.literature-result').count(),providers=await page.locator('.literature-provider').allTextContents(),warnings=await page.locator('.research-search-warning').allTextContents();await page.screenshot({path:path.join(screenshots,'live-literature.png')});
  if(warnings.length){const diagnostic=await app.evaluate(async({net})=>{try{const r=await net.fetch('https://www.ebi.ac.uk/europepmc/webservices/rest/search?query=phage%20defense&format=json&pageSize=8&resultType=core',{signal:AbortSignal.timeout(18000),redirect:'error'});const j=await r.json();return {status:r.status,results:j.resultList?.result?.length};}catch(e){return {error:e.message};}});console.log(JSON.stringify({europePMCProbe:diagnostic}));}
  console.log(JSON.stringify({passed:true,liveOfficialApis:true,results,providers,warnings,modelCalls:0,screenshots}));
}finally{await app?.close();}

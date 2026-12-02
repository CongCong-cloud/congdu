import {createRequire} from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {launchEnv} from './launch-env.mjs';
import {Library} from '../electron/library.mjs';
import {ResearchService} from '../electron/research.mjs';
const require=createRequire(import.meta.url),{_electron}=require('playwright');
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-chat-online-'));
const live=process.env.CONGDU_LIVE_LITERATURE==='1',screenshots=process.env.PAPERDESK_SCREENSHOTS||path.join(root,'test-results/chat-search');fs.mkdirSync(screenshots,{recursive:true});
const library=await Library.open(data),service=new ResearchService({library,client:{}}),conversation=service.create();
for(const [i,question] of ['检索近一年内50篇结核分枝杆菌耐药机制相关的文献，影响因子为重','IF≥5，20篇吧','继续查'].entries())library.db.run('INSERT INTO research_turns(id,conversation_id,question,answer,sources,method,created) VALUES(?,?,?,?,?,?,?)',['legacy'+i,conversation.id,question,'本轮没有可用的实时联网检索工具，只有本地片段。','[]','0.4.1 legacy','2026-10-26T00:0'+i+':00Z']);library.flush();library.close();
let app,plans=0,answers=0;const network=[],messages=[];
const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url.startsWith('/crossref')||req.url.startsWith('/pmc')){
    const u=new URL(req.url,'http://localhost');network.push(u);const pmc=req.url.startsWith('/pmc'),limit=Number(u.searchParams.get(pmc?'pageSize':'rows')),offset=pmc?(u.searchParams.get('cursorMark')==='*'?0:Number(u.searchParams.get('cursorMark').slice(4))):Number(u.searchParams.get('offset'));
    const entries=Array.from({length:limit},(_,n)=>({n:n+offset}));
    res.end(JSON.stringify(pmc?{nextCursorMark:'page'+(offset+limit),resultList:{result:entries.map(({n})=>({doi:'10.1234/mtb'+n,title:'Tuberculosis resistance evidence '+n,pubYear:'2026',firstPublicationDate:'2026-09-01',abstractText:'Mechanistic evidence from controlled resistance experiments.',journalInfo:{journal:{title:'Test Journal'}}}))}}:{message:{items:entries.map(({n})=>({DOI:'10.1234/mtb'+n,title:['Tuberculosis resistance evidence '+n],published:{'date-parts':[[2026,9,1]]},'container-title':['Test Journal']}))}}));return;
  }
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);messages.push(body.messages);let content;
  if(body.messages[0].content.includes('检索词转换器')){plans++;content=JSON.stringify({query:'Mycobacterium tuberculosis drug resistance mechanisms',limit:20,fromDate:'',toDate:'',minImpactFactor:5});}
  else{answers++;const source=body.messages.at(-1).content;const titles=[...source.matchAll(/标题：([^\n]+)/g)].map(m=>m[1]);content='测试回答：本轮已联网检索，以下为候选文献；影响因子待核实。\n'+titles.map((t,i)=>`${i+1}. ${t} [${i+1}]`).join('\n');}
  res.end(JSON.stringify({choices:[{message:{content}}]}));
});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const base=`http://127.0.0.1:${server.address().port}`;
try{
  app=await _electron.launch({executablePath:process.env.PAPERDESK_TEST_EXECUTABLE||require('electron'),args:process.env.PAPERDESK_TEST_EXECUTABLE?[]:[root],env:launchEnv(data),timeout:40000});const page=await app.firstWindow();const errors=[];page.on('pageerror',e=>errors.push(e.message));
  if(!live)await app.evaluate(({net},base)=>{const original=net.fetch.bind(net);net.fetch=(input,options)=>{const u=new URL(typeof input==='string'?input:input.url);return original(u.hostname==='api.crossref.org'?base+'/crossref'+u.search:u.hostname==='www.ebi.ac.uk'?base+'/pmc'+u.search:input,options);};},base);
  await page.getByRole('button',{name:'模型设置',exact:true}).click();await page.getByLabel('服务地址',{exact:true}).fill(base+'/v1');await page.getByLabel('模型名称',{exact:true}).fill('chat-search-test');await page.getByRole('button',{name:'保存设置',exact:true}).click();
  await page.getByRole('button',{name:'研究',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===3);assert.equal(await page.getByLabel('聊天中联网查文献').isChecked(),true);
  await page.getByLabel('研究问题').fill('继续查');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===4,null,{timeout:120000});await page.waitForFunction(()=>!document.querySelector('.research-thinking'));
  const first=await page.evaluate(async(id)=>{const result=await window.paperdesk.researchConversation(id);return result.data.turns.at(-1);},conversation.id);
  assert.ok(first.search.count>0);assert.equal(first.search.limit,20);assert.equal(first.search.minImpactFactor,5);assert.equal(first.sources.every(s=>s.kind==='external'),true);assert.equal(plans,1);assert.equal(answers,1);assert.ok(messages.at(-1).at(-1).content.includes('本轮联网检索状态'));
  assert.ok(await page.locator('.literature-result').count()>0);await page.locator('.research-turn').last().locator('.research-online-audit summary').click();await page.screenshot({path:path.join(screenshots,live?'live-chat-search.png':'chat-search.png')});
  if(!live){const urls=new Set(first.sources.map(s=>s.url));await page.getByLabel('研究问题').fill('继续查');await page.getByRole('button',{name:'发送',exact:true}).click();await page.waitForFunction(()=>document.querySelectorAll('.research-turn').length===5);await page.waitForFunction(()=>!document.querySelector('.research-thinking'));const next=await page.evaluate(async(id)=>(await window.paperdesk.researchConversation(id)).data.turns.at(-1),conversation.id);assert.equal(next.search.count,20);assert.ok(next.sources.every(s=>!urls.has(s.url)));assert.equal(plans,1);assert.equal(answers,2);assert.equal(network.length,4);}
  assert.deepEqual(errors,[]);console.log(JSON.stringify({passed:true,legacyConversation:true,automaticChatSearch:true,liveOfficialApis:live,limit:first.search.limit,found:first.search.count,fromDate:first.search.fromDate,toDate:first.search.toDate,impactFactorUnverified:true,providers:[...new Set(first.sources.map(s=>s.provider))],plans,answers,screenshots}));
}finally{await app?.close();await new Promise(resolve=>server.close(resolve));}

import {_electron} from 'playwright';import {launchEnv} from './launch-env.mjs';import {baseBlockId} from '../electron/block-ids.mjs';
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import http from 'node:http';import assert from 'node:assert/strict';
const baseline=process.env.PAPERDESK_TYPO_BASELINE==='1',exe=process.env.PAPERDESK_TEST_EXECUTABLE,out=process.env.PAPERDESK_SCREENSHOTS;
const data=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-ai-typography-')),sampleDir=process.env.PAPERDESK_REAL_SAMPLES;
const files=['rsc-2022-d2ra00199c.pdf','frontiers-2017-00105.pdf'].map(n=>path.join(sampleDir,n));
fs.mkdirSync(out,{recursive:true});
const mockAnswer=[
 '## 1. 核心科学问题',
 '这是一份固定的本地模拟排版答复，用于比较相同文字的阅读舒适度。研究问题应当从真实证据出发（ [1] ）。先确认研究对象与现象，再理解作者采用的证据和实验对照。',
 '在相同的论文阅读任务中，清晰的段落节奏可以帮助读者快速辨认核心问题。不要用重复的来源说明打断正文。',
 '',
 '## 2. 实验设计与证据链',
 '- **设计与对照 [2]**：首先比较实验组与对照组的指标变化。',
 '  - **关键术语**：H₂O₂、m⁶dAMP、M. smegmatis 与 10⁻³ mol/L。',
 '  - 对同一指标应当区分直接测量与推断。',
 '- **结果与结论**：将主要观测与推理分开。[3]',
 '  这里是同一列表项的续行，保留其归属及文字。',
 '',
 '### 证据边界',
 '仅在影响判断的地方提示待核对证据。保留原文定位与科学字符，不把此模拟文字作为真实论文事实。'
].join('\n');
const calls=[];
const service=http.createServer(async(req,res)=>{
 res.setHeader('Content-Type','application/json');
 if(req.url==='/v1/models')return res.end(JSON.stringify({data:[{id:'typography-local-mock'}]}));
 let raw='';for await(const chunk of req)raw+=chunk;
 const body=JSON.parse(raw);calls.push(body);
 res.end(JSON.stringify({choices:[{message:{content:mockAnswer}}]}));
});
await new Promise(r=>service.listen(0,'127.0.0.1',r));
let app,w,checks=0;
const wait=async(f,msg,ms=20000)=>{for(let i=0;i<ms;i+=100){if(await f())return;await new Promise(r=>setTimeout(r,100))}throw Error(msg)};
const btn=n=>w.getByRole('button',{name:n,exact:true});
const panel=()=>w.locator('.tools-panel');
const answer=()=>w.locator('.research-answer-body').last();
const theme=async value=>{await w.evaluate(value=>document.documentElement.dataset.appearance=value,value);await w.waitForTimeout(150)};
const scrollAnswer=async()=>{await answer().locator('h3').first().evaluate(el=>{const scroll=el.closest('.assistant-chat-scroll'),r=el.getBoundingClientRect(),v=scroll.getBoundingClientRect();scroll.scrollTop+=r.top-v.top-6});await w.waitForTimeout(250)};
async function shot(name){await scrollAnswer();await panel().screenshot({path:path.join(out,name+'.png')});}
const getStyles=()=>w.evaluate(()=>{
 const sel=['.tools-panel','.tool-content.chat-tool','.assistant-chat-scroll','.reader-answer-text','.research-answer-body','.research-answer-body p','.research-answer-body h3','.research-inline-citation','.question-composer','.question-composer textarea','.retrieval-note'];
 const styles={};for(const s of sel){const e=document.querySelector(s);if(!e)continue;const c=getComputedStyle(e),b=e.getBoundingClientRect();styles[s]={width:b.width,font:c.fontFamily,size:c.fontSize,weight:c.fontWeight,lineHeight:c.lineHeight,color:c.color,bg:c.backgroundColor,padding:c.padding,margin:c.margin,whiteSpace:c.whiteSpace,scrollbar:c.scrollbarWidth};}
 return {theme:document.documentElement.dataset.appearance,dpr:devicePixelRatio,styles,placeholder:getComputedStyle(document.querySelector('.question-composer textarea'),'::placeholder').color}
});
function luminance(rgb){const x=rgb.match(/[\d.]+/g).slice(0,3).map(v=>Number(v)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*x[0]+.7152*x[1]+.0722*x[2]}
function contrast(a,b){const x=[luminance(a),luminance(b)].sort((a,b)=>b-a);return(x[0]+.05)/(x[1]+.05)}
function measured(metrics){
 const {styles:s,dpr}=metrics;
 return {theme:metrics.theme,panel:s['.tools-panel'].width,body:s['.research-answer-body p'].width,size:parseFloat(s['.research-answer-body p'].size),lineHeight:parseFloat(s['.research-answer-body p'].lineHeight),physicalLineHeight:parseFloat(s['.research-answer-body p'].lineHeight)*dpr,headingLine:parseFloat(s['.research-answer-body h3'].lineHeight),headingSize:parseFloat(s['.research-answer-body h3'].size),contrast:contrast(s['.research-answer-body p'].color,s['.tool-content.chat-tool'].bg),citation:s['.research-inline-citation'],styles:s,placeholder:metrics.placeholder};
}
const stats=[];
try{
 app=await _electron.launch({executablePath:exe,env:{...launchEnv(data),CONGDU_DATA_DIR:data,CONGDU_CONNECTOR_PORT:'0'},timeout:45000});
 w=await app.firstWindow();w.setDefaultTimeout(20000);await w.locator('.library-footer').waitFor();
 await app.evaluate(({BrowserWindow,dialog},files)=>{const win=BrowserWindow.getAllWindows()[0];win.unmaximize();win.setContentSize(1440,880);dialog.showOpenDialog=async()=>({canceled:false,filePaths:files})},files);
 await w.evaluate(()=>{localStorage.setItem('congdu.autoTranslate','off');localStorage.setItem('congdu.toolsWidth','260');localStorage.setItem('congdu.outlineOpen','0')});
 const imported=await w.evaluate(()=>window.paperdesk.importFiles());assert.equal(imported.data.length,2);await w.reload();
 const papers=imported.data.map(x=>x.document);
 for(const [index,p] of papers.entries()){
  if(await btn('返回文献库').isVisible()){await btn('返回文献库').click();await w.locator('.library-footer').waitFor();}
  const title=await w.evaluate(async id=>(await window.paperdesk.list()).data.find(p=>p.id===id).title,p.id);
  await w.locator('.paper-open').filter({hasText:title}).click();await w.locator('.pdf-scroll,.reflow-scroll').first().waitFor();
  await btn('重排').click();await w.locator('.reflow-block').first().waitFor();
  await wait(async()=>{const b=await w.evaluate(id=>window.paperdesk.blocks(id),p.id);return b.ok&&b.data.length>100},'actual parse');
  const highlight=w.getByLabel('重点高亮');if(await highlight.isChecked())await highlight.uncheck();
  if(index===0){
   await btn('模型设置').click();await w.getByLabel('服务地址',{exact:true}).fill('http://127.0.0.1:'+service.address().port+'/v1');await w.getByLabel('模型名称',{exact:true}).fill('typography-local-mock');await btn('保存设置').click();await w.locator('.settings-dialog').waitFor({state:'detached'});
  }
  const before=calls.length;await w.getByLabel('文献问题').fill('请总结这篇论文。');await w.getByLabel('允许联网检索文献').uncheck();await btn('发送问题').click();await answer().locator('p').first().waitFor();await w.waitForTimeout(350);assert.equal(calls.length,before+1,'one model call for summary');
  const hist=await w.evaluate(id=>window.paperdesk.readingHistory(id),p.id),turn=hist.data.at(-1);
  assert.equal(turn.answer,mockAnswer,'identical simulated answer in both releases');
  const req=calls.at(-1).messages.at(-1).content,context=req.split('可选参考资料：\n')[1].split('\n\n在线检索状态：')[0];
  const raw=(await w.evaluate(id=>window.paperdesk.blocks(id),p.id)).data;
  const citations=turn.citations.map(c=>({id:c.id,page:c.page,block_id:c.block_id,text:c.text,doc_id:c.doc_id}));
  const sectionNames=[...new Set([...context.matchAll(/本地全文片段 《[^\n]+》第 \d+ 页 · ([^\n]+)/g)].map(m=>m[1]))];
  const row={paper:p.filename,characters:context.length,sources:citations.length,sections:sectionNames,oneHttp:true};
  if(!baseline){
   assert.ok(context.length<=8000,'serialized context includes source labels and title within cap');
   assert.ok(sectionNames.some(s=>s.includes('摘要'))&&sectionNames.includes('材料与方法')&&sectionNames.some(s=>s.includes('结果'))&&sectionNames.includes('图表题注'));
   if(p.filename.includes('rsc'))assert.ok(sectionNames.includes('结论'));else{assert.ok(sectionNames.includes('讨论'));assert.ok(!sectionNames.includes('结论'));}
   assert.ok(!context.includes('外部文献条目'));
   for(const c of citations){const original=raw.find(x=>x.id===c.block_id);assert.ok(original);assert.equal(c.doc_id,p.id);assert.equal(c.page,original.page);assert.ok((original.caption||original.text).trim().startsWith(c.text),'citation excerpt maps to exact original block/caption');}
   assert.ok(req.includes('未发起在线检索'));
   assert.match(turn.method,/真实章节抽样/);checks+=4;
  }
  stats.push(row);
  if(index===0){
   for(const name of ['standard','dark','eye']){
    await theme(name);await shot((baseline?'old':'new')+'-260-'+name);
    const m=measured(await getStyles());console.log(JSON.stringify({type:'style',baseline,...m}));
    if(!baseline){
     assert.ok(m.body>=232,'narrow answer width >=232 CSS px');assert.equal(m.size,13);
     assert.ok(m.lineHeight/m.size>=1.50&&m.lineHeight/m.size<=1.55);assert.ok(m.contrast>=4.5);
     assert.ok(m.headingLine/m.headingSize>=1.35&&m.headingLine/m.headingSize<=1.45);
     checks+=5;
    }
   }
   await theme('standard');
   if(!baseline){
    assert.ok(await answer().locator('ul ul').count()>0,'nested list is structural');assert.ok(await answer().locator('h4').count()>0,'heading hierarchy');
    const copied=await answer().evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);const s=window.getSelection();s.removeAllRanges();s.addRange(r);const t=s.toString();s.removeAllRanges();return t});
    assert.ok(copied.includes('H₂O₂')&&copied.includes('m⁶dAMP')&&copied.includes('[1]'),'scientific symbols and clickable source markers stay selectable');checks+=3;
    const link=answer().getByRole('button',{name:'打开来源 3',exact:true});await link.focus();await w.keyboard.press('Enter');
    const source=citations.find(c=>c.id===3);await wait(async()=>await w.getByLabel('当前页码').inputValue()===String(source.page),'keyboard citation locates original page');
    checks++;
   }
   // Width is updated through the real tools resizer; no changes to user's data.
   const rail=await w.getByRole('separator',{name:'调整工具栏宽度'}).boundingBox();
   await w.mouse.move(rail.x+rail.width/2,rail.y+Math.min(100,rail.height/2));await w.mouse.down();await w.mouse.move(rail.x+rail.width/2+100,rail.y+Math.min(100,rail.height/2),{steps:8});await w.mouse.up();
   await w.waitForTimeout(600);await theme('eye');await shot((baseline?'old':'new')+'-wide-eye');const wide=measured(await getStyles());console.log(JSON.stringify({type:'wide',baseline,...wide}));assert.ok(wide.panel>=340);
   await theme('standard');if(!baseline)checks++;
  }
  if(!baseline&&index===1){
   // Direct raw PDF text selection and the existing anchored question path.
   const para=w.locator('.reflow-block:not(.publication-note):not(.heading):not(.title):not(.byline)>p').filter({hasText:/[A-Za-z]{5}/}).nth(8);await para.scrollIntoViewIfNeeded();
   await para.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);const s=window.getSelection();s.removeAllRanges();s.addRange(r)});
   await para.dispatchEvent('mouseup');const selection=w.getByRole('toolbar',{name:'选中文本操作'});await selection.waitFor();
   await selection.getByRole('button',{name:'提问',exact:true}).click();await w.getByRole('button',{name:'移除原文关联'}).waitFor();
   await w.getByLabel('文献问题').fill('请总结这篇论文。');const prior=calls.length;await btn('发送问题').click();
   await wait(async()=>{const h=await w.evaluate(id=>window.paperdesk.readingHistory(id),p.id);return h.data.length>=2},'anchored answer saved');
   assert.equal(calls.length,prior+1);const h=(await w.evaluate(id=>window.paperdesk.readingHistory(id),p.id)).data.at(-1);
   assert.ok(h.anchor?.block_id);assert.equal(h.citations[0].block_id,baseBlockId(h.anchor.block_id));assert.ok(!h.method.includes('章节抽样'));assert.ok(!calls.at(-1).messages.at(-1).content.includes('本轮为当前论文的章节覆盖式抽样'));checks+=4;
  }
 }
 console.log(JSON.stringify({type:'result',baseline,actual:true,mockIdentical:true,realPapers:2,checks,stats,allModelCalls:calls.length}));
}catch(error){if(w&&!w.isClosed())await panel().screenshot({path:path.join(out,(baseline?'old':'new')+'-failure.png')}).catch(()=>{});throw error;}
finally{if(app)await app.close();await new Promise(r=>service.close(r))}

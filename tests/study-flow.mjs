import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import assert from 'node:assert/strict';
import {launchEnv} from './launch-env.mjs';

const require=createRequire(import.meta.url);
const {_electron}=require('playwright');
const root=fileURLToPath(new URL('..',import.meta.url));
const artifact=process.env.PAPERDESK_TEST_EXECUTABLE;
const directory=process.env.PAPERDESK_SCREENSHOTS;
const data=fs.mkdtempSync(path.join(directory,'data-'));
const requests=[],errors=[];
let releaseMeaning,observeMeaning;
const meaningGate=new Promise(resolve=>{releaseMeaning=resolve;});
const meaningReceived=new Promise(resolve=>{observeMeaning=resolve;});
const server=http.createServer(async(req,res)=>{
  res.setHeader('Content-Type','application/json');
  if(req.url==='/v1/models'){res.end(JSON.stringify({data:[{id:'study-fixture'}]}));return;}
  let payload='';
  for await(const chunk of req)payload+=chunk;
  const body=JSON.parse(payload);
  requests.push(body);
  const card=body.messages?.[0]?.content.includes('主动回忆卡');
  const chapter=body.messages?.[0]?.content.includes('最多')&&body.messages?.[0]?.content.includes('blockId');
  const meaning=body.messages?.[0]?.content.includes('本文语境义');
  if(meaning){observeMeaning(JSON.parse(body.messages[1].content));await meaningGate;}
  const block=chapter?JSON.parse(body.messages[1].content).blocks.find(item=>item.text.includes('Reading a research paper is an active process.')):null;
  const content=chapter?JSON.stringify({cards:block?[{front:'本节如何描述论文阅读？',back:'阅读需要主动参与。',
    blockId:block.blockId,quote:'Reading a research paper is an active process.'}]:[]})
    :card?JSON.stringify({front:'阅读一篇研究论文是什么过程？',back:'是一个主动的过程。'})
    :meaning?JSON.stringify({meaning:'需要主动参与和思考的过程',ipa:'/ˈæktɪv ˈprɑːses/',
      definitions:[{pos:'名词短语',meanings:['主动过程','活跃过程']}],sourceTranslation:'阅读研究论文是一个主动的过程。',
      examples:[{text:'Learning is an active process.',translation:'学习是一个主动的过程。'},
        {text:'Recovery can be an active process.',translation:'恢复可以是一个主动的过程。'}]}):'学术阅读';
  res.end(JSON.stringify({choices:[{message:{content}}]}));
});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const endpoint=`http://127.0.0.1:${server.address().port}/v1`;
let app;
async function launch(){
  app=await _electron.launch({executablePath:artifact,args:[],cwd:root,env:launchEnv(data),timeout:40000});
  const window=await app.firstWindow();
  window.setDefaultTimeout(14000);
  window.on('pageerror',error=>errors.push(error.message));
  await window.getByRole('heading',{name:'我的文献库'}).waitFor();
  return window;
}
async function selectTerm(locator,term){
  await locator.evaluate((element,word)=>{
    const iterator=document.createTreeWalker(element,NodeFilter.SHOW_TEXT);
    let node;
    while((node=iterator.nextNode())){
      const index=node.textContent.indexOf(word);
      if(index<0)continue;
      const range=document.createRange();
      range.setStart(node,index);range.setEnd(node,index+word.length);
      const selected=window.getSelection();
      selected.removeAllRanges();selected.addRange(range);
      const rect=range.getBoundingClientRect();
      element.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:rect.left+4,clientY:rect.top+4}));
      return;
    }
    throw new Error('Cannot find fixture text: '+word);
  },term);
}
try{
  let window=await launch();
  await window.getByRole('button',{name:'打开阅读示例',exact:true}).click();
  await window.locator('.block-region').first().waitFor();
  const original=window.locator('.textLayer span').filter({hasText:'CONGDU'}).first();
  await original.waitFor();
  await selectTerm(original,'CONGDU');
  await window.getByRole('menuitem',{name:'加入单词复习',exact:true}).click();
  await window.getByText('已加入单词复习：CONGDU',{exact:true}).waitFor();
  assert.equal(requests.length,0);
  await window.getByRole('button',{name:'模型设置',exact:true}).click();
  await window.getByLabel('服务地址',{exact:true}).fill(endpoint);
  await window.getByLabel('模型名称',{exact:true}).fill('study-fixture');
  await window.getByRole('button',{name:'保存设置',exact:true}).click();
  await window.getByRole('button',{name:'重排',exact:true}).click();
  const auto=window.getByLabel('自动翻译可见段落');
  if(await auto.count())await auto.uncheck();
  const paragraph=window.locator('.reflow-block').filter({hasText:'Reading a research paper is an active process.'}).first();
  await paragraph.waitFor();
  await selectTerm(paragraph,'active process');
  await window.getByRole('menuitem',{name:'加入单词复习',exact:true}).click();
  await window.getByText('正在后台补充释义和例句。',{exact:false}).waitFor();
  const pending=await window.evaluate(async()=>await window.paperdesk.studyList());
  const savedWord=pending.data.find(card=>card.term==='active process');
  assert.equal(savedWord.back,'');
  assert.equal(savedWord.definition_pending,true);
  const meaningInput=await Promise.race([meaningReceived,new Promise((_,reject)=>setTimeout(()=>reject(Error('Word model was not called')),12000).unref())]);
  assert.equal(meaningInput.term,'active process');
  releaseMeaning();
  await window.waitForFunction(async()=>{
    const cards=await window.paperdesk.studyList();
    return cards.data.some(card=>card.term==='active process'&&card.back==='需要主动参与和思考的过程');
  });
  await selectTerm(paragraph,'research paper');
  await window.getByRole('menuitem',{name:'生成知识点卡片',exact:true}).click();
  const preview=window.getByRole('dialog',{name:'知识点卡片'});
  await preview.getByText('查看原文片段',{exact:true}).waitFor();
  assert.equal(await preview.getByLabel('问题',{exact:true}).inputValue(),'阅读一篇研究论文是什么过程？');
  const generation=requests.find(body=>body.messages?.[0]?.content.includes('主动回忆卡'));
  assert.ok(generation);
  assert.equal(generation.model,'study-fixture');
  const sent=JSON.parse(generation.messages[1].content);
  assert.equal(sent.term,'research paper');
  assert.match(sent.excerpt,/Reading a research paper is an active process/);
  assert.ok(sent.excerpt.length<=750);
  await preview.getByLabel('答案',{exact:true}).fill('这是一个主动的阅读过程。');
  await window.screenshot({path:path.join(directory,'study-generation.png')});
  await preview.getByRole('button',{name:'保存卡片',exact:true}).click();
  await window.getByText('知识点卡片已加入复习',{exact:true}).waitFor();
  await window.getByRole('button',{name:'返回文献库'}).click();
  await window.getByRole('button',{name:'复习',exact:true}).click();
  await window.getByText('3 张卡片，3 张到期',{exact:true}).waitFor();
  const word=window.locator('.library-note-card').filter({has:window.getByRole('heading',{name:'active process',exact:true})});
  await word.getByRole('button',{name:'查看单词卡'}).click();
  await word.getByText('需要主动参与和思考的过程',{exact:true}).waitFor();
  assert.equal(await word.locator('.word-card-examples li').count(),3);
  assert.equal(await word.locator('.word-card-examples mark').count(),3);
  assert.match(await word.locator('.word-card-examples li').first().innerText(),/Reading a research paper is an active process\./);
  assert.equal(await word.getByRole('button',{name:/发音|朗读/}).count(),4);
  const playback=await window.evaluate(()=>window.paperdesk.studySpeak('active process'));
  assert.equal(playback.ok,true,playback.error);
  await window.screenshot({path:path.join(directory,'study-word.png')});
  await window.getByRole('button',{name:'知识点卡片',exact:true}).click();
  await window.getByText('1 张卡片，1 张到期',{exact:true}).waitFor();
  await window.getByRole('button',{name:'开始复习',exact:true}).click();
  await window.getByRole('button',{name:'查看答案',exact:true}).click();
  assert.match(await window.locator('.study-card-answer').innerText(),/^这是一个主动的阅读过程。/);
  await window.screenshot({path:path.join(directory,'study-review.png')});
  await window.getByRole('button',{name:/^认识/}).click();
  await window.getByText('本轮复习完成',{exact:true}).waitFor();
  await app.close();app=null;
  window=await launch();
  await window.getByRole('button',{name:'复习',exact:true}).click();
  await window.getByText('3 张卡片，2 张到期',{exact:true}).waitFor();
  await window.getByRole('button',{name:'知识点卡片',exact:true}).click();
  await window.getByText('1 张卡片，0 张到期',{exact:true}).waitFor();
  await window.getByRole('button',{name:/第 \d+ 页原文/}).click();
  await window.getByRole('button',{name:'返回文献库'}).waitFor();
  await window.waitForFunction(()=>CSS.highlights.has('congdu-study-source'));
  await window.getByRole('button',{name:'章节制卡',exact:true}).click();
  await window.getByRole('button',{name:'生成预览',exact:true}).click();
  const sectionPreview=window.getByRole('dialog',{name:'预览导入卡片'});
  await sectionPreview.getByText('Reading a research paper is an active process.',{exact:true}).waitFor();
  await sectionPreview.getByRole('button',{name:'导入 1 张卡片',exact:true}).click();
  await window.getByText('已加入 1 张知识点卡',{exact:true}).waitFor();
  await window.getByRole('button',{name:'返回文献库'}).click();
  await window.getByRole('button',{name:'复习',exact:true}).click();
  await window.getByLabel('每日新学上限').fill('0');
  await window.getByRole('button',{name:'开始复习',exact:true}).waitFor();
  assert.equal(await window.getByRole('button',{name:'开始复习',exact:true}).isEnabled(),false);
  await window.getByLabel('每日新学上限').fill('3');
  await window.getByLabel('每批复习张数').fill('1');
  await window.getByRole('button',{name:'开始复习',exact:true}).click();
  await window.getByRole('button',{name:'查看答案',exact:true}).click();
  await window.getByRole('button',{name:/^认识/}).click();
  await window.getByRole('button',{name:'继续下一批',exact:true}).waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS: PDF and reflow selection, word definition and pronunciation, exact source highlight, chapter preview, daily limit, batches, rating and restart');
}finally{
  releaseMeaning();
  await app?.close();
  server.close();
}

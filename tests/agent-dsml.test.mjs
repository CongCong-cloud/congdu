import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Library} from '../electron/library.mjs';
import {ResearchService} from '../electron/research.mjs';
import {AgentRunner,parseToolCalls,stripToolBlocks} from '../electron/agent.mjs';

// 2026-11-27 真实库中存下的两轮回答，一字未改：模型改用 DeepSeek 原生 DSML 标记，整段被当成回答保存。
const REAL_LEAK=`<｜｜DSML｜｜ calls>
<｜｜DSML｜｜ invoke name="read_file">
<｜｜DSML｜｜ parameter name="args" string="false">{"path": "02_文献/2022/2022 与抗生素耐受性进化相关的结核病治疗失败.md", "from_page": 1}</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
<｜｜DSML｜｜ invoke name="read_doc">
<｜｜DSML｜｜ parameter name="args" string="false">{"doc_id": "7c3f0538-cf2a-4376-b1b3-261b89b75587", "from_page": 1, "to_page": 2}</｜｜DSML｜｜ parameter>
</｜｜DSML｜｜ invoke>
</｜｜DSML｜｜ calls>`;

test('原生 DSML 工具块能被解析成调用，参数从 string="false" 的 JSON 里取出',()=>{
  const calls=parseToolCalls(REAL_LEAK);
  assert.equal(calls.length,2);
  assert.equal(calls[0].name,'read_file');
  assert.equal(calls[0].args.path,'02_文献/2022/2022 与抗生素耐受性进化相关的结核病治疗失败.md');
  assert.equal(calls[0].args.from_page,1);
  assert.equal(calls[1].name,'read_doc');
  assert.equal(calls[1].args.doc_id,'7c3f0538-cf2a-4376-b1b3-261b89b75587');
  assert.equal(calls[1].args.to_page,2);
});

test('半角 ||DSML|| 与逐个参数写法同样识别',()=>{
  const raw=`<||DSML|| calls>
<||DSML|| invoke name="read_file">
<||DSML|| parameter name="path" string="true">02_文献/2025/MfpA.md</||DSML|| parameter>
</||DSML|| invoke>
</||DSML|| calls>`;
  const calls=parseToolCalls(raw);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0],{name:'read_file',args:{path:'02_文献/2025/MfpA.md'}});
});

test('旧 <tool> 写法与 DSML 混在一轮时都能执行，标记不进正文',()=>{
  const raw=`先查一下文献库。
<tool>{"name":"list_docs","args":{}}</tool>
${REAL_LEAK}`;
  const calls=parseToolCalls(raw);
  assert.equal(calls.length,3);
  assert.equal(calls[0].name,'list_docs');
  assert.equal(stripToolBlocks(raw),'先查一下文献库。');
});

test('工具标记永远不会留在回答里',()=>{
  assert.equal(stripToolBlocks(REAL_LEAK),'');
  assert.equal(stripToolBlocks(`结论：两篇文献都提到 furA 突变。\n\n${REAL_LEAK}`),'结论：两篇文献都提到 furA 突变。');
  assert.equal(stripToolBlocks(`<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="list_docs">`),'');
  assert.equal(stripToolBlocks('正常回答，没有任何标记。'),'正常回答，没有任何标记。');
});

async function fixture(script){
  const library=await Library.open(fs.mkdtempSync(path.join(os.tmpdir(),'congdu-agent-dsml-')));
  // 与 main.mjs 一致：先建 research 表，再建 agent 表。
  const service=new ResearchService({library,client:{completion:async()=>''},fetcher:async()=>{throw new Error('no network');}});
  const seen=[];
  const client={completion:async messages=>{seen.push(messages);const next=script.shift();if(next===undefined)throw new Error('脚本用完了');return next;},cancel(){}};
  const agent=new AgentRunner({library,client,obsidian:{config:()=>({vault:''})}});
  return {library,service,client,agent,seen};
}

test('动手模式：模型改用 DSML 后仍会执行工具并给出正文，不再把标记存成回答',async()=>{
  const dsmlList='<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="list_docs">\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>';
  const {library,service,agent}=await fixture([dsmlList,'文献库里一共有 3 篇与结核分枝杆菌相关的文献。']);
  try{
    const conv=service.create();
    const result=await agent.run({conversationId:conv.id,question:'结核分枝杆菌',requestId:'r1'});
    assert.equal(result.turn.trace.length,1);
    assert.equal(result.turn.trace[0].name,'list_docs');
    assert.ok(!/DSML/i.test(result.turn.answer),'回答里不应出现 DSML');
    assert.equal(result.turn.answer,'文献库里一共有 3 篇与结核分枝杆菌相关的文献。');
    const saved=library.one('SELECT answer FROM research_turns WHERE id=?',[result.turn.id]);
    assert.equal(saved.answer,result.turn.answer);
  }finally{library.close();}
});

test('模型只吐工具标记、没有正文时，会再要一次结论而不是保存空回答',async()=>{
  const dsmlList='<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="list_docs">\n</｜｜DSML｜｜ invoke>\n</｜｜DSML｜｜ calls>';
  const {library,service,agent,seen}=await fixture([dsmlList,REAL_LEAK,'两篇文献都讨论了 furA 与氧化应激。']);
  try{
    const conv=service.create();
    const result=await agent.run({conversationId:conv.id,question:'结核分枝杆菌',requestId:'r2'});
    assert.equal(result.turn.answer,'两篇文献都讨论了 furA 与氧化应激。');
    assert.ok(seen.length>=3,'第二轮只有标记时应当追加一次总结请求');
  }finally{library.close();}
});

test('历史里残留的标记不会带回上下文',async()=>{
  const {library,service,agent,seen}=await fixture(['好的。']);
  try{
    const conv=service.create(),now=new Date().toISOString();
    library.db.run('INSERT INTO research_turns(id,conversation_id,question,answer,sources,method,created) VALUES(?,?,?,?,?,?,?)',['t1',conv.id,'结核分枝杆菌',REAL_LEAK,'[]','执行了 2 次工具调用',now]);
    library.flush();
    await agent.run({conversationId:conv.id,question:'继续',requestId:'r3'});
    const history=seen[0].filter(m=>m.role==='assistant').map(m=>m.content).join('\n');
    assert.ok(!/DSML/i.test(history),'历史回答不应带 DSML 标记');
    assert.equal(history,'（上一轮未生成正文）');
  }finally{library.close();}
});

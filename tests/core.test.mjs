import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {cacheKey,validateSettings,normalizeSettings,OPENAI_BASE_URL,DEEPSEEK_BASE_URL,responseText,DEFAULT_SETTINGS,retrieve,ModelClient,splitForTranslation} from '../electron/models.mjs';
import {extractPage} from '../src/extract.mjs';

test('library: import deduplicates by content; notes survive reopening and parser changes',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'paperdesk-test-'));let lib;
  try{
    const input=path.join(root,'source.pdf');fs.copyFileSync(new URL('../assets/reading-guide.pdf',import.meta.url),input);
    lib=await Library.open(path.join(root,'data'));const doc=lib.importFile(input),duplicate=lib.importFile(input);assert.equal(doc.id,duplicate.id);assert.equal(duplicate.duplicate,true);
    lib.saveBlocks(doc.id,[{page:1,text:'Evidence belongs to a specific passage.',kind:'text',bbox:[.1,.2,.6,.1]}],3);
    const block=lib.blocks(doc.id)[0];lib.saveNote({doc_id:doc.id,block_id:block.id,page:1,quote:block.text,content:'Verify the source.',color:'yellow'});
    lib.update(doc.id,{page:2,favorite:true,tags:'methods'});lib.close();lib=await Library.open(path.join(root,'data'));
    assert.equal(lib.get(doc.id).page,2);assert.equal(lib.notes(doc.id)[0].content,'Verify the source.');assert.match(lib.exportMarkdown(doc.id),/> Evidence belongs/);
    lib.saveBlocks(doc.id,[{page:1,text:'Replacement parser content.',kind:'text',bbox:[.1,.2,.6,.1]}],3,'docling');
    assert.equal(lib.notes(doc.id)[0].block_id,null);assert.equal(lib.notes(doc.id)[0].quote,block.text);
    lib.remove(doc.id);assert.equal(lib.list().length,0);assert.ok(fs.existsSync(input));assert.equal(lib.all('SELECT * FROM notes').length,0);
  }finally{lib?.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('invalid import and note coordinates do not create records',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'paperdesk-test-'));const lib=await Library.open(path.join(root,'data'));
  try{const fake=path.join(root,'fake.pdf');fs.writeFileSync(fake,'not a PDF');assert.throws(()=>lib.importFile(fake),/有效/);assert.equal(lib.list().length,0);
    const doc=lib.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)));assert.throws(()=>lib.saveNote({doc_id:doc.id,page:-1,quote:'x',content:'',color:'yellow'}),/页码/);
    assert.throws(()=>lib.saveBlocks(doc.id,[{page:1,text:'a',bbox:[NaN,0,1,1]}],1),/格式/);
  }finally{lib.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('model endpoints require explicit remote consent and transport constraints',()=>{
  assert.equal(validateSettings(DEFAULT_SETTINGS).baseUrl,'http://127.0.0.1:11434/v1');
  assert.throws(()=>validateSettings({...DEFAULT_SETTINGS,baseUrl:'https://example.com/v1'}),/确认/);
  assert.throws(()=>validateSettings({...DEFAULT_SETTINGS,baseUrl:'http://example.com/v1',allowRemote:true}),/HTTPS/);
  assert.throws(()=>validateSettings({...DEFAULT_SETTINGS,baseUrl:'http://secret@localhost/v1'}),/登录信息/);
});

test('translation cache separates models, endpoints, languages and source changes',()=>{
  const config={...DEFAULT_SETTINGS,model:'local-model'};const key=cacheKey(config,'source');
  for(const [next,text] of [[{...config,model:'other'},'source'],[{...config,target:'English'},'source'],[{...config,baseUrl:'http://localhost:1234/v1'},'source'],[config,'source changed']])assert.notEqual(cacheKey(next,text),key);
  assert.equal(cacheKey(config,'source'),key);
});

test('retrieval ranks relevant evidence and retains source page IDs',()=>{
  const blocks=[{id:'a',page:1,text:'Background information describes the historical context of the problem.'},{id:'b',page:3,text:'The experiment compares retrieval accuracy against a randomized baseline.'},{id:'c',page:8,text:'Future work includes improving the user interface and presentation.'}];
  const results=retrieve(blocks,'retrieval accuracy baseline',1);assert.equal(results[0].id,'b');assert.equal(results[0].page,3);
  assert.ok(retrieve(blocks,'这篇论文的方法是什么',2).length>0);
});

test('model adapter returns actionable errors without leaking credential or response body',async()=>{
  const client=new ModelClient(()=>({...DEFAULT_SETTINGS,model:'m'}),()=> 'super-secret',async()=>new Response('super-secret server detail',{status:401}));
  await assert.rejects(client.completion([{role:'user',content:'hi'}],'r1'),error=>error.message.includes('密钥')&&!error.message.includes('super-secret'));
  assert.equal(client.active.size,0);
});

test('geometry extraction follows two columns rather than interleaving lines',()=>{
  const items=[];const run=(text,x,y)=>({str:text,width:180,height:10,transform:[10,0,0,10,x,800-y]});
  for(let i=0;i<5;i++){items.push(run(`Left ${i}`,40,100+i*15));items.push(run(`Right ${i}`,320,100+i*15));}
  const blocks=extractPage(items,600,800,1);const text=blocks.map(b=>b.text).join('|');assert.ok(text.indexOf('Left 4')<text.indexOf('Right 0'));
  assert.ok(blocks.every(b=>b.page===1&&b.bbox.every(Number.isFinite)));
});

test('Responses adapter sends official request schema and uses task-specific models',async()=>{
  const config={...DEFAULT_SETTINGS,provider:'openai',baseUrl:OPENAI_BASE_URL,apiMode:'responses',model:'gpt-default',translationModel:'gpt-translate',qaModel:'gpt-question',allowRemote:true};
  const seen=[];
  const client=new ModelClient(()=>config,()=> 'test-only-key',async(url,options)=>{
    seen.push({url,options,body:JSON.parse(options.body)});
    return Response.json({status:'completed',output:[{type:'reasoning',summary:[]},{type:'message',content:[{type:'output_text',text:'有效回答'},{type:'output_text',text:'第二段'}]}]});
  });
  const text=await client.completion([{role:'system',content:'Translate precisely.'},{role:'user',content:'source text'}],'responses-translate','translation');
  assert.equal(text,'有效回答\n第二段');assert.equal(seen[0].url,'https://api.openai.com/v1/responses');
  assert.equal(seen[0].body.model,'gpt-translate');assert.equal(seen[0].body.instructions,'Translate precisely.');
  assert.deepEqual(seen[0].body.input,[{role:'user',content:'source text'}]);assert.equal(seen[0].body.store,false);
  assert.equal(seen[0].body.temperature,undefined);assert.equal(seen[0].options.headers.Authorization,'Bearer test-only-key');
  await client.completion([{role:'user',content:'question'}],'responses-qa');assert.equal(seen[1].body.model,'gpt-question');
});

test('OpenAI preset cannot forward keys to a custom host and missing keys make no network request',async()=>{
  const config={...DEFAULT_SETTINGS,provider:'openai',baseUrl:OPENAI_BASE_URL,apiMode:'responses',model:'gpt-default',allowRemote:true};let calls=0;
  assert.throws(()=>validateSettings({...config,baseUrl:'https://example.com/v1'}),/官方地址/);
  const client=new ModelClient(()=>config,()=>'',async()=>{calls++;return Response.json({});});
  await assert.rejects(client.models(),/尚未配置 OpenAI API 密钥/);assert.equal(calls,0);
});

test('DeepSeek preset uses the official Chat Completions endpoint and never forwards its key elsewhere',async()=>{
  const config={...DEFAULT_SETTINGS,provider:'deepseek',baseUrl:DEEPSEEK_BASE_URL,apiMode:'chat',model:'deepseek-chat',allowRemote:true};
  const seen=[];
  const client=new ModelClient(()=>config,()=>'sk-test-only',async(url,options)=>{seen.push({url,options,body:JSON.parse(options.body)});return Response.json({choices:[{message:{content:'译文'},finish_reason:'stop'}]});});
  const text=await client.completion([{role:'system',content:'学术翻译'},{role:'user',content:'source'}],'deepseek-translate','translation');
  assert.equal(text,'译文');assert.equal(seen[0].url,'https://api.deepseek.com/v1/chat/completions');
  assert.equal(seen[0].options.headers.Authorization,'Bearer sk-test-only');assert.equal(seen[0].body.model,'deepseek-chat');
  assert.equal(seen[0].body.temperature,0.2);assert.equal(seen[0].body.stream,false);
  assert.throws(()=>validateSettings({...config,baseUrl:'https://example.com/v1'}),/仅连接官方地址/);
  assert.throws(()=>validateSettings({...config,apiMode:'responses'}),/Chat Completions/);
  let calls=0;const anonymous=new ModelClient(()=>config,()=>'',async()=>{calls++;return Response.json({});});
  await assert.rejects(anonymous.models(),/尚未配置 DeepSeek API 密钥/);assert.equal(calls,0);
  const insufficient=new ModelClient(()=>config,()=>'sk-test-only',async()=>new Response('{}',{status:402}));
  await assert.rejects(insufficient.models(),/余额不足/);
  const rejected=new ModelClient(()=>config,()=>'sk-test-only',async()=>new Response('{}',{status:401}));
  await assert.rejects(rejected.models(),/DeepSeek 拒绝了 API 密钥/);
});

test('long paragraphs are translated in sentence groups, short ones stay whole',()=>{
  assert.deepEqual(splitForTranslation('  '),[]);
  const short='Reading a research paper is an active process.';
  assert.deepEqual(splitForTranslation(short),[short]);
  const sentence='A reader should locate the question, weigh the evidence and check the limits of the claim. ';
  const long=sentence.repeat(12).trim();
  const chunks=splitForTranslation(long,520);
  assert.ok(chunks.length>1,'a long paragraph is split');
  assert.ok(chunks.every(chunk=>chunk.length<=520));
  assert.equal(chunks.join(''),long,'splitting keeps every sentence and the separators');
  assert.ok(chunks[0].trimEnd().endsWith('.'),'chunks end on sentence boundaries');
  const unbroken='word '.repeat(240).trim();
  const hard=splitForTranslation(unbroken,300);
  assert.ok(hard.length>1&&hard.every(chunk=>chunk.length<=300),'a single oversized sentence is split safely');
});

test('legacy configuration keeps Chat Completions and cache changes when translation model/protocol changes',()=>{
  const legacy={baseUrl:'http://127.0.0.1:11434/v1',model:'existing',target:'简体中文',allowRemote:false};
  const config=validateSettings(legacy);assert.equal(config.apiMode,'chat');assert.equal(config.model,'existing');assert.equal(config.provider,'local');
  assert.equal(normalizeSettings({baseUrl:'https://example.com/v1'}).provider,'compatible');
  assert.notEqual(cacheKey(config,'paragraph'),cacheKey({...config,translationModel:'another'},'paragraph'));
  assert.notEqual(cacheKey(config,'paragraph'),cacheKey({...config,apiMode:'responses'},'paragraph'));
});

test('incomplete or refused Responses output is not accepted as a successful answer',()=>{
  assert.throws(()=>responseText({status:'incomplete',output:[{type:'message',content:[{type:'output_text',text:'partial'}]}]}),/未完成/);
  assert.throws(()=>responseText({status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:'no'}]}]}),/未能处理/);
});

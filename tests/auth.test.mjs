import {test} from 'node:test';
import assert from 'node:assert/strict';
import {ChatGPTAuth} from '../electron/chatgpt-auth.mjs';
import {ModelClient,DEFAULT_SETTINGS,consumeChatGPTStream,cacheKey} from '../electron/models.mjs';
import {authFixture} from './auth-fixture.mjs';

async function setup(open){
  const fixture=await authFixture();let store=null,host=null;const authorizations=[];
  const auth=new ChatGPTAuth({readStore:()=>structuredClone(store),writeStore:value=>{store=structuredClone(value);},readHost:()=>host,writeHost:value=>{host=value;},fetcher:fixture.fetcher,openBrowser:async url=>{authorizations.push(new URL(url));if(open)return open(url,fixture);const result=fixture.authorize(url);await fetch(result.callback);}});
  return {auth,fixture,authorizations,getStore:()=>store,getHost:()=>host};
}

test('OAuth validates PKCE and signed ID token, retains client mapping across logout',async()=>{
  const {auth,authorizations,getStore,getHost}=await setup();const status=await auth.login();
  assert.equal(status.connected,true);assert.equal(status.planEnabled,true);assert.equal(status.accounts.length,1);
  const url=authorizations[0];assert.equal(url.origin,'https://auth.openai.com');assert.equal(url.searchParams.get('client_id'),'dynamic_agent_client');assert.equal(url.searchParams.get('agent_name_hint'),'聪读');assert.equal(url.searchParams.get('code_challenge_method'),'S256');
  assert.equal(new URL(url.searchParams.get('redirect_uri')).hostname,'127.0.0.1');
  assert.ok(!JSON.stringify(status).includes('fixture-access'));assert.ok(!JSON.stringify(status).includes('fixture-refresh'));
  const savedId=getStore().active_id,host=getHost();assert.ok(await auth.accessToken());
  assert.equal(auth.status().needsWelcome,true);auth.acknowledgeWelcome();assert.equal(auth.status().needsWelcome,false);
  const loggedOut=await auth.logout();assert.equal(loggedOut.revoked,true);assert.equal(loggedOut.status.connected,false);assert.equal(loggedOut.status.accounts[0].clientId,savedId);assert.equal(getStore().registrations[0].refresh_token,undefined);
  await auth.login(savedId);assert.equal(auth.status().needsWelcome,false);assert.equal(getHost(),host);assert.equal(authorizations[1].searchParams.get('client_id'),savedId);assert.equal(authorizations[1].searchParams.has('agent_name_hint'),false);assert.equal(authorizations[1].searchParams.has('id_token_hint'),false);
});

test('wrong state is rejected without consuming a legitimate callback',async()=>{
  const responses=[];const {auth}=await setup(async(url,fixture)=>{const {callback}=fixture.authorize(url);const wrong=new URL(callback);wrong.searchParams.set('state','中'.repeat(43));responses.push((await fetch(wrong)).status);responses.push((await fetch(callback)).status);});
  await auth.login();assert.deepEqual(responses,[400,200]);assert.equal(auth.status().connected,true);
});

test('identity-only consent remains signed in but cannot perform plan inference',async()=>{
  const {auth,fixture}=await setup();fixture.options.scope='openid profile email';fixture.options.identityOnly=true;
  const result=await auth.login();assert.equal(result.connected,true);assert.equal(result.planEnabled,false);
  await assert.rejects(auth.accessToken(),/授权使用 ChatGPT 套餐|先使用 ChatGPT/);
});

test('bad nonce and changed returning identity never replace the active registration',async()=>{
  const {auth,fixture,getStore}=await setup();fixture.options.badNonce=true;await assert.rejects(auth.login(),/校验不匹配/);assert.equal(auth.status().accounts.length,0);
  fixture.options.badNonce=false;await auth.login();const previous=getStore().active_id;fixture.options.badSubject=true;
  await assert.rejects(auth.login(previous),/账户或授权校验不匹配/);assert.equal(getStore().active_id,previous);assert.equal(auth.status().accounts.length,1);
});

test('saved registrations stay distinct even with identical account emails',async()=>{
  const {auth}=await setup();await auth.login();const first=auth.status().activeId;await auth.login();
  assert.equal(auth.status().accounts.length,2);assert.notEqual(auth.status().accounts[0].label,auth.status().accounts[1].label);
  await auth.login(first);assert.equal(auth.status().activeId,first);
});

test('concurrent refresh uses one rotating token exchange and replaces the full credential set',async()=>{
  const {auth,fixture,getStore}=await setup();await auth.login();const old=getStore().registrations[0].refresh_token;getStore().registrations[0].expires_at=Date.now()-1000;
  const tokens=await Promise.all([auth.accessToken(),auth.accessToken(),auth.accessToken()]);assert.equal(new Set(tokens).size,1);
  assert.equal(fixture.calls.filter(c=>new URLSearchParams(c.body).get('grant_type')==='refresh_token').length,1);assert.notEqual(getStore().registrations[0].refresh_token,old);
});

test('logout waits for in-flight refresh and revokes the replacement token before clearing it',async()=>{
  const {auth,fixture,getStore}=await setup();await auth.login();const old=getStore().registrations[0].refresh_token;getStore().registrations[0].expires_at=Date.now()-1000;
  let release,started;const gate=new Promise(resolve=>{release=resolve;}),begin=new Promise(resolve=>{started=resolve;}),original=auth.fetcher;
  auth.fetcher=async(url,request)=>{if(new URLSearchParams(request?.body).get('grant_type')==='refresh_token'){started();await gate;}return original(url,request);};
  const refreshing=auth.accessToken();await begin;const logout=auth.logout();release();await refreshing;await logout;
  const revoke=fixture.calls.find(c=>c.url.endsWith('/oauth/revoke'));assert.ok(revoke);assert.notEqual(new URLSearchParams(revoke.body).get('token'),old);assert.equal(getStore().registrations[0].refresh_token,undefined);assert.equal(auth.status().connected,false);
});

test('cancelling OAuth closes the listener and leaves no active registration',async()=>{
  let opened;const {auth}=await setup(async url=>{opened=url;});const login=auth.login();
  while(!opened)await new Promise(resolve=>setTimeout(resolve,5));auth.cancel();await assert.rejects(login,/已取消/);assert.equal(auth.status().pending,false);assert.equal(auth.status().accounts.length,0);
});

function streamResponse(events,split=false){const text=events.map(e=>'data: '+JSON.stringify(e)+'\r\n\r\n').join('');const bytes=new TextEncoder().encode(text);const body=new ReadableStream({start(controller){if(split){for(let n=0;n<bytes.length;n+=7)controller.enqueue(bytes.slice(n,n+7));}else controller.enqueue(bytes);controller.close();}});return new Response(body,{headers:{'Content-Type':'text/event-stream'}});}

test('ChatGPT SSE consumes through completion across split UTF-8 frames',async()=>{
  const result=await consumeChatGPTStream(streamResponse([{type:'response.output_text.delta',delta:'你好'}, {type:'response.output_text.delta',delta:'，聪读'}, {type:'response.completed',response:{status:'completed',output:[]}}],true));assert.equal(result,'你好，聪读');
});

test('SSE remains valid when Content-Type is missing or rewritten by the network',async()=>{
  for(const mime of [null,'application/octet-stream','text/plain']){
    const response=streamResponse([{type:'response.output_text.delta',delta:'成功'}, {type:'response.completed',response:{status:'completed',output:[]}}],true);
    if(mime)response.headers.set('Content-Type',mime);else response.headers.delete('Content-Type');
    assert.equal(await consumeChatGPTStream(response),'成功');
  }
});

test('non-SSE successful responses and missing-header partial output are rejected',async()=>{
  for(const body of ['<html>proxy page</html>',JSON.stringify({status:'completed',output_text:'not SSE'})])await assert.rejects(consumeChatGPTStream(new Response(body)),/不是有效的事件流/);
  const response=streamResponse([{type:'response.output_text.delta',delta:'partial'}]);response.headers.delete('Content-Type');
  await assert.rejects(consumeChatGPTStream(response),/响应中断/);
});

test('SSE completion is terminal even if the server has not closed its connection',async()=>{
  let cancelled=false;const body=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify({type:'response.completed',response:{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'done'}]}]}})+'\n\n'));},cancel(){cancelled=true;}});
  assert.equal(await consumeChatGPTStream(new Response(body,{headers:{'Content-Type':'text/event-stream'}})),'done');assert.equal(cancelled,true);
});

test('partial SSE output is rejected on quota failure, incomplete response or missing completion',async()=>{
  for(const ending of [{type:'response.failed',response:{error:{code:'subscription_sharing_usage_limit_exceeded'}}},{type:'response.incomplete'},null]){
    const events=[{type:'response.output_text.delta',delta:'partial'}];if(ending)events.push(ending);
    await assert.rejects(consumeChatGPTStream(streamResponse(events)),/用量已达上限|未完成|响应中断/);
  }
});

test('plan transport uses account model slugs and omits unsupported API-key parameters',async()=>{
  const config={...DEFAULT_SETTINGS,provider:'chatgpt',apiMode:'responses',baseUrl:'https://api.openai.com/v1',model:'plan-model',allowRemote:true,accountId:'account-one'};const calls=[];
  const client=new ModelClient(()=>config,async()=> 'fixture-plan-token',async(url,options)=>{
    calls.push({url,options});if(url.endsWith('/models'))return Response.json({models:[{slug:'plan-model',display_name:'Plan model',visibility:'list'},{slug:'hidden',visibility:'hide'}]});
    return streamResponse([{type:'response.completed',response:{status:'completed',output:[{type:'message',content:[{type:'output_text',text:'complete'}]}]}}]);
  });
  assert.deepEqual(await client.models(),[{id:'plan-model',name:'Plan model'}]);assert.equal(await client.completion([{role:'system',content:'instructions'},{role:'user',content:'source'}],'plan-1'),'complete');
  const body=JSON.parse(calls[1].options.body);assert.equal(body.stream,true);assert.equal(body.store,false);assert.equal(body.max_output_tokens,undefined);assert.equal(body.temperature,undefined);assert.equal(body.instructions,'instructions');
  assert.notEqual(cacheKey(config,'source'),cacheKey({...config,accountId:'account-two'},'source'));
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {keyId,parseKeys,withKey,withoutKey,parseMemory,rememberProvider} from '../electron/model-keys.mjs';

test('key id is scoped to provider and endpoint',()=>{
  assert.equal(keyId({provider:'deepseek',baseUrl:'https://api.deepseek.com/v1/'}),'deepseek|https://api.deepseek.com/v1');
  assert.equal(keyId({provider:'OpenAI',baseUrl:'HTTPS://API.OPENAI.COM/v1'}),'openai|https://api.openai.com/v1');
  assert.notEqual(keyId({provider:'compatible',baseUrl:'http://a/v1'}),keyId({provider:'compatible',baseUrl:'http://b/v1'}));
});

test('keys survive switching services because each endpoint has its own slot',()=>{
  let map={};
  map=withKey(map,keyId({provider:'deepseek',baseUrl:'https://api.deepseek.com/v1'}),'enc-deepseek');
  map=withKey(map,keyId({provider:'openai',baseUrl:'https://api.openai.com/v1'}),'enc-openai');
  assert.equal(Object.keys(map).length,2);
  const deep=keyId({provider:'deepseek',baseUrl:'https://api.deepseek.com/v1'});
  const openai=keyId({provider:'openai',baseUrl:'https://api.openai.com/v1'});
  assert.equal(map[deep],'enc-deepseek');
  assert.equal(map[openai],'enc-openai');
  const afterDrop=withoutKey(map,deep);
  assert.equal(afterDrop[deep],undefined);
  assert.equal(afterDrop[openai],'enc-openai','清除一个服务的密钥不影响另一个');
});

test('key storage parsing tolerates junk and old data',()=>{
  assert.deepEqual(parseKeys(''),{});
  assert.deepEqual(parseKeys('not json'),{});
  assert.deepEqual(parseKeys('[]'),{});
  assert.deepEqual(parseKeys('{"a":"x","b":2,"c":""}'),{a:'x'});
  const polluted=parseKeys('{"__proto__":"x","constructor":"y","ok":"z"}');
  assert.deepEqual(Object.keys(polluted),['ok'],'原型链相关的键被丢弃');
});

test('provider memory keeps the last model and flags a saved key',()=>{
  let memory=rememberProvider({}, {provider:'deepseek',baseUrl:'https://api.deepseek.com/v1',model:'deepseek-flash',apiMode:'chat'}, true);
  memory=rememberProvider(memory, {provider:'openai',baseUrl:'https://api.openai.com/v1',model:'gpt-6.1-sol',apiMode:'responses'}, false);
  assert.equal(memory.deepseek.model,'deepseek-flash');
  assert.equal(memory.deepseek.hasKey,true);
  assert.equal(memory.openai.hasKey,false);
  const parsed=parseMemory(JSON.stringify(memory));
  assert.equal(parsed.deepseek.model,'deepseek-flash');
  assert.equal(parsed.deepseek.hasKey,true);
  assert.deepEqual(parseMemory('junk'),{});
});

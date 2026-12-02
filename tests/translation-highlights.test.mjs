import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TranslationHighlightService,parseAlignedHighlights} from '../electron/translation-highlights.mjs';
import {composeHighlightRanges} from '../src/highlight-ranges.mjs';
import {textFingerprint} from '../electron/highlight-anchors.mjs';

const source='We measured drug resistance. The assay detected a mutation. Treatment improved survival.';
const translation='我们测量了耐药性。检测方法发现了突变。治疗改善了生存率。';
const spans=[{type:'objective',quote:'measured drug resistance'},{type:'method',quote:'assay detected a mutation'},{type:'conclusion',quote:'Treatment improved survival'}];
function fixture(){
 const cache=new Map(),calls=[];
 const client={async completion(messages,id,purpose){calls.push({messages,id,purpose});return '[{"i":1,"q":"测量了耐药性"},{"i":2,"q":"检测方法发现了突变"},{"i":3,"q":"治疗改善了生存率"}]';},cancel(){}};
 const library={cacheGet:key=>cache.get(key),cacheSet:(key,docId,value)=>cache.set(key,value)};
 const service=new TranslationHighlightService({client,library});
 return {client,calls,cache,service,input:{docId:'d',blockId:'b',source,translation,spans,requestId:'r'}};
}

test('existing translations align each source colour to an exact translated quote and cache without changing text',async()=>{
 const f=fixture(),result=await f.service.align(f.input);
 assert.deepEqual(result.spans.map(s=>s.type),['objective','method','conclusion']);
 for(const span of result.spans){assert.equal(span.target,'translation');assert.equal(translation.slice(span.anchor.start,span.anchor.end),span.quote);assert.equal(span.anchor.textHash,textFingerprint(translation));}
 assert.equal((await f.service.align({...f.input,requestId:'again'})).cached,true);assert.equal(f.calls.length,1);
 assert.equal(f.calls[0].purpose,'qa');assert.equal(JSON.parse(f.calls[0].messages[1].content).translation,translation);
});

test('retranslation, recolouring, and removing source highlights never reuse stale alignment',async()=>{
 const f=fixture();await f.service.align(f.input);
 await f.service.align({...f.input,translation:translation+'这是新版译文。'});
 await f.service.align({...f.input,spans:[{type:'manual',quote:'measured drug resistance',color:'#aabbcc'}]});
 assert.equal(f.calls.length,3);
 const empty=await f.service.align({...f.input,spans:[]});assert.deepEqual(empty.spans,[]);assert.equal(f.calls.length,3);
});

test('manual source colours inherit while explicit translation marks win and automatic toggle remains independent',async()=>{
 const f=fixture(),result=await f.service.align({...f.input,spans:[{type:'manual',quote:'measured drug resistance',color:'#ffe58a'}]});
 assert.equal(result.spans[0].color,'#ffe58a');
 const explicit={type:'manual',target:'translation',quote:'耐药性',color:'#aabbcc',created:'2026-11-17'};
 const rendered=composeHighlightRanges(translation,[...result.spans,explicit],{renderId:'b',showAutomatic:false});
 assert.equal(rendered.at(-1).color,'#aabbcc');assert.equal(rendered[0].color,'#ffe58a');
 const automatic=await fixture().service.align(f.input);
 assert.deepEqual(composeHighlightRanges(translation,automatic.spans,{renderId:'b',showAutomatic:false}),[]);
});

test('unknown ids, fabricated translations and malformed JSON cannot paint or populate the cache',async()=>{
 const marks=[{type:'method'}];
 assert.throws(()=>parseAlignedHighlights('[{"i":1,"q":"不存在的句子"}]',translation,marks,'b'),/对应译句/);
 assert.throws(()=>parseAlignedHighlights('[{"i":42,"q":"耐药性"}]',translation,marks,'b'),/对应译句/);
 assert.throws(()=>parseAlignedHighlights('not json',translation,marks,'b'),/格式/);
 const f=fixture();f.client.completion=async()=>'{"q":"bad"}';
 await assert.rejects(f.service.align(f.input),/格式/);assert.equal(f.cache.size,0);
});

test('split paragraph anchors align only their selected segment and ignore unrelated translation marks',async()=>{
 const f=fixture();const manual={type:'manual',quote:'measured drug resistance',color:'#ffe58a',anchor:{renderId:'b~2',start:3,end:27,textHash:textFingerprint(source)}};
 await f.service.align({...f.input,blockId:'b~1',spans:[manual,{type:'manual',target:'translation',quote:'测量了耐药性'}]});assert.equal(f.calls.length,0);
 const result=await f.service.align({...f.input,blockId:'b~2',spans:[manual]});
 assert.equal(result.spans[0].anchor.renderId,'b~2');
});

test('cancelling alignment discards late provider responses and permits retry',async()=>{
 const f=fixture();let release,cancelled='';
 f.client.completion=()=>new Promise(resolve=>{release=resolve;});f.client.cancel=id=>{cancelled=id;};
 const pending=f.service.align(f.input);f.service.cancel('r');release('[{"i":1,"q":"测量了耐药性"}]');
 await assert.rejects(pending,/取消/);assert.equal(cancelled,'r');assert.equal(f.cache.size,0);assert.equal(f.service.active.size,0);
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readingPercent,normalizeAssistantTab,questionPresets,restoreReadingSearchChoice} from '../src/reading-assistant.mjs';

test('legacy translation and unknown session tabs open AI chat; notebook stays notebook',()=>{
 for(const value of ['translate','chat',undefined,null,'unknown'])assert.equal(normalizeAssistantTab(value),'chat');
 assert.equal(normalizeAssistantTab('notes'),'notes');
});
test('reading progress follows within-page location, not page index alone',()=>{
 assert.equal(readingPercent(2,8,.1),14);assert.equal(readingPercent(2,8,.8),23);
 assert.equal(readingPercent(3,8,0),25);
});
test('start and end use actual scroll extent, including a document that entirely fits',()=>{
 assert.equal(readingPercent(1,8,.03,{atStart:true}),0);
 assert.equal(readingPercent(8,8,.4,{atEnd:true}),100);
 assert.equal(readingPercent(1,1,0,{atStart:true,atEnd:true}),100);
 assert.equal(readingPercent(8,8,1),99);
 assert.equal(readingPercent(1,100,0),1);
});
test('progress clamps malformed ranges and does not invent a percent when geometry is missing',()=>{
 assert.equal(readingPercent(-3,8,-1),1);assert.equal(readingPercent(100,8,2),99);
 assert.equal(readingPercent(1,0,.5),null);assert.equal(readingPercent(2,8,NaN),null);
});
test('seven distinct presets remain editable prompts, with source scope and bounded claims',()=>{
 assert.equal(questionPresets.length,7);
 assert.equal(new Set(questionPresets.map(x=>x.id)).size,7);
 assert.ok(questionPresets.every(x=>x.prompt.includes('可核查来源编号')&&x.prompt.length<4000));
 const review=questionPresets.find(x=>x.id==='review');
 assert.match(review.prompt,/不声称已获得或阅读100篇/);assert.match(review.prompt,/不启动联网检索/);
 assert.match(questionPresets.find(x=>x.id==='timeline').prompt,/待检索/);
});

test('new and unset reading search preference defaults to allowing literature search',()=>{
 for(const draft of [null,undefined,{}, {online:true}, {online:false,question:'',noteText:'a note'}])assert.equal(restoreReadingSearchChoice(draft),'default');
});
test('explicitly disabled new drafts always remain disabled, even when they are empty or presets',()=>{
 for(const draft of [{onlineChoice:'disabled'},{onlineChoice:'disabled',question:questionPresets[0].prompt,online:true},{onlineChoice:'disabled',question:'自定义问题'}])assert.equal(restoreReadingSearchChoice(draft),'disabled');
 assert.equal(restoreReadingSearchChoice({onlineChoice:'default',online:false,question:'自定义问题'}),'default');
});
test('legacy auto-off preset drafts migrate to allowed; legacy manual/anchored offline drafts remain off',()=>{
 for(const p of questionPresets){
  assert.equal(restoreReadingSearchChoice({question:p.prompt,online:false}),'default');
  assert.equal(restoreReadingSearchChoice({question:p.prompt+' 补充条件',online:false}),'default');
 }
 const v160=questionPresets[0].prompt.replace('结论先行，仅在影响判断的地方注明待核对的证据，不补造数据。','未覆盖的部分标明待核对，不补造数据。');
 assert.equal(restoreReadingSearchChoice({question:v160,online:false}),'default');
 assert.equal(restoreReadingSearchChoice({question:'检索我所列的文献',online:false}),'disabled');
 assert.equal(restoreReadingSearchChoice({question:'',questionAnchor:{quote:'selected'},online:false}),'disabled');
});

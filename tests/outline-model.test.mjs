import {test} from 'node:test';import assert from 'node:assert/strict';
import {parsedOutline,activeOutline,nativeTarget} from '../src/outline-model.mjs';
const b=(id,text,kind='heading',page=2,bbox=[.08,.2,.38,.015])=>({id,text,kind,page,bbox});
test('numbered subheadings require a preceding parent; scientific numbered lines are not promoted',()=>{
 const list=[b('title','Article title','title'),b('m','2. Methods'),b('sub','2.1. Sample description','text'),b('other','7.5. Arbitrary text.','text'),b('sub2','2.2. Analysis','text')];
 const rows=parsedOutline(list);assert.deepEqual(rows.map(x=>[x.blockId,x.level]),[['title',0],['m',1],['sub',2],['sub2',2]]);
});
test('only closely adjacent aligned heading lines merge; major/subsection boundaries stay distinct',()=>{
 const list=[b('m','RESULTS'),b('a','Detection in',undefined,2,[.52,.3,.38,.015]),b('b','the samples',undefined,2,[.52,.317,.38,.015]),b('next','DISCUSSION',undefined,2,[.52,.36,.38,.015])];
 assert.deepEqual(parsedOutline(list).map(x=>[x.title,x.level]),[['RESULTS',1],['Detection in the samples',2],['DISCUSSION',1]]);
});
test('a known exact original id highlights the corresponding right-column section',()=>{
 const l=b('l','METHODS',undefined,2,[.08,.3,.38,.015]),r=b('r','RESULTS',undefined,2,[.52,.3,.38,.015]),para=b('p','Text','text',2,[.52,.35,.38,.12]);
 const rows=parsedOutline([l,r,para]);assert.equal(activeOutline(rows,{mode:'pdf',page:2,sourcePage:2,sourceId:'p',sourceOffset:1,x:.7,y:.36},[l,r,para],[l,r,para]),'heading:r');
 assert.equal(activeOutline(rows,{mode:'pdf',page:2,y:.31},[l,r,para],[l,r,para]),null);
});
test('native destination uses exact title/page match only, never an unrelated section',()=>{
 const rows=parsedOutline([b('x','RESULTS'),b('y','DISCUSSION',undefined,3)]);
 const native={id:'native:0',page:2,title:'Results',level:1};assert.equal(nativeTarget(native,rows).blockId,'x');
 assert.equal(nativeTarget({...native,page:3},rows).blockId,undefined);
});

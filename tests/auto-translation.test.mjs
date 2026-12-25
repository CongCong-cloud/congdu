import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizePrefetch,viewportTranslationQueue} from '../src/auto-translation.mjs';
import {visibleReadingElements} from '../src/publication-notes.mjs';
const ids=['a','b','c','d','e','f','g','h','i'],box={top:0,bottom:300};
function element(id,index,fold=null){return {dataset:{blockId:id},getBoundingClientRect:()=>({top:index*100,bottom:index*100+96}),closest:()=>fold}}
const rows=ids.map((id,i)=>({id,kind:i===5?'byline':'text',text:'Readable paragraph '+id})),byId=new Map(rows.map(b=>[b.id,b]));
test('prefetch defaults to four, preserves stored zero, and validates settings',()=>{
 assert.equal(normalizePrefetch(null),4);assert.equal(normalizePrefetch('0'),0);assert.equal(normalizePrefetch('2'),2);assert.equal(normalizePrefetch('4'),4);assert.equal(normalizePrefetch('12'),4);
});
test('queue bounds lookahead from the last visible block; skip cached, errors, bylines and collapsed notes',()=>{
 const closed={open:false},elements=ids.map((id,i)=>element(id,i,i===3?closed:null)),visible=visibleReadingElements(elements);
 const queue=n=>viewportTranslationQueue(visible,byId,{b:'cached'},{g:'failure'},box,n).map(b=>b.id);
 assert.deepEqual(queue(0),['a','c']);assert.deepEqual(queue(2),['a','c','e','h']);assert.deepEqual(queue(4),['a','c','e','h','i']);
});
test('all-visible cached or failed blocks trigger no speculative prefetch',()=>{
 const elements=ids.map(element);assert.deepEqual(viewportTranslationQueue(elements,byId,{a:'A',b:'B'},{c:'error'},box,4),[]);
});

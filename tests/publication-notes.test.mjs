import test from 'node:test';import assert from 'node:assert/strict';
import {foldedPublicationRegion,revealPublicationTarget,visibleReadingElements} from '../src/publication-notes.mjs';
const element=group=>({closest:(selector)=>selector==='details[data-publication-notes]'?group:null});
test('publication details reveal only the explicitly chosen group and a manual re-close is respected',()=>{
 const one={open:false},other={open:false},a=element(one),b=element(other),body=element(null);
 assert.equal(foldedPublicationRegion(a),one);assert.equal(revealPublicationTarget(body),false);
 assert.ok(revealPublicationTarget(a));assert.equal(one.open,true);assert.equal(other.open,false);
 assert.equal(revealPublicationTarget(a),false);one.open=false;assert.equal(foldedPublicationRegion(a),one);
 assert.equal(revealPublicationTarget(b),true);assert.equal(one.open,false);
});
test('visible reading/prefetch sequence never includes collapsed publication blocks',()=>{
 const closed={open:false},opened={open:true},body=element(null),n1=element(closed),n2=element(closed),n3=element(opened),next=element(null);
 assert.deepEqual(visibleReadingElements([body,n1,n2,n3,next]),[body,n3,next]);
 revealPublicationTarget(n1);assert.deepEqual(visibleReadingElements([body,n1,n2,n3,next]),[body,n1,n2,n3,next]);
 closed.open=false;assert.deepEqual(visibleReadingElements([n1,next]),[next]);
});

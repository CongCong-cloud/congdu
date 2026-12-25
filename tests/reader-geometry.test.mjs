import {test} from 'node:test';import assert from 'node:assert/strict';
import {pdfPoint,sourcePoint,resolveReadingPoint} from '../src/reader-geometry.mjs';
const left={id:'L',page:2,kind:'text',text:'L'.repeat(200),bbox:[.08,.28,.39,.12]};
const right={id:'R',page:2,kind:'text',text:'R'.repeat(240),bbox:[.52,.28,.39,.12]};
const raw=[left,right];
test('explicit original coordinates choose the right column, even at the same y',()=>{
 const point=pdfPoint(raw,2,.70,.31);
 assert.equal(point.sourceId,'R');
 assert.equal(resolveReadingPoint({mode:'pdf',page:2,...point},raw,raw).block.id,'R');
});
test('vertical-only ambiguity does not silently choose the left column',()=>{
 assert.equal(resolveReadingPoint({mode:'pdf',page:2,y:.31,ratio:.31},raw,raw),null);
});
test('a unique column at the requested height remains usable with a legacy position',()=>{
 assert.equal(resolveReadingPoint({mode:'pdf',page:2,y:.31},[right],[right]).block.id,'R');
});
test('overlapping painted/text blocks have no guessed raw ID without explicit region hint',()=>{
 const layer={...right,id:'image',kind:'figure'};
 assert.equal(pdfPoint([...raw,layer],2,.7,.31).sourceId,undefined);
 assert.equal(pdfPoint([...raw,layer],2,.7,.31,'R').sourceId,'R');
});
test('split paragraph original offset selects the correct latter display slice',()=>{
 const a={...right,text:'R'.repeat(100),sourceRanges:[{blockId:'R',page:2,start:0,end:100,offset:0}]};
 const b={...right,id:'R~2',text:'R'.repeat(140),sourceRanges:[{blockId:'R',page:2,start:0,end:140,offset:100}]};
 assert.equal(resolveReadingPoint({mode:'pdf',page:2,sourcePage:2,sourceId:'R',sourceOffset:160,y:.36,x:.7},[a,b],raw).block.id,'R~2');
 const bridge=sourcePoint(b,.5,raw);assert.equal(bridge.sourceOffset,170);
 assert.equal(resolveReadingPoint({mode:'pdf',page:2,...bridge},[a,b],raw).block.id,'R~2');
});
test('a joined passage can map to its continuation on the next original page',()=>{
 const next={id:'N',kind:'text',page:3,text:'N'.repeat(100),bbox:[.52,.1,.38,.1]};
 const b={...left,text:'L'.repeat(80)+'N'.repeat(100),sourceRanges:[{blockId:'L',page:2,start:0,end:80,offset:120},{blockId:'N',page:3,start:80,end:180,offset:0}]};
 const point=sourcePoint(b,.85,[left,next]);assert.equal(point.sourcePage,3);assert.equal(point.sourceId,'N');assert.ok(point.x>.5);
 assert.equal(resolveReadingPoint({mode:'pdf',page:3,...point},[b],[left,next]).block.id,'L');
});
test('stale display anchor is not reused when its original no longer matches',()=>{
 const changed={...left,id:'R',sourceRanges:[{blockId:'L',page:2,start:0,end:200,offset:0}]};
 assert.notEqual(resolveReadingPoint({mode:'pdf',page:2,sourcePage:2,sourceId:'R',blockId:'R',renderPage:2,sourceOffset:70,x:.7,y:.31},[changed],raw)?.block.id,'R');
});

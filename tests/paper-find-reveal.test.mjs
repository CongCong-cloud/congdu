import test from 'node:test';
import assert from 'node:assert/strict';
import {markSearchTarget} from '../src/paper-find.mjs';

const matchAttribute='data-paper-find-match';
const selector='.inline-translation,.figure-caption-text,.reflow-block>p';
function element(){
 const attributes=new Map(),changes=[];
 return {attributes,changes,
   setAttribute(name,value){attributes.set(name,value);changes.push(['set',name]);},
   removeAttribute(name){attributes.delete(name);changes.push(['remove',name]);}};
}
const selected=target=>({closest(value){assert.equal(value,selector);return target;}});
test('search reveal owns the current language container, not its article or siblings',()=>{
 const source=element(),translation=element(),otherTranslation=element();
 let marked=markSearchTarget(null,selected(translation));
 assert.equal(marked,translation);assert.ok(translation.attributes.has(matchAttribute));
 assert.equal(source.attributes.size,0);assert.equal(otherTranslation.attributes.size,0);
 marked=markSearchTarget(marked,selected(source));
 assert.equal(marked,source);assert.equal(translation.attributes.size,0);
 assert.ok(source.attributes.has(matchAttribute));assert.equal(otherTranslation.attributes.size,0);
});
test('repainting the same match does not rewrite the marker; closing or clearing removes it',()=>{
 const layer=element();
 let marked=markSearchTarget(null,selected(layer));
 marked=markSearchTarget(marked,selected(layer));assert.equal(marked,layer);
 assert.deepEqual(layer.changes,[['set',matchAttribute]]);
 assert.equal(markSearchTarget(marked,null),null);assert.deepEqual(layer.changes,[['set',matchAttribute],['remove',matchAttribute]]);
});
test('moving to a caption then to PDF or a removed result never leaves a stale reveal',()=>{
 const paragraph=element(),caption=element();
 let marked=markSearchTarget(null,selected(paragraph));
 marked=markSearchTarget(marked,selected(caption));assert.equal(marked,caption);
 assert.equal(paragraph.attributes.size,0);assert.ok(caption.attributes.has(matchAttribute));
 marked=markSearchTarget(marked,selected(null));assert.equal(marked,null);
 assert.equal(caption.attributes.size,0);assert.equal(markSearchTarget(null,null),null);
});

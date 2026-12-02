import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {textFingerprint} from '../electron/highlight-anchors.mjs';

async function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-hl-'));
  const lib=await Library.open(path.join(root,'data'));
  const doc=lib.importFile(fileURLToPath(new URL('../assets/reading-guide.pdf',import.meta.url)));
  lib.saveBlocks(doc.id,[{page:1,text:'Bacteria sense virus-induced genome degradation.',kind:'text',bbox:[.1,.2,.6,.1]}],3);
  return {root,lib,doc,block:lib.blocks(doc.id)[0]};
}

test('a cross-paragraph add is atomic and separate split-fragment anchors do not overwrite each other',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    assert.throws(()=>lib.addHighlights(doc.id,{segments:[{block_id:block.id,quote:'Bacteria sense',page:1},{block_id:'missing',quote:'other',page:1}],color:'#ffe58a'}),/段落已变化/);
    assert.equal(lib.highlights(doc.id).length,0);
    const fragment='这是需要高亮的同一句译文。';
    const result=lib.addHighlights(doc.id,{segments:[1,2].map(n=>({block_id:block.id+'~'+n,page:1,quote:'同一句译文',target:'translation',anchor:{renderId:block.id+'~'+n,start:8,end:13,textHash:textFingerprint(fragment)}})),color:'#b7eccb'});
    assert.equal(result.spans.length,2);assert.notEqual(result.spans[0].anchor.renderId,result.spans[1].anchor.renderId);
  }finally{lib.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('re-parsing unchanged source preserves translation marks and updates their fragment anchors',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    await lib.addHighlight(doc.id,{block_id:block.id+'~2',page:1,quote:'译文标记',target:'translation',anchor:{renderId:block.id+'~2',start:0,end:4,textHash:textFingerprint('译文标记')}});
    lib.saveBlocks(doc.id,[{page:1,text:'New section heading',kind:'heading',bbox:[.1,.02,.7,.04]},{page:1,text:block.text,kind:'text',bbox:block.bbox}],3);
    const updated=lib.blocks(doc.id).find(b=>b.text===block.text),mark=lib.highlights(doc.id)[0];assert.notEqual(updated.id,block.id);assert.equal(mark.blockId,updated.id);assert.equal(mark.anchor.renderId,updated.id+'~2');assert.equal(mark.quote,'译文标记');
  }finally{lib.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('manual highlights are stored with their colour and page',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    const result=await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'Bacteria sense virus-induced genome degradation.',color:'#b7eccb'});
    const span=result.spans.find(s=>s.type==='manual');
    assert.ok(span,'手动高亮写入 documents.highlights');
    assert.equal(span.color,'#b7eccb');
    assert.equal(span.page,1);
    assert.equal(span.blockId,block.id);
  }finally{try{fs.rmSync(root,{recursive:true,force:true});}catch{}}
});

test('adding the same highlight twice keeps a single record and updates the colour',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'Bacteria sense',color:'#b7eccb'});
    const second=await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'Bacteria sense',color:'#ffc9dd'});
    const manual=second.spans.filter(s=>s.type==='manual');
    assert.equal(manual.length,1);
    assert.equal(manual[0].color,'#ffc9dd');
  }finally{try{fs.rmSync(root,{recursive:true,force:true});}catch{}}
});

test('invalid colours fall back to the default and empty quotes are rejected',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    const result=await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'Genome degradation',color:'red'});
    assert.equal(result.spans.find(s=>s.type==='manual').color,'#ffe58a');
    await assert.rejects(()=>lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'   '}),/请先选中/);
    await assert.rejects(()=>lib.addHighlight(doc.id,{block_id:block.id,page:99,quote:'x'}),/页码/);
    await assert.rejects(()=>lib.addHighlight(doc.id,{block_id:'missing-block',page:1,quote:'x'}),/段落已变化/);
  }finally{try{fs.rmSync(root,{recursive:true,force:true});}catch{}}
});

test('removing a highlight keeps the rest, and split-segment ids resolve',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    await lib.addHighlight(doc.id,{block_id:`${block.id}~2`,page:1,quote:'Bacteria sense',color:'#b9dcff'});
    await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'Genome degradation',color:'#ffe58a'});
    const stored=lib.highlights(doc.id).filter(s=>s.type==='manual');
    assert.equal(stored.length,2);
    assert.equal(stored.find(s=>s.quote==='Bacteria sense').blockId,block.id,'派生 id 存成原块 id');
    const left=lib.removeHighlight(doc.id,{block_id:block.id,quote:'Bacteria sense'});
    assert.equal(left.filter(s=>s.type==='manual').length,1);
  }finally{try{fs.rmSync(root,{recursive:true,force:true});}catch{}}
});

test('automatic analysis does not wipe manual highlights',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'Bacteria sense',color:'#b7eccb'});
    const auto={blockId:block.id,type:'objective',quote:'Genome degradation'};
    const manual=lib.highlights(doc.id).filter(s=>s && s.type==='manual');
    lib.setHighlights(doc.id,[auto,...manual]);
    const spans=lib.highlights(doc.id);
    assert.equal(spans.filter(s=>s.type==='manual').length,1);
    assert.equal(spans.filter(s=>s.type==='objective').length,1);
  }finally{try{fs.rmSync(root,{recursive:true,force:true});}catch{}}
});

test('原文与译文高亮互相独立',async()=>{
  const {root,lib,doc,block}=await fixture();
  try{
    await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'Bacteria sense',color:'#ffe58a'});
    const translated=await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'细菌感知',color:'#b7eccb',target:'translation'});
    const manual=translated.spans.filter(s=>s.type==='manual');
    assert.equal(manual.length,2,'同一段的原文高亮与译文高亮各存一条');
    assert.equal(manual.find(s=>s.quote==='Bacteria sense').target,'source');
    assert.equal(manual.find(s=>s.quote==='细菌感知').target,'translation');
    const same=await lib.addHighlight(doc.id,{block_id:block.id,page:1,quote:'细菌感知',color:'#b9dcff',target:'translation'});
    assert.equal(same.spans.filter(s=>s.type==='manual').length,2,'同一条译文高亮不重复写入');
    assert.equal(same.spans.filter(s=>s.type==='manual').find(s=>s.quote==='细菌感知').color,'#b9dcff');
  }finally{try{fs.rmSync(root,{recursive:true,force:true});}catch{}}
});

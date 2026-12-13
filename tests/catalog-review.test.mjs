import test from 'node:test';
import assert from 'node:assert/strict';
import {suggest,previewMerge} from '../src/catalog-review.mjs';
import {filterRows,annotationsMarkdown} from '../electron/annotation-export.mjs';
const docs=[
  {id:'a',title:'Machine translation quality',tags:'阅读,测试',collection_ids:['c'],pages:5,note_count:1,metadata:'{"DOI":"10.1234/a"}'},
  {id:'b',title:'Machine translation benchmark',tags:'阅读',pages:8,note_count:3,metadata:'{"DOI":"10.1234/b"}'},
  {id:'c',title:'图表识别与定位',pages:5}
];
test('suggestions use existing members, skip them and allow local Chinese keywords',()=>{
  const folder={id:'c',name:'语言'};
  assert.deepEqual(suggest(docs,folder).map(row=>row.p.id),['b']);
  assert.ok(suggest(docs,folder,'图表').some(r=>r.p.id==='c'));
});
test('merge preview shows conflicts and keeps source untouched',()=>{
  const original=JSON.stringify(docs),plan=previewMerge(docs,'b');
  assert.equal(plan.main.id,'b');assert.equal(plan.notes,4);
  assert.deepEqual(plan.conflicts,['DOI','页数']);
  assert.deepEqual(plan.tags,['阅读','测试']);assert.deepEqual(plan.folders,['c']);
  assert.equal(JSON.stringify(docs),original);
});
test('annotation export filters by text and paper, includes only safe page links',()=>{
  const input=[{title:'A',doc_id:'a',text:'Check <one>',quote:'[line](test)',kind:'笔记',page:4},{title:'B',doc_id:'b',text:'check two'}];
  const result=annotationsMarkdown(filterRows(input,'a','CHECK'));
  assert.match(result,/congdu:\/\/open\?doc=a&page=4/);
  assert.ok(result.includes('&lt;one&gt;')&&!result.includes('two')&&!result.includes('[line](test)'));
});

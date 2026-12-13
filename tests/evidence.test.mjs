import assert from 'node:assert/strict';
import test from 'node:test';
import {batches,extractRows,comparisons,mergePlan,portable,fromWire,questions} from '../electron/evidence-core.mjs';
test('reject invented excerpts and invalid document references',()=>{
  const [items]=batches([{id:'unit',page:7,text:'Only this exact quote exists.'}]);
  const {cells,rejected}=extractRows(JSON.stringify([{q:0,p:0,answer:'A',quote:'exact quote'},{q:1,p:0,answer:'B',quote:'invention'},{q:2,p:2,answer:'C',quote:'exists.'}]),items,questions);
  assert.equal(rejected,2);assert.equal(cells.size,1);assert.equal(cells.get('q0').source.page,7);assert.equal(cells.get('q0').state,'待核对');
  assert.equal(comparisons('[{"kind":"差异","summary":"no","refs":[1,3]}]',2).length,0);
  assert.throws(()=>extractRows('not JSON',items,questions));
});
test('disjoint evidence merges by question name and conflicting edits require a choice',()=>{
  const a={stage:'精读中',cells:{q0:{state:'未报告',answer:'',source:null}}};
  const b={stage:'已整理',cells:{q1:{state:'待核对',answer:'example',source:null}}};
  const plan=mergePlan(portable(a,questions),portable(b,questions));
  assert.throws(()=>plan.result());plan.diff[0].choice='left';
  const next=fromWire(b,questions,plan.result());
  assert.equal(next.row.stage,'精读中');assert.deepEqual(Object.keys(next.row.cells).sort(),['q0','q1']);
  assert.equal(mergePlan(plan.result(),portable(next.row,next.cols)).diff.length,0);
});
test('merge terms ignores capitalization and does not propagate deletions',()=>{
  const plan=mergePlan({threshold:3,terms:[['Term','术语']]},{threshold:3,terms:[['term','名词'],['word','词']]},true);
  assert.equal(plan.diff.length,1);plan.diff[0].choice='right';
  assert.deepEqual(plan.result().terms,[['Term','名词'],['word','词']]);
});

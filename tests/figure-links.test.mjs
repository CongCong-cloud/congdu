import {test} from 'node:test';
import assert from 'node:assert/strict';
import {figureLinks} from '../src/desk-index.mjs';
test('cross-language figure links follow caption numbers and suppress duplicates',()=>{
 const links=figureLinks([{kind:'table',caption:'Table 1. Columns'},{kind:'figure',caption:'图 1 结果'},{kind:'figure',caption:'Fig. S2 Appendix'}]);
 assert.equal(links('Fig. 1A')[0].label,'Fig. 1A');
 assert.deepEqual(links('Fig. 1a, 图1，见表 1 和 Figure S2').map(x=>x.index),[1,0,2]);
 assert.deepEqual(links('Table 12, stringFig 1 and Fig. 7'),[]);
});
test('ambiguous and unmatched figure captions do not create links',()=>{
 const links=figureLinks([{kind:'figure',caption:'Figure 3'},{kind:'figure',caption:'图 3'},{kind:'figure',caption:'Table 5'},{kind:'table',caption:'See Table 4'}]);
 assert.deepEqual(links('Figure 3 and Table 5, Table 4'),[]);
});

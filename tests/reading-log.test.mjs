import test from 'node:test';
import assert from 'node:assert/strict';
import {Library} from '../electron/library.mjs';
import {initLog,recordPage,logRows} from '../electron/reading-log.mjs';
import {compact,indexes} from '../src/paper-find.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

test('failed post-commit writes preserve the original storage error',()=>{
  const calls=[];
  const fake={db:{run:q=>calls.push(q)},flush(){throw Error('write failed');}};
  assert.throws(()=>Library.prototype.transaction.call(fake,()=>true),/write failed/);
  assert.deepEqual(calls,['BEGIN','COMMIT']);
});
test('search folds spaces and ligatures and keeps correct text offsets',()=>{
  const map=[];
  assert.equal(compact('Of ﬁ ce',map),'office');
  assert.deepEqual(map,[0,1,3,3,5,6]);
  assert.deepEqual(indexes(compact('A B\nab'),'ab'),[0,2]);
  assert.deepEqual(indexes('xx',''),[]);
});
test('visits count unique pages and remain after removing bookmarks, trash hides records',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-log-'));
  const db=await Library.open(folder);initLog(db);
  t.after(()=>{db.close();fs.rmSync(folder,{recursive:true,force:true});});
  const {id:docId}=db.importFile('assets/reading-guide.pdf');
  db.db.run('UPDATE documents SET pages=3');
  const entry={docId,page:3};
  recordPage(db,entry);recordPage(db,entry);
  assert.equal(logRows(db,'进度')[0].seen,1);
  assert.equal(logRows(db,'历史').length,1);
  recordPage(db,{...entry,label:'检查数据'});
  recordPage(db,{...entry,label:'图表'});
  assert.deepEqual(logRows(db,'书签',docId),[{page:3,text:'图表'}]);
  assert.deepEqual(logRows(db,'书签','other'),[]);
  assert.deepEqual(logRows(db,'书签').map(r=>r.text),['图表']);
  recordPage(db,{...entry,label:null});
  assert.equal(logRows(db,'书签').length,0);
  assert.equal(logRows(db,'历史').length,1);
  assert.throws(()=>recordPage(db,{docId,page:4}));
  db.db.run('UPDATE documents SET highlights=?',[JSON.stringify([{type:'manual',page:2,quote:'Sample'}, {type:'method',quote:'Ignore'}])]);
  assert.deepEqual(logRows(db,'批注').map(r=>r.text),['Sample']);
  db.db.run('INSERT INTO recycle_bin VALUES(?,?)',[docId,new Date().toISOString()]);
  for(const tab of ['进度','历史','批注'])assert.equal(logRows(db,tab).length,0);
});

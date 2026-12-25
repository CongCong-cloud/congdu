import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {Library} from '../electron/library.mjs';
import {backupLibrary} from '../electron/library-backup.mjs';
import {deskIndex} from '../src/desk-index.mjs';

test('index captions and numbered references with wrapped lines and stop at appendix',()=>{
  const rows=['1. A section','Fig. 1. Test','参考文献','[1] First','continued','2. Next\n3) Last','附录','4. Ignore'];
  const {references,figures}=deskIndex(rows.map(text=>({text,page:1})));
  assert.equal(figures.length,1);
  assert.deepEqual(references.map(i=>i.text),['First continued','Next','Last']);
});
test('backup reopens separately, omits settings, preserves source and refuses damaged PDFs',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'desk-backup-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const lib=await Library.open(path.join(dir,'db'));
  const paper=lib.importFile('assets/reading-guide.pdf');
  lib.setSetting('deviceSyncKey','DO_NOT_EXPORT_THIS_VALUE');
  await assert.rejects(backupLibrary(lib,lib.root),/之外/);
  const {target}=await backupLibrary(lib,dir);
  assert.ok(!fs.readFileSync(path.join(target,'library.sqlite')).includes(Buffer.from('DO_NOT_EXPORT_THIS_VALUE')));
  const other=await Library.open(target);
  assert.equal(other.get(paper.id).hash,paper.hash);
  assert.deepEqual(fs.readFileSync(other.file(paper.id)),fs.readFileSync(lib.file(paper.id)));
  assert.equal(lib.setting('deviceSyncKey'),'DO_NOT_EXPORT_THIS_VALUE');
  assert.equal(other.setting('deviceSyncKey'),null);
  fs.appendFileSync(lib.file(paper.id),'damage');
  await assert.rejects(backupLibrary(lib,dir),/校验失败/);
  assert.equal(fs.readdirSync(dir).length,2);
  other.db.close();lib.db.close();
});

test('bare sequential bibliography numbers split joined entries, while volumes and article IDs stay intact',()=>{
 const rows=['References 1 A. Example and','B. Sample, Journal, 2021, 270, 129481. 2 C. Author, Journal, 2022, 11, 5. 3 D. Reader, Journal.','4 E. Test, Journal, 2023.','A continuation 200 F. Not a reference.'];
 const {references,bibliographyIds}=deskIndex(rows.map((text,i)=>({text,id:'b'+i,page:8})));
 assert.deepEqual(references.map(r=>r.number),[1,2,3,4]);
 assert.equal(references[0].text.trim(),'A. Example and B. Sample, Journal, 2021, 270, 129481.');
 assert.equal(references[1].text.trim(),'C. Author, Journal, 2022, 11, 5.');
 assert.ok(references[3].text.includes('200 F. Not a reference.'));
 assert.deepEqual([...bibliographyIds],['b0','b1','b2','b3']);
});

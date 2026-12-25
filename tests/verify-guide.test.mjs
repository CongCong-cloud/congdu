import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {test} from 'node:test';
import {verifyGuide} from '../scripts/verify-guide.mjs';

const names=['quickstart','installation','models','library','reader','translation','assistant','annotation','research','comfort','maintenance','changes'];
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'congdu-guide-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.mkdirSync(path.join(root,'docs'));
  const put=(name,text)=>fs.writeFileSync(path.join(root,name),text,'utf8');
  const guide='# 教程\n当前版本：1.6.2\n'+names.map(n=>`<a name="${n}"></a>\n`).join('')+'### 1.6.2\n- [问答操作章节](#assistant)：默认允许联网，编辑并发送后按需检索文献。\n';
  put('package.json',JSON.stringify({version:'1.6.2'}));
  put('README.md','# 聪读\n[完整使用教程](docs/USER_GUIDE.md)\n');
  put('CHANGELOG.md','# 变更记录\n## 1.6.2（2026-12-25）\n- 更新阅读助手联网默认设置。\n');
  put('docs/RELEASE_CHECKLIST.md','# 发布规则\n');
  put('docs/USER_GUIDE.md',guide);
  return {root,put,guide};
}

test('guide release preflight accepts matched current version',t=>{
 const {root}=fixture(t);assert.equal(verifyGuide(root).version,'1.6.2');
});
test('version bump requires updating guide content, not merely package.json',t=>{
 const {root,put}=fixture(t);put('package.json','{"version":"1.6.3"}');assert.throws(()=>verifyGuide(root),/教程当前版本/);
});
test('a stamped guide still needs actual current version changelog and tutorial entry',t=>{
 const {root,put,guide}=fixture(t);
 put('package.json','{"version":"1.6.3"}');put('docs/USER_GUIDE.md',guide.replace('当前版本：1.6.2','当前版本：1.6.3'));
 assert.throws(()=>verifyGuide(root),/CHANGELOG/);
 put('CHANGELOG.md','# 变更记录\n## 1.6.3\n- 修改一个真实操作入口。\n');assert.throws(()=>verifyGuide(root),/最新使用变化/);
 put('docs/USER_GUIDE.md',guide.replace('当前版本：1.6.2','当前版本：1.6.3').replace(/### 1\.6\.2[\s\S]*$/,'### 1.6.3\n- \n'));
 assert.throws(()=>verifyGuide(root),/具体使用说明/);
});
test('missing README link, broken anchors and empty changelog stop packaging',t=>{
 const {root,put,guide}=fixture(t);
 put('README.md','# 无教程入口');assert.throws(()=>verifyGuide(root),/README/);
 put('README.md','[完整使用教程](docs/USER_GUIDE.md)\n');
 put('docs/USER_GUIDE.md',guide.replace('#assistant','#wrong'));assert.throws(()=>verifyGuide(root),/内链不存在/);
 put('docs/USER_GUIDE.md',guide);put('CHANGELOG.md','# 变更记录\n## 1.6.2\n- \n');assert.throws(()=>verifyGuide(root),/实际变更内容/);
});
test('portable guide packaging verifies version and exact documentation content',t=>{
 const {root}=fixture(t);
 const portable=path.join(root,'portable');
 fs.mkdirSync(path.join(portable,'resources/app'),{recursive:true});fs.mkdirSync(path.join(portable,'docs'),{recursive:true});
 fs.writeFileSync(path.join(portable,'resources/app/package.json'),'{"version":"1.6.1"}');
 assert.throws(()=>verifyGuide(root,{portableDir:portable}),/便携包版本/);
 fs.writeFileSync(path.join(portable,'resources/app/package.json'),'{"version":"1.6.2"}');
 assert.throws(()=>verifyGuide(root,{portableDir:portable}),/便携包缺少/);
 for(const file of ['docs/USER_GUIDE.md','docs/RELEASE_CHECKLIST.md','CHANGELOG.md'])fs.copyFileSync(path.join(root,file),path.join(portable,file));
 assert.equal(verifyGuide(root,{portableDir:portable}).portable,true);
 fs.appendFileSync(path.join(portable,'docs/USER_GUIDE.md'),'old');
 assert.throws(()=>verifyGuide(root,{portableDir:portable}),/与当前源码不一致/);
});

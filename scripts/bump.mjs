// 版本号递增：package.json 是唯一真相源，界面与 Connector 都读 app.getVersion()。
// 用法：node scripts/bump.mjs          默认末位 +1，满十进位（1.0.9 → 1.1.0）
//       node scripts/bump.mjs minor    第二位 +1，满十进位（1.9.4 → 2.0.0）
//       node scripts/bump.mjs 0.9.2    （直接指定）
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const file=path.join(root,'package.json');
const pkg=JSON.parse(fs.readFileSync(file,'utf8'));
const argument=(process.argv[2]??'patch').trim();
let next=argument;
if(argument==='patch'||argument==='minor'||argument==='major'){
  const [major,minor,patch]=String(pkg.version).split('.').map(Number);
  if(argument==='major'){
    next=`${major+1}.0.0`;
  }else{
    const carry=argument==='minor'||patch>=9;
    const nextMinor=minor+Number(carry);
    next=`${major+Math.floor(nextMinor/10)}.${nextMinor%10}.${carry?0:patch+1}`;
  }
}
if(!/^\d+\.\d+\.\d+$/.test(next))throw new Error(`版本号格式不对：${next}（要写成 x.y.z）`);
const before=pkg.version;
pkg.version=next;
fs.writeFileSync(file,`${JSON.stringify(pkg,null,2)}\n`,'utf8');
const notes=path.join(root,'CHANGELOG.md');
const line=`## ${next}（${new Date().toISOString().slice(0,10)}）\n\n- \n`;
const head='# 变更记录\n\n';
if(fs.existsSync(notes)){
  const text=fs.readFileSync(notes,'utf8');
  const marker=/^# .*\n+/.exec(text);
  if(marker){
    const cut=marker.index+marker[0].length;
    fs.writeFileSync(notes,`${text.slice(0,cut)}${line}\n${text.slice(cut)}`,'utf8');
  }else{
    fs.writeFileSync(notes,`${head}${line}\n${text}`,'utf8');
  }
}else fs.writeFileSync(notes,`${head}${line}`,'utf8');
console.log(`${before} → ${next}`);
console.log('新版本须更新 docs/USER_GUIDE.md 当前版本、实际操作章节及本版使用变化；运行 node scripts/verify-guide.mjs。');
console.log('记得：node scripts/demo.mjs && tsc --noEmit && vite build，再 CONGDU_OUTPUT_DIR=... node scripts/package.mjs');

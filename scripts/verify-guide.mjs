import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const guidePath='docs/USER_GUIDE.md';
const checklistPath='docs/RELEASE_CHECKLIST.md';
const requiredSections=['quickstart','installation','models','library','reader','translation','assistant','annotation','research','comfort','maintenance','changes'];
const read=(root,filename)=>fs.readFileSync(path.join(root,filename),'utf8').replace(/\r\n/g,'\n');
function requireThat(ok,message){if(!ok)throw new Error(message);}

/** Structural preflight, not a substitute for checking actual UI/semantics. */
export function verifyGuide(root,{portableDir}={}){
  const version=JSON.parse(read(root,'package.json')).version;
  requireThat(/^\d+\.\d+\.\d+$/.test(version),'package.json 版本号无效。');
  const guide=read(root,guidePath),readme=read(root,'README.md'),log=read(root,'CHANGELOG.md');
  read(root,checklistPath);
  const labels=[...guide.matchAll(/^当前版本：(\d+\.\d+\.\d+)\s*$/gm)].map(m=>m[1]);
  requireThat(labels.length===1&&labels[0]===version,`教程当前版本必须为 ${version}；同时更新实际操作章节。`);
  requireThat(/\[[^\]\n]+\]\(docs\/USER_GUIDE\.md\)/.test(readme.split('\n').slice(0,20).join('\n')),'README 前 20 行必须链接到 docs/USER_GUIDE.md。');

  const logHead=/^##\s+(\d+\.\d+\.\d+)\b[^\n]*\n/m.exec(log);
  requireThat(logHead?.[1]===version,`CHANGELOG.md 首个版本应为 ${version}。`);
  const logBody=log.slice(logHead.index+logHead[0].length).split(/^#{1,2}\s/m,1)[0];
  requireThat(/^[-*]\s+\S.{5,}/m.test(logBody),'本版 CHANGELOG 需要实际变更内容，不能只有空白版本标题。');

  const anchors=new Set([...guide.matchAll(/<a\s+(?:name|id)=["']([\w-]+)["']\s*><\/a>/g)].map(m=>m[1]));
  for(const anchor of requiredSections)requireThat(anchors.has(anchor),`教程缺少必要操作章节：${anchor}。`);
  for(const link of guide.matchAll(/\]\(#([\w-]+)\)/g))requireThat(anchors.has(link[1]),`教程内链不存在：#${link[1]}。`);

  const changesStart=guide.indexOf('<a name="changes"></a>');
  requireThat(changesStart>=0,'教程缺少版本更新章节。');
  const changes=guide.slice(changesStart);
  const entry=/^###\s+(\d+\.\d+\.\d+)\s*$/m.exec(changes);
  requireThat(entry?.[1]===version,`教程最新使用变化须有 ### ${version}，写出操作变化并链接实际章节。`);
  const entryBody=changes.slice(entry.index+entry[0].length).split(/^###\s/m,1)[0];
  requireThat(entryBody.split('\n').some(line=>/^[-*]\s+\S/.test(line)&&line.length>=24&&/\]\(#([\w-]+)\)/.test(line)),'教程当前版本记录须有具体使用说明及章节内链，不能仅变更版本号。');

  if(portableDir){
    const installed=JSON.parse(read(portableDir,'resources/app/package.json')).version;
    requireThat(installed===version,`便携包版本 ${installed} 与当前源码 ${version} 不一致。`);
    for(const file of [guidePath,checklistPath,'CHANGELOG.md']){
      requireThat(fs.existsSync(path.join(portableDir,file)),`便携包缺少 ${file}，请从通过检查的源码重新打包。`);
      requireThat(read(portableDir,file)===read(root,file),`便携包中的 ${file} 与当前源码不一致，请重新打包。`);
    }
  }
  return {version,guide:guidePath,portable:!!portableDir};
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  try{
    const args=process.argv.slice(2);
    requireThat(args.length===0||(args.length===2&&args[0]==='--portable-dir'),'用法：node scripts/verify-guide.mjs [--portable-dir 便携目录]');
    const result=verifyGuide(path.dirname(path.dirname(fileURLToPath(import.meta.url))),{portableDir:args[1]});
    console.log(`教程结构检查通过：${result.version}${result.portable?'，便携包文档同步':' '}。发布前仍须核对本轮实际用户操作。`);
  }catch(error){console.error('教程发布检查未通过：'+error.message);process.exitCode=1;}
}

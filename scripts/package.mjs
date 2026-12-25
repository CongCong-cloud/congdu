import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import electron from 'electron';
import {verifyGuide} from './verify-guide.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8'));
// Do not create a new package with stale or missing user instructions.
verifyGuide(root);
const output=path.resolve(process.env.CONGDU_OUTPUT_DIR||process.env.PAPERDESK_OUTPUT_DIR||path.join(root,'release',`聪读-${pkg.version}-win-x64`));
if(fs.existsSync(output))throw new Error('Output already exists. Choose a new versioned output path.');
fs.mkdirSync(output,{recursive:true});
fs.cpSync(path.dirname(electron),output,{recursive:true});
// 运行时完整性闸门：1.0.10 曾漏掉 resources.pak，产物能启动但 UI 资源缺失，快捷方式指过去就是坏包。
{
  const required=['electron.exe','resources.pak','icudtl.dat','chrome_100_percent.pak','chrome_200_percent.pak','v8_context_snapshot.bin','snapshot_blob.bin','ffmpeg.dll'];
  const missing=required.filter(name=>!fs.existsSync(path.join(output,name)));
  if(missing.length)throw new Error(`Electron 运行时文件缺失：${missing.join('、')}；先修好 node_modules/electron/dist 再打包。`);
  console.log(`运行时文件完整：${required.length} 项`);
}
const app=path.join(output,'resources','app');fs.mkdirSync(app,{recursive:true});
for(const folder of ['dist','electron','assets'])fs.cpSync(path.join(root,folder),path.join(app,folder),{recursive:true});
fs.mkdirSync(path.join(app,'scripts'));
for(const file of ['docling_extract.py','ocr-windows.ps1','apply-update.ps1']){
  const source=path.join(root,'scripts',file);
  if(fs.existsSync(source))fs.copyFileSync(source,path.join(app,'scripts',file));
}
fs.mkdirSync(path.join(app,'node_modules'),{recursive:true});
for(const dependency of ['sql.js','jose'])fs.cpSync(fs.realpathSync(path.join(root,'node_modules',dependency)),path.join(app,'node_modules',dependency),{recursive:true});
fs.writeFileSync(path.join(app,'package.json'),JSON.stringify({name:pkg.name,productName:pkg.productName,version:pkg.version,type:'module',main:'electron/main.mjs'},null,2));
fs.renameSync(path.join(output,'electron.exe'),path.join(output,'聪读.exe'));
const shell=path.join(root,'shell','congdu-shell.exe');
if(fs.existsSync(shell)){
  fs.copyFileSync(shell,path.join(output,'聪读.exe'));
  console.log('shell: 已使用带品牌图标的 congdu-shell.exe');
}else{
  console.log('shell: 未找到 shell/congdu-shell.exe，使用 Electron 默认图标');
}
if(process.platform==='win32'){
  const {NtExecutable,NtExecutableResource,Resource}=await import('resedit');
  const executablePath=path.join(output,'聪读.exe');
  // Electron's fallback executable can be signed upstream. Packaging changes
  // its resources and emits an unsigned executable unless release signing is configured.
  const executable=NtExecutable.from(fs.readFileSync(executablePath),{ignoreCert:true});
  const resources=NtExecutableResource.from(executable);
  const versions=Resource.VersionInfo.fromEntries(resources.entries);
  if(!versions.length)throw new Error('Windows executable has no version resource.');
  for(const info of versions){
    const languages=info.getAllLanguagesForStringValues();
    for(const language of languages.length?languages:[{lang:1033,codepage:1200}]){
      info.setStringValues(language,{
        FileDescription:pkg.productName,
        ProductName:pkg.productName,
        CompanyName:pkg.productName,
        InternalName:pkg.name,
        OriginalFilename:`${pkg.productName}.exe`,
        FileVersion:pkg.version,
        ProductVersion:pkg.version
      });
    }
    info.setFileVersion(pkg.version);
    info.setProductVersion(pkg.version);
    info.outputToResourceEntries(resources.entries);
  }
  resources.outputResource(executable);
  fs.writeFileSync(executablePath,Buffer.from(executable.generate()));
  console.log('已写入 Windows 产品名称与版本');
}
const distHtml=path.join(app,'dist','index.html');
if(fs.existsSync(distHtml)){
  let html=fs.readFileSync(distHtml,'utf8');
  const themeLink=/<link\s+rel="stylesheet"[^>]*theme-moon-sea\.css[^>]*>/i;
  if(themeLink.test(html)){
    const tag=html.match(themeLink)[0];
    html=html.replace(tag,'').replace(/\s{2,}/g,' ').replace(/<\/head>/i,`${tag}</head>`);
    fs.writeFileSync(distHtml,html,'utf8');
    console.log('theme: 已把 theme-moon-sea.css 移到 </head> 末位，保证覆盖打包样式');
  }
}
fs.copyFileSync(path.join(root,'README.md'),path.join(output,'使用说明.md'));
fs.copyFileSync(path.join(root,'THIRD-PARTY-NOTICES.md'),path.join(output,'THIRD-PARTY-NOTICES.md'));
// Preserve relative links from the bundled README and tutorial, and verify exact docs.
fs.mkdirSync(path.join(output,'docs'),{recursive:true});
for(const file of ['docs/USER_GUIDE.md','docs/RELEASE_CHECKLIST.md','CHANGELOG.md']){
  fs.copyFileSync(path.join(root,file),path.join(output,file));
}
verifyGuide(root,{portableDir:output});
console.log(output);

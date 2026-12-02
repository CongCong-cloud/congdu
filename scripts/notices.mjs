import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const packages=['react','react-dom','scheduler','lucide-react','pdfjs-dist','sql.js','jose'];
let result='# Third-party notices\n\nCongdu includes the following open-source components. Electron and Chromium license files are also included beside the executable.\n\n';
for(const name of packages){
  let directory=path.join(root,'node_modules',name);
  if(!fs.existsSync(directory)&&name==='scheduler')directory=path.join(path.dirname(fs.realpathSync(path.join(root,'node_modules','react-dom'))),'scheduler');
  if(!fs.existsSync(directory))continue;
  const pkg=JSON.parse(fs.readFileSync(path.join(directory,'package.json'),'utf8'));
  result+=`\n## ${name} ${pkg.version}\n\nLicense: ${pkg.license??'See below'}\n\n`;
  for(const filename of fs.readdirSync(directory).filter(f=>/^(?:license|notice|copying)(?:\.|$)/i.test(f))){const file=path.join(directory,filename);if(fs.statSync(file).isFile())result+=`### ${filename}\n\n${fs.readFileSync(file,'utf8')}\n`;}
}
fs.writeFileSync(path.join(root,'THIRD-PARTY-NOTICES.md'),result,'utf8');
console.log('Third-party notices collected.');

import fs from 'node:fs';
import path from 'node:path';
import {dictionaryBucket} from '../electron/study-dictionary.mjs';

const [source,target]=process.argv.slice(2);
if(!source||!target)throw Error('Usage: node scripts/wordnet.mjs PATH_TO_WORDNET_DICT OUTPUT_DIRECTORY');
const read=name=>fs.readFileSync(path.join(source,name),'utf8').split(/\r?\n/);
const buckets=Array.from({length:64},()=>Object.create(null));
const files={n:'noun',v:'verb',a:'adj',r:'adv'};
for(const [pos,name] of Object.entries(files)){
  const glosses=new Map();
  for(const line of read('data.'+name)){
    if(!/^\d{8} /.test(line))continue;
    const gloss=line.slice(line.indexOf('|')+1).trim().split(/;\s*"/,1)[0];
    glosses.set(line.slice(0,8),gloss);
  }
  for(const line of read('index.'+name)){
    if(!line||line.startsWith(' '))continue;
    const parts=line.split(/\s+/);
    const lemma=parts[0].replaceAll('_',' '),pointerCount=Number(parts[3]);
    const senses=parts.slice(pointerCount+6).slice(0,8).map(offset=>glosses.get(offset)).filter(Boolean);
    if(!senses.length)continue;
    const bucket=buckets[dictionaryBucket(lemma)];
    (bucket[lemma]??={})[pos]=senses;
  }
}
fs.mkdirSync(target,{recursive:true});
for(const [index,bucket] of buckets.entries()){
  fs.writeFileSync(path.join(target,index+'.json'),JSON.stringify(bucket));
}
const license=read('data.noun').filter(line=>/^ {2}\d+ /.test(line)).map(line=>line.replace(/^ {2}\d+ /,'').trimEnd());
if(!license.some(line=>line.includes('WordNet 3.1 Copyright')))throw Error('WordNet 3.1 license notice is missing.');
fs.writeFileSync(path.join(target,'LICENSE.txt'),license.join('\n')+'\n');

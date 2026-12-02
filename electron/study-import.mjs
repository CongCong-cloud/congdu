import {createHash} from 'node:crypto';
import {TextDecoder} from 'node:util';

export const MAX_STUDY_IMPORT_BYTES=2*1024*1024;
export const MAX_STUDY_IMPORT_CARDS=1000;

export function decodeStudyText(bytes){
  if(bytes.byteLength>MAX_STUDY_IMPORT_BYTES)throw new Error('文本文件不能超过 2 MB。');
  let content;
  if(bytes[0]===0xff&&bytes[1]===0xfe)content=new TextDecoder('utf-16le',{fatal:true}).decode(bytes);
  else if(bytes[0]===0xfe&&bytes[1]===0xff)content=new TextDecoder('utf-16be',{fatal:true}).decode(bytes);
  else{
    try{content=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
    catch{content=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
  }
  if(/\0/.test(content))throw new Error('文件不是可读取的纯文本。');
  return content.replace(/\r\n?/g,'\n').replace(/^\uFEFF/,'');
}

const stripPrefix=value=>value.replace(/^\s*(?:(?:[-*+•]\s+)|(?:\d{1,4}(?:[.)、]\s*|\s+)))/,'')
  .replace(/^[★◆☆]\s*/,'').trim();
const heading=line=>/^#{1,6}\s+(.+)$/.exec(line)?.[1]??/^━+\s*(.*?)\s*━+$/.exec(line)?.[1];
const colonQuestion=/^(?:Q(?:uestion)?|问(?:题)?)\s*[:：]\s*(.*)$/i;
const colonAnswer=/^(?:A(?:nswer)?|答(?:案)?)\s*[:：]\s*(.*)$/i;
const isDecoration=line=>!line||/^(?:[-━—_=*\s]+|(?:\|?\s*:?-{2,}:?\s*)+(?:\|\s*:?-{2,}:?\s*)*\|?)$/.test(line);
const header=(front,back)=>/^(?:问题|题面|正面|question|front)$/i.test(front)&&/^(?:答案|背面|answer|back)$/i.test(back);

function splitPair(line){
  if(line.startsWith('|')&&line.endsWith('|')){
    const cells=line.slice(1,-1).split('|').map(value=>value.trim());
    if(cells.length===2)return cells;
  }
  const divider=/[｜|\t]/.exec(line);
  if(!divider)return null;
  return [line.slice(0,divider.index).trim(),line.slice(divider.index+divider[0].length).trim()];
}

function referenceNumbers(mark){
  const ids=new Set();
  for(const match of mark.matchAll(/(\d{3})(?:\s*[—–－~-]\s*(\d{3}))?/g)){
    const first=Number(match[1]),last=match[2]?Number(match[2]):first;
    if(last<first||last-first>20)continue;
    for(let i=first;i<=last;i++)ids.add(String(i).padStart(3,'0'));
  }
  return [...ids];
}

export function parseStudyText(content){
  const cards=[],numbered=new Map(),references=[];
  const lines=content.split('\n');
  let chapter='',pending=null,skipped=0;
  const add=(front,back,line,section,mode,number)=>{
    front=front.trim();back=back.trim();
    if(header(front,back))return;
    if(!front||!back||front.length>1000||back.length>2500){skipped++;return;}
    if(cards.length>=MAX_STUDY_IMPORT_CARDS)throw new Error('一次最多导入 1000 张卡片，请拆分文件。');
    const card={id:String(line),line,chapter:section,mode,front,back};
    cards.push(card);
    if(number&&!numbered.has(number))numbered.set(number,card);
  };
  const flush=()=>{
    if(pending){
      add(pending.front,pending.answer.join('\n'),pending.line,pending.chapter,'pair');
      pending=null;
    }
  };
  for(const [index,value] of lines.entries()){
    const line=value.trim(),row=index+1;
    const section=heading(line);
    if(section!==undefined){flush();chapter=section.trim();continue;}
    if(isDecoration(line)){if(pending?.answer.length)flush();continue;}
    if(/^(?:版本|使用方式|范围说明|作者|日期|来源|Version)\s*[:：]/i.test(line)){flush();continue;}
    const question=colonQuestion.exec(line),answer=colonAnswer.exec(line);
    if(question){flush();pending={front:question[1],answer:[],hasAnswer:false,line:row,chapter};continue;}
    if(answer&&pending){pending.hasAnswer=true;pending.answer.push(answer[1]);continue;}
    const pair=splitPair(line);
    if(pair){
      flush();
      const number=/^(\d{3})\s+/.exec(pair[0])?.[1];
      add(stripPrefix(pair[0]),pair[1],row,chapter,'pair',number);
      continue;
    }
    if(pending?.hasAnswer){pending.answer.push(line);continue;}
    const ref=/^[A-Z]\d{1,3}[.)、\s]+(.+?)[（(]((?:参考)?[\d—–－~-、，,\s]+)[）)]$/i.exec(line);
    if(ref)references.push({front:ref[1].trim(),ids:referenceNumbers(ref[2]),line:row,chapter});
  }
  flush();
  for(const ref of references){
    const valid=ref.ids.length&&ref.ids.every(id=>numbered.has(id));
    if(!valid){skipped++;continue;}
    const quoted=ref.ids.map(id=>{
      const source=numbered.get(id);
      return `参考 ${id} · ${source.front}\n${source.back}`;
    }).join('\n\n');
    add(ref.front,quoted,ref.line,ref.chapter,'reference');
  }
  if(!cards.length){
    chapter='';
    for(const [index,value] of lines.entries()){
      const line=value.trim(),section=heading(line);
      if(section!==undefined){chapter=section.trim();continue;}
      const definition=/^([^：:\n]{2,90})[：:]\s*(.{2,})$/.exec(stripPrefix(line));
      if(definition&&!/^(?:版本|使用方式|范围说明|参考|说明|https?|注|作者|日期|来源)/i.test(definition[1])){
        add(definition[1],definition[2],index+1,chapter,'pair');
      }
    }
  }
  if(!cards.length)throw new Error('未识别出卡片。可以使用「问题｜答案」、Q:/A: 或「术语：释义」格式。');
  return {cards,skipped,hash:createHash('sha256').update(content).digest('hex')};
}

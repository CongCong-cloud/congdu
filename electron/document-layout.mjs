export const DOCUMENT_LAYOUT_PARSER = 'pdfjs-layout-v10';

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const notice = /^(?:(?:this content (?:was )?downloaded from|downloaded from|downloaded by|accessed from)\b|ip address\s*:)/i;
const stamp = /^(?:hhs public access|author manuscript(?:\s*\d*)?|proof copy|uncorrected proof|do not distribute)$/i;
const legal = /^(?:©\s*(?:the authors?|\d{4})|copyright\b|all rights reserved\b|this article is (?:distributed|published) (?:under|with)\b)/i;
const caption = /^(?:fig(?:ure)?\.?|table|scheme|图|表)\s*\d+/i;
const sectionHeading = /^(?:abstract|introduction|materials(?: and methods)?|methods?|results|discussion|conclusions?|references|正文|摘要|引言|结果|讨论|参考文献)$/i;
const authorHead = /^(?:(?:[a-z]\.\s*){1,3}[\p{L}-]+\s+et\s+al\.?)[\s.]*$/iu;
const journalCitation = /^(.{3,70}?)\s+(?:19|20)\d{2}\s*[,;]\s*\d[\d\s()]*[:：]\s*\d/i;
const wordsOnly = text => text.replace(/[^\p{L}\p{N}]/gu,'');

function pageLines({items,width,height}){
  const rows=[];
  const runs=items.flatMap((item,index)=>{
    if(!item.str?.trim()||!Array.isArray(item.transform))return [];
    const [a,b,c,d,x,y]=item.transform, size=Math.hypot(c,d)||Math.abs(item.height)||1;
    const vertical=Math.abs(b)>Math.abs(a)*.32;
    if(vertical)return [];
    return [{index,text:item.str,x:x/width,right:(x+Math.abs(item.width))/width,y:1-y/height,h:size/height}];
  }).sort((a,b)=>a.y-b.y||a.x-b.x);
  for(const run of runs){
    let row=rows.at(-1);
    if(!row||Math.abs(row.y-run.y)>.0025){row={y:run.y,runs:[]};rows.push(row);}
    row.runs.push(run);
  }
  return rows.flatMap(({runs})=>{
    const lines=[];
    for(const run of runs.sort((a,b)=>a.x-b.x)){
      const line=lines.at(-1);
      if(!line||run.x-line.right>.018){
        lines.push({...run,indices:[run.index]});
      }else{
        line.text+=(run.x-line.right>.0015?' ':'')+run.text;
        line.right=Math.max(line.right,run.right);line.h=Math.max(line.h,run.h);line.indices.push(run.index);
      }
    }
    return lines;
  });
}

/** Compare publisher text across the whole document before it can influence columns or paragraphs. */
export function classifyDocumentPages(pages){
  const observed=new Map();
  const rotated=new Map();
  for(const page of pages){
    for(const item of page.items){
      if(!item.str?.trim()||!item.transform||Math.abs(item.transform[1])<=Math.abs(item.transform[0])*.32)continue;
      const key=normalize(item.str);
      if(key.length<8||key.length>180||caption.test(key))continue;
      if(!rotated.has(key))rotated.set(key,new Set());
      rotated.get(key).add(page.page);
    }
  }
  const classified=pages.map(page=>{
    const lines=pageLines(page).map(line=>{
      const key=normalize(line.text);
      const zone=line.y<=.085?'top':line.y>=.91?'bottom':'';
      const repeatKey=zone&&!caption.test(key)&&!sectionHeading.test(key)&&key.length>=5&&key.length<=180&&line.h<=.026?`${zone}:${key}`:'';
      if(repeatKey){
        if(!observed.has(repeatKey))observed.set(repeatKey,new Set());
        observed.get(repeatKey).add(page.page);
      }
      return {...line,key,zone,repeatKey};
    });
    return {page,lines};
  });
  return classified.map(({page,lines})=>{
    const excluded=new Set();
    const journalNames=new Set(lines.flatMap(line=>{
      const match=line.y<.085?journalCitation.exec(line.key):null;
      return match?[wordsOnly(match[1])]:[];
    }));
    for(const line of lines){
      const repeated=line.repeatKey&&observed.get(line.repeatKey).size>=2;
      const bareNumber=/^\d{1,5}$/.test(line.key)&&(line.y<=.055||line.y>=.94);
      const nearNeighbor=bareNumber&&lines.some(other=>other!==line&&Math.abs(other.y-line.y)<.012&&
        Math.max(other.x-line.right,line.x-other.right,0)<.012);
      const pageNumber=(bareNumber&&!nearNeighbor)||(line.zone&&/^page\s+\d{1,5}(?:\s*(?:of|\/)\s*\d{1,5})?$/i.test(line.key));
      const publisherNotice=line.zone==='bottom'&&legal.test(line.key);
      const runningAuthor=line.y<.07&&authorHead.test(line.key);
      const journalHeader=line.y<.085&&journalNames.size&&
        (journalCitation.test(line.key)||/^doi\s*:?\s*10\.\d{4,9}\//i.test(line.key)||journalNames.has(wordsOnly(line.key)));
      if(repeated||pageNumber||publisherNotice||runningAuthor||journalHeader||notice.test(line.key)||stamp.test(line.key)){
        for(const index of line.indices)excluded.add(index);
      }
    }
    const items=page.items.filter((item,index)=>{
      if(excluded.has(index))return false;
      const key=item.str&&normalize(item.str);
      const angled=item.transform&&Math.abs(item.transform[1])>Math.abs(item.transform[0])*.32;
      return !key||(!notice.test(key)&&!stamp.test(key)&&!(angled&&rotated.get(key)?.size>=2));
    });
    return {...page,items};
  });
}

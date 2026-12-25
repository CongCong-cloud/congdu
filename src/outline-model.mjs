import {resolveReadingPoint} from './reader-geometry.mjs';
const norm=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu,'');
const major=/^(?:abstract|introduction|background|materials(?: and| &) methods|methods(?: and materials)?|results(?: and discussion)?|discussion|conclusions?|references|bibliography|author contributions|acknowledg(?:e)?ments?|funding|supplementary (?:material|information)|conflicts? of interest|data availability|ethics statement|摘要|引言|方法|材料与方法|结果|讨论|结论|参考文献|致谢)\b/i;
const number=/^(\d+(?:\.\d+)*)(?:\.)?\s+(\D.+)$/u;
const isUpper=t=>/[A-Z]/.test(t)&&!/[a-z]/.test(t);
const rect=b=>b.bbox||[0,0,0,0];
function joined(a,b){
  const [x,y,w,h]=rect(a),[u,v]=rect(b);
  return a.kind==='heading'&&b.kind==='heading'&&a.page===b.page&&Math.abs(x-u)<.025&&v-y-h>=-.003&&v-y-h<=.006
    &&!major.test(b.text)&&!isUpper(b.text)&&!number.test(b.text)&&!number.test(a.text)&&!major.test(a.text)&&!isUpper(a.text);
}
export function parsedOutline(blocks){
  const rows=[],numbered=new Set();let haveMajor=false;
  for(let i=0;i<blocks.length;i++){
    const b=blocks[i];if(b.repeat||!b.text?.trim())continue;
    const text=b.text.trim(),num=text.match(number);
    // Short numbered subsections must belong to a real preceding numbered
    // heading. Do not elevate arbitrary numbered prose or bibliography entries.
    const safeSub=b.kind==='text'&&num&&num[1].includes('.')&&text.length<=170&&numbered.has(num[1].split('.').slice(0,-1).join('.'))&&!/[.!?;]$/.test(text);
    if(!['heading','title'].includes(b.kind)&&!safeSub)continue;
    let level=0,title=text;
    if(b.kind==='title')level=0;
    else if(num){level=num[1].split('.').length;numbered.add(num[1]);if(level===1)haveMajor=true;}
    else if(major.test(text)||isUpper(text)){level=1;haveMajor=true;}
    else level=haveMajor?2:1;
    // Consecutive lines of the same physical title share a close baseline gap.
    let end=i;
    while(end+1<blocks.length&&joined(blocks[end],blocks[end+1])){title+=' '+blocks[end+1].text.trim();end++;}
    const [x,y,w]=rect(b);
    rows.push({id:'heading:'+b.id,title,level,page:b.page,x:x+w/2,y,index:i,blockId:b.id,block:b});
    i=end;
  }
  return rows;
}
export function nativeTarget(item,parsed){
  const same=parsed.filter(r=>r.page===item.page&&norm(r.title)===norm(item.title));
  if(same.length===1)return {...item,block:same[0].block,blockId:same[0].blockId,index:same[0].index,x:same[0].x,y:same[0].y};
  return item;
}
export function activeOutline(rows,position,reading,raw){
  if(!position||!rows.length)return null;
  const resolved=resolveReadingPoint(position,reading,raw);
  if(resolved){
    const index=reading.findIndex(b=>b.id===resolved.block.id);
    const indexed=rows.filter(r=>Number.isInteger(r.index)&&r.index<=index);
    if(indexed.length)return indexed.at(-1).id;
  }
  const page=position.sourcePage??position.page;
  // No column identity: highlight a prior confirmed section or a single
  // eligible heading only. Multiple same-page columns are inherently ambiguous.
  const same=rows.filter(r=>r.page===page&&(!Number.isFinite(r.y)||r.y<=position.y+.008));
  if(same.length===1)return same[0].id;
  if(same.length>1)return null;
  return rows.filter(r=>r.page<page).at(-1)?.id??null;
}

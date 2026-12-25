// Read-only association of figure assets and explicitly labeled standalone captions.
// Never changes persisted PDF extraction, figures, or existing cache keys.
const tag=/^(?:(supplementary|supplemental|suppl\.?|supporting)\s+)?(?:(fig(?:ure)?s?\.?|tables?)\s*|((?:补充|附)?[图表])\s*)([sS]?\d{1,4})([a-zA-Z](?![a-zA-Z]))?(?![\dA-Za-z])/i;
function numberKey(kind,base,supp=false){
  const n=String(base).toUpperCase();return kind+':'+(supp&&!n.startsWith('S')?'S':'')+n;
}
function kindOf(word,zh){return /^(?:tables?|(?:补充|附)?表)$/i.test(word||zh)?'table':'figure';}
function labelOf(caption){
  const m=String(caption||'').trim().match(tag);
  return m&&{kind:kindOf(m[2],m[3]),key:numberKey(kindOf(m[2],m[3]),m[4],!!m[1]||/^(?:补充|附)/.test(m[3]||'')), panel:m[5]||''};
}
function rect(b){return Array.isArray(b.bbox)&&b.bbox.length===4&&b.bbox.every(Number.isFinite)&&b.bbox[2]>0&&b.bbox[3]>0?b.bbox:null;}
function follows(figure,caption){
  if(figure.page!==caption.page)return false;
  const a=rect(figure),b=rect(caption);if(!a||!b)return false;
  const gap=b[1]-(a[1]+a[3]),overlap=Math.min(a[0]+a[2],b[0]+b[2])-Math.max(a[0],b[0]);
  // Uppercase/piped journal legend, close beneath image, substantial horizontal overlap.
  return gap>=-.002&&gap<=.035&&overlap>=.8*Math.min(a[2],b[2])&&Math.min(a[2],b[2])/Math.max(a[2],b[2])>=.65;
}
export function figureInventory(blocks){
  const items=blocks.filter(b=>!b.repeat&&['figure','table'].includes(b.kind));
  const standalone=blocks.filter(b=>!b.repeat&&b.kind==='text'&&/^(?:SUPPLEMENTARY\s+)?(?:FIGURE|TABLE)\s+[sS]?\d{1,4}\s*\|\s*\S/.test(b.text.trim()));
  const pairs=new Map(),reverse=new Map();
  for(const b of items){
    if(b.caption?.trim())continue;
    const matches=standalone.filter(c=>labelOf(c.text)?.kind===b.kind&&follows(b,c));
    pairs.set(b.id,matches);
    for(const c of matches)reverse.set(c.id,(reverse.get(c.id)||0)+1);
  }
  return items.map(b=>{
    const matches=pairs.get(b.id)||[];
    if(matches.length===1&&reverse.get(matches[0].id)===1)return {...b,caption:matches[0].text,captionId:matches[0].id,captionAssociation:'geometry'};
    return {...b,captionId:b.id,captionAssociation:b.caption?.trim()?'native':'unlabeled'};
  });
}
const expression=/(?<![\p{L}\p{N}_])(?:(supplementary|supplemental|suppl\.?|supporting)\s+)?(fig(?:ure)?s?\.?|tables?)\s*([sS]?\d{1,4})([a-zA-Z](?![a-zA-Z]))?(?![\dA-Za-z])|((?:补充|附)?[图表])\s*([sS]?\d{1,4})([a-zA-Z](?![a-zA-Z]))?(?![\dA-Za-z])/giu;
// A reference denotes a whole figure, with panel suffix retained as text only.
// Supplementary Figure 1 is S1, never Figure 1. Compound explicit plural references
// can include a short numeric range; unresolved/ambiguous candidates are surfaced.
export function figureStudyLinks(items,text){
  const lookup=new Map();for(const b of items){
    const l=labelOf(b.caption);if(!l||l.kind!==b.kind)continue;
    lookup.set(l.key,[...(lookup.get(l.key)||[]),b.id]);
  }
  const results=new Map();
  function add(kind,base,supp,label){
    const key=numberKey(kind,base,supp),ids=lookup.get(key)||[],prior=results.get(key);
    if(prior){if(!prior.labels.includes(label))prior.labels.push(label);return;}
    results.set(key,{key,label,labels:[label],ids,status:ids.length===1?'exact':ids.length>1?'ambiguous':'missing'});
  }
  for(const m of String(text||'').matchAll(expression)){
    const kind=kindOf(m[2],m[5]),base=m[3]||m[6],supp=!!m[1]||/^(?:补充|附)/.test(m[5]||'');
    add(kind,base,supp,m[0]);
    // Only expand numbers following a plural marker. A comma after singular Fig. 1
    // can be part of ordinary prose/statistics, and is not interpreted as Fig. 2.
    if(!m[2]||!/(?:s\.?)$/i.test(m[2]))continue;
    let tail=String(text).slice(m.index+m[0].length),last=base;
    for(let step=0;step<8;step++){
      const next=tail.match(/^\s*(?:,\s*(?:and\s+)?|and\s+|&\s*|[–—-]\s*)([sS]?\d{1,4})([a-zA-Z](?![a-zA-Z]))?(?![\dA-Za-z])/i);
      if(!next)break;
      const n=next[1],range=/^\s*[–—-]/.test(next[0]);
      const a=Number(last.replace(/^s/i,'')),z=Number(n.replace(/^s/i,''));
      const sameS=/^s/i.test(last)===/^s/i.test(n);
      if(range&&sameS&&z>a&&z-a<=8){
        for(let i=a+1;i<z;i++)add(kind,(supp||/^s/i.test(last)?'S':'')+i,supp,(m[2]||'')+' '+(supp||/^s/i.test(last)?'S':'')+i);
      }
      add(kind,n,supp,(supp?'Supplementary ':'')+(m[2]||'')+' '+n+(next[2]||''));
      tail=tail.slice(next[0].length);last=n;
    }
  }
  return [...results.values()];
}
export function isFigureLegend(b,items){
  const legends=new Set(items.filter(f=>f.captionId!==f.id).map(f=>f.captionId));
  return legends.has(b.id)||b.sourceRanges?.some(r=>legends.has(r.blockId))===true;
}
export function figureMentions(blocks,items,id){
  return blocks.filter(b=>!b.repeat&&b.kind==='text'&&!isFigureLegend(b,items)&&figureStudyLinks(items,b.text).some(r=>r.status==='exact'&&r.ids[0]===id));
}
export function cachedFigureCaption(item,reading,translations){
  if(item.captionId===item.id)return translations[item.id]||'';
  const exact=reading.find(b=>b.id===item.captionId&&b.text===item.caption);
  if(exact)return translations[exact.id]||'';
  const parts=reading.flatMap(b=>{
    const ranges=b.sourceRanges||[];
    if(ranges.length!==1||ranges[0].blockId!==item.captionId)return [];
    const r=ranges[0],start=r.offset,end=r.offset+r.end-r.start;
    return item.caption.slice(start,end)===b.text?[{b,start,end}]:[];
  }).sort((a,b)=>a.start-b.start);
  let end=0;for(const p of parts){if(p.start<end||item.caption.slice(end,p.start).trim()||!translations[p.b.id])return '';end=p.end;}
  return parts.length&&!item.caption.slice(end).trim()?parts.map(p=>translations[p.b.id]).join('\n'):'';
}

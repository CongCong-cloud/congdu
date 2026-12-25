export function deskIndex(blocks){
  const figures=[],references=[],bibliographyIds=new Set();
  let section=false,entry,bareNumbered=false,punctuatedNumbered=false;
  for(const b of blocks){
    if(b.repeat)continue;
    let s=(b.text||'').trim();
    if(['figure','table'].includes(b.kind)){
      figures.push({block:b,label:(b.kind==='table'?'表格':'插图')+' · 第 '+b.page+' 页',text:b.caption||''});
      continue;
    }
    // Some PDF parsers join the heading and first numbered entry.
    const heading=s.match(/^(?:\d+\.?\s*)?(?:references|bibliography|参考文献|literature cited)\s*[:：]?\s*(?=$|\[1\]|\b1[.)]\s|\b1\s+(?=[A-Z]\.\s*[A-Z]))/i);
    if(heading){
      section=true;entry=null;bibliographyIds.add(b.id);
      s=s.slice(heading[0].length);
      if(!s)continue;
    }
    if(!section){
      if(/^(?:(?:fig(?:ure)?\.?|table)\s*\d+|[图表]\s*\d+)/i.test(s)&&s.length>6)
        figures.push({block:b,label:'图表题注 · 第 '+b.page+' 页',text:s});
      continue;
    }
    if(/^(?:appendix\b|supplementary material|acknowledg|附录|致谢)/i.test(s)){section=false;continue;}
    bibliographyIds.add(b.id);
    function begin(number,text){
      entry={block:b,label:'['+number+'] · 第 '+b.page+' 页',number,text};
      references.push(entry);
    }
    function append(text){if(entry&&text.trim()&&entry.text.length<2000)entry.text+=(entry.text?' ':'')+text.trim();}
    for(const line of s.split(/\n(?=\s*(?:\[\d+\]|\d+[.)]\s))/)){
      const m=line.trim().match(/^(?:\[(\d{1,4})\]|(\d{1,4})[.)]\s+)\s*(.*)$/);
      if(m){
        punctuatedNumbered=true;begin(Number(m[1]||m[2]),m[3]);
      }else{
        // RSC-style entries use a bare number and leading author initials.
        // Only recognize a sequential next number at a line start or after
        // a full stop; never confuse years, pages or in-entry volumes.
        let cursor=0;
        const source=line.trim();
        for(const match of source.matchAll(/(^|\.\s+)(\d{1,3})\s+(?=[A-Z]\.\s*[A-Z])/g)){
          const number=Number(match[2]);
          if(number!==(references.at(-1)?.number??0)+1)continue;
          const start=match.index+match[1].length;
          append(source.slice(cursor,start));
          bareNumbered=true;begin(number,'');cursor=match.index+match[0].length;
        }
        append(source.slice(cursor));
      }
    }
  }
  return {figures,references,bibliographyIds,bareNumbered:bareNumbered&&!punctuatedNumbered};
}

const numberLabel=/(?:\b(fig(?:ure)?\.?|table)|(图|表))\s*([sS]?\d{1,4})(?!\d)(?:[a-z](?![a-z]))?/gi;
function referenceKey(m){
  return (/^(table|表)$/i.test(m[1]||m[2])?'table':'figure')+m[3].toUpperCase();
}
export function figureLinks(items){
  const lookup=new Map();
  for(const [index,b] of items.entries()){
    const m=(b.caption||'').trim().matchAll(numberLabel).next().value;
    if(!m||m.index>0)continue;
    const key=referenceKey(m);
    if(key.startsWith(b.kind))lookup.set(key,lookup.has(key)?null:index);
  }
  return text=>{
    const links=new Map();
    for(const m of text.matchAll(numberLabel)){
      const index=lookup.get(referenceKey(m));
      if(index!=null&&!links.has(index))links.set(index,{index,label:m[0]});
    }
    return [...links.values()];
  };
}

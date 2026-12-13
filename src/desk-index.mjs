export function deskIndex(blocks){
  const figures=[],references=[];
  let section=false,entry;
  for(const b of blocks){
    if(b.repeat)continue;
    const s=(b.text||'').trim();
    if(['figure','table'].includes(b.kind)){
      figures.push({block:b,label:(b.kind==='table'?'表格':'插图')+' · 第 '+b.page+' 页',text:b.caption||''});
      continue;
    }
    if(/^(?:\d+\.?\s*)?(?:references|bibliography|参考文献|literature cited)\s*[:：]?$/i.test(s)){
      section=true;entry=null;continue;
    }
    if(!section){
      if(/^(?:(?:fig(?:ure)?\.?|table)\s*\d+|[图表]\s*\d+)/i.test(s)&&s.length>6)
        figures.push({block:b,label:'图表题注 · 第 '+b.page+' 页',text:s});
      continue;
    }
    if(/^(?:appendix\b|supplementary material|acknowledg|附录|致谢)/i.test(s)){section=false;continue;}
    for(const line of s.split(/\n(?=\s*(?:\[\d+\]|\d+[.)]\s))/)){
      const m=line.trim().match(/^(?:\[(\d{1,4})\]|(\d{1,4})[.)]\s+)\s*(.*)$/);
      if(m){
        const number=Number(m[1]||m[2]);
        entry={block:b,label:'['+number+'] · 第 '+b.page+' 页',number,text:m[3]};
        references.push(entry);
      }else if(entry&&line&&entry.text.length<2000)entry.text+=' '+line;
    }
  }
  return {figures,references};
}

export function metadata(paper){
  try{
    const data=JSON.parse(paper.metadata||'{}');
    return data&&typeof data==='object'&&!Array.isArray(data)?data:{};
  }catch{return {};}
}
export function doiKey(value){
  return String(value||'').trim().replace(/^(?:https?:\/\/(?:dx\.)?doi\.org\/|doi\s*:\s*)/i,'').toLowerCase();
}
export function fillFirstPage(paper,blocks){
  const meta=metadata(paper),added={};
  const lines=blocks.filter(b=>b.page===1&&!['table','figure'].includes(b.kind)).map(b=>b.text).join('\n').slice(0,12000)
    .split(/(?:^|\n)\s*(?:references|bibliography|参考文献)\s*(?:\n|$)/i)[0];
  const unique=values=>{const set=new Set(values);return set.size===1?[...set][0]:null;};
  const doi=unique([...lines.matchAll(/(?:\bdoi\s*[:：]\s*|(?:https?:\/\/)?(?:dx\.)?doi\.org\/)(10\.\d{4,9}\/[-._;()/:A-Z0-9]+)/gi)].map(m=>{
    let id=m[1].toLowerCase().replace(/[.;:]+$/,'');
    if(id.endsWith(')')&&id.split(')').length>id.split('(').length)id=id.slice(0,-1);
    return id;
  }));
  const pmid=unique([...lines.matchAll(/\bPMID\s*[:：]\s*(\d{5,9})\b/gi)].map(m=>m[1]));
  const year=unique([...lines.matchAll(/(?:\bpublished(?:\s+online)?\s*[:：]?\s*|出版日期\s*[:：]?\s*)(?:\d{1,2}\s+)?(?:[a-z]{3,9}\s+)?(?:\d{1,2},?\s+)?((?:19|20)\d\d)\b/gi)].map(m=>m[1]));
  if(doi&&!meta.DOI&&!meta.doi&&doi.length<=255&&!doi.endsWith('/'))added.DOI=doi;
  if(pmid&&!meta.PMID&&!meta.pmid)added.PMID=pmid;
  if(year&&!meta.date&&!meta.year)added.date=year;
  return added;
}
export function catalogText(paper){
  const m=metadata(paper);
  const authors=Array.isArray(m.creators)?m.creators.map(c=>[c?.firstName,c?.lastName,c?.name].join(' ')).join(' '):'';
  return [paper.title,paper.filename,paper.tags,m.title,m.DOI,m.doi,m.PMID,m.pmid,m.publicationTitle,m.date,m.year,authors].filter(Boolean).join(' ');
}
export function duplicateGroups(papers){
  const keys=new Map(),seen=new Set(),groups=[];
  for(const p of papers){
    const m=metadata(p),doi=doiKey(m.DOI||m.doi),pmid=String(m.PMID||m.pmid||'').trim();
    const title=p.title.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
    for(const key of [/^10\.\d{4,9}\/\S+$/.test(doi)&&'DOI '+doi,/^\d{5,9}$/.test(pmid)&&'PMID '+pmid,title.length>=12&&'标题 '+title]){
      if(!key)continue;
      if(!keys.has(key))keys.set(key,[]);
      keys.get(key).push(p);
    }
  }
  for(const prefix of ['DOI','PMID','标题']){
    for(const [key,docs] of keys){
      if(!key.startsWith(prefix)||docs.length<2)continue;
      const id=docs.map(d=>d.id).sort().join('|');
      if(seen.has(id))continue;
      seen.add(id);groups.push({label:prefix==='标题'?'标题近似 · 请核对版本':key,docs});
    }
  }
  return groups;
}

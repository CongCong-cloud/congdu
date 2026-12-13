import {metadata,doiKey} from '../electron/library-index.mjs';

const skip=new Set('the and with for from this that into review study using based article pdf research paper analysis'.split(' '));
function words(value){
  const result=new Set();
  for(const word of String(value).normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[a-z][a-z0-9]{2,}/gu)||[]){
    if(skip.has(word)||word.length<2)continue;
    if(/[\p{Script=Han}]/u.test(word)){
      for(let i=0;i<word.length-1;i++)result.add(word.slice(i,i+2));
    }else result.add(word);
  }
  return result;
}
export function suggest(papers,folder,keywords=''){
  const direct=words(folder.name+' '+keywords),freq=new Map(),samples=new Map(),candidates=[];
  for(const p of papers){
    const m=metadata(p);
    const terms=words([p.title,p.filename,p.tags,m.publicationTitle].join(' '));
    const member=p.collection_ids?.includes(folder.id);
    for(const term of terms){
      freq.set(term,(freq.get(term)||0)+1);
      if(member)samples.set(term,(samples.get(term)||0)+1);
    }
    if(!member)candidates.push({p,terms});
  }
  const rows=[];
  for(const {p,terms} of candidates){
    const matches=[...terms].filter(t=>direct.has(t)||samples.has(t));
    if(!matches.some(t=>direct.has(t))&&matches.length<2)continue;
    const score=matches.reduce((n,t)=>n+(direct.has(t)?5:1)*Math.log(1+papers.length/freq.get(t)),0);
    rows.push({p,score,matches});
  }
  return rows.sort((a,b)=>b.score-a.score);
}
export function previewMerge(docs,primary){
  const main=docs.find(p=>p.id===primary);
  const union=key=>[...new Set(docs.flatMap(key).filter(Boolean))];
  const values=docs.map(metadata);
  const conflicts=[];
  for(const [name,read] of [['DOI',m=>doiKey(m.DOI||m.doi)],['PMID',m=>m.PMID||m.pmid],['年份',m=>String(m.date||m.year||'').slice(0,4)]]){
    if(new Set(values.map(read).filter(Boolean).map(String)).size>1)conflicts.push(name);
  }
  if(union(p=>p.pages).length>1)conflicts.push('页数');
  return {main,conflicts,tags:union(p=>String(p.tags||'').split(/[,，;；]/).map(t=>t.trim())),folders:union(p=>p.collection_ids||[]),notes:docs.reduce((n,p)=>n+Number(p.note_count||0),0)};
}

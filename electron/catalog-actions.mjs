import {metadata,doiKey} from './library-index.mjs';
import {splitLongBlocks} from './reading-segments.mjs';
import {cachedBlocks} from './search-batch.mjs';
import {matchedTerms} from './terms.mjs';

export async function termReview(lib,config){
  if(!config.localTerms?.length)throw Error('请先在术语库添加术语。');
  if(config.target!=='简体中文')throw Error('术语检查适用于简体中文译文。');
  const rows=[];let checked=0;
  for(const p of lib.list()){
    const blocks=splitLongBlocks(lib.blocks(p.id)),texts=cachedBlocks(lib,config,blocks);
    for(const b of blocks){
      const text=texts[b.id];if(!text||b.repeat)continue;
      checked++;
      const source=['table','figure'].includes(b.kind)?b.caption:b.text;
      const missing=matchedTerms(config,source).filter(([,target])=>!text.includes(target));
      if(missing.length)rows.push({id:p.id,title:p.title,page:b.page,missing,text:text.slice(0,220)});
    }
    await new Promise(resolve=>setImmediate(resolve));
  }
  return {checked,rows};
}
export async function citationLinks(lib){
  const docs=lib.list(),known=new Map(),links=[];
  for(const p of docs){
    const m=metadata(p),doi=doiKey(m.DOI||m.doi);
    if(doi)known.set(doi,[...(known.get(doi)||[]),p.id]);
  }
  for(const p of docs){
    let section=false;
    const seen=new Set();
    for(const b of lib.all('SELECT page,text FROM blocks WHERE doc_id=? ORDER BY page,position',[p.id])){
      if(/^(?:\d+\.?\s*)?(?:references|bibliography|参考文献|literature cited)\s*[:：]?$/i.test(b.text.trim())){section=true;continue;}
      if(!section)continue;
      if(/^(?:appendix\b|supplementary material|acknowledg|附录|致谢)/i.test(b.text.trim()))break;
      for(const m of b.text.matchAll(/\b10\.\d{4,9}\/[-._;()/:A-Z0-9]+/gi)){
        let key=doiKey(m[0]).replace(/[.;:]+$/,'');
        if(!known.has(key)&&key.endsWith(')'))key=key.slice(0,-1);
        for(const target of known.get(key)||[]){
          if(target===p.id||seen.has(target))continue;
          seen.add(target);links.push({from:p.id,to:target,page:b.page,doi:key});
        }
      }
    }
    await new Promise(resolve=>setImmediate(resolve));
  }
  return links;
}
export async function fetchCatalog(paper,request=fetch){
  const m=metadata(paper),doi=doiKey(m.DOI||m.doi);
  if(!/^10\.\d{4,9}\/[-._;()/:a-z0-9]+$/.test(doi)||doi.length>255)throw Error('DOI 格式不正确');
  const response=await request('https://api.crossref.org/works/'+encodeURIComponent(doi),{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!response.ok)throw Error('Crossref 查询失败 · '+response.status);
  const {message:data}=await response.json();
  if(doiKey(data?.DOI)!==doi)throw Error('返回的 DOI 与本地不一致');
  const fields={};
  const clean=v=>typeof v==='string'?v.replace(/<[^>]*>/g,'').trim().slice(0,500):'';
  if(!m.publicationTitle&&clean(data['container-title']?.[0]))fields.publicationTitle=clean(data['container-title'][0]);
  const year=data.published?.['date-parts']?.[0]?.[0];
  if(!m.date&&!m.year&&/^\d{4}$/.test(String(year)))fields.date=String(year);
  if(!m.creators?.length&&!m.authors&&Array.isArray(data.author)){
    const authors=data.author.slice(0,150).map(a=>({firstName:clean(a.given),lastName:clean(a.family||a.name),creatorType:'author'})).filter(a=>a.lastName);
    if(authors.length)fields.creators=authors;
  }
  return {title:clean(data.title?.[0]),doi,fields};
}

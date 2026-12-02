import {extraProviders,SEARCH_PROVIDERS} from './literature-extra.mjs';
export {SEARCH_PROVIDERS};
export const LITERATURE_SITES=[
  {id:'pubmed',name:'PubMed',home:'https://pubmed.ncbi.nlm.nih.gov/',parameter:'term'},
  {id:'europepmc',name:'Europe PMC',home:'https://europepmc.org/search',parameter:'query'},
  {id:'crossref',name:'Crossref',home:'https://search.crossref.org/',parameter:'q'},
  {id:'arxiv',name:'arXiv',home:'https://arxiv.org/search/',parameter:'query',extra:{searchtype:'all'}},
  {id:'scholar',name:'Google Scholar',home:'https://scholar.google.com/scholar',parameter:'q'},
  {id:'semantic',name:'Semantic Scholar',home:'https://www.semanticscholar.org/search',parameter:'q'},
  {id:'openalex',name:'OpenAlex',home:'https://openalex.org/works',parameter:'search'},
  {id:'cnki',name:'中国知网',home:'https://kns.cnki.net/kns8s/defaultresult/index',parameter:'kw'},
  {id:'wanfang',name:'万方',home:'https://s.wanfangdata.com.cn/paper',parameter:'q'},
];
export function searchQuery(value){if(typeof value!=='string'||!value.trim()||value.length>1000)throw new Error('请输入 1–1000 字的文献检索词。');return value.trim();}
export function externalUrl(value){let u;try{u=new URL(value);}catch{throw new Error('文献链接格式不正确。');}if(u.protocol!=='https:'||u.username||u.password||value.length>4096)throw new Error('仅支持 HTTPS 文献链接。');return u.href;}
export function literatureUrl(site,query){const s=LITERATURE_SITES.find(x=>x.id===site);if(!s)throw new Error('请选择支持的文献网站。');const u=new URL(s.home);u.searchParams.set(s.parameter,searchQuery(query));for(const [k,v] of Object.entries(s.extra??{}))u.searchParams.set(k,v);return u.href;}
const clean=(value,max=3000)=>String(value??'').replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\s+/g,' ').trim().slice(0,max);
export function exactDoi(query){
  const value=String(query??'').trim().replace(/^doi\s*[:：]\s*/i,'');
  if(/^https?:\/\/(?:dx\.)?doi\.org\//i.test(value)){
    try{return exactDoi(decodeURIComponent(new URL(value).pathname.slice(1)));}catch{return '';}
  }
  return /^10\.\d{4,9}\/[^\s<>"?#]+$/i.test(value)?value.toLowerCase():'';
}
export const paperIdentity=p=>p.doi?'doi:'+p.doi.trim().toLowerCase():'title:'+p.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
export function mergePaper(map,p){
  let key=paperIdentity(p),previous=map.get(key);
  if(!previous){const title=paperIdentity({...p,doi:''});const match=[...map.entries()].find(([,other])=>paperIdentity({...other,doi:''})===title&&(!other.doi||!p.doi));if(match){[key,previous]=match;}}
  if(!previous){map.set(key,p);return;}
  const providers=[...new Set([previous.provider,p.provider].flatMap(v=>String(v??'').split(' / ')).filter(Boolean))];
  map.set(key,{...previous,doi:previous.doi||p.doi,abstract:previous.abstract||p.abstract,journal:previous.journal||p.journal,published:previous.published||p.published,issn:[...new Set([previous.issn,p.issn].filter(Boolean))].join(', '),provider:providers.join(' / ')});
}
export function normalizePaper(p){
  if(!p||typeof p!=='object'||!clean(p.title,500))throw new Error('文献信息不完整。');
  const url=externalUrl(p.url);
  return {kind:'external',title:clean(p.title,500),authors:clean(p.authors,800),year:clean(p.year,12),doi:clean(p.doi,250),url,abstract:clean(p.abstract,3000),provider:clean(p.provider,100),journal:clean(p.journal,300),published:clean(p.published,20),issn:clean(p.issn,100),impactFactor:null};
}
export function literatureFailure(provider,error){
  const status=error?.status??Number(/^HTTP (\d{3})$/.exec(error?.message??'')?.[1]);
  let reason='暂时无法连接，请检查网络或系统代理';
  if(status===429)reason='服务限流（HTTP 429），请稍后重试';
  else if(status===401||status===403)reason=`服务拒绝访问（HTTP ${status}）`;
  else if(status>=500)reason=`服务暂时异常（HTTP ${status}），请稍后重试`;
  else if(status)reason=`请求失败（HTTP ${status}）`;
  else if(error?.name==='TimeoutError'||/timeout|timed out/i.test(error?.message??''))reason='请求超时，请稍后重试';
  else if(error instanceof SyntaxError||/返回格式|摘要索引/.test(error?.message??''))reason='返回数据格式异常';
  return `${provider}：${reason}。可使用下方网站入口继续检索。`;
}
export async function searchLiterature(query,fetcher=fetch,options={}){
  query=searchQuery(query);
  const doi=exactDoi(query);
  const limit=Math.min(50,Math.max(1,Number(options.limit)||8)),next={...options.next,crossrefOffset:options.offset??0,europePmcCursor:options.cursorMark??'*'};
  const crossref=new URL('https://api.crossref.org/works');crossref.searchParams.set('query.bibliographic',query);crossref.searchParams.set('rows',String(limit));crossref.searchParams.set('offset',String(options.offset??0));crossref.searchParams.set('select','DOI,title,author,published,container-title,abstract,type,ISSN');
  const filters=[];if(options.fromDate)filters.push('from-pub-date:'+options.fromDate);if(options.toDate)filters.push('until-pub-date:'+options.toDate);if(filters.length)crossref.searchParams.set('filter',filters.join(','));
  const pmc=new URL('https://www.ebi.ac.uk/europepmc/webservices/rest/search');const pmcTerm=doi?'DOI:"'+doi+'"':query;
  pmc.searchParams.set('query',options.fromDate||options.toDate?`(${pmcTerm}) AND FIRST_PDATE:[${options.fromDate||'1900-01-01'} TO ${options.toDate||'3000-12-31'}]`:pmcTerm);pmc.searchParams.set('format','json');pmc.searchParams.set('pageSize',String(limit));pmc.searchParams.set('resultType','core');pmc.searchParams.set('cursorMark',options.cursorMark??'*');
  if(doi){
    crossref.pathname='/works/'+encodeURIComponent(doi);
    crossref.search='';
  }
  const providers=[{name:'Crossref',url:crossref,notFoundIsEmpty:!!doi,parse:data=>{
    if(!data?.message||(!doi&&!Array.isArray(data.message.items)))throw new Error('Crossref 返回格式不正确');
    next.crossrefOffset=(options.offset??0)+limit;
    return (doi?[data.message]:data.message.items).map(p=>({title:p.title?.[0],authors:(p.author??[]).slice(0,10).map(a=>[a.given,a.family].filter(Boolean).join(' ')).join(', '),year:p.published?.['date-parts']?.[0]?.[0],published:p.published?.['date-parts']?.[0]?.map((n,i)=>i?String(n).padStart(2,'0'):n).join('-'),journal:p['container-title']?.[0],issn:p.ISSN?.join(', '),doi:p.DOI,url:p.DOI?'https://doi.org/'+encodeURI(p.DOI):'',abstract:p.abstract,provider:'Crossref'}));}},
    {name:'Europe PMC',url:pmc,parse:data=>{
      if(!Array.isArray(data?.resultList?.result))throw new Error('Europe PMC 返回格式不正确');
      next.europePmcCursor=data.nextCursorMark??options.cursorMark??'*';return data.resultList.result.map(p=>({title:p.title,authors:p.authorString,year:p.pubYear,published:p.firstPublicationDate,journal:p.journalInfo?.journal?.title??p.journalTitle,issn:p.journalInfo?.journal?.issn??p.journalIssn,doi:p.doi,url:p.doi?'https://doi.org/'+encodeURI(p.doi):'https://europepmc.org/article/'+encodeURIComponent(p.source??'MED')+'/'+encodeURIComponent(p.id),abstract:p.abstractText,provider:'Europe PMC'}));}}];
  async function read(url,signal,json=true,notFoundIsEmpty=false){
    const response=await fetcher(url,{headers:{Accept:json?'application/json':'application/atom+xml','User-Agent':'Congdu (academic literature search)'},signal,redirect:'error',credentials:'omit'});
    if(notFoundIsEmpty&&response.status===404)return null;
    if(!response.ok)throw Object.assign(new Error('HTTP '+response.status),{status:response.status});
    const raw=await response.text();if(raw.length>8*1024*1024)throw new Error('返回内容过大');
    return json?JSON.parse(raw):raw;
  }
  providers.push(...extraProviders(query,limit,{...options,doi},next,read));
  const selected=options.providers?providers.filter(p=>options.providers.includes(p.name)):providers;
  const results=await Promise.allSettled(selected.map(async p=>{
    const signals=[AbortSignal.timeout(options.timeoutMs??22000)];if(options.signal)signals.push(options.signal);
    const signal=AbortSignal.any(signals);
    options.onProgress?.({provider:p.name,status:'running'});
    try{
      const data=p.run?await p.run(signal):await read(p.url.href,signal,true,p.notFoundIsEmpty);
      const items=p.run?data:data===null&&p.notFoundIsEmpty?[]:p.parse(data);
      const papers=items.flatMap(item=>{
        try{
          const paper=normalizePaper(item);
          if(doi&&exactDoi(paper.doi)!==doi)return [];
          return [paper];
        }catch{return [];}
      });
      options.onProgress?.({provider:p.name,status:'completed',papers});return papers;
    }catch(error){if(!options.signal?.aborted)options.onProgress?.({provider:p.name,status:'failed',warning:literatureFailure(p.name,error)});throw error;}
  }));
  const warnings=[],byKey=new Map();
  results.forEach((result,index)=>{if(result.status==='rejected'){warnings.push(literatureFailure(selected[index].name,result.reason));return;}for(const p of result.value)mergePaper(byKey,p);});
  const papers=[...byKey.values()];
  if(options.signal?.aborted)throw new Error('操作已取消。');
  if(warnings.length===selected.length)throw new Error(warnings.join('\n'));
  return {papers,warnings,query,next,providers:selected.map(p=>p.name)};
}

// Public metadata adapters. No model credentials are sent to these services.
export const SEARCH_PROVIDERS=['Crossref','Europe PMC','PubMed','arXiv','Semantic Scholar','OpenAlex'];
const decode=s=>String(s??'').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,'$1').replace(/<[^>]*>/g,' ').replace(/&#(x[\da-f]+|\d+);/gi,(_,n)=>{const v=n[0].toLowerCase()==='x'?parseInt(n.slice(1),16):Number(n);return v<=0x10ffff?String.fromCodePoint(v):'';}).replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&amp;/g,'&').replace(/\s+/g,' ').trim();
const tag=(s,name)=>decode(new RegExp('<'+name+'(?:\\s[^>]*)?>([\\s\\S]*?)</'+name+'>','i').exec(s)?.[1]);
const url=(base,params)=>{const u=new URL(base);for(const [k,v] of Object.entries(params))if(v!==undefined&&v!=='')u.searchParams.set(k,String(v));return u.href;};
function abstract(index){if(!index||typeof index!=='object')return '';const words=[];for(const [word,positions] of Object.entries(index))for(const i of Array.isArray(positions)?positions:[])if(Number.isInteger(i)&&i>=0&&i<10000)words[i]=word;return words.join(' ');}
export function extraProviders(query,limit,options,next,read){
 const state=options.next??{},start=state.pubmedOffset??options.offset??0;
 const range=options.fromDate||options.toDate,doi=options.doi;
 const arxivId=doi?.match(/^10\.48550\/arxiv\.(.+)$/)?.[1];
 return [
  {name:'PubMed',run:async signal=>{
   const base='https://eutils.ncbi.nlm.nih.gov/entrez/eutils/';
   const data=await read(url(base+'esearch.fcgi',{db:'pubmed',term:doi?doi+'[AID]':query,retmode:'json',retmax:limit,retstart:start,...(range?{datetype:'pdat',mindate:options.fromDate?.replaceAll('-','/')||'1900/01/01',maxdate:options.toDate?.replaceAll('-','/')||'3000/12/31'}:{})}),signal);
   const ids=data.esearchresult?.idlist;if(!Array.isArray(ids))throw new Error('PubMed 返回格式不正确');
   if(!ids.length){next.pubmedOffset=start;return [];}
   const details=await read(url(base+'esummary.fcgi',{db:'pubmed',id:ids.join(','),retmode:'json'}),signal);
   if(!details.result)throw new Error('PubMed 摘要索引不可用');
   next.pubmedOffset=start+ids.length;
   return ids.map(id=>{const p=details.result[id]??{},doi=p.articleids?.find(x=>x.idtype==='doi')?.value;return {title:p.title,authors:p.authors?.map(a=>a.name).join(', '),year:/\d{4}/.exec(p.pubdate??'')?.[0],published:/^\d{4}-\d{2}-\d{2}/.exec(p.sortpubdate?.replaceAll('/','-')??'')?.[0],journal:p.fulljournalname||p.source,issn:[p.issn,p.essn].filter(Boolean).join(', '),doi,url:doi?'https://doi.org/'+doi:'https://pubmed.ncbi.nlm.nih.gov/'+id+'/',provider:'PubMed'};});
  }},
  ...(!doi||arxivId?[{name:'arXiv',run:async signal=>{
   const offset=state.arxivOffset??options.offset??0;
   const terms=query.match(/[\p{L}\p{N}]+/gu)??[];
   let search=terms.map(t=>'all:'+t).join(' AND ');
   if(range)search+=' AND submittedDate:['+(options.fromDate||'1900-01-01').replaceAll('-','')+'0000 TO '+(options.toDate||'3000-12-31').replaceAll('-','')+'2359]';
   const xml=await read(url('https://export.arxiv.org/api/query',{search_query:arxivId?'':search,id_list:arxivId,start:offset,max_results:limit,sortBy:'relevance'}),signal,false);
   if(!/<feed\b/.test(xml)||/<title>Error<\/title>/.test(xml))throw new Error('arXiv 返回格式不正确');
   const entries=[...xml.matchAll(/<entry\b[^>]*>([\s\S]*?)<\/entry>/g)].map(m=>m[1]);next.arxivOffset=offset+entries.length;
   return entries.map(p=>({title:tag(p,'title'),abstract:tag(p,'summary'),authors:[...p.matchAll(/<author\b[^>]*>([\s\S]*?)<\/author>/g)].map(m=>tag(m[1],'name')).join(', '),year:tag(p,'published').slice(0,4),published:tag(p,'published').slice(0,10),journal:tag(p,'arxiv:journal_ref')||'arXiv（预印本）',doi:doi||tag(p,'arxiv:doi'),url:tag(p,'id').replace(/^http:/,'https:'),provider:'arXiv'}));
  }}]:[]),
  {name:'Semantic Scholar',run:async signal=>{
   const offset=state.semanticOffset??options.offset??0;
   const fields='title,authors,year,externalIds,url,abstract,publicationDate,journal';
   const base='https://api.semanticscholar.org/graph/v1/paper/';
   const data=doi
     ?await read(url(base+encodeURIComponent('DOI:'+doi),{fields}),signal,true,true)
     :await read(url(base+'search',{query,limit,offset,fields,...(range?{publicationDateOrYear:(options.fromDate||'')+':'+(options.toDate||'')}:{})}),signal);
   const rows=doi?(data?[data]:[]):data?.data;
   if(!Array.isArray(rows))throw new Error('Semantic Scholar 返回格式不正确');next.semanticOffset=data?.next??offset+rows.length;
   return rows.map(p=>({title:p.title,authors:p.authors?.map(a=>a.name).join(', '),year:p.year,published:p.publicationDate,journal:p.journal?.name,doi:p.externalIds?.DOI,url:p.url||'https://www.semanticscholar.org/paper/'+p.paperId,abstract:p.abstract,provider:'Semantic Scholar'}));
  }},
  {name:'OpenAlex',run:async signal=>{
   const page=state.openalexPage??Math.floor((options.offset??0)/limit)+1;
   const filters=doi?['doi:https://doi.org/'+doi]:[];if(options.fromDate)filters.push('from_publication_date:'+options.fromDate);if(options.toDate)filters.push('to_publication_date:'+options.toDate);
   const data=await read(url('https://api.openalex.org/works',{search:doi?'':query,per_page:limit,page,filter:filters.join(',')}),signal);
   if(!Array.isArray(data.results))throw new Error('OpenAlex 返回格式不正确');next.openalexPage=page+1;
   return data.results.map(p=>({title:p.title||p.display_name,authors:p.authorships?.map(a=>a.author?.display_name).filter(Boolean).join(', '),year:p.publication_year,published:p.publication_date,journal:p.primary_location?.source?.display_name,issn:p.primary_location?.source?.issn?.join(', '),doi:p.doi?.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i,''),url:p.doi||p.primary_location?.landing_page_url||p.id,abstract:abstract(p.abstract_inverted_index),provider:'OpenAlex'}));
  }}
 ];
}

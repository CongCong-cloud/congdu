/** Current-paper overview sampling. All excerpts are contiguous slices from
 * real local blocks/captions, carrying original block/page IDs. No model
 * calls and no external retrieval. Sections are labels, not claims. */
export const READING_COVERAGE_LIMIT=8000;
export const READING_COVERAGE_MAX_SOURCES=10;
const maxExcerpt=2000;
const cleanHeading=s=>String(s||'').trim().replace(/^\d+(?:\.\d+)*\.?\s+/,'').replace(/[:：]\s*$/,'').replace(/\s+/g,' ').toLowerCase();
function categoryFor(s){
 const h=cleanHeading(s);
 if(/^(?:abstract|summary|摘要|概要)$/.test(h))return 'abstract';
 if(/^(?:introduction|background|引言|前言|研究背景)$/.test(h))return 'intro';
 if(/^(?:materials? (?:and|&) methods?|methods? (?:and|&) materials?|experimental(?: section| procedures?)?|methods?|methodology|materials? and experimental methods?|材料与方法|材料和方法|方法|实验方法)$/.test(h))return 'methods';
 if(/^(?:results? (?:and|&) discussion|results? and conclusions?|结果与讨论|结果和讨论)$/.test(h))return 'resultsDiscussion';
 if(/^(?:results?|findings|研究结果|结果)$/.test(h))return 'results';
 if(/^(?:discussion|讨论)$/.test(h))return 'discussion';
 if(/^(?:conclusions?|concluding remarks|结论|总结)$/.test(h))return 'conclusion';
 if(/^(?:references|bibliography|literature cited|supplementary (?:materials?|information)|author contributions?|acknowledg(?:e)?ments?|funding|conflicts? of interests?|competing interests?|data availability(?: statement)?|ethics statement|参考文献|致谢|补充材料|利益冲突|数据可用性|作者贡献|基金资助)$/.test(h))return 'end';
 return null;
}
const labels={abstract:'摘要',abstractCandidate:'首页摘要候选（无独立标题）',intro:'引言/研究背景',methods:'材料与方法',results:'结果',resultsDiscussion:'结果与讨论',discussion:'讨论',conclusion:'结论',caption:'图表题注',unclassified:'未标注章节片段'};
function captionText(b){
 const c=String(b.caption||'').trim();
 if((b.kind==='figure'||b.kind==='table')&&c.length>12)return c;
 const s=String(b.text||'').trim();
 if(b.kind==='text'&&/^(?:fig(?:ure)?\.?|table|图|表)\s*[sS]?\d+[a-z]?\s*(?:[|.:：]|[–—])\s*/iu.test(s)&&s.length>20)return s;
 return '';
}
/** Whole paper, not a particular section/term or a literature-search task.
 * A manual request for external comparison follows the old search flow. */
export function asksForWholePaper(question){
 const q=String(question||'').trim();
 if(!q)return false;
 const localOnly=/(?:不(?:要|必|用|需要)?联网|不发起在线检索|只(?:根据|用)当前论文|仅(?:根据|用)当前论文|offline)/i.test(q);
 if(!localOnly&&/(?:联网(?:查|检索|搜索)|检索.{0,18}(?:最新|近[一二三四五六七八九十0-9]+年|篇文献)|search the web|latest literature)/i.test(q))return false;
 if(/(?:检索提纲|检索策略|纳排标准|主题.{0,8}时间线|文献综述|综述提纲|100\s*[+篇])/.test(q))return false;
 if(/(?:全文|全篇|整篇|全文章节|整体)(?:论文|文章)?(?:的)?(?:总结|概括|梳理|解读|精读|学习|分析|大纲)|(?:总结|概括|梳理|解读|精读)(?:一下)?(?:这篇)?(?:全文|全篇|整篇论文)|(?:summari[sz]e|overview of|outline of)\s+(?:the |this |entire |whole )*(?:paper|article|study)(?:[.!?]|$)/i.test(q))return true;
 if(/(?:总结|概括|梳理|概述)(?:一下)?(?:本篇论文|这篇论文|该论文|本文|论文)(?:[。！？!?]|$)/.test(q))return true;
 if(/(?:这篇论文|本文|该论文|本篇论文|论文).{0,24}(?:章节大纲|学习指南|常见问题|阅读指南|关键结论拆成|核心科学问题.{0,35}主要发现)|(?:总结论文|梳理论文大纲|生成学习指南|常见问题解答|拆解证据链与关键对照)/.test(q))return true;
 return false;
}
function takePrefix(text,n){
 if(text.length<=n)return text;
 // Choose a real end-of-sentence or word boundary near budget; never add
 // synthetic ellipses or author a paraphrase. Avoid splitting surrogate pairs.
 let end=n;
 for(let p=n-1;p>=Math.max(0,n-100);p--){
  if(/[。！？；!?]/.test(text[p])||text[p]==='.'&&/\s/.test(text[p+1]||'')){end=p+1;break;}
 }
 if(end===n&&/[A-Za-z0-9]/.test(text[end-1]||'')&&/[A-Za-z0-9]/.test(text[end]||'')){const space=text.lastIndexOf(' ',end);if(space>n-80)end=space;}
 if(end===n&&/[\uD800-\uDBFF]/.test(text[end-1]||''))end--;
 return text.slice(0,end).trimEnd();
}
function candidateGroups(blocks){
 const buckets=new Map(),all=[];
 let section='unclassified',afterTitle=false,terminated=false,seenHeading=false;
 const beforeIntro=[];let firstIntro=-1;
 const add=(b,index,role,text)=>{
  if(!b.id||!Number.isInteger(b.page)||!text.trim())return;
  const e={block_id:b.id,page:b.page,role,text:text.trim(),index};
  if(!buckets.has(role))buckets.set(role,[]);
  buckets.get(role).push(e);all.push(e);
 };
 for(const [index,b] of blocks.entries()){
  if(b.repeat||b.kind==='publication-note')continue;
  const value=String(b.text||'').trim();
  if(b.kind==='title'){afterTitle=true;continue;}
  const marker=categoryFor(value);
  if(marker&&(b.kind==='heading'||(b.kind==='text'&&value.length<=70))){
   if(marker==='end'){terminated=true;break;}
   section=marker;seenHeading=true;
   if(marker==='intro'&&firstIntro<0)firstIntro=index;
   continue;
  }
  if(terminated)break;
  const cap=captionText(b);
  if(cap){add(b,index,'caption',cap);continue;}
  if(b.kind!=='text'||value.length<90)continue;
  // Homepage abstract often has no heading in PDF text extraction.
  // Restrict the candidate to the title/first introduction region and
  // identify it explicitly as a candidate, not an actual labeled section.
  if(afterTitle&&!seenHeading&&b.page===1&&value.length>=220&&!/^(?:keywords?|doi|correspondence|received|accepted|published|作者|关键词)\b/i.test(value))beforeIntro.push({b,index,text:value});
  add(b,index,section,value);
 }
 if(!buckets.has('abstract')&&firstIntro>=0&&beforeIntro.length){
  const e=beforeIntro.sort((a,b)=>b.text.length-a.text.length||a.index-b.index)[0];
  const selected=all.find(x=>x.block_id===e.b.id);
  if(selected){selected.role='abstractCandidate';buckets.set('abstractCandidate',[selected]);const unknown=buckets.get('unclassified')||[];buckets.set('unclassified',unknown.filter(x=>x!==selected));}
 }
 return {buckets,all};
}
function sample(items,count){
 if(!items?.length||count<1)return [];
 if(count===1)return [items.reduce((best,cur)=>cur.text.length>best.text.length?cur:best,items[0])];
 // Select each spatial band independently, so a long opening paragraph
 // cannot crowd out later methods/results. Return in original order.
 const available=Math.min(count,items.length),selected=[];
 for(let k=0;k<available;k++){
  const band=items.slice(Math.floor(k*items.length/available),Math.floor((k+1)*items.length/available));
  selected.push(band.reduce((best,cur)=>cur.text.length>best.text.length?cur:best,band[0]));
 }
 return selected;
}
export function localSourceContext(s){
 return '['+s.id+'] 本地全文片段 《'+s.title+'》第 '+s.page+' 页'+(s.section?' · '+s.section:'')+'\n'+s.text;
}
export function selectReadingCoverage(blocks,doc,limit=READING_COVERAGE_LIMIT){
 limit=Math.max(0,Math.min(READING_COVERAGE_LIMIT,Math.floor(limit)));
 const {buckets,all}=candidateGroups(blocks);
 const major=['abstract','abstractCandidate','intro','methods','results','resultsDiscussion','discussion','conclusion','caption'];
 let selected=[];
 for(const role of major){const items=buckets.get(role);if(items?.length)selected.push(...sample(items,1));}
 // Allocate remaining seats in scientifically useful bands. Retain the
 // originally identified role even when the section is incomplete.
 const extras=['resultsDiscussion','results','discussion','methods','caption','resultsDiscussion','results','unclassified'];
 for(const role of extras){
  if(selected.length>=READING_COVERAGE_MAX_SOURCES)break;
  const group=buckets.get(role)||[],current=selected.filter(s=>s.role===role).length;
  if(group.length<=current)continue;
  const choices=sample(group,current+1),without=selected.filter(s=>s.role!==role);
  selected=[...without,...choices];
 }
 if(selected.length<3){
  const used=new Set(selected.map(s=>s.block_id));
  selected.push(...sample(all.filter(s=>!used.has(s.block_id)),Math.min(3-selected.length,READING_COVERAGE_MAX_SOURCES-selected.length)));
 }
 selected=[...new Map(selected.map(s=>[s.block_id,s])).values()].sort((a,b)=>a.index-b.index).slice(0,READING_COVERAGE_MAX_SOURCES);
 const title=String(doc.title||'').slice(0,300);
 function skeleton(e,i){return {id:i+1,kind:'local',doc_id:doc.id,block_id:e.block_id,title,page:e.page,section:labels[e.role],text:''}}
 // Full serialized evidence (labels/IDs/page/title/separators included)
 // fits the prior 4 x 2000-character local-focused budget.
 while(selected.length&&selected.reduce((sum,e,i)=>sum+localSourceContext(skeleton(e,i)).length+2,0)+selected.length*60>limit)selected.pop();
 const headers=selected.reduce((sum,e,i)=>sum+localSourceContext(skeleton(e,i)).length+2,0);
 let available=Math.max(0,limit-headers);
 const lengths=selected.map(e=>Math.min(maxExcerpt,e.text.length));
 const budgets=selected.map(()=>0);
 // Water filling: reserve equal room for each section, then redistribute
 // unused budget from shorter captions/sections to longer real passages.
 while(available>0){
  const open=budgets.map((x,i)=>x<lengths[i]?i:-1).filter(i=>i>=0);
  if(!open.length)break;
  const share=Math.max(1,Math.floor(available/open.length));let consumed=0;
  for(const i of open){const take=Math.min(lengths[i]-budgets[i],share,available-consumed);if(take>0){budgets[i]+=take;consumed+=take;}if(consumed===available)break;}
  if(!consumed)break;available-=consumed;
 }
 const out=selected.map((e,i)=>({...skeleton(e,i),text:takePrefix(e.text,budgets[i])})).filter(s=>s.text);
 return {sources:out.map(({id,...s})=>s),sections:[...new Set(out.map(s=>s.section))],characters:out.map(localSourceContext).join('\n\n').length,limit};
}

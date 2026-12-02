import {AnswerBody} from './AnswerBody';
import {useEffect,useRef,useState} from 'react';
import {Search,Sparkles,Send,LoaderCircle,FileText,ArrowUpRight,Plus,X,MessageSquare,Globe,Download} from 'lucide-react';
import {api,type Paper,type Settings,type ResearchAnswerLink} from './types';
import {JcrImport} from './JcrImport';
import {jifLabel,eligibilityLabel,type Jif} from './jcr';

type ExternalPaper={kind:'external';title:string;authors:string;year:string;doi:string;url:string;abstract:string;provider:string;journal?:string;published?:string;issn?:string;jif?:Jif};
type Source={id?:number;kind?:'local'|'external';doc_id?:string;title:string;page?:number;text?:string;url?:string;abstract?:string;authors?:string;year?:string;doi?:string;provider?:string;journal?:string;published?:string;issn?:string;jif?:Jif};
type SearchContext={query?:string;count?:number;fromDate?:string;toDate?:string;minImpactFactor?:number;warnings?:string[];searchedAt?:string;providers?:string[];providerStates?:Record<string,{status:string;count:number;warning?:string}>;metricSummary?:{year:number|null;pass:number;fail:number;pending:number}};
const toPaper=(s:Source):ExternalPaper=>({...s,kind:'external',title:s.title,authors:s.authors??'',year:s.year??'',doi:s.doi??'',url:s.url!,abstract:s.abstract??'',provider:s.provider??''});
const paperKey=(p:Pick<ExternalPaper,'doi'|'url'>)=>p.doi.trim().toLowerCase().replace(/^https?:\/\/(?:dx\.)?doi\.org\//,'')||p.url;

function SearchAudit({search,running=false}:{search:SearchContext;running?:boolean}){
  return <details className="research-online-audit" open={running||undefined}>
    <summary>本轮联网检索 · {search.count??0} 条新候选文献</summary>
    <p>检索词 <strong>{search.query}</strong></p>
    {search.fromDate&&<p>发表日期 {search.fromDate} 至 {search.toDate}</p>}
    {search.minImpactFactor&&<p>影响因子 ≥ {search.minImpactFactor}</p>}
    <ul className="research-provider-list">{Object.entries(search.providerStates??{}).map(([name,state])=>
      <li key={name}><strong>{name}</strong><span>{state.status==='running'?(running?'检索中':'未完成'):state.status==='completed'?`返回 ${state.count} 条`:'检索失败'}</span></li>
    )}</ul>
    {search.warnings?.map(w=><p className="research-search-warning" key={w}>{w}</p>)}
  </details>;
}

function TurnPapers({sources,selected,save,add,follow,open,asking}:{sources:Source[];selected:ExternalPaper[];save:(papers:ExternalPaper[])=>Promise<boolean>;add:(paper:ExternalPaper)=>void;follow:(papers:ExternalPaper[])=>void;open:(paper:ExternalPaper)=>void;asking:boolean}){
  const [checked,setChecked]=useState<string[]>([]),[busy,setBusy]=useState(false),[saved,setSaved]=useState<string[]>([]);
  const unique=new Map<string,{paper:ExternalPaper;ids:number[]}>();
  for(const source of sources){
    if(source.kind!=='external'||!source.url)continue;
    const paper=toPaper(source),key=paperKey(paper),prior=unique.get(key);
    if(prior){if(source.id!==undefined)prior.ids.push(source.id);continue;}
    unique.set(key,{paper,ids:source.id===undefined?[]:[source.id]});
  }
  if(!unique.size)return null;
  const entries=[...unique],picked=entries.filter(([key])=>checked.includes(key)).map(([,entry])=>entry.paper);
  async function importPapers(papers:ExternalPaper[]){
    setBusy(true);
    try{if(await save(papers))setSaved(current=>[...new Set([...current,...papers.map(paperKey)])]);}
    finally{setBusy(false);}
  }
  return <details className="research-turn-sources research-turn-papers">
    <summary>{entries.length} 篇候选文献</summary>
    <div className="research-paper-actions">
      <label><input type="checkbox" checked={picked.length===entries.length} onChange={e=>setChecked(e.target.checked?entries.map(([key])=>key):[])}/>全选</label>
      <button className="button secondary small" disabled={busy||!picked.length} onClick={()=>importPapers(picked)}>保存所选条目</button>
      <button className="button secondary small" disabled={asking||!picked.length||picked.length>6} onClick={()=>follow(picked)}>追问所选（最多 6 篇）</button>
    </div>
    <p className="retrieval-note">保存条目将记录题录和链接。可在文献库中尝试下载 PDF。</p>
    {entries.map(([key,{paper,ids}])=><article className="literature-result" key={key}>
      <label className="research-paper-title"><input type="checkbox" checked={checked.includes(key)} onChange={e=>setChecked(current=>e.target.checked?[...current,key]:current.filter(id=>id!==key))}/><strong>{ids.map(id=>`[${id}]`).join(' ')} {paper.title}</strong></label>
      <p className="literature-metadata">{[paper.journal,paper.published||paper.year,paper.provider,jifLabel(paper.jif),paper.jif&&eligibilityLabel(paper.jif)].filter(Boolean).join(' · ')}</p>
      {paper.doi&&<p className="literature-metadata">DOI {paper.doi}</p>}
      {paper.abstract&&<details><summary>摘要</summary><p>{paper.abstract}</p></details>}
      <footer>
        <button className="text-button" onClick={()=>open(paper)}>打开来源<ArrowUpRight size={12}/></button>
        <button className="text-button" onClick={()=>follow([paper])} disabled={asking}>追问</button>
        <button className="text-button" onClick={()=>add(paper)} disabled={asking||selected.some(p=>paperKey(p)===key)}>{selected.some(p=>paperKey(p)===key)?'已引用':'引用到下轮'}</button>
        <button className="button secondary small" disabled={busy||saved.includes(key)} onClick={()=>importPapers([paper])}>{saved.includes(key)?'已保存':'保存条目'}</button>
      </footer>
    </article>)}
  </details>;
}
type Trace={step:number;name:string;args:Record<string,unknown>;output:string;at:string};
type Change={id:string;conversation_id:string;turn_id:string;kind:'write'|'command';path:string;mode:string;before:string;after:string;command:string;status:string;created:string};
const TOOL_LABELS:Record<string,string>={list_docs:'查文献列表',read_doc:'读文献正文',search_docs:'在文献库检索',list_files:'列目录',read_file:'读文件',search_vault:'在笔记库检索',propose_write:'改写文件（待确认）',run_command:'执行命令'};
const parseTrace=(turn:Turn):Trace[]=>{
  const raw=turn.trace;
  if(!raw)return [];
  if(Array.isArray(raw))return raw;
  try{const parsed=JSON.parse(raw);return Array.isArray(parsed)?parsed:[];}catch{return [];}
};
type Turn={id:string;question:string;answer:string;sources:Source[];method:string;search?:SearchContext;trace?:Trace[]|string;changes?:string[]|string};
type Job={id:string;request_id:string;question:string;status:string;stage:string;error:string;prepared:boolean;sources:Source[];search:SearchContext;events:{status:string;stage:string;detail:string;created:string}[]};
type Conversation={id:string;title:string;turns:Turn[];jobs:Job[]};
const STAGES:Record<string,string>={starting:'任务已保存',planning:'生成检索词',searching:'检索文献来源',evidence:'保存文献证据',answering:'生成回答',completed:'已完成'};
const STATUSES:Record<string,string>={running:'处理中',failed:'处理失败',cancelled:'已取消',interrupted:'上次未完成'};
type ConversationOption={id:string;title:string;turns:number};
type ExportMeta={query:string;searchedAt:string;fromDate:string;toDate:string;providers:string[]};
const EXPORT_LABELS={csv:'CSV',bibtex:'BibTeX',ris:'RIS'} as const;
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const SUGGESTIONS=['帮我找这个主题的代表性论文','这几篇论文的研究方法有什么差异？','把文献库里的核心结论归纳成一页笔记','我应该怎样检索这个课题的相关文献？'];
const errorText=(e:unknown)=>e instanceof Error?e.message:'操作失败，请重试。';

export function Research({papers,settings,onSettings,onOpenSource,notify,jump,onJumpHandled}:{papers:Paper[];settings:Settings|null;jump?:ResearchAnswerLink|null;onJumpHandled:()=>void;onSettings:()=>void;onOpenSource:(docId:string,page:number)=>void;notify:(message:string,error?:boolean)=>void}){
  const [conversations,setConversations]=useState<ConversationOption[]>([]),[conversation,setConversation]=useState<Conversation|null>(null),[loading,setLoading]=useState(true);
  const [question,setQuestion]=useState(''),[pending,setPending]=useState(''),[asking,setAsking]=useState(false),[askError,setAskError]=useState('');
  const [query,setQuery]=useState(''),[searchMode,setSearchMode]=useState<'online'|'local'>('online'),[searching,setSearching]=useState(false),[searchError,setSearchError]=useState('');
  const [providerProgress,setProviderProgress]=useState<Record<string,{status:string;count?:number}>>({});
  const [searchStopped,setSearchStopped]=useState(false);
  const [results,setResults]=useState<ExternalPaper[]|null>(null),[matches,setMatches]=useState<Source[]|null>(null),[warnings,setWarnings]=useState<string[]>([]),[selected,setSelected]=useState<ExternalPaper[]>([]),[sites,setSites]=useState<{id:string;name:string}[]>([]);
  const [onlyEligible,setOnlyEligible]=useState(false),[ifMinimum,setIfMinimum]=useState<number|null>(null);
  const [exporting,setExporting]=useState(''),[exportMeta,setExportMeta]=useState<ExportMeta|null>(null);
  const [jobs,setJobs]=useState<Job[]>([]);
  const [online,setOnline]=useState(()=>{try{return localStorage.getItem('congdu.researchOnline')!=='off';}catch{return true;}});
  useEffect(()=>{try{localStorage.setItem('congdu.researchOnline',online?'on':'off');}catch{}},[online]);
  const [agentMode,setAgentMode]=useState(()=>{try{return localStorage.getItem('congdu.agentMode')==='on';}catch{return false;}});
  useEffect(()=>{try{localStorage.setItem('congdu.agentMode',agentMode?'on':'off');}catch{}},[agentMode]);
  const [changeList,setChangeList]=useState<Change[]>([]),[changeBusy,setChangeBusy]=useState('');
  useEffect(()=>{void loadChanges();},[]);
  const live=useRef(true),request=useRef<string|null>(null),sequence=useRef(0),log=useRef<HTMLDivElement>(null),askLock=useRef(false),searchRequest=useRef<string|null>(null);
  useEffect(()=>{
    live.current=true;
    (async()=>{try{const list=await api<ConversationOption[]>('researchConversations');if(!live.current)return;let remembered='';try{remembered=localStorage.getItem('congdu.researchConversation')??'';}catch{}const chosen=list.find(c=>c.id===(jump?.conversationId??remembered))??list[0];const current=chosen?await api<Conversation>('researchConversation',chosen.id):await api<Conversation>('researchCreate');if(!live.current)return;setConversations(await api('researchConversations'));setConversation(current);restoreEvidence(current);}catch(e){if(live.current)notify(errorText(e),true);}finally{if(live.current)setLoading(false);}})();
    api<{id:string;name:string}[]>('literatureSites').then(s=>{if(live.current)setSites(s);}).catch(e=>{if(live.current)notify(errorText(e),true);});
    return()=>{live.current=false;sequence.current++;if(request.current)api('cancel',request.current).catch(()=>{});if(searchRequest.current)api('literatureCancel',searchRequest.current).catch(()=>{});};
  },[]);
  useEffect(()=>{if(conversation)try{localStorage.setItem('congdu.researchConversation',conversation.id);}catch{}},[conversation?.id]);
  useEffect(()=>{log.current?.scrollTo({top:log.current.scrollHeight,behavior:'instant'});},[conversation?.turns.length,pending,askError]);
  useEffect(()=>{
    if(loading||!jump)return;
    const node=log.current?.querySelector<HTMLElement>(`[data-research-turn="${CSS.escape(jump.turnId)}"]`);
    if(node){node.scrollIntoView({block:'nearest'});node.focus({preventScroll:true});}
    else notify('找不到对应的研究回答。',true);
    onJumpHandled();
  },[jump,loading,conversation?.id]);
  function showEvidence(item:{sources:Source[];search?:SearchContext}){
    setSearchMode('online');setQuery(item.search?.query??'');setIfMinimum(item.search?.minImpactFactor??null);setWarnings(item.search?.warnings??[]);
    setExportMeta({query:item.search?.query??'',searchedAt:item.search?.searchedAt??today(),fromDate:item.search?.fromDate??'',toDate:item.search?.toDate??'',providers:item.search?.providers??['Crossref','Europe PMC']});
    setSearchError('');setSearchStopped(false);setProviderProgress({});setResults(item.sources.filter(s=>s.kind==='external'&&s.url).map(toPaper));
  }
  function restoreEvidence(current:Conversation){
    setJobs(current.jobs??[]);setSelected([]);setMatches(null);
  }
  useEffect(()=>{
    if(!conversation?.id||(!asking&&!jobs.some(j=>j.status==='running')))return;
    let disposed=false,busy=false;
    async function refresh(){
      if(busy)return;busy=true;
      try{
        const currentJobs=await api<Job[]>('researchJobs',conversation!.id);
        if(disposed||!live.current)return;
        setJobs(currentJobs);
      }catch(e){if(!disposed&&live.current)setAskError(errorText(e));}finally{busy=false;}
    }
    if(asking)refresh();
    const timer=setInterval(refresh,700);
    return()=>{disposed=true;clearInterval(timer);};
  },[conversation?.id,asking,jobs.some(j=>j.status==='running')]);
  async function changeConversation(id?:string){
    if(askLock.current)return;const seq=++sequence.current;setLoading(true);setAskError('');
    try{const current=id?await api<Conversation>('researchConversation',id):await api<Conversation>('researchCreate');if(!live.current||seq!==sequence.current)return;setConversation(current);restoreEvidence(current);setQuestion('');setConversations(await api('researchConversations'));}catch(e){notify(errorText(e),true);}finally{if(live.current&&seq===sequence.current)setLoading(false);}
  }
  async function ask(value=question,jobId?:string){
    const text=value.trim();if(!text||askLock.current||!conversation||loading)return;
    if(!(settings?.qaModel||settings?.model)){notify('请先连接用于问答的模型',true);onSettings();return;}
    const id=crypto.randomUUID(),seq=sequence.current;askLock.current=true;request.current=id;setAsking(true);setPending(text);setQuestion('');setAskError('');
    try{
      if(agentMode)await api('agentRun',{conversationId:conversation.id,question:text,requestId:id});
      else if(jobId)await api('researchResume',{jobId,requestId:id});
      else await api('researchAsk',{conversationId:conversation.id,question:text,requestId:id,papers:selected,online});
      if(!live.current||request.current!==id||seq!==sequence.current)return;
      const current=await api<Conversation>('researchConversation',conversation.id);if(!live.current||request.current!==id||seq!==sequence.current)return;setConversation(current);setJobs(current.jobs);setSelected([]);setConversations(await api('researchConversations'));
    }catch(e){if(live.current&&request.current===id){const message=errorText(e);if(message.includes('操作已取消'))notify('已取消生成，问题已保留在输入框');else setAskError(message);setQuestion(text);}}
    finally{
      if(live.current&&request.current===id){
        try{const current=await api<Conversation>('researchConversation',conversation.id);if(live.current&&seq===sequence.current)setJobs(current.jobs);}catch{}
        request.current=null;askLock.current=false;setAsking(false);setPending('');
      }
    }
  }
  async function cancel(){if(!request.current)return;try{await api('cancel',request.current);}catch(e){notify(errorText(e),true);}}
  async function search(){
    const text=query.trim();
    if(!text||searchRequest.current)return;
    const mode=searchMode,id=crypto.randomUUID();
    const active=()=>live.current&&searchRequest.current===id;
    let unsubscribe=()=>{};
    searchRequest.current=id;
    setSearching(true);setSearchError('');setSearchStopped(false);setWarnings([]);
    setIfMinimum(null);setOnlyEligible(false);setProviderProgress({});
    try{
      if(mode==='local'){
        const result=await api<Source[]>('researchSearch',text);
        if(active())setMatches(result);
        return;
      }
      const searchedAt=today(),providers=new Set<string>();
      setResults([]);setExportMeta({query:text,searchedAt,fromDate:'',toDate:'',providers:[]});
      unsubscribe=window.paperdesk.onLiteratureProgress?.((update:{requestId:string;provider:string;status:string;count?:number;papers:ExternalPaper[];warning?:string})=>{
        if(!active()||update.requestId!==id)return;
        setProviderProgress(current=>({...current,[update.provider]:{status:update.status,count:update.count}}));
        setResults(update.papers);
        if(update.status==='completed'){
          providers.add(update.provider);
          setExportMeta({query:text,searchedAt,fromDate:'',toDate:'',providers:[...providers]});
        }
        if(update.warning)setWarnings(current=>[...current,update.warning!]);
      })??(()=>{});
      const result=await api<{papers:ExternalPaper[];warnings:string[]}>('literatureSearch',text,id);
      if(active()){setResults(result.papers);setWarnings(result.warnings);}
    }catch(e){if(active()){setSearchError(errorText(e));setWarnings([]);}}
    finally{
      unsubscribe();
      if(active()){searchRequest.current=null;setSearching(false);}
    }
  }
  function stopSearch(){
    const id=searchRequest.current;
    if(!id)return;
    searchRequest.current=null;
    setSearching(false);setSearchStopped(true);
    setProviderProgress(current=>Object.fromEntries(Object.entries(current).map(([name,state])=>[name,state.status==='running'?{status:'stopped'}:state])));
    api('literatureCancel',id).catch(e=>notify(errorText(e),true));
  }
  const visibleResults=()=>{const list=results??[];return onlyEligible&&ifMinimum?list.filter(p=>p.jif?.eligibility==='pass'):list;};
  async function exportList(format:'csv'|'bibtex'|'ris'){
    const list=visibleResults();if(!list.length||exporting)return;
    setExporting(format);
    try{
      const meta=exportMeta??{query:query.trim(),searchedAt:today(),fromDate:'',toDate:'',providers:['Crossref','Europe PMC']};
      const result=await api<{saved:boolean;count:number;path?:string}>('researchExport',{papers:list,meta,format});
      if(result.saved)notify(`已导出 ${result.count} 条文献到 ${result.path}`);
    }catch(e){notify(errorText(e),true);}finally{setExporting('');}
  }
  function openSource(source:Source){if(source.kind==='external'&&source.url)api('literatureOpen',source.url).catch(e=>notify(errorText(e),true));else if(source.doc_id)onOpenSource(source.doc_id,source.page??1);}
  async function loadChanges(){try{const list=await api<Change[]>('agentChanges','');if(live.current)setChangeList(Array.isArray(list)?list:[]);}catch{}}
  async function settle(id:string,accept:boolean){
    setChangeBusy(id);
    try{
      const result=await api<{path?:string;output?:string;status?:string}>(accept?'agentApply':'agentDiscard',id);
      notify(accept?`已应用：${result?.path??result?.output?.slice(0,60)??'完成'}`:'已放弃这处改动');
      setChangeList(list=>list.filter(item=>item.id!==id));
      if(accept&&conversation)await loadChanges();
    }catch(e){notify(errorText(e),true);}finally{setChangeBusy('');}
  }
  const changesOf=(turnId:string)=>changeList.filter(change=>change.turn_id===turnId&&change.status==='pending');
  function includePapers(papers:ExternalPaper[]){
    const next=new Map([...selected,...papers].map(p=>[paperKey(p),p]));
    if(next.size>6){notify('每次最多引用 6 篇文献，请先移除部分引用。',true);return false;}
    setSelected([...next.values()]);
    return true;
  }
  function addPaper(paper:ExternalPaper){includePapers([paper]);}
  function followPapers(papers:ExternalPaper[]){
    if(!includePapers(papers))return;
    setAgentMode(false);
    setQuestion(current=>current||(papers.length===1?'这篇文献主要回答了什么问题？现有来源能支持哪些判断？':'这些文献的研究问题、方法和结论有哪些异同？'));
    log.current?.parentElement?.querySelector('textarea')?.focus();
  }
  async function savePapers(papers:ExternalPaper[]){
    try{
      const saved=await api<{url:string;id:string}[]>('literatureSave',papers);
      notify(`已保存 ${saved.length} 条文献条目。可在文献库中查看。`);
      return true;
    }catch(e){notify(errorText(e),true);return false;}
  }
  const turnPapers=(sources:Source[]) => <TurnPapers sources={sources} selected={selected} save={savePapers} add={addPaper} follow={followPapers} open={openSource} asking={asking}/>;
  return <section className="research-view">
    <header className="research-head"><div><p className="section-kicker">从文献到问题，再向前一步</p><h1>研究</h1><p className="muted">直接提出查文献的要求即可自动联网检索；支持沿用课题、时间和篇数继续查找。</p></div><span className="research-count"><FileText size={15}/>{papers.length} 篇本地文献</span></header>
    <div className="research-layout">
      <section className="research-chat" aria-label="研究对话">
        <header className="research-chat-head"><MessageSquare size={17}/><select aria-label="研究对话记录" value={conversation?.id??''} disabled={loading||asking} onChange={e=>changeConversation(e.target.value)}>{conversations.map(c=><option key={c.id} value={c.id}>{c.title}（{c.turns} 轮）</option>)}</select><button className="button secondary small" disabled={loading||asking} onClick={()=>changeConversation()}><Plus size={14}/>新对话</button></header>
        <div className="research-chat-log" ref={log}>
          {loading?<div className="loading"><LoaderCircle className="spin"/>读取对话…</div>:!conversation?.turns.length&&!jobs.length&&!pending&&<div className="research-chat-empty"><Sparkles size={28}/><h2>把问题接着问下去</h2><p>可以直接找论文、比较研究方法，或引用右侧检索到的文献。</p><div className="research-suggestions">{SUGGESTIONS.map(item=><button key={item} onClick={()=>item===SUGGESTIONS[0]?setQuestion('帮我找关于【主题】的代表性论文，列出 DOI 和推荐阅读理由。'):ask(item)}>{item}<ArrowUpRight size={13}/></button>)}</div></div>}
          {conversation?.turns.map((turn,index)=><div className="research-turn" key={turn.id} data-research-turn={turn.id} tabIndex={-1}><div className="research-user-message"><small>你 · 第 {index+1} 轮</small><p>{turn.question}</p></div><article className="research-answer"><h2><Sparkles size={15}/>研究助手</h2><div data-answer-turn={turn.id} data-conversation-id={conversation?.id}><AnswerBody text={turn.answer} sources={turn.sources} onSource={openSource}/></div>
            {turn.search?.query&&<SearchAudit search={turn.search}/>}
            {turnPapers(turn.sources)}
            {turn.search?.query&&turn.sources.some(source=>source.kind==='external')&&
              <button className="text-button" disabled={searching} onClick={()=>showEvidence(turn)}>在查找文献中筛选或导出</button>}
            {turn.sources.some(source=>source.kind!=='external')&&<details className="research-turn-sources">
              <summary>文献库原文片段</summary>
              <div className="research-sources">{turn.sources.filter(source=>source.kind!=='external').map(source=>
                <button key={source.id} className="research-source" onClick={()=>openSource(source)}>
                  <span>[{source.id}] {source.title} · 第 {source.page} 页</span>
                  <p>{source.text?.slice(0,180)}</p><ArrowUpRight size={14}/>
                </button>
              )}</div>
            </details>}
            {!turn.sources.length&&<p className="retrieval-note">本轮没有可引用的文献来源。</p>}
            {parseTrace(turn).length>0&&<details className="research-trace"><summary>{parseTrace(turn).length} 步工具调用 · 查看它做了什么</summary><ol>{parseTrace(turn).map((item,step)=><li key={step}><strong>{TOOL_LABELS[item.name]??item.name}</strong><span>{Object.entries(item.args??{}).map(([key,value])=>`${key}=${typeof value==='string'?(value.length>60?`${value.slice(0,60)}…`:value):JSON.stringify(value)}`).join(' ')}</span><pre>{String(item.output??'').slice(0,600)}</pre></li>)}</ol></details>}{changesOf(turn.id).map(change=><div className="research-change" key={change.id}><header><strong>{change.kind==='write'?'文件改动待确认':'命令待确认'}</strong><code>{change.kind==='write'?change.path:change.command}</code></header>{change.kind==='write'&&<pre className="research-change-diff">{change.after.slice(0,1500)}</pre>}<footer><button type="button" className="button small" disabled={changeBusy===change.id} onClick={()=>void settle(change.id,true)}>应用</button><button type="button" className="button secondary small" disabled={changeBusy===change.id} onClick={()=>void settle(change.id,false)}>放弃</button></footer></div>)}<p className="retrieval-note">{turn.method}</p></article></div>)}
          {jobs.map(job=><article className="research-job" key={job.id} data-job-id={job.id}>
            <header><strong>{STATUSES[job.status]??job.status}</strong><span>{STAGES[job.stage]??job.stage}</span></header>
            <p className="research-job-question">{job.question}</p>
            {job.error&&<p className="research-job-error">{job.error}</p>}
            <p>{job.sources.length} 条来源已保存{job.prepared?'，可复用这些来源生成回答':'，已取得的结果会继续保留'}。</p>
            {job.search.query&&<SearchAudit search={job.search} running={job.status==='running'}/>}
            {turnPapers(job.sources)}
            {job.search.minImpactFactor&&<p className="research-search-warning">{job.search.metricSummary?.year?`${job.search.metricSummary.year} 年导入表：IF符合 ${job.search.metricSummary.pass} 篇，待核实 ${job.search.metricSummary.pending} 篇`:`IF≥${job.search.minImpactFactor} 待核实，当前数量为候选文献数。`}</p>}
            <details open={job.status==='running'}><summary>处理进度</summary><ol>{job.events.map((event,i)=><li key={i}>{event.detail}</li>)}</ol></details>
            <footer><button className="text-button" disabled={searching||!job.sources.some(source=>source.kind==='external')} onClick={()=>showEvidence(job)}>在查找文献中筛选或导出</button>{job.status!=='running'&&<button className="button secondary small" disabled={asking||loading} onClick={()=>ask(job.question,job.id)}>继续此任务</button>}</footer>
          </article>)}
          {pending&&!jobs.some(j=>j.request_id===request.current)&&<div className="research-user-message"><small>你</small><p>{pending}</p></div>}
          {asking&&<div className="research-thinking" role="status"><LoaderCircle size={16} className="spin"/>{STAGES[jobs.find(j=>j.request_id===request.current)?.stage??'starting']??'正在处理研究任务…'}<button className="text-button" onClick={cancel}>取消生成</button></div>}
          {askError&&<div className="research-error" role="alert">{askError}<p>已保存的来源保留在任务中，可点击“继续此任务”；也可修改问题后重新发送。</p></div>}
        </div>
        <form className="research-composer" onSubmit={e=>{e.preventDefault();ask();}}>
          {!!selected.length&&<div className="research-selected">{selected.map(p=><span key={p.url}>{p.title}<button type="button" aria-label={`移除文献 ${p.title}`} onClick={()=>setSelected(s=>s.filter(x=>x.url!==p.url))}><X size={12}/></button></span>)}</div>}
          <textarea aria-label="研究问题" maxLength={4000} value={question} onChange={e=>setQuestion(e.target.value)} placeholder={conversation?.turns.length?'继续追问，例如：这项结论还有哪些局限？':'输入研究问题，或先在右侧查找文献…'} onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();ask();}}}/>
          <footer><span>{settings?.qaModel||settings?.model||'尚未连接问答模型'}{settings?.provider==='chatgpt'?' · 使用 ChatGPT 套餐':''}</span><label className="research-online-toggle" title="开启后它会真的读文件、改笔记、跑命令，改动由你逐条确认"><input type="checkbox" aria-label="开启动手模式" checked={agentMode} disabled={asking} onChange={e=>{setAgentMode(e.target.checked);if(e.target.checked)void loadChanges();}}/><Sparkles size={12}/>动手</label><label className="research-online-toggle"><input type="checkbox" aria-label="聊天中联网查文献" checked={online} disabled={asking} onChange={e=>setOnline(e.target.checked)}/><Globe size={12}/>联网查文献</label><button className="button primary small" type="submit" disabled={!question.trim()||asking||loading}>{asking?<LoaderCircle size={15} className="spin"/>:<Send size={15}/>}发送</button></footer>
        </form>
      </section>
      <aside className="research-discovery" aria-label="查找文献"><header><Globe size={18}/><h2>查找文献</h2></header><JcrImport disabled={asking} notify={notify}/><div className="research-search-tabs"><button className={searchMode==='online'?'active':''} disabled={searching} onClick={()=>{setSearchMode('online');setSearchError('');}}>在线文献</button><button className={searchMode==='local'?'active':''} disabled={searching} onClick={()=>{setSearchMode('local');setSearchError('');}}>我的文献库</button></div>
        <form className="research-search-bar" onSubmit={e=>{e.preventDefault();search();}}><Search size={15}/><input aria-label="文献检索词" maxLength={1000} placeholder={searchMode==='online'?'关键词、标题或 DOI':'检索本地原文段落'} value={query} onChange={e=>setQuery(e.target.value)}/><button className="button secondary small" disabled={!query.trim()||searching}>{searching?<LoaderCircle size={14} className="spin"/>:'检索'}</button>{searching&&searchMode==='online'&&<button type="button" className="text-button" onClick={stopSearch}>停止</button>}</form>
        {searchMode==='online'&&<><p className="research-discovery-hint">联合检索 PubMed、Europe PMC、Crossref、arXiv、Semantic Scholar、OpenAlex，合并重复条目。Google Scholar、知网、万方通过下列网站入口检索。</p><div className="research-site-links">{sites.map(site=><button key={site.id} disabled={!query.trim()} onClick={()=>api('literatureOpenSite',{site:site.id,query}).catch(e=>notify(errorText(e),true))}>{site.name}<ArrowUpRight size={11}/></button>)}</div></>}
        {searchMode==='online'&&Object.keys(providerProgress).length>0&&<p className="research-discovery-hint research-search-progress" role="status">{Object.entries(providerProgress).map(([provider,{status,count}])=>`${provider}：${status==='running'?'检索中':status==='completed'?`返回 ${count??0} 条`:status==='stopped'?'已停止':'检索失败'}`).join(' · ')}</p>}
        {searchError&&<div className="research-error" role="alert">{searchError}</div>}{searchMode==='online'&&warnings.map(w=><p className="research-search-warning" key={w}>{w}</p>)}
        {searchMode==='online'&&searchStopped&&<p className="research-discovery-hint" role="status">{results?.length?'已停止检索，已返回的条目仍可使用。':'已停止检索。'}</p>}
        {searchMode==='online'&&ifMinimum&&results&&<div className="research-if-filter"><p>IF≥{ifMinimum}：符合 {results.filter(p=>p.jif?.eligibility==='pass').length} · 不符合 {results.filter(p=>p.jif?.eligibility==='fail').length} · 待核实 {results.filter(p=>!p.jif||p.jif.eligibility==='pending').length}</p><label><input type="checkbox" checked={onlyEligible} onChange={e=>setOnlyEligible(e.target.checked)}/>仅显示本轮 IF 符合条目</label></div>}
        {searchMode==='online'&&onlyEligible&&ifMinimum&&results&&!results.some(p=>p.jif?.eligibility==='pass')&&<p className="research-discovery-hint">本批没有按导入表确认符合 IF 条件的条目。取消勾选可查看待核实或不符合的候选文献。</p>}
        {searchMode==='online'&&results&&results.length>0&&<div className="research-export" aria-label="导出文献清单"><span><Download size={13}/>{visibleResults().length} 条可导出{onlyEligible&&ifMinimum?`（共 ${results.length} 条候选）`:''}</span>{(['csv','bibtex','ris'] as const).map(format=><button key={format} type="button" className="text-button" aria-label={`导出 ${EXPORT_LABELS[format]}`} disabled={!!exporting} onClick={()=>exportList(format)}>{exporting===format?<LoaderCircle size={12} className="spin"/>:<Download size={12}/>}{EXPORT_LABELS[format]}</button>)}</div>}
        <div className="research-results">{searchMode==='online'?(results===null?<p className="research-discovery-hint">输入课题关键词开始查找。外部条目可加入下一轮问答，不会自动导入全文。</p>:results.length?results.filter(p=>!onlyEligible||!ifMinimum||p.jif?.eligibility==='pass').map(p=><article className="literature-result" key={p.url}><span className="literature-provider">{p.provider} · {p.year||'年份未提供'}</span><h3>{p.title}</h3><p className="literature-authors">{p.authors||'作者信息未提供'}</p><p className="literature-metadata">{p.journal||'期刊未提供'} · {p.published||p.year||'日期未提供'}</p>{p.doi&&<p className="literature-metadata">DOI：{p.doi}</p>}<p className="literature-metadata">{p.abstract?'含摘要，未读取全文':'仅元数据，未读取全文'} · {jifLabel(p.jif)}{p.jif&&eligibilityLabel(p.jif)?' · '+eligibilityLabel(p.jif):''}</p>{p.jif?.filename&&<p className="literature-metadata">源表：{p.jif.filename} · 匹配 ISSN：{p.jif.matchedIssn}</p>}{p.abstract&&<details><summary>查看摘要</summary><p>{p.abstract}</p></details>}<footer><button className="text-button" onClick={()=>api('literatureOpen',p.url).catch(e=>notify(errorText(e),true))}>打开文献<ArrowUpRight size={12}/></button><button className="button secondary small" disabled={selected.some(s=>paperKey(s)===paperKey(p))} onClick={()=>addPaper(p)}>{selected.some(s=>paperKey(s)===paperKey(p))?'已加入':'加入对话'}</button></footer></article>):<p className="research-discovery-hint">{searching?"正在检索，结果会陆续显示…":searchStopped?null:searchError?"可通过上方网站入口继续检索。":"当前可用来源未找到条目。可换用英文关键词、标题或 DOI。"}</p>):matches===null?<p className="research-discovery-hint">检索已经导入、解析的文献，不调用模型。</p>:matches.length?matches.map((m,i)=><button className="research-match" key={i} onClick={()=>openSource(m)}><span>{m.title} · 第 {m.page} 页</span><p>{m.text?.slice(0,180)}</p></button>):<p className="research-discovery-hint">文献库中没有匹配的原文片段。</p>}</div>
      </aside>
    </div>
  </section>;
}

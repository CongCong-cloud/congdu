import {useEffect,useRef,useState} from 'react';
import {BookOpen,RotateCcw,Sparkles,X,LoaderCircle,ArrowUpRight,FileUp} from 'lucide-react';
import {api} from './types';
import {StudyImport,type ImportRow,type StudyImportDraft} from './StudyImport';
import {WordCard,type WordDetails} from './WordCard';

export type StudySelection={docId:string;page:number;blockId?:string;term:string;meaning?:string};
type CardKind='word'|'concept';
export type StudyCard={id:string;doc_id:string|null;doc_title:string;page:number;import_id:string|null;source_line:number|null;chapter:string;kind:CardKind;term:string;front:string;back:string;context:string;due_at:string;retry_at:string|null;long_due_at:string|null;definition_pending?:boolean;word_details?:WordDetails|null};
export type StudyDraft={selection:StudySelection;front:string;back:string;context:string;loading:boolean;error:string};
type Grade='again'|'hard'|'good';
type Preview=Record<Grade,{due_at:string;retry_at:string|null;long_due_at:string}>;
const errorText=(error:unknown)=>error instanceof Error?error.message:'操作失败，请重试。';
const dateLabel=(value:string)=>new Date(value).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const typeLabel=(kind:CardKind)=>kind==='word'?'单词':'知识点卡片';

export function StudyCardEditor({title,term,context,front,back,busy,loading,error,onChange,onClose,onSave,onRetry,allowEmptyAnswer=false}:{
  title:string;term:string;context:string;front:string;back:string;busy:boolean;loading?:boolean;error?:string;
  onChange:(front:string,back:string)=>void;onClose:()=>void;onSave:()=>void;onRetry?:()=>void;allowEmptyAnswer?:boolean;
}){
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy)onClose();};
    window.addEventListener('keydown',key);
    return()=>window.removeEventListener('keydown',key);
  },[busy,onClose]);
  return <div className="modal-backdrop">
    <section className="settings-dialog study-editor" role="dialog" aria-modal="true" aria-labelledby="study-editor-title">
      <header><span className="small-icon"><Sparkles size={18}/></span><h2 id="study-editor-title">{title}</h2>
        <button type="button" className="icon-button" aria-label="关闭卡片编辑" onClick={onClose} disabled={busy}><X size={18}/></button></header>
      <p className="muted">{term}</p>
      {loading?<p className="loading"><LoaderCircle size={17} className="spin"/>正在生成知识点卡片…</p>:<>
        {context&&<details className="study-context"><summary>查看原文片段</summary><p>{context}</p></details>}
        <label>问题<textarea aria-label="问题" value={front} onChange={e=>onChange(e.target.value,back)} maxLength={1000} rows={3}/></label>
        <label>{allowEmptyAnswer?'文中作用':'答案'}<textarea aria-label={allowEmptyAnswer?'文中作用':'答案'} value={back} onChange={e=>onChange(front,e.target.value)} maxLength={2500} rows={5}/></label>
      </>}
      {error&&<p className="connection-status" role="alert">{error}</p>}
      <footer><button type="button" className="button secondary" onClick={onClose} disabled={busy}>取消</button>
        {error&&onRetry&&<button type="button" className="button secondary" onClick={onRetry} disabled={busy||loading}>重试生成</button>}
        <button type="button" className="button primary" onClick={onSave} disabled={busy||loading||!front.trim()||(!allowEmptyAnswer&&!back.trim())}>
          {busy?'正在保存…':'保存卡片'}</button></footer>
    </section>
  </div>;
}

export function Study({onOpenSource,notify}:{onOpenSource:(docId:string,page:number)=>void;notify:(message:string,error?:boolean)=>void}){
  const [cards,setCards]=useState<StudyCard[]>([]);
  const [filter,setFilter]=useState<CardKind|'all'>('all');
  const [importId,setImportId]=useState('');
  const [importDraft,setImportDraft]=useState<StudyImportDraft|null>(null),[openingImport,setOpeningImport]=useState(false);
  const [loaded,setLoaded]=useState(false),[loadError,setLoadError]=useState('');
  const [time,setTime]=useState(Date.now());
  const [review,setReview]=useState<StudyCard|null>(null),[preview,setPreview]=useState<Preview|null>(null);
  const [busy,setBusy]=useState(false),[reviewing,setReviewing]=useState(false);
  const [edit,setEdit]=useState<StudyCard|null>(null);
  const [openedWord,setOpenedWord]=useState('');
  const attemptedWords=useRef(new Set<string>());
  const attempt=useRef(''),inFlight=useRef(false);
  const loadVersion=useRef(0);
  async function load(){
    const version=++loadVersion.current;
    setLoadError('');
    try{
      const items=await api<StudyCard[]>('studyList');
      if(version===loadVersion.current){setCards(items);setTime(Date.now());}
    }
    catch(error){if(version===loadVersion.current)setLoadError(errorText(error));}
    finally{if(version===loadVersion.current)setLoaded(true);}
  }
  useEffect(()=>{
    void load();
    const unsubscribe=window.paperdesk.onStudyChanged(()=>void load());
    const refresh=window.setInterval(()=>setTime(Date.now()),15000);
    return()=>{unsubscribe();window.clearInterval(refresh);loadVersion.current++;};
  },[]);
  const imports=new Map(cards.flatMap(card=>card.import_id?[[card.import_id,card.doc_title] as const]:[]));
  const visible=cards.filter(card=>(filter==='all'||card.kind===filter)&&(!importId||card.import_id===importId));
  const due=visible.filter(card=>Date.parse(card.due_at)<=time);
  const currentReview=cards.find(card=>card.id===review?.id)??review;
  function next(card:StudyCard|null){
    setReview(card);setPreview(null);
    if(card)attempt.current=crypto.randomUUID();
  }
  async function reveal(){
    if(!review||inFlight.current)return;
    inFlight.current=true;setBusy(true);
    try{
      setPreview(await api<Preview>('studyPreview',{id:review.id}));
      if(currentReview)enrichOnOpen(currentReview);
    }
    catch(error){notify(errorText(error),true);}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function submit(grade:Grade){
    if(!review||!preview||inFlight.current)return;
    inFlight.current=true;setBusy(true);
    try{
      const saved=await api<StudyCard>('studyGrade',{id:review.id,grade,attempt:attempt.current,dueAt:review.due_at});
      const current=Date.now();
      setTime(current);setCards(items=>items.map(card=>card.id===saved.id?saved:card));
      next(visible.filter(card=>card.id!==saved.id&&Date.parse(card.due_at)<=current).sort((a,b)=>a.due_at.localeCompare(b.due_at))[0]??null);
      notify(`下次复习：${dateLabel(saved.due_at)}`);
    }catch(error){
      notify(errorText(error),true);await load();next(null);setReviewing(false);
    }finally{inFlight.current=false;setBusy(false);}
  }
  async function saveEdit(){
    if(!edit||inFlight.current)return;
    inFlight.current=true;setBusy(true);
    try{
      const saved=await api<StudyCard>('studyEdit',{id:edit.id,front:edit.front,back:edit.back});
      setCards(items=>items.map(card=>card.id===saved.id?saved:card));
      setEdit(null);notify('卡片已保存');
    }catch(error){notify(errorText(error),true);}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function enrichWord(card:StudyCard){
    try{await api('studyEnrichWord',card.id);}
    catch(error){notify(errorText(error),true);}
  }
  function enrichOnOpen(card:StudyCard){
    if(card.kind!=='word'||card.word_details||card.definition_pending||attemptedWords.current.has(card.id))return;
    attemptedWords.current.add(card.id);
    void api('studyEnrichWord',card.id).catch(()=>{});
  }
  function wordAnswer(card:StudyCard){
    return <WordCard key={card.id} id={card.id} term={card.term} details={card.word_details} role={card.back}
      pending={card.definition_pending} notify={notify} onEnrich={()=>void enrichWord(card)}/>;
  }
  async function openImport(){
    if(openingImport)return;
    setOpeningImport(true);
    try{
      const draft=await api<StudyImportDraft|null>('studyOpenImport');
      if(draft)setImportDraft(draft);
    }catch(error){notify(errorText(error),true);}
    finally{setOpeningImport(false);}
  }
  async function saveImport(rows:ImportRow[]){
    if(!importDraft)return;
    const result=await api<{importId:string;added:number;duplicates:number}>('studySaveImport',
      {token:importDraft.token,cards:rows.map(({id,front,back})=>({id,front,back}))});
    setImportDraft(null);
    setFilter('all');setImportId(result.importId);
    await load();
    notify(`已导入 ${result.added} 张卡片${result.duplicates?`，跳过 ${result.duplicates} 张已导入卡片`:''}`);
  }
  function sourceLabel(card:StudyCard){
    return [card.doc_title,card.chapter,card.source_line?`第 ${card.source_line} 行`:''].filter(Boolean).join(' · ');
  }
  return <>
    <header className="library-top"><div className="breadcrumb">我的工作台 <span>/</span> 复习</div></header>
    <section className="library-content study-library" aria-label="文献复习">
      <div className="library-heading"><div><h1>复习</h1><p className="muted">{visible.length} 张卡片，{due.length} 张到期</p></div>
        {reviewing?<button className="button secondary" disabled={busy} onClick={()=>{next(null);setReviewing(false);}}>返回卡片列表</button>
          :<div className="study-header-actions"><button className="button secondary" disabled={openingImport} onClick={()=>void openImport()}><FileUp size={16}/>导入文件</button>
            <button className="button primary" disabled={due.length===0} onClick={()=>{setReviewing(true);next(due[0]);}}><RotateCcw size={16}/>开始复习</button></div>}</div>
      {!reviewing&&<div className="study-import-tools">
        <div className="study-filters segmented" aria-label="卡片类型">{(['all','word','concept'] as const).map(kind=><button
          key={kind} className={filter===kind?'active':''} aria-pressed={filter===kind} onClick={()=>setFilter(kind)}>{kind==='all'?'全部':typeLabel(kind)}</button>)}</div>
        {imports.size>0&&<select aria-label="卡片来源" value={importId} onChange={e=>setImportId(e.target.value)}>
          <option value="">全部来源</option>{[...imports].map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>}
      </div>}
      {!loaded?<p className="loading">正在读取卡片…</p>:loadError?<p role="alert">{loadError} <button className="text-button" onClick={()=>void load()}>重试</button></p>
        :reviewing?(review?<article className="library-note-card study-review-card">
          <p className="muted">{typeLabel(review.kind)} · {review.term||sourceLabel(review)}</p><h2>{review.front}</h2>
          {preview&&currentReview&&<div className="study-card-answer">{currentReview.kind==='word'?wordAnswer(currentReview):<>
            {currentReview.back||'尚未添加答案。'}{review.context&&<p className="study-excerpt">{review.context}</p>}
          </>}</div>}
          <div className="study-review-actions">
            {preview?(['again','hard','good'] as const).map((grade,index)=><button key={grade} className={`button ${grade==='good'?'primary':'secondary'}`}
              disabled={busy} onClick={()=>void submit(grade)}>{['忘记','模糊','认识'][index]}
              <small>{preview[grade].retry_at?'今日再练 / ':''}{dateLabel(preview[grade].long_due_at)}</small></button>)
              :<button className="button primary" disabled={busy} onClick={()=>void reveal()}>查看答案</button>}
          </div>
          {review.doc_id&&<button className="text-button" disabled={busy} onClick={()=>onOpenSource(review.doc_id!,review.page)}><ArrowUpRight size={14}/>第 {review.page} 页原文</button>}
        </article>:<div className="study-empty library-note-card"><h2>本轮复习完成</h2><p className="muted">卡片到期后会出现在复习队列。</p></div>)
          :visible.length?<div className="library-note-list">{visible.map(card=><article className="library-note-card" key={card.id}>
            <header><div><h2>{card.front}</h2><p className="muted">{typeLabel(card.kind)} · {sourceLabel(card)}</p>
              </div>
              <div className="library-note-actions">{card.doc_id&&<button className="text-button" onClick={()=>onOpenSource(card.doc_id!,card.page)}>第 {card.page} 页原文</button>}
                {card.kind==='word'&&<button className="button secondary small" aria-expanded={openedWord===card.id}
                  onClick={()=>{const open=openedWord!==card.id;setOpenedWord(open?card.id:'');if(open)enrichOnOpen(card);}}>
                  {openedWord===card.id?'收起':'查看单词卡'}
                </button>}
                <button className="button secondary small" onClick={()=>setEdit(card)}>编辑</button></div></header>
            {openedWord===card.id&&<div className="study-card-answer">{wordAnswer(card)}</div>}
            <p className="muted">{Date.parse(card.due_at)<=time?'待复习':`下次复习 ${dateLabel(card.due_at)}`}</p>
          </article>)}</div>:<div className="study-empty library-note-card"><BookOpen size={25}/><h2>还没有{filter==='all'?'复习卡片':typeLabel(filter)}</h2>
            <p className="muted">可导入文本卡片，也可以从文献中圈选词汇加入复习。</p></div>}
    </section>
    {edit&&<StudyCardEditor title="编辑复习卡片" term={edit.term||sourceLabel(edit)} context={edit.kind==='word'?'':edit.context} front={edit.front} back={edit.back} busy={busy}
      allowEmptyAnswer={edit.kind==='word'} onChange={(front,back)=>setEdit({...edit,front,back})} onClose={()=>setEdit(null)} onSave={()=>void saveEdit()}/>}
    {importDraft&&<StudyImport draft={importDraft} onClose={()=>setImportDraft(null)} onSave={saveImport}/>}
  </>;
}

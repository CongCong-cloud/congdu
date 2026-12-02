import {useEffect,useMemo,useState} from 'react';
import {ArrowUpRight,LoaderCircle,Search,StickyNote,Trash2,X} from 'lucide-react';
import {api,noteTurnId,type LibraryNote,type Paper} from './types';

const dateFormat=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
function displayDate(value:string){
  const date=new Date(value);
  return Number.isFinite(date.getTime())?dateFormat.format(date):value;
}

export function LibraryNotes({papers,query,onQuery,documentId,onDocument,onOpen,onChanged}:{
  papers:Paper[];query:string;onQuery:(value:string)=>void;
  documentId:string;onDocument:(id:string)=>void;onOpen:(note:LibraryNote)=>void;
  onChanged:()=>void;
}){
  const [notes,setNotes]=useState<LibraryNote[]|null>(null);
  const [error,setError]=useState('');
  const [retry,setRetry]=useState(0);
  const [deleting,setDeleting]=useState<string|null>(null);
  const [deleteError,setDeleteError]=useState('');
  useEffect(()=>{
    let current=true;
    setError('');
    api<LibraryNote[]>('allNotes').then(rows=>{if(current)setNotes(rows);}).catch(e=>{
      if(current)setError(e instanceof Error?e.message:'无法读取笔记。');
    });
    return()=>{current=false;};
  },[papers,retry]);

  const documents=useMemo(()=>new Map((notes??[]).filter(note=>note.doc_id).map(note=>[note.doc_id,note.document_title])),[notes]);
  const selectedDocument=documents.has(documentId)?documentId:'';
  const keywords=query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches=(notes??[]).filter(note=>{
    if(selectedDocument&&note.doc_id!==selectedDocument)return false;
    const text=`${note.document_title}\n${note.quote}\n${note.content}`.toLocaleLowerCase();
    return keywords.every(word=>text.includes(word));
  });
  async function remove(note:LibraryNote){
    if(deleting)return;
    const excerpt=(note.content||note.quote).replace(/\s+/g,' ').trim();
    const preview=excerpt.length>80?excerpt.slice(0,80)+'…':excerpt;
    if(!window.confirm(`删除这条笔记？\n\n${preview}`))return;
    setDeleting(note.id);
    setDeleteError('');
    try{
      await api('deleteNote',note.id);
      setNotes(current=>current?.filter(item=>item.id!==note.id)??null);
      onChanged();
    }catch(e){setDeleteError(e instanceof Error?e.message:'无法删除这条笔记。');}
    finally{setDeleting(null);}
  }
  return <>
    <header className="library-top"><div className="breadcrumb">我的工作台 <span>/</span> 笔记</div></header>
    <section className="library-content library-notes">
      <div className="library-heading">
        <div><h1>笔记</h1>{notes&&<p className="muted">{documents.size} 篇文献 · {notes.length} 条笔记</p>}</div>
      </div>
      {deleteError&&<div role="alert" className="research-error">{deleteError}</div>}
      <div className="library-controls notes-library-controls">
        <div className="search-field"><Search size={18}/><input aria-label="搜索笔记" placeholder="搜索摘录、备注或文献标题" value={query} onChange={e=>onQuery(e.target.value)}/>
          {query&&<button className="icon-button" aria-label="清除笔记搜索" onClick={()=>onQuery('')}><X size={15}/></button>}
        </div>
        <select aria-label="按文献筛选笔记" value={selectedDocument} onChange={e=>onDocument(e.target.value)}>
          <option value="">全部文献</option>
          {[...documents].sort((a,b)=>a[1].localeCompare(b[1],'zh-CN')).map(([id,title])=><option key={id} value={id}>{title}</option>)}
        </select>
      </div>
      {error?<div role="alert" className="research-error">{error} <button className="text-button" onClick={()=>setRetry(n=>n+1)}>重试</button></div>
      :!notes?<div className="loading" role="status"><LoaderCircle size={18} className="spin"/>正在读取笔记…</div>
      :matches.length?<div className="library-note-list" aria-label="笔记列表">
        {matches.map(note=><article className="library-note-card" key={note.id}>
          <header>
            <div><h2>{note.document_title}</h2><p className="muted"><span className={noteTurnId(note)?'note-kind qa':'note-kind'}>{note.answer_turn_id?'问答摘录':noteTurnId(note)?'问答要点':'阅读笔记'}</span>{note.doc_id?` 第 ${note.page} 页 · `:' · '}<time dateTime={note.created}>{displayDate(note.created)}</time></p></div>
            <div className="library-note-actions">
              <button className="button secondary small" disabled={!!deleting} onClick={()=>onOpen(note)}>{note.answer_turn_id?'查看回答':'打开原文'} <ArrowUpRight size={14}/></button>
              <button className="button secondary small subtle-danger" disabled={!!deleting} onClick={()=>void remove(note)}>
                {deleting===note.id?<LoaderCircle size={14} className="spin"/>:<Trash2 size={14}/>}删除笔记
              </button>
            </div>
          </header>
          {note.quote&&<blockquote>{note.quote}</blockquote>}
          {note.content&&<p className="library-note-content">{note.content}</p>}
        </article>)}
      </div>:<div className="empty-tool">
        <StickyNote size={30}/>
        <h2>{notes.length?'没有匹配的笔记':'还没有笔记'}</h2>
        <p>{notes.length?'试试其他关键词或切换文献。':'在文献里保存摘录或备注后，就会出现在这里。'}</p>
      </div>}
    </section>
  </>;
}

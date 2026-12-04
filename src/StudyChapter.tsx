import {useEffect,useState} from 'react';
import {api} from './types';
import {StudyImport,type ImportRow,type StudyImportDraft} from './StudyImport';

type Chapter={id:string;title:string;page:number};
export function StudyChapter({docId,page,onClose,notify}:{docId:string;page:number;onClose:()=>void;notify:(text:string)=>void}){
  const [sections,setSections]=useState<Chapter[]|null>(null);
  const [section,setSection]=useState('');
  const [mode,setMode]=useState('question');
  const [count,setCount]=useState(5);
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [draft,setDraft]=useState<StudyImportDraft|null>(null);
  useEffect(()=>{
    let active=true;
    void api<Chapter[]>('studyChapters',docId).then(list=>{
      if(!active)return;
      setSections(list);
      setSection((list.filter(item=>item.page<=page).at(-1)??list[0])?.id??'');
    }).catch(error=>{if(active){setSections([]);setMessage(error.message);}});
    return()=>{active=false;};
  },[docId,page]);
  async function generate(){
    setBusy(true);setMessage('');
    try{setDraft(await api<StudyImportDraft>('studySuggestChapter',{docId,chapterId:section,mode,count}));}
    catch(error){setMessage(error instanceof Error?error.message:'生成失败，请重试。');}
    finally{setBusy(false);}
  }
  async function save(rows:ImportRow[]){
    const result=await api<{added:number;duplicates:number}>('studySaveChapter',{token:draft?.token,
      cards:rows.map(({id,front,back})=>({id,front,back}))});
    notify(`已加入 ${result.added} 张知识点卡${result.duplicates?`，跳过 ${result.duplicates} 张重复卡`:''}`);
    onClose();
  }
  if(draft)return <StudyImport draft={draft} onClose={()=>setDraft(null)} onSave={save}/>;
  return <div className="modal-backdrop"><section className="settings-dialog study-editor" role="dialog" aria-modal="true" aria-labelledby="study-chapter-title">
    <h2 id="study-chapter-title">按章节制卡</h2>
    <label>章节<select aria-label="选择章节" value={section} onChange={e=>setSection(e.target.value)} disabled={busy||!sections?.length}>
      {sections?.map(item=><option key={item.id} value={item.id}>{item.title} · 第 {item.page} 页</option>)}
    </select></label>
    <label>题型<select value={mode} onChange={e=>setMode(e.target.value)} disabled={busy}>
      <option value="question">问答</option><option value="cloze">原文挖空</option>
    </select></label>
    <label>最多生成张数<input type="number" min={1} max={12} value={count} disabled={busy}
      onChange={e=>setCount(Math.max(1,Math.min(12,Math.trunc(Number(e.target.value)||1))))}/></label>
    {message&&<p role="alert">{message}</p>}
    {!message&&sections?.length===0&&<p>文献还没有可用的重排文字。请等解析完成，或先对扫描件进行识别。</p>}
    <footer><button className="button secondary" onClick={onClose} disabled={busy}>关闭</button>
      <button className="button primary" disabled={!section||busy} onClick={()=>void generate()}>{busy?'正在生成…':'生成预览'}</button></footer>
  </section></div>;
}

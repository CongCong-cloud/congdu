import {useEffect,useRef,useState} from 'react';
import {FileText,X} from 'lucide-react';

export type ImportRow={id:string;line:number;chapter:string;mode:'pair'|'reference';front:string;back:string;quote?:string;page?:number};
export type StudyImportDraft={token:string;source:string;cards:ImportRow[];skipped:number};

export function StudyImport({draft,onClose,onSave}:{draft:StudyImportDraft;onClose:()=>void;onSave:(rows:ImportRow[])=>Promise<void>}){
  const [rows,setRows]=useState(draft.cards);
  const [picked,setPicked]=useState(()=>new Set(draft.cards.map(row=>row.id)));
  const [section,setSection]=useState(''),[page,setPage]=useState(0);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const scroll=useRef<HTMLDivElement>(null);
  const sections=[...new Set(rows.map(row=>row.chapter).filter(Boolean))];
  const visible=section?rows.filter(row=>row.chapter===section):rows;
  const pageSize=20,pages=Math.ceil(visible.length/pageSize);
  const selected=rows.filter(row=>picked.has(row.id));
  const missing=selected.some(row=>!row.front.trim()||!row.back.trim());
  useEffect(()=>{scroll.current?.scrollTo(0,0);},[section,page]);
  useEffect(()=>{
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy)onClose();};
    window.addEventListener('keydown',key);
    return()=>window.removeEventListener('keydown',key);
  },[busy,onClose]);
  function groupPick(value:boolean){
    setPicked(previous=>{
      const next=new Set(previous);
      for(const row of visible){if(value)next.add(row.id);else next.delete(row.id);}
      return next;
    });
  }
  function update(id:string,field:'front'|'back',value:string){
    setRows(previous=>previous.map(row=>row.id===id?{...row,[field]:value}:row));
  }
  async function save(){
    if(busy||!selected.length||missing)return;
    setBusy(true);setError('');
    try{await onSave(selected);}
    catch(e){setError(e instanceof Error?e.message:'导入失败，请重试。');}
    finally{setBusy(false);}
  }
  return <div className="modal-backdrop">
    <section className="settings-dialog study-editor study-import" role="dialog" aria-modal="true" aria-labelledby="study-import-title">
      <header><span className="small-icon"><FileText size={18}/></span><h2 id="study-import-title">预览导入卡片</h2>
        <button type="button" className="icon-button" aria-label="关闭导入" onClick={onClose} disabled={busy}><X size={18}/></button></header>
      <p className="muted">{draft.source} · 识别 {rows.length} 张 · 已选 {selected.length} 张{draft.skipped? ` · 跳过 ${draft.skipped} 条不完整记录`:''}</p>
      <div className="study-import-tools">
        <label>章节 <select aria-label="预览章节" value={section} onChange={e=>{setSection(e.target.value);setPage(0);}}>
          <option value="">全部章节</option>{sections.map(name=><option key={name}>{name}</option>)}
        </select></label>
        <button type="button" className="button secondary small" onClick={()=>groupPick(true)} disabled={busy}>全选当前章节</button>
        <button type="button" className="button secondary small" onClick={()=>groupPick(false)} disabled={busy}>取消当前章节</button>
      </div>
      <div className="study-import-rows" ref={scroll}>
        {visible.slice(page*pageSize,(page+1)*pageSize).map(row=><article className="library-note-card" key={row.id}>
          <label className="study-import-check"><input type="checkbox" aria-label={`选择第 ${row.line} 行`} checked={picked.has(row.id)} disabled={busy}
            onChange={e=>{const checked=e.target.checked;setPicked(previous=>{const next=new Set(previous);if(checked)next.add(row.id);else next.delete(row.id);return next;});}}/>
            {row.page?`第 ${row.page} 页`:`第 ${row.line} 行`}{row.mode==='reference'?' · 自测参考':''}{row.chapter?` · ${row.chapter}`:''}</label>
          {row.quote&&<blockquote className="study-excerpt">{row.quote}</blockquote>}
          <textarea aria-label={`第 ${row.line} 行问题`} value={row.front} rows={2} maxLength={1000} disabled={busy}
            onChange={e=>update(row.id,'front',e.target.value)}/>
          <textarea aria-label={`第 ${row.line} 行答案`} value={row.back} rows={3} maxLength={2500} disabled={busy}
            onChange={e=>update(row.id,'back',e.target.value)}/>
        </article>)}
      </div>
      {pages>1&&<div className="study-import-tools">
        <button className="button secondary small" disabled={busy||page===0} onClick={()=>setPage(page-1)}>上一页卡片</button>
        <span className="muted">{page+1} / {pages}</span>
        <button className="button secondary small" disabled={busy||page+1>=pages} onClick={()=>setPage(page+1)}>下一页卡片</button>
      </div>}
      {(error||missing)&&<p role="alert" className="connection-status">{error||'请补全被选中卡片的问题和答案。'}</p>}
      <footer><button className="button secondary" onClick={onClose} disabled={busy}>取消</button>
        <button className="button primary" disabled={busy||selected.length===0||missing} onClick={()=>void save()}>
          {busy?'正在导入…':`导入 ${selected.length} 张卡片`}</button></footer>
    </section>
  </div>;
}

import {useState} from 'react';
import {api} from './types';

export type ZoteroDraft={
  token:string;
  collections:{id:number;path:string[]}[];
  entries:{id:string;title:string;groups:number[];state:'new'|'existing'|'missing'}[];
};

export function ZoteroImport({draft,onClose,onImported}:{draft:ZoteroDraft;onClose:()=>void;onImported:(added:number,duplicates:number)=>Promise<void>}){
  const [group,setGroup]=useState('');
  const [page,setPage]=useState(0);
  const [selected,setSelected]=useState(()=>new Set(draft.entries.filter(row=>row.state==='new').map(row=>row.id)));
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const path= draft.collections.find(row=>String(row.id)===group)?.path;
  const groupIds=new Set(draft.collections.filter(row=>path?.every((part,index)=>row.path[index]===part)).map(row=>row.id));
  const visible=group?draft.entries.filter(row=>row.groups.some(id=>groupIds.has(id))):draft.entries;
  const pageSize=40;
  function toggle(entry:string,checked:boolean){
    setSelected(current=>{const next=new Set(current);if(checked)next.add(entry);else next.delete(entry);return next;});
  }
  function chooseShown(checked:boolean){
    setSelected(current=>{
      const next=new Set(current);
      for(const row of visible){if(!checked)next.delete(row.id);else if(row.state!=='missing')next.add(row.id);}
      return next;
    });
  }
  async function save(){
    setBusy(true);setError('');
    try{
      const result=await api<{added:number;duplicates:number;errors:string[]}>('zoteroSave',{token:draft.token,ids:[...selected]});
      await onImported(result.added,result.duplicates);
      if(result.errors.length)setError(`${result.errors.length} 项未导入：${result.errors.slice(0,4).join('；')}`);
      else onClose();
    }catch(error){setError(error instanceof Error?error.message:'导入失败。');}
    finally{setBusy(false);}
  }
  return <div className="modal-backdrop"><section className="settings-dialog study-editor study-import" role="dialog" aria-modal="true" aria-labelledby="zotero-heading">
    <h2 id="zotero-heading">从 Zotero 导入 PDF</h2>
    <p className="muted">选中 {selected.size} 篇 · 已入库 {draft.entries.filter(row=>row.state==='existing').length} 篇 · 未找到本地附件 {draft.entries.filter(row=>row.state==='missing').length} 篇</p>
    <label>集合<select value={group} onChange={event=>{setGroup(event.target.value);setPage(0);}}>
      <option value="">所有集合</option>{draft.collections.map(item=><option key={item.id} value={item.id}>{item.path.join(' / ')}</option>)}
    </select></label>
    <div className="study-import-tools">
      <button className="button secondary small" onClick={()=>chooseShown(true)} disabled={busy}>选中本集合可导入文献</button>
      <button className="button secondary small" onClick={()=>chooseShown(false)} disabled={busy}>取消本集合</button>
    </div>
    <div className="study-import-rows">{visible.slice(page*pageSize,(page+1)*pageSize).map(row=><label key={row.id} className="study-import-check">
      <input type="checkbox" checked={selected.has(row.id)} onChange={event=>toggle(row.id,event.target.checked)} disabled={busy||row.state==='missing'}/>
      {row.title}{row.state==='missing'?' · 未找到本地文件':row.state==='existing'?' · 已在库中，可补充分区':''}
    </label>)}</div>
    {visible.length>pageSize&&<div className="study-import-tools">
      <button className="button secondary small" disabled={busy||page===0} onClick={()=>setPage(page-1)}>上一页</button>
      <button className="button secondary small" disabled={busy||(page+1)*pageSize>=visible.length} onClick={()=>setPage(page+1)}>下一页</button>
    </div>}
    {error&&<p role="alert">{error}</p>}
    <footer><button className="button secondary" onClick={onClose} disabled={busy}>关闭</button>
      <button className="button primary" disabled={busy||!selected.size} onClick={()=>void save()}>{busy?'正在导入…':`导入 ${selected.size} 篇`}</button></footer>
  </section></div>;
}

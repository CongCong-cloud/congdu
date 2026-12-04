import {useState} from 'react';
import {Folder,FolderPlus,Plus,X} from 'lucide-react';

export type LibraryFolder={id:string;name:string;parent_id?:string|null;count?:number;sort?:number};
export type FolderPaper={id:string;collection_ids?:string[]};

export function folderName(folder:LibraryFolder,folders:LibraryFolder[]){
  const parent=folders.find(item=>item.id===folder.parent_id);
  const prefix=parent?parent.name+' / ':'';
  return prefix&&folder.name.startsWith(prefix)?folder.name.slice(prefix.length):folder.name;
}

export function inFolder(paper:FolderPaper,selected:string,folders:LibraryFolder[]){
  if(selected==='all')return true;
  const ids=paper.collection_ids??[];
  if(selected==='none')return !ids.some(id=>folders.some(folder=>folder.id===id));
  return ids.includes(selected)||folders.some(folder=>folder.parent_id===selected&&ids.includes(folder.id));
}

export function usePaperSelection(){
  const [selecting,setSelecting]=useState(false);
  const [picked,setPicked]=useState(new Set<string>());
  function cancel(){setSelecting(false);setPicked(new Set());}
  function toggle(id:string,checked:boolean){
    setPicked(current=>{
      const next=new Set(current);
      if(checked)next.add(id);else next.delete(id);
      return next;
    });
  }
  function toggleVisible(ids:string[],checked:boolean){
    setPicked(current=>{
      const next=new Set(current);
      for(const id of ids){if(checked)next.add(id);else next.delete(id);}
      return next;
    });
  }
  return {selecting,picked,start:()=>setSelecting(true),cancel,toggle,toggleVisible};
}

export function LibraryFolders({folders,selected,total,onSelect,onCreate,onRemove}:{
  folders:LibraryFolder[];selected:string;total:number;onSelect:(id:string)=>void;
  onCreate:(name:string,parent?:string)=>Promise<LibraryFolder|null>;onRemove:(id:string)=>Promise<boolean>;
}){
  const [creating,setCreating]=useState<{parent?:string}|null>(null);
  const [name,setName]=useState('');
  const [removing,setRemoving]=useState('');
  const [busy,setBusy]=useState(false);
  const roots=folders.filter(folder=>!folder.parent_id);
  const current=folders.find(folder=>folder.id===selected);
  const parent=roots.find(folder=>folder.id===(current?.parent_id??current?.id));
  const children=parent?folders.filter(folder=>folder.parent_id===parent.id):[];
  function choose(id:string){setRemoving('');setCreating(null);onSelect(id);}
  function start(parent?:string){setName('');setRemoving('');setCreating({parent});}
  function chip(id:string,label:string,count?:number,folderId?:string){
    const active=selected===id||current?.parent_id===id;
    return <span className="collection-chip-wrap" key={id}>
      <button type="button" role="tab" aria-selected={active} className={`collection-chip${active?' active':''}`} onClick={()=>choose(id)}>
        {label}{count!==undefined&&<span>{count}</span>}
      </button>
      {selected===id&&folderId&&<button type="button" className="icon-button collection-remove"
        aria-label={`删除分区 ${label}`} onClick={()=>{setCreating(null);setRemoving(folderId);}}><X size={13}/></button>}
    </span>;
  }
  async function save(){
    if(!creating||busy||!name.trim())return;
    setBusy(true);
    try{
      const folder=await onCreate(name.trim(),creating.parent);
      if(folder){setName('');setCreating(null);}
    }finally{setBusy(false);}
  }
  async function remove(){
    if(!removing||busy)return;
    setBusy(true);
    try{if(await onRemove(removing))setRemoving('');}
    finally{setBusy(false);}
  }
  function form(parentId?:string){
    if(!creating||creating.parent!==parentId)return null;
    return <form className="collection-new" onSubmit={event=>{event.preventDefault();void save();}}>
      <input aria-label={parentId?'二级目录名称':'分区名称'} autoFocus value={name} maxLength={40} disabled={busy}
        onChange={event=>setName(event.target.value)} onKeyDown={event=>{if(event.key==='Escape')setCreating(null);}}
        placeholder={parentId?'二级目录名称':'分区名称'}/>
      <button className="button secondary small" type="submit" disabled={!name.trim()||busy}>创建</button>
    </form>;
  }
  return <div className="folder-navigation">
    <div className="collection-bar" role="tablist" aria-label="文献分区">
      {chip('all','全部',total)}
      {chip('none','未分区')}
      {roots.map(folder=>chip(folder.id,folder.name,folder.count,folder.id))}
      {creating&&!creating.parent?form():<button type="button" className="collection-chip ghost" onClick={()=>start()}><Plus size={13}/>新建分区</button>}
    </div>
    {parent&&<div className="collection-bar collection-child-bar" role="tablist" aria-label={`${parent.name} 的二级目录`}>
      <button type="button" role="tab" aria-selected={selected===parent.id} className={`collection-chip${selected===parent.id?' active':''}`} onClick={()=>choose(parent.id)}>
        <Folder size={14}/>本分区全部
      </button>
      {children.map(folder=>chip(folder.id,folderName(folder,folders),folder.count,folder.id))}
      {creating?.parent===parent.id?form(parent.id):<button type="button" className="collection-chip ghost" onClick={()=>start(parent.id)}><FolderPlus size={14}/>新建二级目录</button>}
    </div>}
    {removing&&<div className="collection-inline-confirm">
      <span>删除此分区和下属目录，文献仍保留在文献库。</span>
      <button type="button" className="button secondary small" onClick={()=>void remove()} disabled={busy}>删除分区</button>
      <button type="button" className="text-button" onClick={()=>setRemoving('')} disabled={busy}>取消</button>
    </div>}
  </div>;
}

export function BatchFolderBar({folders,ids,selectedCount,allSelected,busy,onAll,onCancel,onApply}:{
  folders:LibraryFolder[];ids:string[];selectedCount:number;allSelected:boolean;busy:boolean;
  onAll:(checked:boolean)=>void;onCancel:()=>void;onApply:(id:string)=>void;
}){
  const [target,setTarget]=useState('');
  const available=folders.some(folder=>folder.id===target);
  return <div className="batch-folder-bar" aria-label="批量分区工具">
    <label className="batch-select-all"><input type="checkbox" aria-label="全选当前列表" checked={allSelected}
      disabled={busy||!ids.length} onChange={event=>onAll(event.target.checked)}/>全选当前列表</label>
    <span className="muted" aria-live="polite">已选 {selectedCount} 篇</span>
    <select aria-label="批量分区目标" value={available?target:''} disabled={busy||!folders.length} onChange={event=>setTarget(event.target.value)}>
      <option value="">{folders.length?'选择分区或二级目录':'请先新建分区'}</option>
      {folders.filter(folder=>!folder.parent_id).map(folder=><optgroup key={folder.id} label={folder.name}>
        <option value={folder.id}>{folder.name}</option>
        {folders.filter(child=>child.parent_id===folder.id).map(child=><option key={child.id} value={child.id}>{folderName(child,folders)}</option>)}
      </optgroup>)}
    </select>
    <button type="button" className="button primary small" disabled={busy||!available||!selectedCount}
      onClick={()=>onApply(target)}>{busy?'正在加入…':'加入分区'}</button>
    <button type="button" className="text-button" onClick={onCancel} disabled={busy}>退出多选</button>
  </div>;
}

import {createPortal} from 'react-dom';
import {useState,useRef,useLayoutEffect} from 'react';
import {SlidersHorizontal,X} from 'lucide-react';
import './smart-filter.css';
export type Rule={name:string,terms:string,from:string,to:string,notes:string,favorite:boolean,unread:boolean};
const blank:Rule={name:'',terms:'',from:'',to:'',notes:'',favorite:false,unread:false};
const storage='congdu.libraryRules.v1';
function read():Rule[]{
  try{
    const values=JSON.parse(localStorage.getItem(storage)||'[]');
    if(Array.isArray(values))return values.filter(v=>v&&Object.entries(blank).every(([k,base])=>typeof v[k]===typeof base));
  }catch{}
  return [];
}
export function SmartFilter({active,apply}:{active:Rule|null,apply:(rule:Rule|null)=>void}){
  const [opened,open]=useState(false);
  useLayoutEffect(()=>{if(opened)dialog.current?.showModal();},[opened]);
  const dialog=useRef<HTMLDialogElement>(null);
  const [rule,set]=useState(blank),[rules,list]=useState(read),[error,fail]=useState('');
  function save(next:Rule[]){
    try{localStorage.setItem(storage,JSON.stringify(next));list(next);return true;}
    catch{fail('无法保存筛选，请检查本机可用空间。');return false;}
  }
  function submit(keep:boolean){
    const name=keep?rule.name.trim():rules.find(saved=>JSON.stringify(saved)===JSON.stringify(rule))?.name||'';
    if([rule.from,rule.to].some(x=>x&&!/^\d{4}$/.test(x))||rule.from&&rule.to&&rule.from>rule.to){
      fail('请填写四位年份，起始年份不能晚于截止年份。');return;
    }
    if(keep&&!name){fail('请给这个筛选起名。');return;}
    if(keep&&rules.some(v=>v.name===name)&&!window.confirm('更新同名筛选“'+name+'”？'))return;
    const next={...rule,name};
    if(keep&&!save([next,...rules.filter(v=>v.name!==name)]))return;
    apply(next);dialog.current?.close();
  }
  return <>
    <button type="button" className="smart-filter" aria-label="智能筛选" title={active?.name||'智能筛选'} aria-pressed={!!active}
      onClick={()=>{fail('');set(active||blank);open(true);}}>
      <SlidersHorizontal size={15}/>{active?'筛选中':'筛选'}
    </button>
    {active&&<button className="icon-button" aria-label="清除智能筛选" onClick={()=>apply(null)}><X size={14}/></button>}
    {opened&&createPortal(<dialog onClose={()=>open(false)} ref={dialog} className="smart-dialog" aria-label="智能筛选条件">
      <header><strong>智能筛选</strong><button onClick={()=>dialog.current?.close()}>关闭</button></header>
      <p>在当前列表内同时匹配以下条件。保存后可以重新使用，新导入的条目也会参与筛选。</p>
      {!!rules.length&&<div className="saved-rules">{rules.map(v=><span key={v.name}>
        <button onClick={()=>{set(v);fail('');}}>{v.name}</button>
        <button aria-label={'删除筛选 '+v.name} onClick={()=>{
          if(window.confirm('删除筛选“'+v.name+'”？文献会保留。')&&save(rules.filter(i=>i.name!==v.name))&&active?.name===v.name)apply(null);
        }}>×</button></span>)}</div>}
      <label>关键词<input value={rule.terms} placeholder="标题、作者、期刊、标签等，空格分隔" onChange={e=>set({...rule,terms:e.target.value})}/></label>
      <div className="smart-options">
        <label>起始年份<input value={rule.from} inputMode="numeric" placeholder="不限" maxLength={4} onChange={e=>set({...rule,from:e.target.value})}/></label>
        <label>截止年份<input value={rule.to} inputMode="numeric" placeholder="不限" maxLength={4} onChange={e=>set({...rule,to:e.target.value})}/></label>
        <label>阅读笔记<select value={rule.notes} onChange={e=>set({...rule,notes:e.target.value})}><option value="">不限</option><option value="yes">有笔记</option><option value="no">无笔记</option></select></label>
      </div>
      <div className="smart-ticks">
        <label><input type="checkbox" checked={rule.favorite} onChange={e=>set({...rule,favorite:e.target.checked})}/>已收藏</label>
        <label><input type="checkbox" checked={rule.unread} onChange={e=>set({...rule,unread:e.target.checked})}/>从未打开</label>
      </div>
      <label>筛选名称<input value={rule.name} placeholder="仅保存时需要" maxLength={48} onChange={e=>set({...rule,name:e.target.value})}/></label>
      {error&&<p role="alert">{error}</p>}
      <footer>
        <button onClick={()=>{set(blank);fail('');}}>重置条件</button>
        <button onClick={()=>submit(false)}>仅应用</button>
        <button className="smart-save" onClick={()=>submit(true)}>保存并应用</button>
      </footer>
    </dialog>,document.body)}
  </>;
}

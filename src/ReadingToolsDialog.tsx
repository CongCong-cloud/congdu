import {useEffect,useState} from 'react';
import {ArrowDown,ArrowUp,Plus,Trash2} from 'lucide-react';
import type {Block} from './types';

export type ReviewItem={
  kind:'note'|'highlight'|'question';
  id:string;page:number;quote:string;label?:string;target?:'source'|'translation';created?:string;matchQuote?:string;
};
type Props=
  | {correction:{page:number;blocks:Block[]};onClose:()=>void;onSave:(draft:Block[])=>Promise<void>;onSource:(block:Block)=>void;hidden:boolean}
  | {items:ReviewItem[];onClose:()=>void;onBind:(item:ReviewItem)=>void};

const kinds={note:'笔记',highlight:'高亮',question:'问答'};
const isVisual=(block:Block)=>block.kind==='figure'||block.kind==='table';
const label=(block:Block)=>block.kind==='figure'?'图注':block.kind==='table'?'表注':block.kind==='heading'||block.kind==='title'?'标题':'正文';

export function ReadingToolsDialog(props:Props){
  const correction='correction' in props?props.correction:null;
  const [draft,setDraft]=useState(()=>correction?.blocks??[]);
  const hidden='hidden' in props&&props.hidden;
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const close=()=>{if(!saving)props.onClose();};
  useEffect(()=>{
    if(hidden)return;
    const handle=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!saving)props.onClose();};
    window.addEventListener('keydown',handle);
    return()=>window.removeEventListener('keydown',handle);
  },[props.onClose,saving,hidden]);
  function change(index:number,text:string){
    setDraft(blocks=>blocks.map((block,i)=>i===index?(isVisual(block)?{...block,caption:text}:{...block,text}):block));
  }
  function move(index:number,delta:number){
    setDraft(blocks=>{
      const copy=[...blocks];
      const [block]=copy.splice(index,1);
      copy.splice(index+delta,0,block);
      return copy;
    });
  }
  async function save(){
    if(!('onSave' in props))return;
    setSaving(true);setError('');
    try{await props.onSave(draft);}
    catch(e){setError(e instanceof Error?e.message:'保存失败。');}
    finally{setSaving(false);}
  }
  if(hidden)return null;
  return <div className="modal-backdrop" onMouseDown={e=>{if(e.currentTarget===e.target)close();}}>
    <section role="dialog" aria-modal="true" aria-labelledby="reading-tools-title" className="settings-dialog reading-tools-dialog">
      <header><h2 id="reading-tools-title">{correction?'纠正第 '+correction.page+' 页':'标记核对'}</h2></header>
      {correction&&'onSource' in props?<>
        <p className="field-hint">调整本页的阅读顺序、正文和图表题注。补录内容以页码定位。</p>
        <div className="reading-correction-list">{draft.map((block,i)=><article className="reading-correction-row" key={block.id||block.position}>
          <div><strong>{label(block)} {i+1}</strong>
            {block.id&&<button type="button" className="text-button" disabled={saving} onClick={()=>props.onSource(block)}>查看原文</button>}
            <button type="button" className="icon-button" aria-label={`上移第 ${i+1} 项`} disabled={saving||i===0} onClick={()=>move(i,-1)}><ArrowUp size={15}/></button>
            <button type="button" className="icon-button" aria-label={`下移第 ${i+1} 项`} disabled={saving||i===draft.length-1} onClick={()=>move(i,1)}><ArrowDown size={15}/></button>
            <button type="button" className="icon-button subtle-danger" aria-label={`移除第 ${i+1} 项`} disabled={saving} onClick={()=>setDraft(blocks=>blocks.filter((_,index)=>index!==i))}><Trash2 size={15}/></button>
          </div>
          <textarea aria-label={label(block)+' '+(i+1)} disabled={saving} rows={3} value={isVisual(block)?block.caption??'':block.text} onChange={e=>change(i,e.target.value)}/>
        </article>)}</div>
        <footer><button type="button" className="button secondary" disabled={saving} onClick={()=>setDraft(blocks=>[...blocks,{id:'',page:correction.page,kind:'text',text:'',bbox:[0,0,1,0],position:Math.min(0,...blocks.map(block=>block.position??0))-1}])}><Plus size={15}/>补录段落</button>
          <button type="button" className="button secondary" onClick={close} disabled={saving}>取消</button>
          <button type="button" className="button primary" onClick={()=>void save()} disabled={saving||draft.some(b=>!isVisual(b)&&!b.text.trim())}>{saving?'正在保存…':'保存本页'}</button></footer>
        {error&&<p role="alert" className="reading-tool-error">{error}</p>}
      </>:('items' in props&&<>
        <p className="field-hint">{props.items.length?`有 ${props.items.length} 条标记待核对。重新关联后可从新位置继续查看。`:'当前文献没有待核对的标记。'}</p>
        <div className="reading-correction-list">{props.items.map((item,i)=><article className="reading-correction-row" key={item.kind+item.id+i}>
          <div><strong>{kinds[item.kind]} · 原第 {item.page} 页</strong><button type="button" className="text-button" onClick={()=>props.onBind(item)}>重新绑定</button></div>
          {item.quote&&<blockquote>{item.quote}</blockquote>}
          {item.label&&<p>{item.label}</p>}
        </article>)}</div>
        <footer><button type="button" className="button secondary" onClick={close}>关闭</button></footer>
      </>)}
    </section>
  </div>;
}

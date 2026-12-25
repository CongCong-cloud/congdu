import {StyleOptions,type TextStyle} from './ReadingStyle';
import {useEffect,useRef,useState} from 'react';
import type {Block} from './types';
import {batchItems} from './reader-helpers.mjs';

export type Plan={from:number,to:number,captions:boolean};
type Props={textStyle:TextStyle,changeStyle:(style:TextStyle)=>void,page:number,total:number,blocks:Block[],translations:Record<string,string>,cut?:number,
  layout:(cut:number)=>void,run:(plan:Plan)=>void,disabled:boolean,active:boolean,paused:Plan|null,
  pause:()=>void,discard:()=>void,done:number,count:number,navigate:(delta:number)=>void,toggle:()=>void,zoom:(delta:number)=>void};
export function ReaderControls(p:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [task,setTask]=useState(false),[cut,setCut]=useState(50);
  const [plan,setPlan]=useState<Plan>({from:1,to:p.total,captions:false});
  const valid=Number.isInteger(plan.from)&&Number.isInteger(plan.to)&&plan.from>=1&&plan.to<=p.total&&plan.from<=plan.to;
  const pending=task&&valid?batchItems(p.blocks,plan,p.translations).length:0;
  function show(batch:boolean){
    setTask(batch);setCut(Math.round((p.cut||.5)*100));
    setPlan(p.paused||{from:1,to:p.total,captions:false});dialog.current?.showModal();
  }
  useEffect(()=>{
    const handle=(e:KeyboardEvent)=>{
      if(e.defaultPrevented||e.isComposing||e.ctrlKey||e.metaKey||e.shiftKey||!e.altKey||
        document.querySelector('dialog[open],[role=dialog],.modal-backdrop')||
        (e.target instanceof HTMLElement&&(e.target.isContentEditable||e.target.closest('textarea,input,select,.desk-preview'))))return;
      switch(e.code){
        case 'ArrowLeft':p.navigate(-1);break;
        case 'ArrowRight':p.navigate(1);break;
        case 'KeyR':if(!e.repeat)p.toggle();break;
        case 'Equal':p.zoom(1);break;
        case 'Minus':p.zoom(-1);break;
        case 'Digit0':p.zoom(0);break;
        default:return;
      }
      e.preventDefault();
    };
    window.addEventListener('keydown',handle);return()=>window.removeEventListener('keydown',handle);
  },[p]);
  return <>
    <button onClick={()=>show(false)} title="调整本页的重排顺序和查看快捷键">{p.cut?'双栏 '+Math.round(p.cut*100)+'%':'排版与快捷键'}</button>
    {p.active?<button onClick={p.pause}>暂停翻译 {p.done}/{p.count}</button>:<>
      {p.paused&&<><button disabled={p.disabled} title={`第 ${p.paused.from}–${p.paused.to} 页${p.paused.captions?"，仅图表题注":""}，使用当前模型跳过已完成译文`} onClick={()=>p.run(p.paused!)}>继续翻译</button><button onClick={p.discard} aria-label="取消暂停的任务" title="取消暂停的任务，保留已完成译文">×</button></>}
      <button disabled={p.disabled} onClick={()=>show(true)}>批量翻译</button>
    </>}
    <dialog ref={dialog} className="desk-dialog reader-options" onClose={()=>setTask(false)}>
      <header><strong>{task?'批量翻译':'第 '+p.page+' 页 · 重排顺序'}</strong><button onClick={()=>dialog.current?.close()}>关闭</button></header>
      {task?<><p>优先翻译当前阅读位置，跳过已有译文。中断后可重新打开文献，点击“继续翻译”。原文会发送到当前翻译模型，可能产生费用。开始后将关闭自动翻译。</p>
        <div className="reader-range">{(['from','to'] as const).map(k=><label key={k}>{k==='from'?'起始页':'结束页'}
          <input type="number" min={1} max={p.total} value={plan[k]||''} onChange={e=>setPlan({...plan,[k]:Number(e.target.value)})}/></label>)}
          <button onClick={()=>setPlan({...plan,from:p.page,to:p.page})}>仅当前页</button>
          <button onClick={()=>setPlan({...plan,from:1,to:p.total})}>全部页</button></div>
        <p><label><input type="checkbox" checked={plan.captions} onChange={e=>setPlan({...plan,captions:e.target.checked})}/> 仅图表题注</label></p>
        <p role="status">{valid?'待翻译 '+pending+' 段 · 全文 '+p.total+' 页':'请输入有效的起止页码'}</p>
        <button className="reader-apply" disabled={!pending||p.disabled} onClick={()=>{dialog.current?.close();p.run(plan);}}>开始批量翻译</button>
      </>:<>
        <StyleOptions value={p.textStyle} change={p.changeStyle}/><hr/>
        <p>若左右栏交错，调整分栏线后按先左后右阅读。横跨栏线的标题或图表保留在两段之间。已合并成一段的文字无法在这里拆开。</p>
        <label>分栏线距左侧 {cut}%<input aria-label="分栏线" type="range" min="25" max="75" value={cut} onChange={e=>setCut(+e.target.value)}/></label>
        <button className="reader-apply" onClick={()=>{dialog.current?.close();p.layout(cut/100);}}>本页双栏</button>
        <button onClick={()=>{dialog.current?.close();p.layout(0);}}>恢复自动顺序</button>
        <hr/><p>阅读快捷键</p>
        <p>Alt + ← / →　翻页　　Alt + R　切换原版和重排</p>
        <p>Alt + Shift + ← / →　返回或前进到阅读位置</p>
        <p>Alt + = / −　缩放　　Alt + 0　恢复 100%</p>
      </>}
    </dialog>
  </>;
}

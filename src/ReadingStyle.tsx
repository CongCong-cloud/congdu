import './journal.css';
import {capturePosition,restorePosition} from './reading-position';
import type {Block} from './types';
import {useRef,useState,type CSSProperties} from 'react';

export function PageNumber({page,total,go}:{page:number,total:number,go:(n:number)=>void}){
  const [draft,edit]=useState<string|null>(null);
  function commit(value:string){
    edit(null);
    if(value.trim()&&Number.isInteger(+value)&&+value!==page)go(Math.max(1,Math.min(total,+value)));
  }
  return <input aria-label="当前页码" title="输入页码后按 Enter 跳转，Esc 取消" type="number" min={1} max={total} value={draft??page}
    onFocus={e=>e.currentTarget.select()}
    onChange={e=>{
      const value=e.currentTarget.value;
      edit(value);
      if(total<10&&+value>=1&&+value<=total)commit(value);
    }}
    onBlur={()=>{if(draft!==null)commit(draft)}}
    onKeyDown={e=>{
      if(e.key==='Enter'){e.preventDefault();e.currentTarget.blur()}
      if(e.key==='Escape'){e.preventDefault();edit(null)}
    }}/>;
}

const minWidth=480,maxWidth=1600;
const clampWidth=(value:number)=>Math.min(maxWidth,Math.max(minWidth,Math.round(value)));
export type TextStyle={width:number,spacing:number,font:string,journal?:boolean,academic?:boolean,dots?:boolean,focus?:boolean,instant?:string,hideBars?:boolean};
const defaults:TextStyle={width:0,spacing:0,font:'默认'};
const fonts:Record<string,string>={'宋体':'Georgia, "Songti SC", SimSun, serif','黑体':'"Segoe UI", "Microsoft YaHei", sans-serif'};
export function readStyle():TextStyle{
  try{
    const v=JSON.parse(localStorage.getItem('congdu.textStyle')||'null');
    if((v?.width===0||(Number.isInteger(v?.width)&&clampWidth(v.width)===v.width))&&[0,1.6,1.9,2.2].includes(v.spacing)&&['默认','宋体','黑体'].includes(v.font))return v;
  }catch{}
  return defaults;
}
export function styleVars(v:TextStyle){
  return {'--read-width':v.width?v.width+'px':undefined,'--read-spacing':v.spacing||undefined,'--read-font':fonts[v.font]} as CSSProperties;
}
export function StyleOptions({value,change}:{value:TextStyle,change:(v:TextStyle)=>void}){
  return <><fieldset className="reading-style">
    <legend>重排正文 · 本机偏好</legend>
    <div className="reading-preset">
      <label>版式<select aria-label="重排版式" value={value.journal===false?'经典':'期刊'} onChange={e=>change({...value,journal:e.target.value==='期刊'})}>
        <option>期刊</option><option>经典</option>
      </select></label>
      {value.journal!==false&&<label className="follow-paragraph"><input type="checkbox" checked={value.dots!==false} onChange={e=>change({...value,dots:e.target.checked})}/>译文点线</label>}
      <label className="follow-paragraph" title="根据文本识别常见物种名、上下标、符号和引用编号，不改写原文"><input type="checkbox" checked={value.academic!==false} onChange={e=>change({...value,academic:e.target.checked})}/>学术排版</label>
    </div>
    <label>正文宽度<select value={value.width} onChange={e=>change({...value,width:+e.target.value})}>
      <option value={0}>默认</option><option value={680}>窄 · 680</option><option value={820}>适中 · 820</option><option value={980}>宽 · 980</option>
      {![0,680,820,980].includes(value.width)&&<option value={value.width}>自定 · {value.width}</option>}
    </select></label>
    <label>行距<select value={value.spacing} onChange={e=>change({...value,spacing:+e.target.value})}>
      <option value={0}>默认</option><option value={1.6}>紧凑</option><option value={1.9}>舒适</option><option value={2.2}>宽松</option>
    </select></label>
    <label>字体<select value={value.font} onChange={e=>change({...value,font:e.target.value})}>
      {['默认','宋体','黑体'].map(f=><option key={f}>{f}</option>)}
    </select></label>
    <button onClick={()=>change({...defaults,instant:value.instant,hideBars:value.hideBars})}>恢复默认排版</button>
    <label className="width-range">版心宽度上限 · {value.width?value.width+' 像素':'自动'}
      <input aria-label="拖动调宽" type="range" min={minWidth} max={maxWidth} step={1} value={value.width||1240}
        onChange={e=>change({...value,width:+e.target.value})}/>
    </label>
    <label className="follow-paragraph"><input type="checkbox" checked={!!value.focus} onChange={e=>change({...value,focus:e.target.checked})}/>段落聚焦</label>
    <small>也可拖动重排正文两侧，双击恢复自动宽度。窗口较窄时自动适应。</small>
  </fieldset>
  <fieldset className="reading-style reading-behavior">
    <legend>阅读操作</legend>
    <label>划词即译<select aria-label="划词即译" value={value.instant??'仅原版'} onChange={e=>change({...value,instant:e.target.value})}>
      {['手动翻译','仅原版','原版和重排'].map(t=><option key={t}>{t}</option>)}
    </select></label>
    <label className="follow-paragraph"><input type="checkbox" checked={!!value.hideBars} onChange={e=>change({...value,hideBars:e.target.checked})}/>自动隐藏阅读工具栏</label>
    <small>即译会将选中的原文发送至已配置的翻译模型，可能产生费用。超过 500 字请手动翻译。</small>
    <small>向下滚动收起工具栏，向上滚动或将鼠标移至窗口顶部恢复。</small>
  </fieldset></>;
}


export function WidthGrips({blocks,change}:{blocks:Block[],change:(width:number)=>void}){
  const drag=useRef<{id:number,x:number,start:number,limit:number,dir:number,frame:number,next:number,
    doc:HTMLElement,root:HTMLElement,anchor:ReturnType<typeof capturePosition>}|null>(null);
  const [preview,show]=useState(0);
  function paint(){
    const d=drag.current;
    if(!d)return;
    d.frame=0;
    d.doc.style.setProperty('max-width',d.next+'px','important');
    if(d.anchor)restorePosition(d.root,'reflow',blocks,d.anchor);
    show(d.next);
  }
  function finish(commit:boolean){
    const d=drag.current;
    if(!d)return;
    cancelAnimationFrame(d.frame);
    drag.current=null;
    d.doc.style.removeProperty('max-width');
    if(d.anchor)restorePosition(d.root,'reflow',blocks,d.anchor);
    show(0);
    if(commit&&d.next!==d.start)change(d.next);
  }
  return <div className="width-grips">
    {[-1,1].map(dir=><button key={dir} type="button" aria-label={dir<0?'拖动左侧调整宽度':'拖动右侧调整宽度'}
      title="拖动调节正文宽度，双击恢复自动宽度" onMouseUp={e=>e.stopPropagation()}
      onPointerDown={e=>{
        if(e.button!==0||drag.current)return;
        const doc=e.currentTarget.closest<HTMLElement>('.reflow-document')!;
        const root=doc.closest<HTMLElement>('.reading-area')!;
        const scroller=doc.parentElement!,css=getComputedStyle(scroller);
        const limit=Math.floor(scroller.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight));
        if(limit<minWidth)return;
        const start=Math.round(doc.getBoundingClientRect().width);
        e.currentTarget.focus({preventScroll:true});
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current={id:e.pointerId,x:e.clientX,start,limit,dir,frame:0,next:start,doc,root,anchor:capturePosition(root,'reflow',blocks)};
        show(start);
      }}
      onPointerMove={e=>{
        const d=drag.current;
        if(!d||d.id!==e.pointerId)return;
        d.next=Math.min(d.limit,clampWidth(d.start+2*d.dir*(e.clientX-d.x)));
        if(!d.frame)d.frame=requestAnimationFrame(paint);
      }}
      onPointerUp={e=>{if(drag.current?.id===e.pointerId)finish(true)}}
      onLostPointerCapture={e=>{if(drag.current?.id===e.pointerId)finish(false)}}
      onDoubleClick={()=>change(0)} onKeyDown={e=>{
        if(e.key==='Escape'&&drag.current){e.preventDefault();finish(false);return}
        if(e.key==='Home'){e.preventDefault();change(0);return}
        if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
          e.preventDefault();
          const width=e.currentTarget.closest('.reflow-document')!.getBoundingClientRect().width;
          change(clampWidth(width+dir*(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?1:10)));
        }
      }}/>)}
    {preview>0&&<output>{preview} px</output>}
  </div>;
}

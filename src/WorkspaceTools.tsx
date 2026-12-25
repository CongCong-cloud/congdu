import {useEffect,useRef,useState} from 'react';
import {BookMarked,Check,Ellipsis,FolderOpen,LayoutGrid,Leaf,List,Maximize2,Minimize2,Moon,Sun,Waves} from 'lucide-react';
import type {useAppearance} from './Appearance';
type Theme=ReturnType<typeof useAppearance>;

export function LibraryDisplay({theme,grid,change}:{theme:Theme,grid:boolean,change:(value:boolean)=>void}){
  return <div className="library-display">
    <div role="group" aria-label="文献显示方式" className="view-pair">
      <button aria-label="列表视图" aria-pressed={!grid} onClick={()=>change(false)} title="列表视图"><List size={16}/></button>
      <button aria-label="卡片视图" aria-pressed={grid} onClick={()=>change(true)} title="卡片视图"><LayoutGrid size={15}/></button>
    </div>
    <button className="icon-button" aria-label="减少动效" aria-pressed={theme.reducedMotion} onClick={theme.toggleMotion} title={theme.reducedMotion?'恢复动效':'减少动效'}><Waves size={17}/></button>
    <button className="icon-button" aria-label="深色模式" aria-pressed={theme.dark} onClick={theme.toggleDark} title={theme.dark?'关闭深色模式':'深色模式'}>{theme.dark?<Sun size={17}/>:<Moon size={17}/>}</button>
  </div>;
}

export function MoreTools({theme,chapter,importPdf,reading,importing}:{theme:Theme,chapter:()=>void,importPdf:()=>void,reading:boolean,importing:boolean}){
  const [show,set]=useState(false);
  const root=useRef<HTMLDivElement>(null),trigger=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(!show)return;
    const outside=(e:PointerEvent)=>{if(!root.current?.contains(e.target as Node))set(false);};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){set(false);trigger.current?.focus();}};
    document.addEventListener('pointerdown',outside);document.addEventListener('keydown',escape);
    return()=>{document.removeEventListener('pointerdown',outside);document.removeEventListener('keydown',escape);};
  },[show]);
  return <div className="more-tools" ref={root} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))set(false);}}>
    <button className="icon-button" title="更多阅读工具" aria-label="更多阅读工具" ref={trigger} aria-expanded={show} onClick={()=>set(!show)}><Ellipsis size={18}/></button>
    {show&&<div className="more-sheet" role="group" aria-label="阅读工具">
      <button aria-pressed={theme.dark} onClick={theme.toggleDark}><Moon size={16}/>深色模式{theme.dark&&<Check size={14}/>}</button>
      <button aria-pressed={theme.eye} onClick={theme.toggle}><Leaf size={16}/>护眼模式{theme.eye&&<Check size={14}/>}</button>
      <button aria-pressed={theme.reducedMotion} onClick={theme.toggleMotion}><Waves size={16}/>减少动效{theme.reducedMotion&&<Check size={14}/>}</button>
      <hr/>
      <button disabled={!reading} onClick={()=>{set(false);chapter();}}><BookMarked size={16}/>章节制卡</button>
      <button disabled={importing} onClick={()=>{set(false);importPdf();}}><FolderOpen size={16}/>导入 PDF</button>
    </div>}
  </div>;
}

export function FocusButton({active,toggle}:{active?:boolean,toggle:()=>void}){
  const label=active?'退出沉浸阅读':'沉浸阅读';
  return <button className={active?'focus-return':'icon-button'} aria-label={label} title={label+' (F8)'} onClick={toggle}>
    {active?<><Minimize2 size={15}/>退出沉浸 <kbd>Esc</kbd></>:<Maximize2 size={16}/>}
  </button>;
}

export function BusyLine({text}:{text:string}){
  const m=text.match(/(\d+)\s*\/\s*(\d+)/);
  return <div className="busy-line" role="status"><span>{text}</span><progress aria-label="解析进度" max={m?Number(m[2]):1} value={m?Number(m[1]):undefined}/></div>;
}

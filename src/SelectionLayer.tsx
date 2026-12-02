import type {PickSegment} from './selection-ranges';
import {useEffect,useRef} from 'react';
import {Copy,Languages,MessageSquare,StickyNote,Highlighter,X,LoaderCircle,SpellCheck,BookOpen,Sparkles} from 'lucide-react';

export type Picked={text:string;blockId?:string;segments?:PickSegment[];page:number;target?:'source'|'translation';origin?:'answer'|'copy';answerTurnId?:string;conversationId?:string;x:number;y:number;width:number;height:number};
export type MenuSpot={x:number;y:number};

export const HIGHLIGHT_COLORS=[
  {name:'黄',value:'#ffe58a'},
  {name:'绿',value:'#b7eccb'},
  {name:'蓝',value:'#b9dcff'},
  {name:'粉',value:'#ffc9dd'},
  {name:'紫',value:'#dcc9ff'},
  {name:'橙',value:'#ffd2a6'},
];

function clamp(value:number,min:number,max:number){return Math.max(min,Math.min(max,value));}

/**
 * 选中文本后的浮层：
 * - pick：选区旁的小工具条（翻译 / 复制 / 提问 / 记笔记），PDF 模式下自动翻译并展示译文；
 * - menu：右键菜单，额外提供高亮色板与自定义颜色。
 */
export function SelectionLayer({pick,menu,translation,translating,onTranslate,onCopy,onHighlight,onAsk,onNote,onVocab,onStudyWord,onStudyConcept,onBind,onClose}:{
  pick:Picked|null;menu:MenuSpot|null;translation:string;translating:boolean;
  onTranslate:()=>void;onCopy:()=>void;onHighlight:(color:string)=>void;onAsk?:()=>void;onNote:()=>void;onVocab:()=>void;
  onStudyWord?:()=>void;onStudyConcept?:()=>void;onBind?:()=>void;onClose:()=>void;
}){
  const menuRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!pick&&!menu)return;
    const close=(event:MouseEvent)=>{const target=event.target as Node;if(menuRef.current?.contains(target))return;if((target as HTMLElement).closest?.('.selection-layer'))return;onClose();};
    const key=(event:KeyboardEvent)=>{if(event.key==='Escape')onClose();};
    window.addEventListener('mousedown',close);window.addEventListener('keydown',key);
    return()=>{window.removeEventListener('mousedown',close);window.removeEventListener('keydown',key);};
  },[pick,menu,onClose]);

  if(!pick&&!menu)return null;
  const width=window.innerWidth,height=window.innerHeight;
  const anchor=pick?{x:pick.x,y:pick.y,w:pick.width,h:pick.height}:null;
  // 工具条做得窄小并贴在选区上方外侧，避免压住正文挡住右键。
  const barWidth=200;
  const barLeft=anchor?clamp(anchor.x+anchor.w/2-barWidth/2,8,width-barWidth-8):8;
  const barTop=anchor?(anchor.y>34?anchor.y-27:anchor.y+anchor.h+6):8;
  const left=clamp(menu?menu.x:Math.max(12,anchor!.x+anchor!.w/2-150),12,width-300);
  const top=menu?clamp(menu.y,12,height-340):clamp(anchor!.y+anchor!.h+8,12,height-260);

  return <>
    {pick&&!menu&&<div className="selection-layer selection-bar" style={{left:barLeft,top:barTop}} role="toolbar" aria-label="选中文本操作">
      {onBind&&<button type="button" className="selection-action primary" onClick={onBind}>绑定到此处</button>}
      {!onBind&&!pick.origin&&<button type="button" className="selection-action primary" onClick={onTranslate} disabled={translating} title="翻译这段原文">
        {translating?<LoaderCircle size={11} className="spin"/>:<Languages size={11}/>}翻译
      </button>}
      <button type="button" className="selection-action" onClick={onCopy} title="复制"><Copy size={11}/>复制</button>
      {onAsk&&!onBind&&pick.origin!=='copy'&&<button type="button" className="selection-action" onClick={onAsk} title="就这段提问"><MessageSquare size={11}/>{pick.origin==='answer'?'追问':'提问'}</button>}
      {!onBind&&pick.origin!=='copy'&&<button type="button" className="selection-action" onClick={onNote} title="存为笔记"><StickyNote size={11}/>{pick.origin==='answer'?'加入笔记':'笔记'}</button>}
      <button type="button" className="selection-close" onClick={onClose} aria-label="关闭"><X size={10}/></button>
    </div>}
    {pick&&!pick.origin&&!menu&&(translating||translation)&&<div className="selection-layer selection-translation" style={{left,top,width:300}} role="dialog" aria-label="选中文本译文">
      <header><Languages size={13}/>译文{translating&&<LoaderCircle size={12} className="spin"/>}</header>
      <p>{translating?'正在翻译…':translation}</p>
    </div>}
    {menu&&<div className="selection-layer selection-menu" ref={menuRef} style={{left,top}} role="menu" aria-label="选中文本菜单">
      {onBind&&<button type="button" role="menuitem" onClick={onBind}>绑定到此处</button>}
      <button type="button" role="menuitem" onClick={onCopy}><Copy size={13}/>复制</button>
      {onAsk&&pick?.origin!=='copy'&&<button type="button" role="menuitem" onClick={onAsk}><MessageSquare size={13}/>{pick?.origin==='answer'?'引用这段回答追问':'就这段提问'}</button>}
      {pick?.origin!=='copy'&&<button type="button" role="menuitem" onClick={onNote}><StickyNote size={13}/>{pick?.origin==='answer'?'加入笔记':'记笔记'}</button>}
      {!pick?.origin&&<>
      <button type="button" role="menuitem" onClick={onTranslate}><Languages size={13}/>翻译</button>
      <button type="button" role="menuitem" onClick={onVocab}><SpellCheck size={13}/>标记生词（同步到 Obsidian）</button>
      {onStudyWord&&<button type="button" role="menuitem" onClick={onStudyWord}><BookOpen size={13}/>加入单词复习</button>}
      {onStudyConcept&&<button type="button" role="menuitem" onClick={onStudyConcept}><Sparkles size={13}/>生成知识点卡片</button>}
      <div className="selection-menu-section"><Highlighter size={13}/>高亮</div>
      <div className="selection-swatches">{HIGHLIGHT_COLORS.map(color=><button key={color.value} type="button" className="selection-swatch" aria-label={`高亮颜色 ${color.name}`} title={color.name} style={{background:color.value}} onClick={()=>onHighlight(color.value)}/>)}
        <label className="selection-swatch custom" title="自定义颜色"><input type="color" aria-label="自定义高亮颜色" defaultValue="#ffe58a" onChange={e=>onHighlight(e.target.value)}/>＋</label>
      </div>
      </>}
    </div>}
  </>;
}

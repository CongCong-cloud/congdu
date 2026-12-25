import {useEffect,useRef} from 'react';
import {Languages,LoaderCircle,ChevronDown,StickyNote,ArrowUpRight,X} from 'lucide-react';
import {TranslationCheck} from './TranslationCheck';
import type {Block} from './types';
type Props={selected:Block|null;quote:string;translation:string;status:string;busy:boolean;disabled:boolean;target:string;model?:string;chatgpt:boolean;onTranslate:()=>void;onCancel:()=>void;onClose:()=>void;onSettings:()=>void;onNote:()=>void;onUsage:()=>void};
export function SelectedTranslationDialog(p:Props){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{const el=dialog.current;el?.showModal();return()=>{if(el?.open)el.close()}},[]);
 return <dialog ref={dialog} className="selected-translation-dialog" aria-label="选段翻译" onCancel={e=>{e.preventDefault();p.onClose()}}>
   <header><h2><Languages size={19}/>选段翻译</h2><button type="button" className="icon-button" aria-label="关闭选段翻译" onClick={p.onClose}><X size={19}/></button></header>
   <div className="selected-translation-content translation-tool">
    <div className="tool-section-title"><span>原文</span><span className="language-badge">{p.selected?`第 ${p.selected.page} 页`:'待选择'}</span></div>
    {p.selected?<div className="source-quote">{p.quote}</div>:<p className="translation-placeholder">关闭窗口后点选正文段落，或使用圈选翻译。</p>}
    <div className="translation-actions"><button type="button" className="button primary" disabled={p.disabled} onClick={p.onTranslate}>{p.busy?<LoaderCircle size={16} className="spin"/>:<Languages size={16}/>}翻译选中内容</button>{p.busy&&<button className="text-button" onClick={p.onCancel}>取消</button>}</div>
    {p.status&&<p className="translation-placeholder" role="status">{p.status}</p>}
    <div className="tool-section-title"><span>译文</span><button className="language-select" title="模型与目标语言设置" onClick={p.onSettings}>{p.target}<ChevronDown size={12}/></button></div>
    {p.translation?<><div className="translated-text">{p.translation}</div><TranslationCheck source={p.quote} result={p.translation}/></>:<p className="translation-placeholder">{p.busy?'模型正在翻译，请稍候…':'译文生成后缓存到本地。'}</p>}
    {p.selected&&<button className="button secondary save-quote" onClick={p.onNote}><StickyNote size={16}/>记录这段内容</button>}
    {p.chatgpt&&<div className="plan-usage-banner"><span>使用 ChatGPT 套餐</span><button className="text-button" onClick={p.onUsage}>管理用量 <ArrowUpRight size={11}/></button></div>}
    <div className="model-footnote"><span className="status-dot"/><button aria-label="模型设置" onClick={p.onSettings}>{p.model||'连接你的模型'}</button></div>
   </div>
 </dialog>
}

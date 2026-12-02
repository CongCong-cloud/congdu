import {useEffect,useRef,useState,type RefObject,type PointerEvent} from 'react';
import {createPortal} from 'react-dom';
import {api} from './types';

type Point={x:number;y:number};
export function ImageSelection({surface,docId,disabled=false}:{surface:RefObject<HTMLCanvasElement|HTMLImageElement|null>;docId:string;disabled?:boolean}){
 const [active,setActive]=useState(false),[start,setStart]=useState<Point|null>(null),[end,setEnd]=useState<Point|null>(null);
 const [open,setOpen]=useState(false),[busy,setBusy]=useState(''),[text,setText]=useState(''),[translation,setTranslation]=useState(''),[error,setError]=useState('');
 const generation=useRef(0),request=useRef('');
 const cancel=()=>{generation.current++;if(request.current)api('cancel',request.current).catch(()=>{});request.current='';};
 useEffect(()=>{cancel();setOpen(false);setBusy('');setActive(false);setStart(null);setEnd(null);},[docId]);
 useEffect(()=>()=>{generation.current++;if(request.current)api('cancel',request.current).catch(()=>{});},[]);
 useEffect(()=>{if(disabled){setActive(false);setStart(null);setEnd(null);}},[disabled]);
 function close(){cancel();setOpen(false);setBusy('');}
 useEffect(()=>{const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){close();setActive(false);setStart(null);setEnd(null);}};window.addEventListener('keydown',escape);return()=>window.removeEventListener('keydown',escape);},[]);
 async function translate(source:string,epoch:number){
  if(!source.trim())return;
  const id=crypto.randomUUID();request.current=id;setBusy('正在翻译识别文字…');setError('');setTranslation('');
  try{const result=await api<{text:string}>('translate',{docId,text:source,requestId:id});if(epoch===generation.current)setTranslation(result.text);}
  catch(e){if(epoch===generation.current)setError(e instanceof Error?e.message:'翻译失败，请检查模型设置。');}
  finally{if(epoch===generation.current){setBusy('');request.current='';}}
 }
 function point(e:PointerEvent<HTMLDivElement>){const r=e.currentTarget.getBoundingClientRect();return {x:Math.max(0,Math.min(r.width,e.clientX-r.left)),y:Math.max(0,Math.min(r.height,e.clientY-r.top))};}
 async function finish(e:PointerEvent<HTMLDivElement>){
  if(!start)return;const end=point(e),el=surface.current;setActive(false);setStart(null);setEnd(null);
  if(!el)return;const rect=el.getBoundingClientRect();
  const x=Math.min(start.x,end.x),y=Math.min(start.y,end.y),w=Math.abs(end.x-start.x),h=Math.abs(end.y-start.y);
  if(w<8||h<8)return;
  cancel();const epoch=generation.current;setOpen(true);setBusy('正在本地识别图片文字…');setText('');setTranslation('');setError('');
  try{
   const naturalW=el instanceof HTMLImageElement?el.naturalWidth:el.width,naturalH=el instanceof HTMLImageElement?el.naturalHeight:el.height;
   const sx=x/rect.width*naturalW,sy=y/rect.height*naturalH,sw=w/rect.width*naturalW,sh=h/rect.height*naturalH;
   const scale=Math.min(2,2500/Math.max(sw,sh),Math.sqrt(5500000/(sw*sh)));
   const crop=document.createElement('canvas');crop.width=Math.max(8,Math.round(sw*scale));crop.height=Math.max(8,Math.round(sh*scale));
   const ctx=crop.getContext('2d');if(!ctx)throw new Error('无法读取图片区域。');ctx.fillStyle='white';ctx.fillRect(0,0,crop.width,crop.height);ctx.drawImage(el,sx,sy,sw,sh,0,0,crop.width,crop.height);
   const result=await api<{text:string}>('recognizeImage',{docId,dataUrl:crop.toDataURL('image/png')});
   if(epoch!==generation.current)return;setText(result.text);await translate(result.text,epoch);
  }catch(e){if(epoch===generation.current){setBusy('');setError(e instanceof Error?e.message:'图片识别失败。');}}
 }
 return <>
  <button type="button" className={`image-select-toggle${active?' active':''}`} aria-pressed={active} disabled={disabled||!docId} onClick={e=>{e.stopPropagation();setActive(!active);setStart(null);setEnd(null);}}>{active?'取消框选':'框选图片文字'}</button>
  {active&&<div className="image-select-overlay" aria-label="拖动框选图片文字" onPointerDown={e=>{e.preventDefault();e.stopPropagation();e.currentTarget.setPointerCapture(e.pointerId);const p=point(e);setStart(p);setEnd(p);}} onPointerMove={e=>{if(start)setEnd(point(e));}} onPointerUp={e=>{e.preventDefault();e.stopPropagation();void finish(e);}} onPointerCancel={()=>{setStart(null);setEnd(null);}}>
   {start&&end?<div className="image-select-box" style={{left:Math.min(start.x,end.x),top:Math.min(start.y,end.y),width:Math.abs(end.x-start.x),height:Math.abs(end.y-start.y)}}/>:<span>拖动框选要翻译的文字 · Esc 退出</span>}
  </div>}
  {open&&createPortal(<div className="image-text-backdrop" onMouseDown={e=>e.stopPropagation()}><section className="image-text-dialog" role="dialog" aria-modal="true" aria-label="图片文字翻译"><header><h2>图片文字翻译</h2><button type="button" onClick={close} aria-label="关闭图片文字翻译">关闭</button></header><p className="muted">图片在本机识别，仅识别后的文字发送给当前翻译模型。可校正原文后重新翻译。</p>{busy&&<p role="status">{busy}</p>}{error&&<p className="inline-error" role="alert">{error}</p>}<label>识别原文<textarea aria-label="识别原文" value={text} disabled={!!busy} onChange={e=>setText(e.target.value)} maxLength={16000}/></label><button type="button" className="button primary small" disabled={!!busy||!text.trim()} onClick={()=>{cancel();void translate(text,generation.current);}}>翻译识别文字</button>{translation&&<div className="image-text-translation"><h3>译文</h3><p>{translation}</p></div>}<footer><button type="button" className="text-button" disabled={!text} onClick={()=>navigator.clipboard.writeText(text).catch(()=>setError('复制失败，请手动选择文字复制。'))}>复制原文</button><button type="button" className="text-button" disabled={!translation} onClick={()=>navigator.clipboard.writeText(translation).catch(()=>setError('复制失败，请手动选择文字复制。'))}>复制译文</button></footer></section></div>,document.body)}
 </>;
}

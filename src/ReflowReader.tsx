import {isEquation} from './reader-helpers.mjs';
import {TranslationCheck} from './TranslationCheck';
import {ImageSelection} from './ImageSelection';
import {useEffect,useMemo,useState,useRef,type ReactNode,type RefObject} from 'react';
import {Languages,LoaderCircle,ScanText,ArrowUpRight} from 'lucide-react';
import {api,noteTurnId,type Block,type Note,type Settings} from './types';
import {InkCanvas,type InkStroke} from './InkCanvas';
import {spansForBlock} from './block-spans.mjs';
import {composeHighlightRanges} from './highlight-ranges.mjs';
import {locateQuote,textFingerprint} from '../electron/highlight-anchors.mjs';
import {QuestionLink,type QuestionLinks} from './QuestionMarkers';
import {TableRegion} from './TableRegion';
import type {PDFDocumentProxy} from 'pdfjs-dist';

export type ReflowTask={blockId:string;blockIds:string[];done:number;total:number;batch:boolean;automatic?:boolean};
type SpanView={type:string;quote:string;color?:string;target?:'source'|'translation'};
type Aligned={spans:SpanView[];error?:string};

type InlineQuestion={id:string;end:number};
function renderHighlighted(text:string,spans:SpanView[]|undefined,renderId:string,showAutomatic:boolean,questions:InlineQuestion[]=[],onQuestion?:QuestionLinks['onQuestion']){
  const marks=composeHighlightRanges(text,spans??[],{renderId,showAutomatic});
  const out:ReactNode[]=[];
  const stops=[...new Set([0,text.length,...marks.flatMap(mark=>[mark.start,mark.end]),...questions.map(question=>question.end)])].sort((a,b)=>a-b);
  let markIndex=0;
  for(let i=1;i<stops.length;i++){
    const start=stops[i-1],end=stops[i];
    while(marks[markIndex]&&marks[markIndex].end<=start)markIndex++;
    const mark=marks[markIndex],part=text.slice(start,end);
    out.push(mark&&mark.start<=start?<mark key={start} className={`hl ${mark.type}`} style={mark.type==='manual'&&mark.color?{background:mark.color}:undefined}>{part}</mark>:part);
    if(onQuestion)for(const question of questions)if(question.end===end)out.push(<QuestionLink key={question.id} id={question.id} onQuestion={onQuestion}/>);
  }
  return out;
}

function FigureCaption({text,translation,spans,translatedSpans,renderId,showAutomatic,sourceQuestions,translationQuestions,onQuestion}:{text:string;translation?:string;spans?:SpanView[];translatedSpans?:SpanView[];renderId:string;showAutomatic:boolean;sourceQuestions?:InlineQuestion[];translationQuestions?:InlineQuestion[];onQuestion?:QuestionLinks['onQuestion']}){
  const [open,setOpen]=useState(false);
  const long=(text.length+(translation?.length??0))>120;
  return <div className={`figure-caption${open?' open':''}`}>
    <p className="figure-caption-text">{renderHighlighted(text,spans?.filter(s=>(s.target??'source')!=='translation'),renderId,showAutomatic,sourceQuestions,onQuestion)}</p>
    {translation&&<p className="figure-caption-text translation inline-translation">{renderHighlighted(translation,[...(translatedSpans??[]),...(spans?.filter(s=>s.target==='translation')??[])],renderId,showAutomatic,translationQuestions,onQuestion)}</p>}
    {long&&<button type="button" className="figure-caption-toggle" onClick={()=>setOpen(!open)}>{open?'收起图注':'展开图注'}</button>}
  </div>;
}
function FigureImage({docId,name,disabled}:{docId:string;name:string;disabled:boolean}){
  const image=useRef<HTMLImageElement>(null);
  const [url,setUrl]=useState<string|null>(null),[failed,setFailed]=useState(false);
  useEffect(()=>{
    if(!docId||!name){setFailed(true);return;}
    let alive=true,object:string|null=null;
    api<Uint8Array>('figure',docId,name).then(bytes=>{
      if(!alive)return;
      object=URL.createObjectURL(new Blob([bytes.slice().buffer],{type:'image/png'}));
      setUrl(object);
    }).catch(()=>{if(alive)setFailed(true);});
    return ()=>{alive=false;if(object)URL.revokeObjectURL(object);};
  },[docId,name]);
  if(url)return <div className="ocr-surface"><img ref={image} src={url} alt="原文图片" loading="lazy"/><ImageSelection surface={image} docId={docId} disabled={disabled}/></div>;
  return <div className={`figure-placeholder${failed?' failed':''}`}>{failed?'原文图片无法显示':'正在载入原文图片…'}</div>;
}

export function ReflowReader({docId,container,pdf,onOriginal,zoom,blocks,notes,selected,translations,errors,task,disabled,busy,settings,autoTranslate,onAutoChange,highlights,highlightOn,highlightBusy,onHighlightChange,inkStrokes=[],inkActive=false,inkColor='#e0483d',inkWidth=3,onInkCommit,onSelect,onEdit,onTranslate,onStop,onUsage,questions,onQuestion,preview}:QuestionLinks&{
  docId:string;preview?:boolean;
  pdf:PDFDocumentProxy|null;onOriginal:(block:Block)=>void;
  container:RefObject<HTMLDivElement|null>;zoom:number;blocks:Block[];notes:Note[];selected:string|null;
  translations:Record<string,string>;errors:Record<string,string>;task:ReflowTask|null;disabled:boolean;busy:string;settings:Settings|null;
  autoTranslate:boolean;onAutoChange:(enabled:boolean)=>void;
  highlights:Record<string,{type:string;quote:string;color?:string;target?:'source'|'translation'}[]>;highlightOn:boolean;highlightBusy:boolean;onHighlightChange:(enabled:boolean)=>void;
  inkStrokes?:InkStroke[];inkActive?:boolean;inkColor?:string;inkWidth?:number;onInkCommit?:(stroke:Omit<InkStroke,'id'|'mode'|'page'>)=>void;
  onSelect:(block:Block)=>void;onEdit:(block:Block)=>void;onTranslate:(block?:Block|Block[],automatic?:boolean)=>void;onStop:()=>void;onUsage:()=>void;
}){
  const translating=(id:string)=>task?.blockIds?.includes(id)??task?.blockId===id;
  // Page furniture (headers, footers, watermarks, page numbers) is never shown in
  // reflow reading: only article content is rendered.
  const content=useMemo(()=>blocks.filter(b=>!b.repeat),[blocks]);
  const pages=useMemo(()=>{
    const groups=new Map<number,Block[]>();
    for(const block of content){
      if(!groups.has(block.page))groups.set(block.page,[]);
      groups.get(block.page)!.push(block);
    }
    return Array.from(groups);
  },[content]);
  const questionPositions=useMemo(()=>{
    const byBlock=new Map<string,InlineQuestion[]>();
    for(const {id,anchor} of questions??[]){
      const location=anchor.anchor;
      const candidates=content.filter(block=>block.page===anchor.page||block.id===location?.renderId);
      const textFor=(block:Block)=>anchor.target==='translation'?translations[block.id]??'':['figure','table'].includes(block.kind)?block.caption??'':block.text;
      const exact=candidates.find(block=>block.id===location?.renderId);
      let hits:{block:Block;end:number}[]=[];
      if(exact&&location&&location.end<=textFor(exact).length&&location.textHash===textFingerprint(textFor(exact))){
        hits=[{block:exact,end:location.end}];
      }else{
        for(const block of candidates){
          const value=textFor(block),range=locateQuote(value,anchor.quote);
          if(range&&!locateQuote(value.slice(range.end),anchor.quote))hits.push({block,end:range.end});
        }
        const preferred=hits.filter(({block})=>block.id===anchor.block_id);
        if(preferred.length===1)hits=preferred;
      }
      if(hits.length!==1)continue;
      const [{block,end}]=hits,key=block.id+':'+anchor.target;
      const entries=byBlock.get(key)??[];
      entries.push({id,end});byBlock.set(key,entries);
    }
    return byBlock;
  },[content,questions,translations]);
  const questionProps=(id:string)=>({sourceQuestions:questionPositions.get(id+':source'),translationQuestions:questionPositions.get(id+':translation'),onQuestion});
  const [viewportVersion,setViewportVersion]=useState(0);
  const [aligned,setAligned]=useState<Record<string,Aligned>>({});
  const alignmentRequests=useRef(new Map<string,string>());
  function alignmentKey(b:Block){return JSON.stringify([docId,b.id,['figure','table'].includes(b.kind)?b.caption:b.text,translations[b.id],spansForBlock(highlights,b.id)]);}
  function translatedSpans(b:Block){return aligned[alignmentKey(b)]?.spans??[];}
  useEffect(()=>()=>{
    for(const requestId of alignmentRequests.current.values())void api('cancel',requestId).catch(()=>{});
    alignmentRequests.current.clear();
  },[docId]);
  // Old cached translations receive the same alignment as newly translated text.
  // Only visible marked paragraphs are queued; original highlights remain intact.
  useEffect(()=>{
    if(disabled||document.hidden)return;
    const root=container.current;if(!root)return;
    const bounds=root.getBoundingClientRect();
    for(const b of content){
      if(alignmentRequests.current.size>=2)break;
      if(!translations[b.id])continue;
      const spans=(spansForBlock(highlights,b.id)??[]).filter((s:SpanView)=>s.target!=='translation');
      const source=['figure','table'].includes(b.kind)?b.caption??'':b.text;
      if(!composeHighlightRanges(source,spans,{renderId:b.id,showAutomatic:highlightOn}).length)continue;
      const element=Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]')).find(el=>el.dataset.blockId===b.id);
      if(!element)continue;const box=element.getBoundingClientRect();
      if(box.bottom<=bounds.top||box.top>=bounds.bottom)continue;
      const key=alignmentKey(b);if(aligned[key]||alignmentRequests.current.has(key))continue;
      const requestId=crypto.randomUUID();alignmentRequests.current.set(key,requestId);
      api<{spans:SpanView[]}>('alignHighlights',{docId,blockId:b.id,translation:translations[b.id],requestId}).then(result=>{
        if(alignmentRequests.current.get(key)===requestId)setAligned(prior=>({...prior,[key]:{spans:result.spans}}));
      }).catch(error=>{
        if(alignmentRequests.current.get(key)===requestId)setAligned(prior=>({...prior,[key]:{spans:[],error:error instanceof Error?error.message:'同步失败'}}));
      }).finally(()=>{
        if(alignmentRequests.current.get(key)===requestId){alignmentRequests.current.delete(key);setViewportVersion(n=>n+1);}
      });
    }
  },[docId,blocks,translations,highlights,highlightOn,disabled,settings,viewportVersion,aligned,container]);
  function alignmentRetry(b:Block){
    const key=alignmentKey(b),error=aligned[key]?.error;
    return error?<button className="text-button" title={error} onClick={e=>{e.stopPropagation();setAligned(prior=>{const next={...prior};delete next[key];return next;});}}>重试高亮同步</button>:null;
  }
  // Observe actual reading visibility, with no prefetch queue for off-screen pages.
  useEffect(()=>{
    const root=container.current;if(!root)return;
    const update=()=>setViewportVersion(n=>n+1);
    const observer=new IntersectionObserver(update,{root,threshold:[0,.1,.5,1]});
    root.querySelectorAll('.reflow-block,.reflow-figure').forEach(el=>observer.observe(el));
    const resize=new ResizeObserver(update);resize.observe(root);
    root.addEventListener('scroll',update,{passive:true});document.addEventListener('visibilitychange',update);
    return()=>{observer.disconnect();resize.disconnect();root.removeEventListener('scroll',update);document.removeEventListener('visibilitychange',update);};
  },[blocks,container]);
  useEffect(()=>{
    if(!autoTranslate||(task&&!task.automatic)||disabled||document.hidden||!(settings?.translationModel||settings?.model))return;
    const timer=setTimeout(()=>{
      if(document.hidden)return;
      const root=container.current;if(!root)return;
      const box=root.getBoundingClientRect(),top=box.top;
      const byId=new Map(blocks.map(b=>[b.id,b]));
      const usable=(el:HTMLElement)=>{
        const id=el.dataset.blockId;if(!id||translations[id]||errors[id])return false;
        const b=byId.get(id);if(!b||b.kind==='byline'||b.repeat)return false;
        const source=['figure','table'].includes(b.kind)?(b.caption??''):b.text;return source.trim().length>3&&/\p{L}/u.test(source);
      };
      const elements=[...root.querySelectorAll<HTMLElement>('.reflow-block,.reflow-figure')];
      const visible=elements.filter(el=>{
        if(!usable(el))return false;
        const r=el.getBoundingClientRect();return r.bottom>top+8&&r.top<box.bottom-12;
      });
      if(!visible.length){onTranslate([],true);return;}
      // Translate what is on screen plus the next four paragraphs, so a short
      // scroll no longer waits for a brand-new round of requests.
      const lastVisible=elements.indexOf(visible[visible.length-1]);
      const ahead=elements.slice(lastVisible+1).filter(usable).slice(0,4);
      onTranslate([...visible,...ahead].map(el=>byId.get(el.dataset.blockId!)!),true);
    },250);
    return()=>clearTimeout(timer);
  },[autoTranslate,disabled,task,translations,errors,blocks,settings,viewportVersion,onTranslate,container]);
  function captionTools(b:Block){
    if(!b.caption)return null;
    return <><button type="button" className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onTranslate(b);}}>{translating(b.id)?'正在翻译…':translations[b.id]?'重译题注':b.kind==='figure'?'翻译图注':'翻译表题'}</button>
      {translations[b.id]&&<><button type="button" className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onEdit({...b,text:b.caption!});}}>修订题注</button>
      <TranslationCheck source={b.caption} result={translations[b.id]}/></>}</>;
  }
  return <div className="reflow-scroll" ref={container}><div className="reflow-document" style={{fontSize:Math.round(18*zoom)}}>
    {content.length?pages.map(([page,pageBlocks])=><section data-page={page} key={page}>
      <div className="reflow-page-label">第 {page} 页</div>
      {pageBlocks.map(b=>b.kind==='table'
        ?<figure key={b.id} className="reflow-figure reflow-table" data-block-id={b.id}><TableRegion disabled={inkActive} pdf={pdf} block={b} onOriginal={()=>onOriginal(b)}/><figcaption onClick={()=>onSelect({...b,text:b.caption||b.text})}><FigureCaption {...questionProps(b.id)} translatedSpans={translatedSpans(b)} text={b.caption||'原文表格'} translation={translations[b.id]} spans={spansForBlock(highlights,b.id) as SpanView[]|undefined} renderId={b.id} showAutomatic={highlightOn}/>{captionTools(b)}</figcaption></figure>
        :b.kind==='figure'
        ?<figure key={b.id} className="reflow-figure" data-block-id={b.id}><FigureImage docId={b.doc_id??''} name={b.text} disabled={inkActive}/><figcaption><FigureCaption {...questionProps(b.id)} translatedSpans={translatedSpans(b)} text={b.caption||'原文图片'} translation={translations[b.id]} spans={spansForBlock(highlights,b.id) as SpanView[]|undefined} renderId={b.id} showAutomatic={highlightOn}/>{captionTools(b)}{pdf&&<button type="button" className="text-button" onClick={()=>onOriginal(b)}>查看原文</button>}</figcaption></figure>
        :<article key={b.id} data-block-id={b.id} data-repeat={b.repeat?'true':undefined} className={`reflow-block ${b.kind==='heading'?'heading':b.kind==='title'?'title':b.kind==='byline'?'byline':''} ${selected===b.id?'selected':''} ${notes.some(n=>!noteTurnId(n)&&n.block_id===b.id)?'has-note':''}`} onClick={()=>onSelect(b)}>
        <p role="button" tabIndex={0} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onSelect(b);}}}>{renderHighlighted(b.text,(spansForBlock(highlights,b.id) as SpanView[]|undefined)?.filter(span=>(span.target??'source')!=='translation'),b.id,highlightOn,questionPositions.get(b.id+':source'),onQuestion)}</p>
        {pdf&&b.bbox[2]>0&&b.bbox[3]>0&&isEquation(b.text)&&<details className="equation-preview" onClick={e=>e.stopPropagation()}>
          <summary>核对原版公式</summary>
          <TableRegion equation disabled={inkActive} pdf={pdf} block={b} onOriginal={()=>onOriginal(b)}/>
        </details>}
        {translations[b.id]&&<div className="inline-translation" lang={settings?.target==='English'?'en':settings?.target==='日本語'?'ja':'zh'}><p>{renderHighlighted(translations[b.id],[...translatedSpans(b),...((spansForBlock(highlights,b.id) as SpanView[]|undefined)?.filter(span=>span.target==='translation')??[])],b.id,highlightOn,questionPositions.get(b.id+':translation'),onQuestion)}</p></div>}
        {translations[b.id]&&<TranslationCheck source={b.text} result={translations[b.id]}/>}
        {!b.repeat&&<div className={`reflow-block-actions ${translating(b.id)?'translating':''}`}><span>{translating(b.id)?'正在翻译…':''}</span>
          {pdf&&<button type="button" className="text-button reflow-source-button" onClick={e=>{e.stopPropagation();onOriginal(b);}}>查看原文</button>}
          {translations[b.id]&&<button type="button" className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onEdit(b);}}>修订译文</button>}{alignmentRetry(b)}{b.kind!=='byline'&&b.text.trim().length>3&&/\p{L}/u.test(b.text)&&(translating(b.id)?<LoaderCircle size={14} className="spin"/>:<button className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onTranslate(b);}}><Languages size={13}/>{errors[b.id]?'重试翻译':translations[b.id]?'重新翻译':'翻译'}</button>)}
        </div>}
        {errors[b.id]&&<div className="reflow-translation-error" role="alert">{errors[b.id]}</div>}
      </article>)}
    </section>):<div className="empty-tool"><ScanText size={28}/><h3>还没有可重排的文字</h3><p>{busy||'扫描件或复杂文献可以尝试增强解析。'}</p></div>}
    <div className="reflow-end">{preview?'正在完成全文重排。其他页可暂时在原版中阅读。':'文献内容到此结束'}</div>
    <InkCanvas strokes={inkStrokes} active={inkActive} color={inkColor} width={inkWidth} onCommit={stroke=>onInkCommit?.(stroke)} className="reflow-ink"/>
  </div></div>;
}

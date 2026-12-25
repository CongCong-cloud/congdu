import {academicFormatter} from './academic-type.mjs';
import {unresolvedGlyphCount} from './pdf-glyphs.mjs';
import {foldedPublicationRegion,visibleReadingElements} from './publication-notes.mjs';
import {pairedCuts} from './sentence-cuts.mjs';
import {WidthGrips} from './ReadingStyle';
import {FigureViewer} from './FigureViewer';
import {figureLinks} from './desk-index.mjs';
import {figureStudyLinks,isFigureLegend} from './figure-study.mjs';
import {useFigureStudy,type StudyRef} from './FigureStudyContext';
import {isEquation} from './reader-helpers.mjs';
import {viewportTranslationQueue} from './auto-translation.mjs';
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

type Token={start:number,end:number,kind:string,refs?:string};
type Format=(text:string,id:string)=>Token[];
function styledPart(text:string,token?:Token){
  if(!token)return text;
  const kind=token.kind;
  if(kind==='species')return <i className="academic-species">{text}</i>;
  if(kind==='cite')return <sup className="academic-citation" data-citation={token.refs}>{text}</sup>;
  if(kind==='native-cite')return <span className="academic-native academic-native-citation" data-citation={token.refs}>{text.split(/([,，;；–—-])/u).map((part,i)=>/^[,，;；–—-]$/u.test(part)?<sup className="native-cite-separator" key={i}>{part}</sup>:part)}</span>;
  if(kind==='sup')return <sup className="academic-script">{text}</sup>;
  if(kind==='sub')return <sub className="academic-script">{text}</sub>;
  return <span className={'academic-'+kind}>{text}</span>;
}
type InlineQuestion={id:string;end:number};
function renderHighlighted(text:string,spans:SpanView[]|undefined,renderId:string,showAutomatic:boolean,questions:InlineQuestion[]=[],onQuestion?:QuestionLinks['onQuestion'],cuts?:number[],format?:Format){
  const tokens=format?.(text,renderId)??[];
  const marks=composeHighlightRanges(text,spans??[],{renderId,showAutomatic});
  const linked=(el:HTMLElement,active:boolean)=>{
    const group=el.closest('.reflow-block');
    if(!group||group.classList.contains('translation-folded'))return;
    for(const part of group.querySelectorAll('[data-sentence="'+el.dataset.sentence+'"]'))part.toggleAttribute('data-linked',active);
  };
  const out:ReactNode[]=[],rows:ReactNode[]=[];
  let sentence=0;
  const stops=[...new Set([0,text.length,...(cuts??[]),...tokens.flatMap(t=>[t.start,t.end]),...marks.flatMap(mark=>[mark.start,mark.end]),...questions.map(question=>question.end)])].sort((a,b)=>a-b);
  let markIndex=0,tokenIndex=0;
  for(let i=1;i<stops.length;i++){
    const start=stops[i-1],end=stops[i];
    while(marks[markIndex]&&marks[markIndex].end<=start)markIndex++;
    while(tokens[tokenIndex]&&tokens[tokenIndex].end<=start)tokenIndex++;
    const token=tokens[tokenIndex],mark=marks[markIndex];
    const value=text.slice(start,end);
    const part=token&&token.start<=start?<span key={start}>{styledPart(value,token)}</span>:value;
    out.push(mark&&mark.start<=start?<mark key={start} className={`hl ${mark.type}`} style={mark.type==='manual'&&mark.color?{background:mark.color}:undefined}>{part}</mark>:part);
    if(onQuestion)for(const question of questions)if(question.end===end)out.push(<QuestionLink key={question.id} id={question.id} onQuestion={onQuestion}/>);
    if(cuts&&end===cuts[sentence]){
      rows.push(<span key={sentence} className="sentence-line" data-sentence={sentence}
        onMouseEnter={e=>linked(e.currentTarget,true)} onMouseLeave={e=>linked(e.currentTarget,false)}
        >{out.splice(0)}</span>);
      sentence++;
    }
  }
  return cuts?rows:out;
}

function FigureCaption({format,text,translation,spans,translatedSpans,renderId,showAutomatic,sourceQuestions,translationQuestions,onQuestion}:{format?:Format;text:string;translation?:string;spans?:SpanView[];translatedSpans?:SpanView[];renderId:string;showAutomatic:boolean;sourceQuestions?:InlineQuestion[];translationQuestions?:InlineQuestion[];onQuestion?:QuestionLinks['onQuestion']}){
  const [open,setOpen]=useState(false);
  const long=(text.length+(translation?.length??0))>120;
  return <div className={`figure-caption${open?' open':''}`}>
    <p className="figure-caption-text">{renderHighlighted(text,spans?.filter(s=>(s.target??'source')!=='translation'),renderId,showAutomatic,sourceQuestions,onQuestion,undefined,format)}</p>
    {translation&&<p className="figure-caption-text translation inline-translation">{renderHighlighted(translation,[...(translatedSpans??[]),...(spans?.filter(s=>s.target==='translation')??[])],renderId,showAutomatic,translationQuestions,onQuestion,undefined,format)}</p>}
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

export function ReflowReader({academic,finding,sentenceMode,onWidth,docId,container,pdf,onOriginal,zoom,blocks,notes,selected,translations,errors,task,disabled,busy,settings,autoTranslate,budgetPaused,prefetch,onAutoQueueClear,onAutoChange,highlights,highlightOn,highlightBusy,onHighlightChange,inkStrokes=[],inkActive=false,inkColor='#e0483d',inkWidth=3,onInkCommit,onSelect,onEdit,onTranslate,onStop,onUsage,questions,onQuestion,preview}:QuestionLinks&{
  docId:string;preview?:boolean;academic:boolean;finding:boolean;sentenceMode:boolean;onWidth:(width:number)=>void;
  pdf:PDFDocumentProxy|null;onOriginal:(block:Block)=>void;
  container:RefObject<HTMLDivElement|null>;zoom:number;blocks:Block[];notes:Note[];selected:string|null;
  translations:Record<string,string>;errors:Record<string,string>;task:ReflowTask|null;disabled:boolean;busy:string;settings:Settings|null;
  autoTranslate:boolean;budgetPaused:boolean;prefetch:number;onAutoQueueClear:()=>void;onAutoChange:(enabled:boolean)=>void;
  highlights:Record<string,{type:string;quote:string;color?:string;target?:'source'|'translation'}[]>;highlightOn:boolean;highlightBusy:boolean;onHighlightChange:(enabled:boolean)=>void;
  inkStrokes?:InkStroke[];inkActive?:boolean;inkColor?:string;inkWidth?:number;onInkCommit?:(stroke:Omit<InkStroke,'id'|'mode'|'page'>)=>void;
  onSelect:(block:Block)=>void;onEdit:(block:Block)=>void;onTranslate:(block?:Block|Block[],automatic?:boolean)=>void;onStop:()=>void;onUsage:()=>void;
}){
  const [folded,fold]=useState<Set<string>>(()=>new Set());
  function toggleFold(id:string){
    fold(current=>{
      const next=new Set(current);
      if(next.has(id))next.delete(id);else next.add(id);
      return next;
    });
  }
  const translating=(id:string)=>task?.blockIds?.includes(id)??task?.blockId===id;
  // Page furniture (headers, footers, watermarks, page numbers) is never shown in
  // reflow reading: only article content is rendered.
  const content=useMemo(()=>blocks.filter(b=>!b.repeat),[blocks]);
  const format=useMemo(()=>academic?academicFormatter(content) as Format:undefined,[academic,content]);
  const sentenceMap=useMemo(()=>{
    const result=new Map<string,{source?:number[],translation?:number[]}>();
    if(sentenceMode)for(const b of content){
      if(translations[b.id]&&!['figure','table','title','byline','heading'].includes(b.kind))
        result.set(b.id,pairedCuts(b.text,translations[b.id])??{});
    }
    return result;
  },[sentenceMode,content,translations]);
  const [viewer,showViewer]=useState<string|null>(null);
  const study=useFigureStudy(),pauseAuto=!!study?.pauseAuto;
  const figures=useMemo(()=>content.filter(b=>b.kind==='figure'||b.kind==='table'),[content]);
  const links=useMemo(()=>figureLinks(figures),[figures]);
  const currentFigure=viewer?figures.findIndex(b=>b.id===viewer):-1;
  const studyLinks=useMemo(()=>new Map(content.filter(b=>b.kind==='text'&&study?.items.length&&!isFigureLegend(b,study.items)).map(b=>[b.id,figureStudyLinks(study!.items,b.text) as StudyRef[]])),[content,study?.items]);
  function jumps(text:string,id:string){
    if(study&&study.items.length&&!inkActive){
      const refs=studyLinks.get(id)??[];
      if(!refs.length)return null;
      return <div className="figure-jumps">{refs.map(ref=><button type="button" key={ref.key} data-link-status={ref.status} data-figure-key={ref.key} aria-pressed={ref.status==='exact'&&ref.ids[0]===study.activeId} title={ref.status==='exact'?'在侧窗查看整幅图表':ref.status==='ambiguous'?'多个同号图，手动选择':'未匹配对应图表，手动核对'} onClick={e=>{e.stopPropagation();study.open(ref,e.currentTarget);}}>{ref.status==='exact'?'查看 ':ref.status==='ambiguous'?'选择 ':'核对 '}{ref.label}{ref.labels.length>1?' 等':''}</button>)}</div>;
    }
    const found=links(text);
    if(!found.length||inkActive)return null;
    return <div className="figure-jumps">{found.map(({index,label}:{index:number,label:string})=>
      <button type="button" key={index} onClick={e=>{e.stopPropagation();showViewer(figures[index].id);}}>查看 {label}</button>)}</div>;
  }
  function zoomFigure(e:React.MouseEvent,b:Block){
    if(!inkActive&&e.target instanceof Element&&e.target.matches('img,canvas')){e.stopPropagation();showViewer(b.id);}
  }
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
  const questionProps=(id:string)=>({format,sourceQuestions:questionPositions.get(id+':source'),translationQuestions:questionPositions.get(id+':translation'),onQuestion});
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
    if(finding||pauseAuto||disabled||document.hidden)return;
    const root=container.current;if(!root)return;
    const bounds=root.getBoundingClientRect();
    for(const b of content){
      if(alignmentRequests.current.size>=2)break;
      if(!translations[b.id])continue;
      const spans=(spansForBlock(highlights,b.id)??[]).filter((s:SpanView)=>s.target!=='translation');
      const source=['figure','table'].includes(b.kind)?b.caption??'':b.text;
      if(!composeHighlightRanges(source,spans,{renderId:b.id,showAutomatic:highlightOn}).length)continue;
      const element=Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]')).find(el=>el.dataset.blockId===b.id);
      if(!element||foldedPublicationRegion(element))continue;const box=element.getBoundingClientRect();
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
  },[docId,blocks,translations,highlights,highlightOn,disabled,finding,pauseAuto,settings,viewportVersion,aligned,container]);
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
    const scrolled=()=>{onAutoQueueClear();update()};
    const visibility=()=>{if(document.hidden)onAutoQueueClear();update()};
    root.addEventListener('scroll',scrolled,{passive:true});document.addEventListener('visibilitychange',visibility);
    return()=>{observer.disconnect();resize.disconnect();root.removeEventListener('scroll',scrolled);document.removeEventListener('visibilitychange',visibility);};
  },[blocks,container]);
  useEffect(()=>{
    if(finding||pauseAuto||budgetPaused||!autoTranslate||(task&&!task.automatic)||disabled||document.hidden||!(settings?.translationModel||settings?.model))return;
    const timer=setTimeout(()=>{
      if(document.hidden)return;
      const root=container.current;if(!root)return;
      const box=root.getBoundingClientRect();
      const byId=new Map(blocks.map(b=>[b.id,b]));
      const elements=visibleReadingElements(root.querySelectorAll<HTMLElement>('.reflow-block,.reflow-figure')) as HTMLElement[];
      onTranslate(viewportTranslationQueue(elements,byId,translations,errors,box,prefetch),true);
    },250);
    return()=>clearTimeout(timer);
  },[finding,pauseAuto,budgetPaused,autoTranslate,prefetch,disabled,task,translations,errors,blocks,settings,viewportVersion,onTranslate,container]);
  function captionTools(b:Block){
    const enlarge=<button type="button" className="text-button" disabled={inkActive} onClick={e=>{e.stopPropagation();showViewer(b.id);}}>放大查看</button>;
    if(!b.caption)return enlarge;
    return <>{enlarge}<button type="button" className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onTranslate(b);}}>{translating(b.id)?'正在翻译…':translations[b.id]?'重译题注':b.kind==='figure'?'翻译图注':'翻译表题'}</button>
      {translations[b.id]&&<><button type="button" className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onEdit({...b,text:b.caption!});}}>修订题注</button>
      <TranslationCheck source={b.caption} result={translations[b.id]}/></>}</>;
  }
  function bodyLines(b:Block){
    const pair=folded.has(b.id)?undefined:sentenceMap.get(b.id);
    const source=renderHighlighted(b.text,(spansForBlock(highlights,b.id) as SpanView[]|undefined)?.filter(span=>(span.target??'source')!=='translation'),b.id,highlightOn,questionPositions.get(b.id+':source'),onQuestion,pair?.source,format);
    const translation=translations[b.id]?renderHighlighted(translations[b.id],[...translatedSpans(b),...((spansForBlock(highlights,b.id) as SpanView[]|undefined)?.filter(span=>span.target==='translation')??[])],b.id,highlightOn,questionPositions.get(b.id+':translation'),onQuestion,pair?.translation,format):null;
    const lang=settings?.target==='English'?'en':settings?.target==='日本語'?'ja':'zh';
    const original=(value:ReactNode,index=0)=><p key={'s'+index} data-part={pair?.source?index:undefined}
      role="button" tabIndex={0} onKeyDown={e=>{if(e.target===e.currentTarget&&(e.key==='Enter'||e.key===' ')){e.preventDefault();onSelect(b);}}}>{value}</p>;
    const result=(value:ReactNode,index=0)=><div className="inline-translation" key={'t'+index} lang={lang}>
      <p data-part={pair?.translation?index:undefined}>{value}</p></div>;
    if(pair?.source&&translation)return source.flatMap((line,i)=>[original(line,i),result(translation[i],i)]);
    return <>{original(source)}{translation&&result(translation)}</>;
  }
  function renderBlock(b:Block){return b.kind==='table'
        ?<figure key={b.id} onDoubleClick={e=>zoomFigure(e,b)} className="reflow-figure reflow-table" data-block-id={b.id}><TableRegion disabled={inkActive} pdf={pdf} block={b} onOriginal={()=>onOriginal(b)}/><figcaption onClick={()=>onSelect({...b,text:b.caption||b.text})}><FigureCaption {...questionProps(b.id)} translatedSpans={translatedSpans(b)} text={b.caption||'原文表格'} translation={translations[b.id]} spans={spansForBlock(highlights,b.id) as SpanView[]|undefined} renderId={b.id} showAutomatic={highlightOn}/>{captionTools(b)}</figcaption></figure>
        :b.kind==='figure'
        ?<figure key={b.id} onDoubleClick={e=>zoomFigure(e,b)} className="reflow-figure" data-block-id={b.id}><FigureImage docId={b.doc_id??''} name={b.text} disabled={inkActive}/><figcaption><FigureCaption {...questionProps(b.id)} translatedSpans={translatedSpans(b)} text={b.caption||'原文图片'} translation={translations[b.id]} spans={spansForBlock(highlights,b.id) as SpanView[]|undefined} renderId={b.id} showAutomatic={highlightOn}/>{captionTools(b)}{pdf&&<button type="button" className="text-button" onClick={()=>onOriginal(b)}>查看原文</button>}</figcaption></figure>
        :<article key={b.id} data-paired={sentenceMap.get(b.id)?.source?'yes':sentenceMap.has(b.id)?'fallback':undefined} data-block-id={b.id} data-repeat={b.repeat?'true':undefined} className={`reflow-block ${folded.has(b.id)?"translation-folded":""} ${b.kind==='heading'?'heading':b.kind==='title'?'title':b.kind==='byline'?'byline':b.kind==='publication-note'?'publication-note':''} ${selected===b.id?'selected':''} ${notes.some(n=>!noteTurnId(n)&&n.block_id===b.id)?'has-note':''}`} onClick={()=>onSelect(b)}>
        {bodyLines(b)}
        {pdf&&b.bbox[2]>0&&b.bbox[3]>0&&isEquation(b.text)&&<details className="equation-preview" onClick={e=>e.stopPropagation()}>
          <summary>核对原版公式</summary>
          <TableRegion equation disabled={inkActive} pdf={pdf} block={b} onOriginal={()=>onOriginal(b)}/>
        </details>}
        {translations[b.id]&&<TranslationCheck source={b.text} result={translations[b.id]}/>}
        {b.kind==='text'&&figures.length>0&&jumps(b.text,b.id)}
        {!b.repeat&&<div className={`reflow-block-actions ${translating(b.id)?'translating':''}`}><span>{translating(b.id)?'正在翻译…':''}</span>
          {pdf&&<button type="button" className="text-button reflow-source-button" onClick={e=>{e.stopPropagation();onOriginal(b);}}>查看原文</button>}
          {translations[b.id]&&<button type="button" className="text-button fold-translation" aria-expanded={!folded.has(b.id)} onClick={e=>{e.stopPropagation();toggleFold(b.id);}}>{folded.has(b.id)?'展开译文':'收起译文'}</button>}
          {translations[b.id]&&<button type="button" className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onEdit(b);}}>修订译文</button>}{alignmentRetry(b)}{b.kind!=='byline'&&b.text.trim().length>3&&/\p{L}/u.test(b.text)&&(translating(b.id)?<LoaderCircle size={14} className="spin"/>:<button className="text-button" disabled={disabled||!!task} onClick={e=>{e.stopPropagation();onTranslate(b);}}><Languages size={13}/>{errors[b.id]?'重试翻译':translations[b.id]?'重新翻译':'翻译'}</button>)}
        </div>}
        {errors[b.id]&&<div className="reflow-translation-error" role="alert">{errors[b.id]}</div>}
      </article>;}
  return <div className="reflow-scroll" ref={container}><div className="reflow-document" style={{fontSize:Math.round(18*zoom)}}>
    {!inkActive&&content.length>0&&<WidthGrips key={docId} blocks={blocks} change={onWidth}/>}
    {currentFigure>=0&&<FigureViewer docId={docId} blocks={content} items={figures} initial={currentFigure} pdf={pdf} translations={translations} original={onOriginal} close={()=>showViewer(null)}/>}
    {content.length?pages.map(([page,pageBlocks])=><section data-page={page} key={page}>
      <div className="reflow-page-label">第 {page} 页</div>
      {(()=>{const flagged=pageBlocks.filter(b=>unresolvedGlyphCount(b.kind==='figure'||b.kind==='table'?b.caption||'':b.text));const total=flagged.reduce((sum,b)=>sum+unresolvedGlyphCount(b.kind==='figure'||b.kind==='table'?b.caption||'':b.text),0);return total>0&&<div className="glyph-warning" role="status">本页有 {total} 个未能确认的字形，保留原始文字层。{pdf&&<button type="button" className="text-button" onClick={()=>onOriginal(flagged[0])}>核对原版</button>}</div>})()}
            {pageBlocks.filter(b=>b.kind!=='publication-note').map(renderBlock)}
      {pageBlocks.some(b=>b.kind==='publication-note')&&<details key={'publication:'+docId+':'+page} className="publication-notes" data-publication-notes="true" onToggle={()=>{onAutoQueueClear();setViewportVersion(n=>n+1)}}>
        <summary className="publication-note-summary"><span className="publication-note-label">首页出版附注</span><span className="publication-note-count">{pageBlocks.filter(b=>b.kind==='publication-note').length} 项 · 保留原页位置</span><span className="publication-note-show">展开</span><span className="publication-note-hide">收起</span></summary>
        <div className="publication-note-content">{pageBlocks.filter(b=>b.kind==='publication-note').map(renderBlock)}</div>
      </details>}
    </section>):<div className="empty-tool"><ScanText size={28}/><h3>还没有可重排的文字</h3><p>{busy||'扫描件或复杂文献可以尝试增强解析。'}</p></div>}
    <div className="reflow-end">{preview?'正在完成全文重排。其他页可暂时在原版中阅读。':'文献内容到此结束'}</div>
    <InkCanvas strokes={inkStrokes} active={inkActive} color={inkColor} width={inkWidth} onCommit={stroke=>onInkCommit?.(stroke)} className="reflow-ink"/>
  </div></div>;
}

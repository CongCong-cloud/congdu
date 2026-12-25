import {useEffect,useMemo,useRef,useState} from 'react';
import {ChevronDown,ChevronRight,PanelLeftClose,ListTree} from 'lucide-react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import type {Block} from './types';
import type {ReadingPosition} from './reading-position';
import {parsedOutline,nativeTarget,activeOutline} from './outline-model.mjs';
import './outline-dock.css';

export type OutlineItem={id:string;title:string;level:number;page:number;x?:number;y?:number;index?:number;blockId?:string;block?:Block};
async function readOutline(pdf:PDFDocumentProxy):Promise<OutlineItem[]>{
  const tree=await pdf.getOutline();const rows:OutlineItem[]=[];
  async function visit(items:typeof tree,level:number){
    for(const node of items||[]){
      if(node.dest){
        try{
          const dst=typeof node.dest==='string'?await pdf.getDestination(node.dest):node.dest;
          if(dst?.length){
            const number=1+(typeof dst[0]==='number'?dst[0]:await pdf.getPageIndex(dst[0]));
            if(number>=1&&number<=pdf.numPages){
              const item:OutlineItem={id:'native:'+rows.length,title:node.title.trim()||'未命名章节',level:level+1,page:number};
              const kind=dst[1]?.name,left=kind==='XYZ'||kind==='FitV'||kind==='FitBV'||kind==='FitR'?dst[2]:null,top=kind==='XYZ'?dst[3]:kind==='FitH'||kind==='FitBH'?dst[2]:kind==='FitR'?dst[5]:null;
              if(Number.isFinite(left)||Number.isFinite(top)){
                const sheet=await pdf.getPage(number),view=sheet.getViewport({scale:1});
                const [x,y]=view.convertToViewportPoint(Number.isFinite(left)?left:sheet.view[0],Number.isFinite(top)?top:sheet.view[3]);
                // Do not infer a missing component from a rotated destination.
                if(Number.isFinite(left)&&view.rotation%180===0)item.x=Math.max(0,Math.min(1,x/view.width));
                if(Number.isFinite(top)&&view.rotation%180===0)item.y=Math.max(0,Math.min(1,y/view.height));
              }
              rows.push(item);
            }
          }
        }catch{/* A broken destination is not shown as a usable chapter. */}
      }
      if(node.items?.length&&level<20)await visit(node.items,level+1);
    }
  }
  await visit(tree,0);return rows;
}
export function PaperOutline({pdf,blocks,raw,position,close,jump}:{pdf:PDFDocumentProxy|null;blocks:Block[];raw:Block[];position:ReadingPosition|null;close:()=>void;jump:(item:OutlineItem)=>void}){
  const [native,setNative]=useState<OutlineItem[]|null>(null),[source,useSource]=useState<'native'|'headings'>('headings'),[query,search]=useState(''),[collapsed,setCollapsed]=useState<Set<string>>(()=>new Set());
  const list=useRef<HTMLDivElement>(null);
  const headings=useMemo(()=>parsedOutline(blocks) as OutlineItem[],[blocks]);
  useEffect(()=>{let live=true;setNative(null);if(pdf)void readOutline(pdf).then(items=>{if(live){setNative(items);if(items.length)useSource('native');}}).catch(()=>{if(live)setNative([]);});return()=>{live=false};},[pdf]);
  const resolvedNative=useMemo(()=>native?.map(r=>nativeTarget(r,headings) as OutlineItem)??[],[native,headings]);
  const rows=source==='native'&&resolvedNative.length?resolvedNative:headings;
  const highlighted=activeOutline(rows,position,blocks,raw);
  const {parents,groups}=useMemo(()=>{
    const stack:OutlineItem[]=[],parents=new Map<string,string[]>(),groups=new Set<string>();
    for(const row of rows){
      while(stack.length&&stack.at(-1)!.level>=row.level)stack.pop();
      if(stack.length)groups.add(stack.at(-1)!.id);parents.set(row.id,stack.map(x=>x.id));stack.push(row);
    }
    return {parents,groups};
  },[rows]);
  useEffect(()=>{
    if(!highlighted||query.trim())return;
    const path=parents.get(highlighted)??[];
    if(path.some(id=>collapsed.has(id)))setCollapsed(prev=>new Set([...prev].filter(id=>!path.includes(id))));
  },[highlighted,parents,query]);
  useEffect(()=>{
    if(!highlighted||query.trim())return;
    const root=list.current,node=root?.querySelector<HTMLElement>('[data-outline-id="'+CSS.escape(highlighted)+'"]');
    if(!root||!node)return;
    const r=node.getBoundingClientRect(),box=root.getBoundingClientRect();
    if(r.top<box.top)root.scrollTop+=r.top-box.top-8;
    else if(r.bottom>box.bottom)root.scrollTop+=r.bottom-box.bottom+8;
  },[highlighted,collapsed,query]);
  const hits=rows.filter(r=>query.trim()?r.title.toLowerCase().includes(query.trim().toLowerCase()):!(parents.get(r.id)??[]).some(id=>collapsed.has(id)));
  function toggle(id:string){setCollapsed(old=>{const next=new Set(old);if(next.has(id))next.delete(id);else next.add(id);return next;});}
  return <aside className="outline-dock" aria-label="章节目录" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close();}}}>
    <header className="outline-head"><ListTree size={17}/><div><strong>章节目录</strong><small>第 {position?.page??1} 页 · {rows.length} 节</small></div><button aria-label="关闭目录" title="关闭目录 (Esc)" onClick={close}><PanelLeftClose size={17}/></button></header>
    <div className="outline-controls">
      <input type="search" aria-label="筛选章节" placeholder="筛选章节标题" value={query} onChange={e=>search(e.target.value)}/>
      <div className="outline-source"><span>{source==='native'&&resolvedNative.length?'PDF 内嵌目录':'解析标题'}</span>{!!resolvedNative.length&&<button className="text-button" onClick={()=>{useSource(source==='native'?'headings':'native');setCollapsed(new Set());}}>{source==='native'?'显示解析标题':'显示内嵌目录'}</button>}{native===null&&<small>读取内嵌目录…</small>}</div>
    </div>
    <nav aria-label="文章章节" ref={list} className="outline-list">
      {hits.map(row=><div className={'outline-row'+(row.id===highlighted?' current':'')} key={row.id} data-outline-id={row.id} style={{paddingInlineStart:'calc(var(--cd-space-1) * '+Math.min(6,Math.max(0,row.level-1))*2+')'}}>
        {groups.has(row.id)&&!query.trim()?<button className="outline-expand" aria-label={(collapsed.has(row.id)?'展开 ':'收起 ')+row.title} aria-expanded={!collapsed.has(row.id)} onClick={()=>toggle(row.id)}>{collapsed.has(row.id)?<ChevronRight size={14}/>:<ChevronDown size={14}/>}</button>:<span className="outline-indent" aria-hidden="true"/>}
        <button className="outline-jump" aria-current={row.id===highlighted?'location':undefined} data-outline-page={row.page} data-outline-block={row.blockId} title={row.title} onClick={()=>jump(row)}><span>{row.title}</span><small>{row.id===highlighted?'当前 · ':''}第 {row.page} 页</small></button>
      </div>)}
      {!hits.length&&<p className="outline-empty">{query?'没有匹配章节。':native===null?'正在读取目录…':'未识别章节，请使用文内查找或页码跳转。'}</p>}
    </nav>
    {position?.mode==='pdf'&&position.x===undefined&&<p className="outline-hint">原版双栏可点击目标段落，再切换重排，定位到对应栏位。</p>}
  </aside>;
}

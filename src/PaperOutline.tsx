import {useRef,useState} from 'react';
import type {PDFDocumentProxy} from 'pdfjs-dist';
import type {Block} from './types';

type Item={title:string,level:number,page?:number,dest?:string|any[]};
async function readOutline(pdf:PDFDocumentProxy){
  const tree=await pdf.getOutline();
  const rows:Item[]=[];
  function visit(items:typeof tree,level:number){
    for(const node of items||[]){
      if(node.dest)rows.push({title:node.title.trim()||'未命名章节',level,dest:node.dest});
      if(node.items?.length&&level<30)visit(node.items,level+1);
    }
  }
  visit(tree,0);
  return rows;
}
export function PaperOutline({pdf,blocks,go}:{pdf:PDFDocumentProxy|null,blocks:Block[],go:(n:number,b?:Block)=>void}){
  const ref=useRef<HTMLDialogElement>(null);
  const [outline,setOutline]=useState<Item[]|null>(null),[query,search]=useState(''),[error,fail]=useState('');
  const [headings,useHeadings]=useState(false),[visible,show]=useState(false);
  async function display(){
    if(!pdf)return;
    fail('');search('');show(true);ref.current?.showModal();
    if(outline===null){
      const rows=await readOutline(pdf).catch(()=>[]);
      setOutline(rows);useHeadings(!rows.length);
    }
  }
  async function jump(item:Item&{block?:Block}){
    if(!pdf)return;
    try{
      let page=item.page;
      if(!page){
        const dest=typeof item.dest==='string'?await pdf.getDestination(item.dest):item.dest;
        if(!dest?.length)throw Error();
        page=1+(typeof dest[0]==='number'?dest[0]:await pdf.getPageIndex(dest[0]));
      }
      if(!Number.isInteger(page)||page<1||page>pdf.numPages)throw Error();
      if(ref.current?.open){ref.current.close();go(page,item.block);}
    }catch{fail('目录目标无效，请尝试解析标题或直接输入页码。');}
  }
  const rows=visible?(headings?blocks.filter(b=>!b.repeat&&['heading','title'].includes(b.kind)&&b.text.trim()).map(b=>({title:b.text,level:b.kind==='title'?0:1,page:b.page,block:b})):outline||[]):[];
  const hits=rows.filter(row=>row.title.toLowerCase().includes(query.trim().toLowerCase()));
  return <>
    <button onClick={display} disabled={!pdf}>目录</button>
    <dialog ref={ref} className="desk-dialog" onClose={()=>show(false)}>
      <header><strong>文章目录</strong><button onClick={()=>ref.current?.close()}>关闭目录</button></header>
      <input type="search" aria-label="筛选章节" placeholder="搜索章节标题" value={query} onChange={e=>search(e.target.value)}/>
      <div style={{margin:'10px 0'}}>{outline===null?'正在读取目录…':headings?'解析标题':'PDF 内嵌目录'} · {hits.length} 项
        {!!outline?.length&&<button className="text-button" onClick={()=>useHeadings(!headings)}>{headings?'显示内嵌目录':'显示解析标题'}</button>}</div>
      {error&&<p role="alert">{error}</p>}
      <div className="desk-list">
        {hits.map((row,i)=><button key={i} style={{paddingLeft:10+Math.min(row.level,6)*16}} onClick={()=>jump(row)}>
          {row.page&&<span style={{float:'right',opacity:.7}}>第 {row.page} 页</span>}{row.title}
        </button>)}
        {outline!==null&&!hits.length&&<p>{query?'没有匹配章节。':'未找到可用标题，可用文内查找定位。'}</p>}
      </div>
    </dialog>
  </>;
}

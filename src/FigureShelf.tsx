import {useEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {api,type Block,type Paper} from './types';
import {Comparison} from './FigureViewer';

type Saved={key:string,id:string,title:string,figureId:string,page:number,caption:string,tag:string};
type Props={papers:Paper[],close:()=>void,open:(id:string,page:number)=>void};

export function FigureShelf({papers,close,open}:Props){
  const dialog=useRef<HTMLDialogElement>(null);
  const [rows,setRows]=useState<Saved[]>([]),[progress,report]=useState('正在读取收藏…');
  const [query,search]=useState(''),[category,filter]=useState('');
  const [selected,pick]=useState<string[]>([]),[view,show]=useState<Saved[]>([]);
  const needle=query.trim().toLowerCase();
  const matches=rows.filter(r=>(!category||category===r.tag)&&(r.title+' '+r.caption).toLowerCase().includes(needle));
  useEffect(()=>{
    const node=dialog.current;node?.showModal();
    return()=>node?.close();
  },[]);
  useEffect(()=>{
    if(view.length)return;
    let live=true;
    async function load(){
      const result:Saved[]=[];
      let failures=0,missing=0;
      report('正在读取收藏…');
      for(const paper of papers){
        if(!live)return;
        try{
          const raw=localStorage.getItem('congdu.figureTags.'+paper.id);
          if(!raw)continue;
          const tags=JSON.parse(raw);
          const ids=new Set(Object.keys(tags).filter(k=>typeof tags[k]==='string'&&tags[k]));
          if(!ids.size)continue;
          const blocks=await api<Block[]>('blocks',paper.id);
          for(const b of blocks){
            if(b.repeat||!['figure','table'].includes(b.kind)||!ids.delete(b.id))continue;
            result.push({key:JSON.stringify([paper.id,b.id]),id:paper.id,title:paper.title,figureId:b.id,page:b.page,
              caption:b.caption||(b.kind==='table'?'未命名表格':'未命名插图'),tag:tags[b.id]});
          }
          missing+=ids.size;
        }catch{failures++}
      }
      if(!live)return;
      setRows(result);
      pick(prev=>prev.filter(k=>result.some(r=>r.key===k)));
      report([failures?failures+' 篇读取失败':'',missing?missing+' 项无法匹配当前图表':''].filter(Boolean).join(' · '));
    }
    void load();
    return()=>{live=false};
  },[papers,view]);
  const picked=selected.flatMap(key=>rows.filter(r=>r.key===key));
  return createPortal(<dialog ref={dialog} className="figure-viewer figure-shelf" aria-label="图表收藏夹"
    onCancel={e=>{if(view.length){e.preventDefault();show([])}else close()}}>
    <header><strong>图表收藏</strong>
      {view.length?<button onClick={()=>show([])}>返回收藏</button>:<>
        <input type="search" aria-label="搜索收藏图表" placeholder="搜索论文标题或题注" value={query} onChange={e=>search(e.target.value)}/>
        <select aria-label="筛选收藏分类" value={category} onChange={e=>filter(e.target.value)}>
          <option value="">全部分类</option>
          {['重点','方法','结果','待核对'].map(t=><option key={t}>{t}</option>)}
        </select>
        <button disabled={!selected.length} onClick={()=>pick([])}>清空选择</button>
        <button className="compare-saved" disabled={picked.length!==2} onClick={()=>show(picked)}>并排对照 {picked.length}/2</button>
      </>}
      <button aria-label="关闭图表收藏" onClick={close}>关闭</button>
    </header>
    {view.length?<div className="figure-panes">{view.map(r=><Comparison key={r.key} id={r.id} title={r.title} figureId={r.figureId} open={open}/>)}</div>:
      <div className="saved-list">
        <p role="status">{progress||(!rows.length?'在重排中双击图表，选择收藏分类后即可在这里查看。':matches.length+' 项 · 共 '+rows.length+' 项')}</p>
        {matches.map(r=><article key={r.key}>
          <input type="checkbox" aria-label={'选择 '+r.caption} checked={selected.includes(r.key)} disabled={selected.length===2&&!selected.includes(r.key)}
            onChange={e=>pick(e.target.checked?[...selected,r.key]:selected.filter(k=>k!==r.key))}/>
          <div><small>{r.tag} · {r.title} · 第 {r.page} 页</small>
            <button onClick={()=>show([r])}>{r.caption}</button></div>
          <button onClick={()=>open(r.id,r.page)}>查看原页</button>
        </article>)}
      </div>}
  </dialog>,document.body);
}

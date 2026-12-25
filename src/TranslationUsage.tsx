import {useEffect,useRef,useState} from 'react';
import {api,type AutoBudgetStatus} from './types';
type Stats={httpAttempts:number;autoHttpAttempts:number;manualHttpAttempts:number;budgetBlocked:number;budgetPausedTasks:number;fullHits:number;chunkHits:number;manualHits:number;mergedChunks:number;sharedChunks:number;abandonedQueued:number;abandonedSent:number;flights:number;completed:number;failed:number;cancelled:number;active:number};
type Props={budget:AutoBudgetStatus;prefetch:number;change:(n:number)=>void;available:number;discarded:number;waiting:number;working:number;reloading:boolean};
export function TranslationUsage({budget,prefetch,change,available,discarded,waiting,working,reloading}:Props){
  const dialog=useRef<HTMLDialogElement>(null),[open,setOpen]=useState(false),[stats,setStats]=useState<Stats|null>(null),[error,setError]=useState(false);
  const [draft,setDraft]=useState(String(budget.limit)),[saving,setSaving]=useState(false),[budgetError,setBudgetError]=useState('');
  const limit=Number(draft),validLimit=draft.trim()!==''&&Number.isSafeInteger(limit)&&limit>=0&&limit<=100000;
  async function updateBudget(reset=false){
    setSaving(true);setBudgetError('');try{const result=await api<AutoBudgetStatus>(reset?'translationBudgetReset':'translationBudgetLimit',...(reset?[]:[limit]));setDraft(String(result.limit));}
    catch(error){setBudgetError(error instanceof Error?error.message:'预算设置未保存。');}finally{setSaving(false);}
  }
  useEffect(()=>{
    if(!open)return;
    let alive=true;
    const refresh=()=>api<Stats>('translationStats').then(v=>{if(alive){setStats(v);setError(false)}}).catch(()=>{if(alive)setError(true)});
    void refresh();const timer=setInterval(refresh,750);
    return()=>{alive=false;clearInterval(timer)};
  },[open]);
  return <>
    <button type="button" title="控制自动预取范围、查看本地模型实际提交次数" onClick={()=>{setDraft(String(budget.limit));setBudgetError('');setOpen(true);dialog.current?.showModal()}}>翻译调度</button>
    {budget.exhausted&&<span role="status" data-budget-paused="true" className="budget-pause-badge" title="在翻译调度调整上限或重置；手动翻译仍可用">自动预算已满 {budget.used}/{budget.limit}</span>}
    <dialog ref={dialog} className="desk-dialog translation-usage" aria-labelledby="translation-usage-title" onClose={()=>setOpen(false)}>
      <header><strong id="translation-usage-title">翻译调度与本地统计</strong><button onClick={()=>dialog.current?.close()}>关闭</button></header>
      <label className="translation-prefetch">自动翻译范围
        <select aria-label="自动翻译预取范围" value={prefetch} onChange={event=>change(Number(event.target.value))}>
          <option value={0}>仅当前可见段落</option><option value={2}>当前屏 + 后 2 段</option><option value={4}>当前屏 + 后 4 段（原默认）</option>
        </select>
      </label>
      <section className="translation-budget-controls" aria-label="自动翻译请求预算">
        <h3>自动请求预算（实际 HTTP）</h3>
        <div className="translation-budget-control"><label>本轮上限 <input type="number" min={0} max={100000} step={1} aria-label="自动模型请求上限" value={draft} onChange={event=>setDraft(event.target.value)}/></label>
          <button type="button" disabled={!validLimit||saving||limit===budget.limit} onClick={()=>void updateBudget()}>应用上限</button>
          <button type="button" disabled={saving||budget.used===0} onClick={()=>void updateBudget(true)}>重置本轮预算</button>
        </div>
        <p data-metric="budgetUsed">本轮自动已发起 <strong>{budget.used}</strong> / {budget.limit||'不限'} 次{budget.exhausted?' · 已暂停自动新请求':''}</p>
        {budgetError&&<p role="alert">{budgetError}</p>}
        <p>0 表示不限（默认）。上限保存在本机；重启或点「重置本轮预算」清零本轮计数，调整上限不清零。提高上限或重置后，原自动开关若开启，自动翻译继续；手动翻译不占此预算。</p>
      </section>
      <p>页面停稳后按当前范围排队。已缓存、收起的出版附注和查找期间不会触发新的自动翻译；滚动时清理旧队列，已开始的段落可完成。显式段落与批量翻译不受预取范围限制。</p>
      <dl className="translation-metrics" aria-label="本篇译文与等待队列">
        <div><dt>本篇可用译文</dt><dd data-metric="available">{reloading?'读取中':available}</dd></div>
        <div><dt>正在处理段落</dt><dd data-metric="working">{working}</dd></div>
        <div><dt>阅读器待处理段落</dt><dd data-metric="waiting">{waiting}</dd></div>
        <div><dt>本窗口撤出旧队列项</dt><dd data-metric="discarded">{discarded}</dd></div>
      </dl>
      <h3>自本次程序启动（所有文献）</h3>
      {error?<p role="status">暂时无法读取统计，稍后自动重试。</p>:stats?<dl className="translation-metrics" aria-label="本次启动翻译统计">
        {([['httpAttempts','已发起译文模型 HTTP 请求'],['autoHttpAttempts','自动 HTTP（本次启动）'],['manualHttpAttempts','显式 HTTP（本次启动）'],['budgetBlocked','预算拦截未发出次数'],['budgetPausedTasks','因预算暂停的翻译任务'],['fullHits','整段缓存命中'],['chunkHits','分块缓存命中'],['manualHits','人工修订命中'],['mergedChunks','同段重复分块合并'],['sharedChunks','跨段/跨文献订阅合并'],['abandonedQueued','未发出即撤除的模型分块'],['abandonedSent','发出后最后订阅撤除'],['flights','当前有订阅的模型分块'],['completed','已完成翻译任务'],['failed','失败任务'],['cancelled','取消任务']] as const).map(([key,label])=><div key={key}><dt>{label}</dt><dd data-metric={key}>{stats[key]}</dd></div>)}
      </dl>:<p role="status">正在读取本地计数…</p>}
      <p className="translation-metrics-note">计数只记录聪读翻译服务；自动包括阅读预取、即时选区翻译和 Obsidian 自动归档译文。有明确手动订阅时同一实际HTTP归为显式请求。请求含失败、已发出后取消及认证重试。跨段或跨文献的相同分块可复用同一个在途请求；单个调用取消不会取消剩余订阅。撤出队列不代表已经发出请求。缓存展示与显式命中分别统计；这不是官方 token、账单或套餐剩余额度，也不计问答/自动高亮等其他功能。</p>
    </dialog>
  </>;
}

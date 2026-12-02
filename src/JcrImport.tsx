import {useEffect,useState} from 'react';
import {api} from './types';
type Import={id:string;filename:string;year:number;rows:number;imported:string};
type Status={selectedYear:number|null;years:number[];imports:Import[]};
type Preview={id:string;filename:string;headers:string[];jifColumns:{index:number;label:string;year:number|null}[];rows:number;sample:string[][]};
export function JcrImport({disabled,notify}:{disabled:boolean;notify:(message:string,error?:boolean)=>void}){
  const [status,setStatus]=useState<Status|null>(null),[preview,setPreview]=useState<Preview|null>(null),[column,setColumn]=useState(0),[year,setYear]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('');
  useEffect(()=>{let live=true;api<Status>('jcrStatus').then(value=>{if(live)setStatus(value);}).catch(e=>{if(live)setError(e.message);});return()=>{live=false;};},[]);
  async function choose(){
    setBusy(true);setError('');
    try{const draft=await api<Preview|null>('jcrPreview');if(!draft)return;setPreview(draft);const first=[...draft.jifColumns].sort((a,b)=>(b.year??0)-(a.year??0))[0];setColumn(first.index);setYear(first.year?String(first.year):'');}catch(e){setError(e instanceof Error?e.message:'无法读取数据表。');}finally{setBusy(false);}
  }
  async function commit(){
    if(!preview)return;setBusy(true);setError('');
    try{const result=await api<{status:Status;imported:number;skipped:number;missingJif:number;duplicateRows:number;duplicate:boolean}>('jcrCommit',{draftId:preview.id,year:Number(year),columnIndex:column});setStatus(result.status);setPreview(null);notify(result.duplicate?'这份数据已导入，已选择对应年份':`已导入 ${result.imported} 条期刊记录，合并 ${result.duplicateRows} 条重复记录，跳过 ${result.skipped} 行；${result.missingJif} 条缺少可判定 JIF。新检索使用 ${year} 年数据。`);}catch(e){setError(e instanceof Error?e.message:'导入失败。');}finally{setBusy(false);}
  }
  async function selectYear(value:number){setBusy(true);setError('');try{setStatus(await api<Status>('jcrYear',value));notify(`新检索将使用 ${value} 年 JIF 数据`);}catch(e){setError(e instanceof Error?e.message:'无法选择年份。');}finally{setBusy(false);}}
  async function remove(id:string){setBusy(true);setError('');try{setStatus(await api<Status>('jcrRemove',id));}catch(e){setError(e instanceof Error?e.message:'移除失败。');}finally{setBusy(false);}}
  return <details className="jcr-panel"><summary>JCR 期刊指标{status?.selectedYear?` · ${status.selectedYear} 年`:' · 尚未导入'}</summary>
    <p>从学校 JCR 导出 CSV，保留期刊名、ISSN/eISSN 和年度 JIF。按所选年份匹配，缺失值继续待核实。</p>
    <div className="jcr-links"><button className="text-button" onClick={()=>api('literatureOpen','https://jcr.clarivate.com/').catch(e=>notify(e.message,true))}>打开 JCR ↗</button><button className="text-button" onClick={()=>api('literatureOpen','https://sep.ucas.ac.cn/').catch(e=>notify(e.message,true))}>国科大 SEP ↗</button></div>
    <button className="button secondary small" disabled={disabled||busy} onClick={choose}>{busy?'正在处理…':'导入 JCR CSV'}</button>
    {preview&&<div className="jcr-preview"><strong>{preview.filename} · {preview.rows} 行</strong>
      <label>年度 JIF 列<select aria-label="年度 JIF 列" value={column} disabled={busy||disabled} onChange={e=>{const selected=preview.jifColumns.find(c=>c.index===Number(e.target.value))!;setColumn(selected.index);setYear(selected.year?String(selected.year):'');}}>{preview.jifColumns.map(c=><option key={c.index} value={c.index}>{c.label}</option>)}</select></label>
      <label>JIF 数据年份<input aria-label="JIF 数据年份" type="number" min="1997" max="2100" placeholder="例如 2025" value={year} readOnly={!!preview.jifColumns.find(c=>c.index===column)?.year} disabled={busy||disabled} onChange={e=>setYear(e.target.value)}/></label>
      <p>确认指标的数据年份。五年影响因子、JCI 和 JCR 分区不能替代年度 JIF。</p>
      <div className="jcr-preview-table"><table><thead><tr>{preview.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{preview.sample.map((row,i)=><tr key={i}>{preview.headers.map((_,j)=><td key={j}>{row[j]??''}</td>)}</tr>)}</tbody></table></div>
      <div className="jcr-actions"><button className="button primary small" disabled={busy||disabled||!/^\d{4}$/.test(year)} onClick={commit}>确认导入</button><button className="text-button" disabled={busy} onClick={()=>setPreview(null)}>取消预览</button></div>
    </div>}
    {!!status?.years.length&&<label className="jcr-year">新检索使用年份<select aria-label="JIF 匹配年份" disabled={disabled||busy} value={status.selectedYear??''} onChange={e=>selectYear(Number(e.target.value))}>{status.years.map(y=><option key={y} value={y}>{y}</option>)}</select></label>}
    {!!status?.imports.length&&<ul className="jcr-imports">{status.imports.map(item=><li key={item.id}><span>{item.filename}<small>{item.year} 年 · {item.rows} 条期刊记录</small></span><button className="text-button" disabled={disabled||busy} onClick={()=>remove(item.id)}>移除此表</button></li>)}</ul>}
    <p>数据来自你导入的表格；已完成的回答和任务保留原指标快照。导入后请重新检索以使用新数据。</p>
    {error&&<p className="research-error" role="alert">{error}</p>}
  </details>;
}

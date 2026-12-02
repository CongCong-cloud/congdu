export type Jif={status:'matched'|'unmatched'|'conflict'|'unavailable';year:number|null;value:number|null;display:string;eligibility:'pass'|'fail'|'pending'|'unfiltered';source?:string;filename?:string;matchedIssn?:string;reason?:string};
export function jifLabel(jif?:Jif){
  if(jif?.status==='matched')return `导入表 JIF ${jif.year}：${jif.display}`;
  if(jif?.status==='conflict')return `IF 待核实 · ${jif.year} 年数据冲突`;
  if(jif?.status==='unavailable')return `IF 待核实 · ${jif.year} 年表中缺少有效值`;
  return 'IF 待核实';
}
export function eligibilityLabel(jif?:Jif){return jif?.eligibility==='pass'?'本轮 IF 符合':jif?.eligibility==='fail'?'本轮 IF 不符合':jif?.eligibility==='pending'?'本轮 IF 待核实':'';}

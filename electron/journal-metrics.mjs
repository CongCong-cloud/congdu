import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const MAX_BYTES=16*1024*1024;
const normal=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g,'');
const currentYear=()=>Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'Asia/Hong_Kong'}).format(new Date()));
export function normalizeIssn(value){
  const s=String(value??'').trim().toUpperCase().replace(/-/g,'');
  if(!/^\d{7}[\dX]$/.test(s)||s==='00000000')return null;
  const sum=[...s.slice(0,7)].reduce((n,c,i)=>n+Number(c)*(8-i),0)+(s[7]==='X'?10:Number(s[7]));
  return sum%11===0?s.slice(0,4)+'-'+s.slice(4):null;
}
const issns=value=>[...new Set((String(value??'').match(/\d{4}-?\d{3}[\dXx]/g)??[]).map(normalizeIssn).filter(Boolean))];
export function parseJif(value){
  const display=String(value??'').trim();
  const match=/^(<)?\s*(\d+(?:\.\d+)?)$/.exec(display);
  if(!match||Number(match[2])>10000)return {value:null,operator:null,display:display.slice(0,30)||'未提供'};
  return {value:Number(match[2]),operator:match[1]?'lt':'eq',display:(match[1]||'')+match[2]};
}
export function parseDelimited(text,delimiter){
  const rows=[];let row=[],field='',quoted=false,closed=false;
  function cell(){row.push(field);field='';closed=false;if(row.length>150)throw new Error('表格列数过多。');}
  function line(){cell();if(row.some(c=>c.trim()))rows.push(row);row=[];if(rows.length>60000)throw new Error('一次最多导入 60000 行。');}
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){field+='"';i++;}else{quoted=false;closed=true;}}else field+=c;}
    else if(c===delimiter)cell();
    else if(c==='\r'||c==='\n'){if(c==='\r'&&text[i+1]==='\n')i++;line();}
    else if(c==='"'&&!field&&!closed)quoted=true;
    else if(closed){
      // JCR exports percentage cells as "100"%, including a trailing empty
      // column. Preserve the percent suffix without changing column positions.
      if(c==='%'&&/^\d+(?:\.\d+)?$/.test(field))field+='%';
      else if(!/\s/.test(c))throw new Error('CSV 引号格式不正确。');
    }
    else field+=c;
    if(field.length>16000)throw new Error('表格单元格内容过长。');
  }
  if(quoted)throw new Error('CSV 引号未闭合。');
  if(field||row.length||closed)line();return rows;
}
export function inspectTable(text){
  text=text.replace(/^\uFEFF/,'');
  let best=null;
  for(const delimiter of [',','\t',';']){
    let rows;try{rows=parseDelimited(text,delimiter);}catch(error){if(!best)best={error};continue;}
    for(let index=0;index<Math.min(60,rows.length);index++){
      const headers=rows[index],find=aliases=>headers.findIndex(h=>aliases.includes(normal(h)));
      const title=find(['journalname','journaltitle','fulljournaltitle','journal','期刊名称','期刊名']);
      const issn=find(['issn','pissn','printissn','issnprint']);
      const eissn=find(['eissn','electronicissn','onlineissn','issnonline','电子issn']);
      const year=find(['jifyear','jcryear','year','年份','数据年份','指标年份']);
      const jifColumns=headers.flatMap((h,i)=>{
        const key=normal(h),base=key.replace(/(?:19|20)\d{2}/g,'');
        if(!['jif','journalimpactfactor','impactfactor','journalimpactfactorjif','影响因子','期刊影响因子'].includes(base))return [];
        return [{index:i,label:h,year:Number(/(?:19|20)\d{2}/.exec(key)?.[0])||null}];
      });
      if(title<0||(issn<0&&eissn<0)||!jifColumns.length)continue;
      const score=10+jifColumns.length+Number(issn>=0)+Number(eissn>=0);
      if(!best?.headers||score>best.score)best={headers,rows:rows.slice(index+1),mapping:{title,issn,eissn,year},jifColumns,score};
    }
  }
  if(!best?.headers)throw new Error('未识别到 JCR 表头。请从 JCR 导出 CSV，包含期刊名、ISSN/eISSN 和年度 JIF 列；不支持仅有 JCI、分区或五年影响因子的表格。');
  if(!best.rows.length)throw new Error('表格没有期刊数据。');
  return best;
}
export function metricLabel(jif){
  if(jif?.status==='matched')return `导入表 JIF ${jif.year}：${jif.display}`;
  if(jif?.status==='conflict')return `IF 待核实：${jif.year} 年导入数据冲突`;
  if(jif?.status==='unavailable')return `IF 待核实：${jif.year} 年表中未提供可判定的 JIF`;
  return 'IF 待核实';
}
export class JournalMetrics {
  constructor(library){
    this.library=library;this.drafts=new Map();this.cache=null;
    library.db.run(`CREATE TABLE IF NOT EXISTS jcr_imports(id TEXT PRIMARY KEY,filename TEXT NOT NULL,sha256 TEXT NOT NULL,year INTEGER NOT NULL,column_index INTEGER NOT NULL,imported TEXT NOT NULL,rows INTEGER NOT NULL,UNIQUE(sha256,year,column_index));
      CREATE TABLE IF NOT EXISTS jcr_entries(id TEXT PRIMARY KEY,import_id TEXT NOT NULL REFERENCES jcr_imports(id) ON DELETE CASCADE,title TEXT NOT NULL,identifiers TEXT NOT NULL,value REAL,operator TEXT,display TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS jcr_identifiers(issn TEXT NOT NULL,entry_id TEXT NOT NULL REFERENCES jcr_entries(id) ON DELETE CASCADE,PRIMARY KEY(issn,entry_id));
      CREATE INDEX IF NOT EXISTS jcr_issn ON jcr_identifiers(issn);`);
    library.flush();
  }
  status(){
    const imports=this.library.all('SELECT * FROM jcr_imports ORDER BY imported DESC,rowid DESC');
    return {selectedYear:this.library.setting('jcrYear'),years:[...new Set(imports.map(i=>i.year))].sort((a,b)=>b-a),imports};
  }
  selectYear(year){
    if(!Number.isInteger(year)||!this.status().years.includes(year))throw new Error('请选择已有导入数据的 JIF 年份。');
    this.library.setSetting('jcrYear',year);return this.status();
  }
  previewFile(file){
    if(!['.csv','.tsv','.txt'].includes(path.extname(file).toLowerCase()))throw new Error('请从 JCR 导出 CSV 文件；Excel 表可另存为 CSV UTF-8 后导入。');
    const stat=fs.statSync(file);if(!stat.isFile()||stat.size>MAX_BYTES)throw new Error('请选择不超过 16 MB 的 JCR 表格。');
    const bytes=fs.readFileSync(file);let text;
    if(bytes[0]===255&&bytes[1]===254)text=new TextDecoder('utf-16le').decode(bytes);
    else try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{text=new TextDecoder('gb18030',{fatal:true}).decode(bytes);}
    const table=inspectTable(text),id=crypto.randomUUID(),now=Date.now();
    for(const [key,value] of this.drafts)if(now-value.created>15*60*1000)this.drafts.delete(key);
    if(this.drafts.size>=5)this.drafts.delete(this.drafts.keys().next().value);
    const draft={...table,id,filename:path.basename(file),sha256:crypto.createHash('sha256').update(bytes).digest('hex'),created:now};
    this.drafts.set(id,draft);
    return {id,filename:draft.filename,headers:table.headers,jifColumns:table.jifColumns,rows:table.rows.length,sample:table.rows.slice(0,4)};
  }
  commit({draftId,year,columnIndex}={}){
    const draft=this.drafts.get(draftId);
    if(!draft||Date.now()-draft.created>15*60*1000)throw new Error('导入预览已过期，请重新选择文件。');
    if(!Number.isInteger(year)||year<1997||year>currentYear())throw new Error('请输入有效的 JIF 数据年份。');
    const column=draft.jifColumns.find(c=>c.index===columnIndex);
    if(!column)throw new Error('请选择年度 JIF 列。');
    if(column.year&&column.year!==year)throw new Error('所选列的 JIF 年份与填写年份不一致。');
    const existing=this.library.one('SELECT id FROM jcr_imports WHERE sha256=? AND year=? AND column_index=?',[draft.sha256,year,columnIndex]);
    if(existing){this.library.setSetting('jcrYear',year);return {duplicate:true,imported:0,skipped:0,duplicateRows:0,missingJif:0,status:this.status()};}
    const records=[],seen=new Set();let skipped=0,missingJif=0,duplicateRows=0;
    for(const row of draft.rows){
      const title=String(row[draft.mapping.title]??'').trim().slice(0,500);
      const identifiers=[...new Set([...issns(row[draft.mapping.issn]),...issns(row[draft.mapping.eissn])])];
      const rowYear=draft.mapping.year>=0?String(row[draft.mapping.year]??'').trim():'';
      if(rowYear&&rowYear!==String(year))throw new Error('表格包含与所选年份不同的数据，请按年份分别导入。');
      if(!title||!identifiers.length){skipped++;continue;}
      const jif=parseJif(row[columnIndex]),key=JSON.stringify([identifiers.slice().sort(),jif.value,jif.operator,jif.display]);
      if(seen.has(key)){duplicateRows++;continue;}seen.add(key);if(jif.value===null)missingJif++;
      records.push({title,identifiers,...jif});
    }
    if(!records.length)throw new Error('没有可导入的期刊行，请检查 ISSN/eISSN 是否完整有效。');
    const id=crypto.randomUUID(),now=new Date().toISOString();
    this.library.transaction(()=>{
      this.library.db.run('INSERT INTO jcr_imports VALUES(?,?,?,?,?,?,?)',[id,draft.filename,draft.sha256,year,columnIndex,now,records.length]);
      for(const row of records){
        const entryId=crypto.randomUUID();this.library.db.run('INSERT INTO jcr_entries VALUES(?,?,?,?,?,?,?)',[entryId,id,row.title,JSON.stringify(row.identifiers),row.value,row.operator,row.display]);
        for(const identifier of row.identifiers)this.library.db.run('INSERT INTO jcr_identifiers VALUES(?,?)',[identifier,entryId]);
      }
      this.library.db.run('INSERT OR REPLACE INTO settings VALUES(?,?)',['jcrYear',JSON.stringify(year)]);
    });
    this.cache=null;this.drafts.delete(draftId);return {imported:records.length,skipped,missingJif,duplicateRows,duplicate:false,status:this.status()};
  }
  remove(id){
    if(typeof id!=='string'||id.length>100)throw new Error('数据表标识不正确。');
    this.library.transaction(()=>this.library.db.run('DELETE FROM jcr_imports WHERE id=?',[id]));this.cache=null;
    const status=this.status();if(!status.years.includes(status.selectedYear))this.library.setSetting('jcrYear',status.years[0]??null);
    return this.status();
  }
  index(){
    if(this.cache)return this.cache;
    const result=new Map();
    for(const row of this.library.all('SELECT n.issn,e.*,i.year,i.filename,i.sha256,i.imported FROM jcr_identifiers n JOIN jcr_entries e ON e.id=n.entry_id JOIN jcr_imports i ON i.id=e.import_id ORDER BY i.imported DESC,i.rowid DESC')){
      const key=row.year+':'+row.issn;if(!result.has(key))result.set(key,[]);result.get(key).push(row);
    }
    this.cache=result;return result;
  }
  annotate(papers,{year=this.library.setting('jcrYear'),minImpactFactor=null}={}){
    return papers.map(p=>{
      const identifiers=issns(p.issn),matches=new Map();
      for(const identifier of identifiers)for(const entry of this.index().get(year+':'+identifier)??[])matches.set(entry.id,{...entry,matchedIssn:identifier});
      const rows=[...matches.values()],values=new Set(rows.map(r=>JSON.stringify([r.value,r.operator])));
      let jif={status:'unmatched',year:year??null,value:null,display:'待核实',eligibility:'pending',reason:!year?'尚未选择导入数据年份':identifiers.length?'所选年份的导入表未匹配到此 ISSN':'文献未提供有效 ISSN'};
      if(rows.length){
        const row=rows[0],conflict=values.size>1;
        const eligibility=row.value===null?'pending':row.operator==='lt'?(minImpactFactor&&row.value<=minImpactFactor?'fail':'pending'):minImpactFactor===null?'unfiltered':row.value>=minImpactFactor?'pass':'fail';
        jif={status:conflict?'conflict':row.value===null?'unavailable':'matched',year,value:conflict?null:row.value,display:conflict?'数据冲突':row.display,eligibility:conflict?'pending':eligibility,matchedIssn:row.matchedIssn,source:'用户导入的 JCR 表',filename:row.filename,sha256:row.sha256,imported:row.imported,reason:conflict?'相同 ISSN 在所选年份的导入记录不一致':row.value===null?'导入表未提供可判定的 JIF':''};
      }
      return {...p,jif};
    });
  }
  summarize(papers,year){
    return {year:year??null,pass:papers.filter(p=>p.jif?.eligibility==='pass').length,fail:papers.filter(p=>p.jif?.eligibility==='fail').length,pending:papers.filter(p=>!p.jif||p.jif.eligibility==='pending').length};
  }
}

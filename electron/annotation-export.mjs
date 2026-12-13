export function filterRows(rows,doc,query){
  const needle=query.trim().toLowerCase();
  return rows.filter(r=>(!doc||r.doc_id===doc)&&[r.title,r.text,r.quote,r.kind].join(' ').toLowerCase().includes(needle));
}
function literal(value){
  return String(value||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/([\\*_\[\]\x60#|])/g,'\\$1');
}
export function annotationsMarkdown(rows){
  const byDoc=new Map();
  for(const row of rows){
    if(!byDoc.has(row.doc_id))byDoc.set(row.doc_id,[]);
    byDoc.get(row.doc_id).push(row);
  }
  const lines=['# 聪读批注','',byDoc.size+' 篇文献 · '+rows.length+' 条批注',''];
  for(const [id,items] of byDoc){
    lines.push('## '+literal(items[0].title).replace(/\s+/g,' '),'');
    for(const r of items){
      const location=r.page?'[第 '+r.page+' 页](congdu://open?doc='+encodeURIComponent(id)+'&page='+r.page+')':'位置待核对';
      lines.push('### '+literal(r.kind)+' · '+location,'');
      if(r.quote)lines.push(...literal(r.quote).split(/\r?\n/).map(line=>'> '+line),'');
      if(r.text)lines.push(...literal(r.text).split(/\r?\n/).map(line=>line.replace(/^([-+]\s)/,'\\$1')),'');
    }
  }
  return lines.join('\n');
}

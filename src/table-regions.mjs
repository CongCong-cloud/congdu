/** Detect captioned text tables before prose is merged or sorted into columns.
 * The PDF crop remains authoritative: this module never guesses cell contents. */
export function detectTables(items,width,height,page){
 const runs=items.filter(i=>typeof i.str==='string'&&i.str.trim()).map(i=>({text:i.str,x:i.transform[4],y:height-i.transform[5]-Math.abs(i.transform[3]),w:Math.abs(i.width),h:Math.max(4,Math.abs(i.transform[3])||Math.abs(i.height)||10)}));
 const rows=[];
 for(const r of runs.sort((a,b)=>a.y-b.y||a.x-b.x)){
  let row=rows.find(l=>Math.abs(l.y-r.y)<Math.max(3,r.h*.55));
  if(!row){row={y:r.y,h:r.h,runs:[]};rows.push(row);}row.h=Math.max(row.h,r.h);row.runs.push(r);
 }
 for(const row of rows){
  const cells=[];
  for(const r of row.runs.sort((a,b)=>a.x-b.x)){
   const last=cells.at(-1);
   if(last&&r.x-last.right<Math.max(10,r.h*1.1)){last.text+=' '+r.text;last.right=Math.max(last.right,r.x+r.w);}
   else cells.push({x:r.x,right:r.x+r.w,text:r.text});
  }
  row.cells=cells;row.text=cells.map(c=>c.text).join('\t');
 }
 const tables=[];
 for(let at=0;at<rows.length;at++){
  const caption=rows[at];
  if(!/^\s*(?:Table\s*\d+[A-Za-z]?[.:\s]|表\s*\d+[.:：\s])/i.test(caption.text))continue;
  const following=[];let prev=caption,multi=0,notes=false,tableHeight=caption.h;
  for(let i=at+1;i<rows.length;i++){
   const row=rows[i];
   if(row.y-prev.y>Math.max(28,prev.h*3.2))break;
   if(/^\s*(?:Table|Fig(?:ure)?)\s*\d+[.:]/i.test(row.text))break;
   const cells=row.cells.filter(c=>c.x>=caption.cells[0].x-5);
   const aligned=cells.length>=2&&cells.every(c=>c.right-c.x<width*.43&&c.text.length<95);
   // A pair of running body columns must not become part of the table.
   const prose=cells.some(c=>c.text.length>100&&c.right-c.x>width*.28);
   if(multi>=3&&/^[a-z]\s+\p{L}/u.test(row.text))notes=true;
   if(prose&&multi>=3&&(!notes||row.h>tableHeight*1.08))break;
   if(prose&&following.length<2)break;
   if(aligned){multi++;if(!notes)tableHeight=row.h;}
   following.push({...row,cells,text:cells.map(c=>c.text).join('\t')});prev=row;
  }
  if(multi<3)continue;
  const all=[caption,...following],x=Math.max(0,Math.min(...all.flatMap(r=>r.cells.map(c=>c.x)))-3),right=Math.min(width,Math.max(...all.flatMap(r=>r.cells.map(c=>c.right)))+3);
  const y=Math.max(0,caption.y-3),bottom=Math.min(height,Math.max(...all.map(r=>r.y+r.h))+4);
  tables.push({page,kind:'table',text:all.map(r=>r.text).join('\n'),caption:caption.text.replace(/\t/g,' '),bbox:[x/width,y/height,(right-x)/width,(bottom-y)/height]});
 }
 return tables;
}

export function outsideTables(items,width,height,tables){
 return items.filter(item=>{
  if(typeof item.str!=='string')return true;
  const x=item.transform[4]/width,y=(height-item.transform[5])/height;
  return !tables.some(t=>x>=t.bbox[0]-.002&&x<=t.bbox[0]+t.bbox[2]+.002&&y>=t.bbox[1]&&y<=t.bbox[1]+t.bbox[3]);
 });
}

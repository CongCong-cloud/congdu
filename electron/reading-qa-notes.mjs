import {normalizeSourceAnchors} from './highlight-anchors.mjs';
import {baseBlockId} from './block-ids.mjs';

export function normalizeQuestionAnchor(value,pages){
  if(!value||typeof value!=='object'||!Number.isInteger(value.page)||value.page<1||value.page>pages||
    typeof value.quote!=='string'||!value.quote.trim())return null;
  const clean={
    page:value.page,quote:value.quote.slice(-2000),
    target:value.target==='translation'?'translation':'source'
  };
  if(typeof value.block_id==='string'&&value.block_id.length<=160)clean.block_id=value.block_id;
  const a=value.anchor;
  if(a&&typeof a.renderId==='string'&&a.renderId.length<=160&&typeof a.textHash==='string'&&a.textHash.length<=80&&
    Number.isInteger(a.start)&&Number.isInteger(a.end)&&a.start>=0&&a.end>a.start&&a.end<=100000&&a.end-a.start<=2000){
    clean.anchor={renderId:a.renderId,textHash:a.textHash,start:a.start,end:a.end};
  }
  const sources=normalizeSourceAnchors(value.sources).filter(source=>source.page<=pages);
  if(clean.target==='source'&&sources.length)clean.sources=sources;
  const r=value.rect;
  if(Array.isArray(r)&&r.length===4&&r.every(n=>Number.isFinite(n)&&n>=0&&n<=1)&&r[2]>0&&r[3]>0)clean.rect=r;
  return clean;
}

/** Extract concise passages from the answer itself, without a second model request. */
export function extractAnswerPoints(answer){
  const rows=String(answer??'').replace(/```[\s\S]*?```/g,'').split(/\r?\n/);
  const points=[];
  const sentences=new Intl.Segmenter('zh',{granularity:'sentence'});
  for(const row of rows){
    const line=row.trim();
    if(!line||/^#{1,6}\s/.test(line)||/^(?:来源|参考文献|Sources|References)[:：]?$/.test(line))continue;
    const bullet=/^(?:[-*+]\s+|\d+[.)、]\s*)/.test(line);
    const text=line.replace(/^(?:[-*+]\s+|\d+[.)、]\s*|>\s*)/,'')
      .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g,'$1')
      .replace(/\*\*([^*]+)\*\*|__([^_]+)__/g,'$1$2').replace(/\[\d+\]/g,'').replace(/\s+/g,' ').trim();
    if(!text||/^[\s|:\-–]+$/.test(text))continue;
    for(const {segment} of sentences.segment(text)){
      const phrase=segment.trim();
      if(!phrase)continue;
      const priority=(bullet?2:0)+(/结论|关键|主要|提示|因此|建议|意味着|局限/.test(phrase)?2:0);
      points.push({text:phrase,priority,order:points.length});
    }
  }
  if(!points.length)return [String(answer??'').trim().slice(0,320)].filter(Boolean);
  const unique=new Map();
  for(const point of points.sort((a,b)=>b.priority-a.priority||a.order-b.order)){
    const key=point.text.replace(/\s+/g,'').toLowerCase();
    if(!unique.has(key))unique.set(key,point);
  }
  return [...unique.values()].slice(0,3).sort((a,b)=>a.order-b.order).map(({text})=>
    text.length>320?text.slice(0,320).trimEnd()+'…':text
  );
}

export function saveReadingTurn(library,document,turn,anchor,page){
  const sourcePage=anchor?.page??Math.max(1,Math.min(document.pages||1,Number.isInteger(page)?page:document.page||1));
  const rawId=anchor?.sources?.at(-1)?.blockId??baseBlockId(anchor?.block_id);
  const block=rawId&&library.one('SELECT id FROM blocks WHERE id=? AND doc_id=? AND page=?',[rawId,document.id,sourcePage]);
  const points=extractAnswerPoints(turn.answer);
  const content=`问题：${turn.question}\n\n要点：\n${points.map(point=>'• '+point).join('\n')}`;
  library.db.run('INSERT OR IGNORE INTO notes(id,doc_id,block_id,page,quote,content,color,created) VALUES(?,?,?,?,?,?,?,?)',
    ['qa-'+turn.id,document.id,block?.id??null,sourcePage,anchor?.quote??'',content,'blue',turn.created]);
  if(anchor)library.db.run('INSERT OR REPLACE INTO reading_qa_anchors(turn_id,anchor) VALUES(?,?)',[turn.id,JSON.stringify(anchor)]);
}

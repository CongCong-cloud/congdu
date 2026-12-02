// 阅读分段：把解析时粘在一起的超长段落按句子边界拆成适合阅读与翻译的小段。
// 只处理正文；图表、已被标为版面元素的块原样保留。
const HARD_MIN = 160;

/** Find sentence boundaries without treating common academic abbreviations as sentences. */
function* sentenceEnds(text) {
  for (const match of text.matchAll(/(?:[.!?][”’"')\]]*(?=\s|$)|[。！？][”’」』）]*)/gu)) {
    const end = match.index + match[0].length;
    if (match[0][0] === '.' &&
        /(?:\b(?:figs?|refs?|eqs?|vol|no|dr|mr|mrs|prof|vs|al)|\b[a-z])\.$/i.test(text.slice(0, match.index + 1))) continue;
    yield end;
  }
}

const listStart=/^(?:[-–—•▪◦]\s+|\(?(?:[a-z]|[ivxlcdm]{2,4}|\d+)[.)]\s+)/i;
const sectionStart=/^(?:abstract|introduction|discussion|results(?: and discussion)?|methods(?: and materials)?|materials and methods|conclusions?|references|acknowledg(?:e)?ments|funding|competing interests)(?:\s*[:：.]|\s*$)/i;

function joinsAcrossLayout(left,right,leadingVisualEnd) {
  if(left.corrected||right.corrected)return false;
  if (left.kind !== 'text' || right.kind !== 'text') return false;
  if (!Array.isArray(left.bbox) || !Array.isArray(right.bbox)) return false;
  const next=right.text.trimStart();
  if(!/^[a-z]/u.test(next)||listStart.test(next)||sectionStart.test(next))return false;
  if(right.firstIndent>=.7)return false;
  if(left.fontSize>0&&right.fontSize>0&&Math.abs(left.fontSize-right.fontSize)>.22*Math.max(left.fontSize,right.fontSize))return false;
  const [lx, ly, lw, lh] = left.bbox;
  const [rx, ry, rw] = right.bbox;
  const columnJump = left.page===right.page && lx < .46 && rx >= .48 && rx >= lx + lw - .006 &&
    lw >= .16 && lw < .53 && rw >= .16 && rw < .53 &&
    ry <= ly + .075 && ly + lh > ry + .1;
  const afterVisual=leadingVisualEnd>0&&ly+lh>=.72&&rx<.25&&ry>=leadingVisualEnd-.015&&ry<=leadingVisualEnd+.12;
  const pageJump=right.page===left.page+1&&ly+lh>=.70&&(leadingVisualEnd?afterVisual:ry<=.22);
  return (columnJump||pageJump) && !/[.!?。！？:：][”’"')\]]*$/u.test(left.text.trimEnd());
}

/**
 * PDF geometry supplies columns, pages and reading order. Move only the
 * leading continuation, leaving later sentences in their original block.
 * Do this in the shared reading/translation view so PDF selection boxes and
 * stored blocks do not have to be rewritten.
 */
function sourceRanges(block){
  return block.sourceRanges??[{blockId:block.id,page:block.page,start:0,end:block.text.length,offset:0}];
}

export function mapReadingRange(block,start,end){
  return sourceRanges(block).flatMap(source=>{
    const from=Math.max(start,source.start),to=Math.min(end,source.end);
    if(from>=to)return [];
    return [{...source,start:from,end:to,offset:source.offset+from-source.start}];
  });
}

function sliceBlock(block,start,end){
  return {...block,text:block.text.slice(start,end),
    sourceRanges:mapReadingRange(block,start,end).map(range=>({...range,start:range.start-start,end:range.end-start}))};
}

function reconnectSentences(blocks) {
  const restored = [];
  let last=-1,leadingVisualEnd=0;
  for (const block of blocks) {
    if (!block || block.repeat) { restored.push(block); continue; }
    const previous = restored[last];
    // A full-width object at the start of the next page may interrupt the
    // sentence visually. Keep that object in place and check the first prose after it.
    if(previous?.kind==='text'&&block.page===previous.page+1&&['figure','table'].includes(block.kind)&&block.bbox?.[2]>=.55){
      const [,top,,height]=block.bbox;
      if(top<=(leadingVisualEnd||.22)+.015){
        leadingVisualEnd=Math.max(leadingVisualEnd,top+height);
        restored.push(block);
        continue;
      }
    }
    const canJoin=previous&&joinsAcrossLayout(previous,block,leadingVisualEnd);
    leadingVisualEnd=0;
    if(canJoin){
      const text=block.text.trimStart();
      const start=block.text.length-text.length;
      const end = sentenceEnds(text).next().value;
      if (end > 0) {
        const leading=sliceBlock(previous,0,previous.text.trimEnd().length);
        const trailing=sliceBlock(block,start,start+end);
        const shift=leading.text.length+1;
        restored[last]={...leading,text:leading.text+' '+trailing.text,
          sourceRanges:[...leading.sourceRanges,...trailing.sourceRanges.map(range=>({...range,start:range.start+shift,end:range.end+shift}))]};
        const remaining=text.slice(end).trimStart();
        if(!remaining)continue;
        restored.push(sliceBlock(block,block.text.length-remaining.length,block.text.length));
        last = restored.length - 1;
        continue;
      }
    }
    restored.push(block);
    last = restored.length - 1;
  }
  return restored;
}

/**
 * 把长段落拆成**长度尽量均匀**的几段：
 * 先识别完整句子，再按 total/count 的目标长度逐段累积，
 * 使 2000 字的段落得到约 667/667/667，而不是 900/900/200。
 */
function splitRanges(source,max) {
  const full={start:0,end:source.length};
  if(source.length<=max)return [full];
  const chunks = [];
  let start=0;
  for (const end of sentenceEnds(source)) {
    chunks.push({start,end});
    start=end;
  }
  if (!start) {
    // Text without a detectable sentence boundary (for example OCR output)
    // still needs a size limit. Split it at spaces when available.
    while(source.length-start>max){
      const space=source.lastIndexOf(' ',start+max);
      const end=space>=start+max*.4?space:start+max;
      chunks.push({start,end});
      start=end;
    }
  }
  if(start<source.length)chunks.push({start,end:source.length});
  if(chunks.length<=1)return [full];

  const total=source.length;
  const count = Math.max(2, Math.ceil(total / max));
  const target = total / count;
  const parts = [];
  let current=chunks[0];
  for(const chunk of chunks.slice(1)){
    const length=current.end-current.start;
    const merged=chunk.end-current.start;
    const canSplit=parts.length<count-1;
    if(canSplit&&(length>=target*.9||(merged>target*1.3&&length>=target*.45))){
      parts.push(current);current=chunk;continue;
    }
    current={start:current.start,end:chunk.end};
  }
  parts.push(current);

  // 尾巴太短时并回上一段，避免出现孤零零的一行。
  while(parts.length>1&&parts.at(-1).end-parts.at(-1).start<HARD_MIN&&parts.at(-1).end-parts.at(-2).start<=max*1.15){
    const tail=parts.pop();
    parts.at(-1).end=tail.end;
  }
  return parts.map(({start,end})=>{
    const raw=source.slice(start,end);
    const leading=raw.length-raw.trimStart().length;
    return {start:start+leading,end:start+leading+raw.trim().length};
  }).filter(range=>range.end>range.start);
}

export function splitText(text,{max=900}={}){
  const source=String(text??'').trim();
  return splitRanges(source,max).map(({start,end})=>source.slice(start,end));
}

/**
 * 返回用于阅读与翻译的分段列表。首段沿用原 id（笔记锚点不受影响），
 * 后续分段使用 `${id}~2`、`${id}~3` 的稳定 id，译文缓存仍按原文内容命中。
 */
export function splitLongBlocks(blocks, {max = 900} = {}) {
  if (!Array.isArray(blocks)) return [];
  const out = [];
  for (const block of reconnectSentences(blocks)) {
    if (!block || ['figure','table'].includes(block.kind) || block.repeat) { out.push(block); continue; }
    const text = String(block.text ?? '');
    if (text.length <= max) { out.push(block); continue; }
    splitRanges(text,max).forEach(({start,end},index)=>{
      const part=sliceBlock(block,start,end);
      out.push(index===0?part:{...part,id:`${block.id}~${index+1}`});
    });
  }
  return out;
}

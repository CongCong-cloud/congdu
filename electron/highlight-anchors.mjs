// 把高亮引文映射回原文/译文里的字符区间。
// 直接命中优先；若不命中（PDF 文本层空格不一致、跨行折叠等），把空白折叠成一个空格再找，
// 找到后仍换算回原始下标，保证不会把字标歪。
export function locateQuote(text, quote) {
  const source = String(text ?? '');
  const needle = String(quote ?? '').replace(/\s+/g, ' ').trim();
  if (!source || !needle) return null;
  const direct = source.indexOf(needle);
  if (direct >= 0) return {start: direct, end: direct + needle.length};
  const map = [];
  let normalized = '';
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (/\s/.test(char)) {
      if (normalized.endsWith(' ')) continue;
      normalized += ' ';
    } else {
      normalized += char;
    }
    map.push(index);
  }
  const at = normalized.indexOf(needle);
  if (at < 0) return null;
  const start = map[at];
  const end = map[at + needle.length - 1] + 1;
  return {start, end};
}

// A location fingerprint prevents offsets from painting a regenerated translation.
export function textFingerprint(text){
  let hash=2166136261;const value=String(text??'');
  for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);
  return value.length+':'+(hash>>>0).toString(16).padStart(8,'0');
}

export function normalizeSourceAnchors(value){
  if(!Array.isArray(value))return [];
  return value.slice(0,100).filter(a=>a&&typeof a.blockId==='string'&&a.blockId.length<=160&&
    Number.isInteger(a.page)&&a.page>0&&Number.isInteger(a.start)&&Number.isInteger(a.end)&&
    a.start>=0&&a.end>a.start&&a.end<=100000&&/^\d{1,6}:[0-9a-f]{8}$/.test(a.textHash))
    .map(({blockId,page,start,end,textHash})=>({blockId,page,start,end,textHash}));
}

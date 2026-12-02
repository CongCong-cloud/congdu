// 阅读分段（id~1、id~2…）共用原块的标注：译文/原文高亮都按原块 id 保存，
// 渲染时先用分段 id 查，查不到再回落到原块 id。
export function baseBlockId(id) {
  const value = String(id ?? '');
  const index = value.lastIndexOf('~');
  return index > 0 ? value.slice(0, index) : value;
}

export function spansForBlock(highlights, id) {
  if (!highlights || !id) return undefined;
  const direct = highlights[id];
  if (direct) return direct;
  const base = baseBlockId(id);
  return base === id ? undefined : highlights[base];
}

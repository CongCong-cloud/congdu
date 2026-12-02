// 阅读分段（长段按句子拆开）使用 `${原块id}~2`、`${原块id}~3` 这样的派生 id。
// 任何需要回到底层数据的地方都先用它还原原 id。
export function baseBlockId(id) {
  if (typeof id !== 'string' || !id) return id;
  const cut = id.indexOf('~');
  return cut > 0 ? id.slice(0, cut) : id;
}

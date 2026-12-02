/** Classify sentences of a paper into objective / method / conclusion spans. */
import crypto from 'node:crypto';

const TYPES = ['objective', 'method', 'conclusion'];
const SHORT = { o: 'objective', m: 'method', c: 'conclusion' };
const SYSTEM = [
  '你是论文结构分析器。用户给出若干编号段落，找出其中的研究目标、研究方法、主要结论。',
  '只输出 JSON 数组，不要解释、不要代码块。',
  '格式：[{"n":段落编号,"t":"o|m|c","q":"原文连续片段"}]，t 分别代表目标/方法/结论。',
  'q 必须逐字出现在该段落里，长度 20-140 字符，保持原文语言与标点。',
  '整组最多 6 条，同一句不要标两次；没有把握就少标，不要凑数。'
].join('\n');

function resolveType(value) {
  const raw = String(value ?? '').trim();
  if (TYPES.includes(raw)) return raw;
  return SHORT[raw] ?? null;
}

export function parseSpans(raw, chunk) {
  const text = String(raw ?? '');
  const start = text.indexOf('['), end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let parsed;
  try { parsed = JSON.parse(text.slice(start, end + 1)); } catch { return []; }
  if (!Array.isArray(parsed)) return [];
  const spans = [];
  for (const item of parsed) {
    const n = Number(item?.n), type = resolveType(item?.t ?? item?.type);
    const quote = String(item?.q ?? item?.quote ?? '').trim();
    const block = chunk[n - 1];
    if (!block || !quote || !type) continue;
    if (quote.length < 12 || quote.length > 220) continue;
    if (!block.text.includes(quote)) continue;
    spans.push({ blockId: block.id, type, quote });
  }
  return spans;
}

export async function analyzeDocument({ library, client }, docId, force = false) {
  const cached = library.highlights(docId);
  if (cached.length && !force) return { spans: cached, cached: true };
  const blocks = library.blocks(docId).filter(b => b.kind !== 'figure' && b.text.trim().length >= 40);
  if (!blocks.length) throw new Error('这篇文献还没有可分析的正文。请先完成文字提取。');
  const spans = [], seen = new Set();
  let failed = 0;
  for (let offset = 0; offset < blocks.length; offset += 5) {
    const chunk = blocks.slice(offset, offset + 5);
    const numbered = chunk.map((b, i) => ({ n: i + 1, text: b.text.slice(0, 1100) }));
    try {
      const raw = await client.completion([
        { role: 'system', content: SYSTEM },
        { role: 'user', content: JSON.stringify(numbered) }
      ], `analyze-${crypto.randomUUID()}`, 'qa');
      for (const span of parseSpans(raw, chunk)) {
        const key = `${span.blockId}|${span.type}|${span.quote.slice(0, 40)}`;
        if (seen.has(key)) continue;
        seen.add(key); spans.push(span);
      }
    } catch (error) {
      failed++;
      console.warn('highlight chunk skipped', error instanceof Error ? error.message : error);
    }
  }
  if (!spans.length) throw new Error(failed ? '模型没能返回可用的高亮结果，请稍后重试。' : '没有识别到可高亮的目标、方法或结论。');
  // 自动分析只替换自动标注，保留用户手动加的高亮。
  const manual=library.highlights(docId).filter(s=>s&&s.type==='manual');
  library.setHighlights(docId, [...spans, ...manual]);
  return { spans, cached: false, failed };
}

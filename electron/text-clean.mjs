// Page furniture removal for PDF text.
//
// Publishers stamp every page with boilerplate: PMC/HHS print "Author Manuscript"
// and "HHS Public Access"; Science prints "RESEARCH ARTICLES"; ACS prints a DOI
// line. A badge printed next to body text is sometimes glued onto it by the text
// extractor ("Author Manuscript2Wadsworth Center…"), so the stamps have to be
// removed from inside a paragraph, not just as whole blocks.
//
// The second pass flags short blocks that repeat identically on several pages
// (running heads, journal footers, page numbers). Those are never worth
// translating and are skipped by the translation queues.

const STAMPS = [
  // "Cell Rep. Author manuscript; available in PMC 2022 February 22."
  [/author\s+manuscript;\s*available in pmc[^.]*\.?/gi, ' '],
  [/hhs\s+public\s+access/gi, ' '],
  // The stamp itself, plus the page stamp number that can follow it.
  [/author\s+manuscript\s*\d*/gi, ' '],
];

export function stripWatermarks(text) {
  if (typeof text !== 'string' || !text) return '';
  let out = text;
  for (const [pattern, replacement] of STAMPS) out = out.replace(pattern, replacement);
  return out
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/^[\s,;:]+|[\s,;:]+$/g, '')
    .trim();
}

const normalize = (text) => String(text ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

/**
 * Add `repeat: true` to short blocks whose identical text appears on 3+ pages.
 * Pure: returns new objects, never mutates the input.
 */
export function markRepeated(blocks, {minPages = 3, maxLength = 120} = {}) {
  if (!Array.isArray(blocks)) return [];
  const seen = new Map();
  for (const block of blocks) {
    if (!block || block.kind === 'figure') continue;
    const key = normalize(block.text);
    if (!key || key.length > maxLength) continue;
    const pages = seen.get(key);
    if (pages) pages.add(block.page);
    else seen.set(key, new Set([block.page]));
  }
  const repeated = new Set();
  for (const [key, pages] of seen) if (pages.size >= minPages) repeated.add(key);
  return blocks.map((block) => {
    if (!block || block.kind === 'figure') return block;
    const key = normalize(block.text);
    return repeated.has(key) ? {...block, repeat: true} : block;
  });
}

// Page numbers are never repeated verbatim (each page carries its own number),
// so they need their own patterns instead of the repetition rule.
const PAGE_TEXT = [
  /^(?:page|p\.?)\s*\d{1,4}$/i,
  /^第\s*\d{1,4}\s*页$/,
  /^\d{1,4}$/,
  /^[■□▪▫•·◦\-–—†‡*§¶]+$/,
];

/**
 * True when a block is page furniture rather than article text: a page number,
 * a short block sitting in the top/bottom margin, or (via markRepeated) a short
 * line repeated on several pages.
 */
export function isPageFurniture(block, {top = 0.085, bottom = 0.92, marginMaxLength = 40, maxHeight = 0.022} = {}) {
  if (!block || block.kind === 'figure') return false;
  const raw = String(block.text ?? '').trim();
  if (!raw) return true;
  if (PAGE_TEXT.some((pattern) => pattern.test(raw))) return true;
  const bbox = Array.isArray(block.bbox) ? block.bbox : null;
  if (bbox && bbox.length === 4 && block.kind !== 'title' && Number.isFinite(bbox[1]) && Number.isFinite(bbox[3])) {
    const y = Number(bbox[1]);
    const height = Number(bbox[3]);
    // Running heads and footers are short lines of small type sitting in the margin.
    // Longer repeated footers are caught by the repetition rule instead, so that a
    // figure caption printed near the top of a page is not mistaken for a header.
    if (height <= maxHeight && raw.length <= marginMaxLength && (y < top || y + height > bottom)) return true;
  }
  return false;
}

/** Repetition rule plus page numbers and margin bands, all flagged as `repeat`. */
export function markFurniture(blocks, options = {}) {
  const header=block=>block&&['text','heading'].includes(block.kind)&&block.bbox?.[1]<.07&&block.bbox?.[3]<.025;
  const runningHeads=new Set(markRepeated(blocks.filter(header),{minPages:2,maxLength:140}).filter(b=>b.repeat).map(b=>normalize(b.text)));
  return markRepeated(blocks, options).map((block) => {
    if (!block || ['figure','table'].includes(block.kind) || block.repeat) return block;
    return (header(block)&&runningHeads.has(normalize(block.text)))||isPageFurniture(block, options) ? {...block, repeat: true} : block;
  });
}

// A line that runs straight on from the previous one is the same paragraph. Line
// spacing alone is not reliable: a slightly taller line, a superscript or a small
// gap makes the extractor start a new block in the middle of a sentence.
const SENTENCE_END = /[.!?:;。！？：；”"’)\]\u201d\u2019]$/;

const FOOTER_TEXT = /^(?:\*\s*(?:corresponding author|to whom correspondence)|equal contributions?\b|author contributions?\b|competing interests?\b|present address\b|these authors contributed\b|to whom correspondence)/i;

/**
 * Footnotes, author-contribution notes and the corresponding-author line occupy
 * the bottom band of a page but carry no `repeat` flag. Kept short so that real
 * body text near the bottom of a page is not swallowed.
 */
const isFooterLine = (block, {bottom = 0.9, maxLength = 420} = {}) => {
  const bbox = Array.isArray(block.bbox) ? block.bbox : null;
  if (!bbox || bbox.length !== 4) return false;
  if (!['text', 'heading'].includes(block.kind)) return false;
  const text = String(block.text ?? '').trim();
  if (!text || text.length > maxLength) return false;
  // Journal front matter closes with these lines and they sit just above the page
  // number, sometimes too high for the margin band to catch them.
  if (FOOTER_TEXT.test(text)) return true;
  // A lone "†" or superscript digit between two halves of a paragraph is not a
  // paragraph of its own; letting it own the join slot breaks the merge.
  if (text.length <= 3) return true;
  const base = Number(bbox[1]);
  const height = Number(bbox[3]);
  if (!Number.isFinite(base) || !Number.isFinite(height)) return false;
  return base + height > bottom;
};

/**
 * Join blocks that continue the same sentence on the same page: the previous
 * block does not end a sentence and the next one starts in lower case (or the
 * previous one ends with a comma). Figures, headings and page furniture are
 * never merged.
 */
export function mergeContinuations(blocks, {maxGap = 0.035, maxIndent = 0.26, acrossPages = true} = {}) {
  if (!Array.isArray(blocks)) return [];
  const out = [];
  // Page furniture (a running head sitting between two halves of a sentence) is
  // kept in the list for PDF selection but must not stop a paragraph from joining.
  let lastContent = -1;
  for (const block of blocks) {
    if (!block) continue;
    if (block.repeat) {
      out.push(block);
      continue;
    }
    // Footnotes and the corresponding-author line sit at the bottom of a page and
    // are still ordinary text, so the repetition rule does not flag them. A
    // paragraph that runs over the page break has to look past them to find the
    // sentence it continues, otherwise the two halves stay apart.
    if (isFooterLine(block)) {
      out.push(block);
      continue;
    }
    const prev = lastContent >= 0 ? out[lastContent] : null;
    const mergesAsText = prev && !prev.corrected && !block.corrected && ['text', 'heading'].includes(prev.kind) && ['text', 'heading'].includes(block.kind);
    if (mergesAsText && Array.isArray(prev.bbox) && Array.isArray(block.bbox)) {
      const before = String(prev.text ?? '').trim();
      const after = String(block.text ?? '').trim();
      const samePage = prev.page === block.page;
      const nextPage = acrossPages && block.page === prev.page + 1;
      const gap = Number(block.bbox[1]) - (Number(prev.bbox[1]) + Number(prev.bbox[3]));
      const indent = Math.abs(Number(block.bbox[0]) - Number(prev.bbox[0]));
      const continues = before && after && !SENTENCE_END.test(before) && (/^[a-z([\u201c"']/.test(after) || /[,;]$/.test(before));
      // A sentence can also run over a page break: the last block of a page and
      // the first block of the next page are the same paragraph.
      const samePageJoin = samePage && Number.isFinite(gap) && gap >= -0.02 && gap <= maxGap && indent <= maxIndent;
      if (continues && (samePageJoin || nextPage)) {
        const x = Math.min(Number(prev.bbox[0]), Number(block.bbox[0]));
        const y = Math.min(Number(prev.bbox[1]), Number(block.bbox[1]));
        const right = Math.max(Number(prev.bbox[0]) + Number(prev.bbox[2]), Number(block.bbox[0]) + Number(block.bbox[2]));
        const bottom = Math.max(Number(prev.bbox[1]) + Number(prev.bbox[3]), Number(block.bbox[1]) + Number(block.bbox[3]));
        out[lastContent] = {
          ...prev,
          // A line mis-detected as a heading because a superscript made it taller
          // becomes ordinary paragraph text once it is joined to its sentence.
          kind: 'text',
          // After a page break the paragraph continues on the later page, so the
          // merged block belongs there and later lines on that page can join it.
          ...(nextPage ? {page: block.page, bbox: block.bbox} : {bbox: [x, y, right - x, bottom - y]}),
          text: `${prev.text.replace(/\s+$/, '')} ${block.text.replace(/^\s+/, '')}`,
          merged: (prev.merged ?? 0) + 1,
        };
        continue;
      }
    }
    out.push(block);
    lastContent = out.length - 1;
  }
  return out;
}

/** Strip stamps, flag page furniture, then repair paragraphs split mid-sentence. */
export function cleanBlocks(blocks,{documentLayout=false}={}) {
  if (!Array.isArray(blocks)) return [];
  const cleaned = [];
  for (const block of blocks) {
    if (!block) continue;
    if (block.corrected) { cleaned.push(block); continue; }
    // Publisher labels may end with meaningful ':' or ','. Preserve those
    // in explicitly separated notes; the source is no longer flowing prose.
    if (block.kind==='publication-note') {if (block.text?.trim()) cleaned.push({...block,text:block.text.trim()});continue;}
    if (['figure','table'].includes(block.kind)) {
      cleaned.push({...block, caption: block.caption ? stripWatermarks(block.caption) : block.caption});
      continue;
    }
    const text = stripWatermarks(block.text);
    if (!text) continue; // the block was nothing but a stamp
    cleaned.push({...block, text, caption: block.caption ? stripWatermarks(block.caption) : block.caption});
  }
  const merged = documentLayout
    ? mergeContinuations(cleaned,{acrossPages:false})
    : mergeContinuations(markFurniture(cleaned).map((block,i)=>block.corrected?cleaned[i]:block));
  // A paragraph stitched across a page break belongs to the later page, so the
  // merge moved its page forward while its slot in the array stayed put. Sort by
  // page first to keep the reading order linear.
  return merged
    .map((block, index) => [block, index])
    .sort(([a, ai], [b, bi]) => (a.page ?? 0) - (b.page ?? 0) || (a.position ?? ai) - (b.position ?? bi))
    .map(([block]) => block);
}

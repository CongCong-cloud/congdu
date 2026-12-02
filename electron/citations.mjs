// Citation list export (CSV / BibTeX / RIS) for the research page candidates.
// Only real metadata supplied by Crossref / Europe PMC is written. Provenance
// (search terms, search date, provider, evidence level, IF status) travels with
// every entry so an exported list can be audited later.

export const EXPORT_FORMATS = {
  csv: {ext: 'csv', label: 'CSV'},
  bibtex: {ext: 'bib', label: 'BibTeX'},
  ris: {ext: 'ris', label: 'RIS'},
};

const MAX_ENTRIES = 200;
const clean = (value, max = 3000) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

export function splitAuthors(authors) {
  return clean(authors, 800)
    .split(/[;,]/)
    .map((name) => name.trim())
    .filter(Boolean)
    .slice(0, 50);
}

function evidenceLabel(paper) {
  return paper.abstract ? '外部元数据+摘要（未读取全文）' : '外部元数据（未读取全文）';
}

function ifLabel(jif) {
  if (!jif || jif.value == null || jif.value === '') return '未核实';
  const parts = [`${jif.value}`];
  if (jif.year) parts.push(`${jif.year} 年表`);
  if (jif.eligibility === 'pass') parts.push('符合条件');
  else if (jif.eligibility === 'fail') parts.push('不符合条件');
  else parts.push('待核实');
  return parts.join(' · ');
}

export function normalizeExportEntry(paper, meta = {}) {
  if (!paper || typeof paper !== 'object') return null;
  const title = clean(paper.title, 500);
  if (!title) return null;
  return {
    title,
    authors: splitAuthors(paper.authors),
    authorsText: clean(paper.authors, 800),
    journal: clean(paper.journal, 300),
    date: clean(paper.published || paper.year, 20),
    year: clean(paper.year, 12) || clean(paper.published, 4).slice(0, 4),
    doi: clean(paper.doi, 250),
    issn: clean(paper.issn, 100),
    url: clean(paper.url, 4096),
    provider: clean(paper.provider, 100),
    hasAbstract: !!clean(paper.abstract, 1),
    abstract: clean(paper.abstract, 6000),
    impactFactor: paper.jif ? ifLabel(paper.jif) : '未核实',
    evidence: evidenceLabel(paper),
    search: {
      query: clean(meta.query, 300),
      searchedAt: clean(meta.searchedAt, 20),
      fromDate: clean(meta.fromDate, 10),
      toDate: clean(meta.toDate, 10),
      providers: Array.isArray(meta.providers) ? meta.providers.map((p) => clean(p, 40)).filter(Boolean).join(' / ') : clean(meta.providers, 80),
    },
  };
}

export function normalizeExportList(papers, meta = {}) {
  if (!Array.isArray(papers)) throw new Error('需要导出的文献清单格式不正确。');
  if (papers.length > MAX_ENTRIES) throw new Error(`一次最多导出 ${MAX_ENTRIES} 条文献。`);
  const seenDoi = new Set();
  const seenTitle = new Set();
  const entries = [];
  for (const paper of papers) {
    const entry = normalizeExportEntry(paper, meta);
    if (!entry) continue;
    const titleKey = entry.title.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    const doiKey = entry.doi.toLowerCase();
    // The same paper can arrive once with a DOI and once with only a title.
    if ((doiKey && seenDoi.has(doiKey)) || seenTitle.has(titleKey)) continue;
    if (doiKey) seenDoi.add(doiKey);
    seenTitle.add(titleKey);
    entries.push(entry);
  }
  if (!entries.length) throw new Error('当前清单里没有可导出的文献条目。');
  return entries;
}

const csvCell = (value) => {
  let text = clean(value, 6000);
  // Spreadsheet formula injection guard: never let a cell start like a formula.
  if (/^[=+\-@\t\r]/.test(text)) text = "'" + text;
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
};

const CSV_HEADERS = ['序号', '标题', '作者', '期刊', '发表日期', '年份', 'DOI', 'ISSN', '链接', '摘要可用', '影响因子', '来源', '检索词', '检索日期', '证据类型'];

export function toCsv(papers, meta = {}) {
  const entries = normalizeExportList(papers, meta);
  const rows = [CSV_HEADERS.join(',')];
  entries.forEach((entry, index) => {
    rows.push([
      index + 1,
      entry.title,
      entry.authorsText,
      entry.journal,
      entry.date,
      entry.year,
      entry.doi,
      entry.issn,
      entry.url,
      entry.hasAbstract ? '是' : '否',
      entry.impactFactor,
      entry.provider,
      entry.search.query,
      entry.search.searchedAt,
      entry.evidence,
    ].map(csvCell).join(','));
  });
  return '\ufeff' + rows.join('\r\n') + '\r\n';
}

const bibEscape = (value) => clean(value, 6000)
  .replace(/\\/g, '\\textbackslash{}')
  .replace(/([{}])/g, '\\$1')
  .replace(/([&%$#_])/g, '\\$1')
  .replace(/~/g, '\\textasciitilde{}')
  .replace(/\^/g, '\\textasciicircum{}');

const bibKeyBase = (entry, index) => {
  const surname = (entry.authors[0] ?? '').split(/\s+/).filter(Boolean).at(-1) ?? 'anon';
  const word = entry.title.split(/\s+/).find((token) => /[\p{L}\p{N}]/u.test(token)) ?? 'work';
  const ascii = (value) => value.normalize('NFKD').replace(/[^\x20-\x7E]/g, '').replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  const key = `${ascii(surname) || 'anon'}${ascii(entry.year) || ''}${ascii(word)}`;
  return key || `entry${index + 1}`;
};

export function toBibtex(papers, meta = {}) {
  const entries = normalizeExportList(papers, meta);
  const used = new Map();
  return entries.map((entry, index) => {
    let key = bibKeyBase(entry, index);
    const count = used.get(key) ?? 0;
    used.set(key, count + 1);
    if (count) key = `${key}${String.fromCharCode(97 + count)}`;
    const note = [
      `来源：${entry.provider || 'Crossref / Europe PMC'}`,
      entry.search.query ? `检索词：${entry.search.query}` : '',
      entry.search.searchedAt ? `检索日期：${entry.search.searchedAt}` : '',
      entry.impactFactor !== '未核实' ? `影响因子：${entry.impactFactor}` : '影响因子：未核实',
      `证据：${entry.evidence}`,
    ].filter(Boolean).join('；');
    const fields = [
      `title = {${bibEscape(entry.title)}}`,
      entry.authors.length ? `author = {${entry.authors.map(bibEscape).join(' and ')}}` : '',
      entry.journal ? `journal = {${bibEscape(entry.journal)}}` : '',
      entry.year ? `year = {${bibEscape(entry.year)}}` : '',
      entry.date && entry.date !== entry.year ? `date = {${bibEscape(entry.date)}}` : '',
      entry.doi ? `doi = {${bibEscape(entry.doi)}}` : '',
      entry.issn ? `issn = {${bibEscape(entry.issn)}}` : '',
      entry.url ? `url = {${bibEscape(entry.url)}}` : '',
      `note = {${bibEscape(note)}}`,
    ].filter(Boolean);
    return `@article{${key},\n  ${fields.join(',\n  ')}\n}`;
  }).join('\n\n') + '\n';
}

export function toRis(papers, meta = {}) {
  const entries = normalizeExportList(papers, meta);
  return entries.map((entry) => {
    const lines = ['TY  - JOUR', `TI  - ${entry.title}`];
    for (const author of entry.authors) lines.push(`AU  - ${author}`);
    if (entry.journal) lines.push(`JO  - ${entry.journal}`);
    if (entry.year) lines.push(`PY  - ${entry.year}`);
    if (entry.date) lines.push(`DA  - ${entry.date}`);
    if (entry.doi) lines.push(`DO  - ${entry.doi}`);
    if (entry.issn) lines.push(`SN  - ${entry.issn}`);
    if (entry.url) lines.push(`UR  - ${entry.url}`);
    if (entry.abstract) lines.push(`AB  - ${entry.abstract}`);
    const note = [
      `来源：${entry.provider || 'Crossref / Europe PMC'}`,
      entry.search.query ? `检索词：${entry.search.query}` : '',
      entry.search.searchedAt ? `检索日期：${entry.search.searchedAt}` : '',
      entry.impactFactor !== '未核实' ? `影响因子：${entry.impactFactor}` : '影响因子：未核实',
      `证据：${entry.evidence}`,
    ].filter(Boolean).join('；');
    lines.push(`N1  - ${note}`, 'ER  - ', '');
    return lines.join('\r\n');
  }).join('');
}

export function exportFilename(meta = {}, format = 'csv') {
  const spec = EXPORT_FORMATS[format];
  if (!spec) throw new Error('不支持的导出格式。');
  const base = (clean(meta.query, 60) || '文献清单')
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/^[.\s]+|[.\s]+$/g, '') || '文献清单';
  const date = clean(meta.searchedAt, 20) || new Date().toISOString().slice(0, 10);
  return `${base}-${date}.${spec.ext}`;
}

export function buildCitations(papers, meta = {}, format = 'csv') {
  if (!EXPORT_FORMATS[format]) throw new Error('不支持的导出格式，请选择 CSV、BibTeX 或 RIS。');
  const entries = normalizeExportList(papers, meta);
  const content = format === 'csv' ? toCsv(papers, meta) : format === 'bibtex' ? toBibtex(papers, meta) : toRis(papers, meta);
  return {format, filename: exportFilename(meta, format), content, count: entries.length};
}

export const exportCitations = buildCitations;

/**
 * Congdu → Obsidian 同步。
 *
 * 只在托管块内写入：
 *   %%congdu:<name>:start%%
 *   ...
 *   %%congdu:<name>:end%%
 * 块外内容一字不动。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const SETTING_KEY = 'obsidian';
const INDEX_KEY = 'obsidianIndex';
const LOG_KEY = 'obsidianLog';
const DEFAULTS = {
  enabled: false,
  vault: '',
  folder: '02_文献',
  templates: '99_模板',
  templateQuick: 'T-文献速览.md',
  templateDeep: 'T-文献精读.md',
  vocabLibrary: '10_学习/00 生词本.md'
};
const SECTIONS = {
  objective: /^##\s*1[.\s、]*\s*它要解决的问题/,
  method: /^##\s*2[.\s、]*\s*体系与方法/,
  conclusion: /^##\s*3[.\s、]*\s*结果链/,
  abstract: /^#\s+/
};
const SECTION_TITLE = {
  objective: '1. 它要解决的问题',
  method: '2. 体系与方法',
  conclusion: '3. 结果链'
};
const VOCAB_SECTION = /^##\s*生词/;
const VOCAB_ANCHOR = /^##\s*4[.\s、]*\s*我的批判/;

const QUICK_FALLBACK = `---
type: literature
title:
authors:
journal:
year:
doi:
depth: 速览
status: 未读
relevance: 中
project:
created: {{date}}
tags:
  - 类型/文献
---

# {{title}}

## 5 分钟判断
- 做了什么（一句话）：
- 主要结论（一句话）：
- 证据够不够（看对照、n、效应量）：
- 和我有关吗：相关 / 边缘相关 / 无关

## 要不要升级为精读
- [ ] 是，因为：
- [ ] 否，因为：

## 留在手里的东西
- 可引用的一句：
- 值得记住的一个方法 / 数字：
`;

const DEEP_SKELETON = `
## 4. 我的批判

## 5. 可复用

## 6. 与我的课题

## 7. 延伸

## 8. 状态

- [ ] 读完
- [ ] 写完批判
- [ ] 归档
`;

function parseJson(value) {
  if (!value) return {};
  if (typeof value === 'object') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function yamlString(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (!text) return '';
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** PDF 抽字会把 ‐ 之类写成 &#x2010; 实体，文件名与标题里都要还原成正常字符。 */
function decodeEntities(value) {
  return String(value ?? '')
    .replace(/&#x([0-9a-fA-F]{1,6});/g, (_match, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d{1,7});/g, (_match, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/[\u2010\u2011\u2012\u2013\u2014]/g, '-');
}

function cleanTitle(value) {
  return decodeEntities(value).replace(/\s+/g, ' ').replace(/\s*-\s*/g, '-').trim();
}

function slugify(value) {
  return String(value ?? '')
    .replace(/[\\/:*?"<>|#^%[\]{}]/g, ' ')
    .replace(/[\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 60)
    .trim();
}

function today() {
  const now = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function wrap(name, body) {
  const inner = String(body ?? '').trim();
  return `%%congdu:${name}:start%%\n${inner}\n%%congdu:${name}:end%%`;
}

function blockPattern(name) {
  return new RegExp(`%%congdu:${name}:start%%[\\s\\S]*?%%congdu:${name}:end%%`);
}

/** 在某个二级标题下的章节内替换或插入托管块。找不到标题返回 null。 */
function injectSection(text, matcher, name, body) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(line => matcher.test(line));
  if (at < 0) return null;
  let end = lines.length;
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^#{1,2}\s/.test(lines[i])) { end = i; break; }
  }
  const section = lines.slice(at + 1, end).join('\n');
  const pattern = blockPattern(name);
  const fresh = wrap(name, body).split('\n');
  if (pattern.test(section)) {
    const updated = section.replace(pattern, wrap(name, body)).split('\n');
    return [...lines.slice(0, at + 1), ...updated, ...lines.slice(end)].join('\n');
  }
  return [...lines.slice(0, at + 1), '', ...fresh, '', ...lines.slice(end)].join('\n');
}

/** 生词节：模板里本来没有这一节，优先插在 §4 我的批判之前，找不到就追加到文末。 */
function injectVocabSection(text, body) {
  const direct = injectSection(text, VOCAB_SECTION, 'vocab', body);
  if (direct !== null) return direct;
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex(line => VOCAB_ANCHOR.test(line));
  const fresh = ['## 生词', '', ...wrap('vocab', body).split('\n'), ''];
  if (at >= 0) return [...lines.slice(0, at), ...fresh, ...lines.slice(at)].join('\n');
  return `${text.replace(/\s*$/, '')}\n\n${fresh.join('\n')}`;
}

function setFrontmatter(text, fields) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return text;
  const lines = match[1].split(/\r?\n/);
  const used = new Set();
  const out = lines.map(line => {
    const hit = line.match(/^([A-Za-z_][\w-]*):(.*)$/);
    if (!hit) return line;
    const key = hit[1];
    if (!Object.hasOwn(fields, key)) return line;
    used.add(key);
    return `${key}: ${fields[key]}`;
  });
  for (const [key, value] of Object.entries(fields)) {
    if (!used.has(key) && value !== '') out.push(`${key}: ${value}`);
  }
  return text.replace(match[0], `---\n${out.join('\n')}\n---`);
}

function readFrontmatter(text) {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!match) return {};
  const out = {};
  for (const line of match[1].split(/\r?\n/)) {
    const hit = line.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (hit) out[hit[1]] = hit[2].replace(/^["']|["']$/g, '').trim();
  }
  return out;
}

function creators(meta) {
  const list = Array.isArray(meta.creators) ? meta.creators : [];
  return list.map(entry => {
    if (entry?.name) return String(entry.name).trim();
    const last = String(entry?.lastName ?? '').trim();
    const first = String(entry?.firstName ?? '').trim();
    if (!last && !first) return '';
    const initials = first.split(/\s+/).filter(Boolean).map(word => word[0].toUpperCase()).join('');
    return (last + (initials ? ` ${initials}` : '')).trim();
  }).filter(Boolean);
}

function pickYear(meta, blocks) {
  const raw = String(meta.date ?? meta.year ?? '').trim();
  const hit = raw.match(/(?:19|20)\d{2}/);
  if (hit) return hit[0];
  for (const block of blocks.slice(0, 40)) {
    const found = String(block.text ?? '').match(/(?:19|20)\d{2}/);
    if (found) return found[0];
  }
  return String(new Date().getFullYear());
}

function pickDoi(meta, blocks) {
  const raw = String(meta.DOI ?? meta.doi ?? '').trim();
  if (raw) return raw.replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  for (const block of blocks.slice(0, 40)) {
    const found = String(block.text ?? '').match(/10\.\d{4,9}\/[^\s"'<>)]+/);
    if (found) return found[0].replace(/[.,;]$/, '');
  }
  return '';
}

function pickJournal(meta, blocks) {
  const direct = String(meta.publicationTitle ?? meta.journal ?? meta['container-title'] ?? '').trim();
  if (direct) return direct;
  for (const block of blocks.slice(0, 60)) {
    const text = String(block.text ?? '').trim();
    const hit = text.match(/^([A-Z][A-Za-z&.\s]{2,40}?)\.\s*(?:19|20)\d{2}\b/);
    if (hit) return hit[1].trim();
  }
  return '';
}

function pickAbstract(meta, blocks, title = '') {
  const direct = String(meta.abstractNote ?? meta.abstract ?? '').trim();
  if (direct.length > 80) return decodeEntities(direct).slice(0, 3000);
  const texts = blocks.map(block => String(block.text ?? '').trim());
  const start = texts.findIndex(text => /^abstract\b[:.\s]/i.test(text) || /^摘\s*要$/.test(text) || /^abstract$/i.test(text) || /^summary\b[:.\s]?$/i.test(text) || /^summary[:.\s]/i.test(text));
  if (start < 0) return '';
  // 页眉页脚与化学式下标碎片在全文里高频重复，按频次剔除。
  const freq = new Map();
  for (const text of texts) if (text) freq.set(text, (freq.get(text) ?? 0) + 1);
  const first = texts[start].replace(/^abstract\b[:.\s]*/i, '').replace(/^summary\b[:.\s]*/i, '').replace(/^摘\s*要$/, '').trim();
  const parts = first.length >= 30 ? [first] : [];
  const stop = /^(key\s?words?|关键词|关键字|introduction|abstract|summary|摘\s*要|目\s*录|引\s*言|第一章)/i;
  for (let i = start + 1; i < blocks.length && i < start + 60; i += 1) {
    const text = texts[i];
    if (!text) continue;
    // 中文学位论文常重复排一次「摘 要」小标题，紧邻的重复块直接跳过。
    if (text === texts[start] && i - start <= 3) continue;
    if (stop.test(text)) break;
    if (freq.get(text) >= 3) continue;
    if (/^[\d\s.]{1,8}$/.test(text)) continue;
    if (/^[A-Za-zⅠ-Ⅻ]{1,3}$/.test(text)) continue;
    if (text.length < 12) continue;
    parts.push(text);
    if (parts.join(' ').length > 2600) break;
  }
  return decodeEntities(parts.join('\n\n')).slice(0, 3000);
}

function pageFromBlockId(blockId) {
  const parts = String(blockId ?? '').split(':');
  if (parts.length < 3) return 0;
  const page = Number(parts[parts.length - 2]);
  return Number.isFinite(page) ? page : 0;
}

export class ObsidianSync {
  constructor({ library, translator }) {
    this.library = library;
    this.translator = translator;
    this.pending = new Map();
    this.timer = null;
    this.running = false;
    this.libTimer = null;
    this.logs = Array.isArray(this.library.setting(LOG_KEY)) ? this.library.setting(LOG_KEY) : [];
  }

  config() {
    const stored = this.library.setting(SETTING_KEY);
    if (!stored || typeof stored !== 'object') return this.bootstrap();
    return { ...DEFAULTS, ...stored };
  }

  /** 首次运行（从未配置过）时，从 Obsidian 自己的 vault 列表里自动认出带「02_文献」的库并直接启用，省掉手动勾选。 */
  bootstrap() {
    let vault = '';
    try {
      const file = path.join(process.env.APPDATA || '', 'obsidian', 'obsidian.json');
      if (fs.existsSync(file)) {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const entry of Object.values(data?.vaults ?? {})) {
          const candidate = entry?.path;
          if (candidate && fs.existsSync(path.join(candidate, DEFAULTS.folder))) { vault = candidate; break; }
        }
      }
    } catch { /* 读不到 Obsidian 配置就走默认关闭 */ }
    if (!vault) return { ...DEFAULTS };
    const next = { ...DEFAULTS, enabled: true, vault };
    try {
      this.library.setSetting(SETTING_KEY, next);
      this.log('info', `自动识别 Obsidian vault：${vault}（已自动开启同步）`);
    } catch { /* 写不进设置也不影响本次调用 */ }
    return next;
  }

  saveSettings(patch) {
    const clean = {};
    if (typeof patch?.enabled === 'boolean') clean.enabled = patch.enabled;
    if (typeof patch?.vault === 'string') clean.vault = patch.vault.trim();
    if (typeof patch?.folder === 'string' && patch.folder.trim()) clean.folder = patch.folder.trim();
    if (typeof patch?.vocabLibrary === 'string' && patch.vocabLibrary.trim()) clean.vocabLibrary = patch.vocabLibrary.trim().replace(/\\/g, '/');
    const next = { ...this.config(), ...clean };
    this.library.setSetting(SETTING_KEY, next);
    return next;
  }

  log(level, message, docId = '') {
    this.logs.unshift({ at: new Date().toISOString(), level, message: String(message).slice(0, 300), docId });
    this.logs = this.logs.slice(0, 60);
    try { this.library.setSetting(LOG_KEY, this.logs); } catch { /* 日志写失败不影响主流程 */ }
  }

  status() {
    const config = this.config();
    const info = this.vaultInfo();
    return {
      config,
      ready: info.ok,
      error: info.ok ? '' : info.error,
      archiveCount: Object.keys(this.library.setting(INDEX_KEY) ?? {}).length,
      log: this.logs.slice(0, 20)
    };
  }

  vaultInfo() {
    const config = this.config();
    if (!config.enabled) return { ok: false, error: '同步未开启' };
    if (!config.vault) return { ok: false, error: '未填写 Obsidian vault 路径' };
    const root = path.resolve(config.vault);
    if (!fs.existsSync(root)) return { ok: false, error: `找不到 vault 目录：${root}` };
    const literature = path.join(root, config.folder);
    if (!fs.existsSync(literature)) return { ok: false, error: `vault 里没有「${config.folder}」目录` };
    return { ok: true, root, literature };
  }

  scanArchives(literature) {
    const out = [];
    const walk = (dir, depth) => {
      if (depth > 3) return;
      let items = [];
      try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const item of items) {
        if (item.name.startsWith('.')) continue;
        const full = path.join(dir, item.name);
        if (item.isDirectory()) walk(full, depth + 1);
        else if (item.name.toLowerCase().endsWith('.md')) out.push(full);
      }
    };
    walk(literature, 0);
    return out;
  }

  findArchive(doc, literature) {
    const hash = String(doc.hash ?? '').trim();
    if (!hash) return null;
    const needle = `congdu_hash: "${hash}"`;
    const index = this.library.setting(INDEX_KEY) ?? {};
    const known = index[doc.id];
    if (known && fs.existsSync(known)) {
      try {
        if (fs.readFileSync(known, 'utf8').slice(0, 4000).includes(needle)) return known;
      } catch { /* 读不到就继续全文扫描 */ }
    }
    for (const file of this.scanArchives(literature)) {
      try {
        if (!fs.readFileSync(file, 'utf8').slice(0, 4000).includes(needle)) continue;
        index[doc.id] = file;
        this.library.setSetting(INDEX_KEY, index);
        return file;
      } catch { /* 跳过不可读文件 */ }
    }
    return null;
  }

  async translate(docId, text) {
    const clean = String(text ?? '').trim();
    if (!clean) return '';
    if (/[\u3400-\u9fff]/.test(clean)) return '';
    try {
      const result = await this.translator.translate({ docId, text: clean.slice(0, 6000), requestId: crypto.randomUUID(), automatic: true });
      return String(result?.text ?? '').trim();
    } catch (error) {
      this.log('warn', `翻译失败：${error.message}`, docId);
      return '';
    }
  }

  linkOpen(docId, { block = '', page = 0 } = {}) {
    const params = [`doc=${encodeURIComponent(docId)}`];
    if (block) params.push(`block=${encodeURIComponent(block)}`);
    if (page) params.push(`page=${page}`);
    return `congdu://open?${params.join('&')}`;
  }

  async renderSpans(docId, spans) {
    if (!spans.length) return '';
    // 翻译服务同时最多挂 32 个请求，这里按 4 路并发排队，避免一次性打满后整批失败。
    const rows = new Array(spans.length);
    let next = 0;
    const worker = async () => {
      while (next < spans.length) {
        const index = next++;
        const span = spans[index];
        const page = Number(span?.page) || pageFromBlockId(span?.blockId) || 0;
        const quote = String(span?.quote ?? '').replace(/\s+/g, ' ').trim();
        const link = this.linkOpen(docId, { block: span?.blockId ?? '', page });
        const zh = await this.translate(docId, quote);
        const lines = [`- **${page ? `第 ${page} 页` : '未标页码'}** · [↗ 在聪读中定位](${link})`, `  - 原文：${quote}`];
        if (zh) lines.push(`  - 中文：${zh}`);
        rows[index] = lines.join('\n');
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, spans.length) }, worker));
    return rows.filter(Boolean).join('\n');
  }

  /** 生词：单词 + 释义 + 例句 + 回跳链接。释义优先用库里已存的，没有就现译并写回库。 */
  async renderVocab(docId, entries) {
    if (!entries.length) return '';
    const rows = new Array(entries.length);
    let next = 0;
    const worker = async () => {
      while (next < entries.length) {
        const index = next++;
        const entry = entries[index];
        const word = String(entry?.word ?? '').replace(/\s+/g, ' ').trim();
        if (!word) continue;
        const page = Number(entry?.page) || pageFromBlockId(entry?.block_id) || 0;
        const link = this.linkOpen(docId, { block: entry?.block_id ?? '', page });
        let meaning = String(entry?.meaning ?? '').replace(/\s+/g, ' ').trim();
        if (!meaning) {
          meaning = String((await this.translate(docId, word)) ?? '').replace(/\s+/g, ' ').trim();
          if (meaning && entry?.id && typeof this.library.setVocabMeaning === 'function') {
            try { this.library.setVocabMeaning(entry.id, meaning); } catch { /* 写回失败不影响渲染 */ }
          }
        }
        const lines = [`- **${word}**${meaning ? ` — ${meaning}` : ''}`];
        lines.push(`  - ${page ? `第 ${page} 页` : '未标页码'} · [↗ 在聪读中定位](${link})`);
        const sentence = String(entry?.sentence ?? '').replace(/\s+/g, ' ').trim();
        if (sentence) lines.push(`  - 例句：${sentence}`);
        rows[index] = lines.join('\n');
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, entries.length) }, worker));
    return rows.filter(Boolean).join('\n');
  }

  /** 全库生词本：所有文献标过的生词汇总成一张表，按字母排序，出处链回各篇档案。 */
  async updateVocabLibrary() {
    const config = this.config();
    if (!config.enabled) return { ok: false, reason: '未开启同步' };
    const info = this.vaultInfo();
    if (!info.ok) return { ok: false, reason: info.error };
    const rows = typeof this.library.allVocab === 'function' ? (this.library.allVocab() ?? []) : [];
    const index = this.library.setting(INDEX_KEY) ?? {};
    const merged = new Map();
    for (const row of rows) {
      const word = String(row.word ?? '').replace(/\s+/g, ' ').trim();
      if (!word) continue;
      const key = word.toLowerCase();
      const entry = merged.get(key) ?? { word, meanings: [], refs: [], docs: new Set(), ids: [] };
      const meaning = String(row.meaning ?? '').replace(/\s+/g, ' ').trim();
      if (meaning && !entry.meanings.includes(meaning)) entry.meanings.push(meaning);
      const file = index[row.doc_id] && fs.existsSync(index[row.doc_id]) ? index[row.doc_id] : null;
      const label = file ? path.basename(file, '.md') : String(row.doc_title ?? '').trim() || '（未知文献）';
      const page = Number(row.page) || 0;
      const ref = `${file ? `[[${label}]]` : label}${page ? ` · 第 ${page} 页` : ''}`;
      if (!entry.refs.includes(ref)) entry.refs.push(ref);
      entry.docs.add(label);
      entry.ids.push({ id: row.id, docId: row.doc_id });
      merged.set(key, entry);
    }

    const entries = [...merged.values()].sort((a, b) => a.word.toLowerCase().localeCompare(b.word.toLowerCase()));
    const pending = entries.filter(entry => !entry.meanings.length);
    let cursor = 0;
    const worker = async () => {
      while (cursor < pending.length) {
        const entry = pending[cursor++];
        const zh = String((await this.translate(entry.ids[0]?.docId, entry.word)) ?? '').replace(/\s+/g, ' ').trim();
        if (!zh) continue;
        if (!entry.meanings.includes(zh)) entry.meanings.push(zh);
        for (const item of entry.ids) {
          try { this.library.setVocabMeaning(item.id, zh); } catch { /* 单条写回失败不影响整表 */ }
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(4, pending.length) }, worker));

    const table = ['| 生词 | 释义 | 出处 |', '| --- | --- | --- |'];
    for (const entry of entries) {
      const meaning = entry.meanings.join('；').replace(/\|/g, '/') || '—';
      const refs = entry.refs.join('<br>').replace(/\|/g, '/');
      table.push(`| **${entry.word.replace(/\|/g, '/')}** | ${meaning} | ${refs} |`);
    }
    const docCount = new Set(entries.flatMap(entry => [...entry.docs])).size;
    const summary = entries.length
      ? `共 **${entries.length}** 个生词，来自 **${docCount}** 篇文献。`
      : '还没有生词。在聪读里选中单词，右键「标记生词」，就会出现在这里。';
    const body = [summary, '', ...table].join('\n');

    const target = path.join(info.root, config.vocabLibrary || DEFAULTS.vocabLibrary);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const pattern = blockPattern('vocablib');
    if (fs.existsSync(target)) {
      let text = fs.readFileSync(target, 'utf8');
      text = pattern.test(text)
        ? text.replace(pattern, wrap('vocablib', body))
        : `${text.replace(/\s*$/, '')}\n\n${wrap('vocablib', body)}\n`;
      text = setFrontmatter(text, { updated: today(), words: String(entries.length) });
      fs.writeFileSync(target, text, 'utf8');
    } else {
      const text = [
        '---',
        'type: index',
        `title: ${yamlString('生词本')}`,
        `created: ${today()}`,
        `updated: ${today()}`,
        `words: ${entries.length}`,
        'tags:',
        '  - 类型/索引',
        '---',
        '',
        '# 生词本',
        '',
        '> [!info] 由聪读自动维护：`%%congdu:vocablib%%` 区块内的表格每次同步都会重写，块外可以随意写字。',
        '',
        wrap('vocablib', body),
        ''
      ].join('\n');
      fs.writeFileSync(target, text, 'utf8');
    }
    this.log('info', `生词本已更新：${path.relative(info.root, target)}（${entries.length} 个词）`);
    return { ok: true, path: path.relative(info.root, target), words: entries.length };
  }

  /** 生词本重写有 1.5s 防抖，连续标记多个词只写一次盘。 */
  scheduleVocabLibrary() {
    if (this.libTimer) clearTimeout(this.libTimer);
    this.libTimer = setTimeout(() => {
      this.libTimer = null;
      this.updateVocabLibrary().catch(error => this.log('error', `生词本更新失败：${error.message}`));
    }, 1500);
  }

  async headBlock(doc, meta, blocks) {
    const title = cleanTitle(meta.title ?? doc.title ?? doc.filename ?? '');
    const authors = creators(meta).join(', ');
    const journal = pickJournal(meta, blocks);
    const year = pickYear(meta, blocks);
    const doi = pickDoi(meta, blocks);
    const abstract = pickAbstract(meta, blocks, title);
    const cnTitle = await this.translate(doc.id, title);
    const cnAbstract = abstract ? await this.translate(doc.id, abstract) : '';
    const lines = ['> [!info] 来自聪读（自动同步，请勿手改本块）'];
    lines.push(`> 原文标题：${title || '（未识别）'}`);
    if (cnTitle) lines.push(`> 中文标题：${cnTitle}`);
    if (authors) lines.push(`> 作者：${authors}`);
    if (journal || year) lines.push(`> 出处：${[journal, year].filter(Boolean).join(' · ')}`);
    if (doi) lines.push(`> DOI：${doi}`);
    lines.push(`> [▶ 在聪读中打开这篇文献](${this.linkOpen(doc.id, { page: Number(doc.page) || 1 })})`);
    if (abstract) {
      lines.push('', '**摘要（原文）**', '', abstract);
      if (cnAbstract) lines.push('', '**摘要（中文）**', '', cnAbstract);
    }
    return { text: lines.join('\n'), cnTitle, authors, journal, year, doi, abstract };
  }

  async createArchive(doc, blocks, meta, literature, root) {
    const config = this.config();
    const head = await this.headBlock(doc, meta, blocks);
    const title = cleanTitle(meta.title ?? doc.title ?? '');
    const cnTitle = head.cnTitle || title || `文献 ${doc.id.slice(0, 6)}`;
    const base = slugify(cnTitle) || `文献 ${doc.id.slice(0, 6)}`;
    const dir = path.join(literature, head.year);
    fs.mkdirSync(dir, { recursive: true });
    let file = path.join(dir, `${head.year} ${base}.md`);
    let n = 2;
    while (fs.existsSync(file)) {
      file = path.join(dir, `${head.year} ${base} (${n}).md`);
      n += 1;
      if (n > 30) throw new Error('同名档案过多，请先整理目录。');
    }
    const templatePath = path.join(root, config.templates, config.templateQuick);
    let text = fs.existsSync(templatePath) ? fs.readFileSync(templatePath, 'utf8') : QUICK_FALLBACK;
    text = text.replace(/\{\{(\w+)\}\}/g, (all, key) => (key === 'date' ? today() : key === 'title' ? cnTitle : ''));
    text = setFrontmatter(text, {
      type: 'literature',
      title: yamlString(cnTitle),
      authors: yamlString(head.authors),
      journal: yamlString(head.journal),
      year: head.year,
      doi: yamlString(head.doi),
      depth: '速览',
      status: '未读',
      relevance: '中',
      created: today(),
      congdu_hash: yamlString(doc.hash),
      congdu_doc: yamlString(doc.id)
    });
    // 头部托管块插在 H1 之后。
    const lines = text.split(/\r?\n/);
    const h1 = lines.findIndex(line => /^#\s/.test(line));
    const headBlock = wrap('head', head.text).split('\n');
    const merged = h1 >= 0
      ? [...lines.slice(0, h1 + 1), '', ...headBlock, '', ...lines.slice(h1 + 1)]
      : [...lines, '', ...headBlock];
    fs.writeFileSync(file, merged.join('\n'), 'utf8');
    const index = this.library.setting(INDEX_KEY) ?? {};
    index[doc.id] = file;
    this.library.setSetting(INDEX_KEY, index);
    this.log('info', `已建档：${path.relative(root, file)}`, doc.id);
    return file;
  }

  /** 首条自动高亮出现后，把速览档升级成 8 节骨架（只追加，不动已有内容）。 */
  upgrade(file, text) {
    if (/(^|\n)##\s*1[.\s、]*\s*它要解决的问题/.test(text)) return { changed: false, text };
    const extra = [];
    for (const name of ['objective', 'method', 'conclusion']) {
      extra.push(`## ${SECTION_TITLE[name]}`);
      extra.push('');
    }
    const skeleton = ['', ...extra, DEEP_SKELETON.trim(), ''].join('\n');
    const next = setFrontmatter(`${text.replace(/\s*$/, '')}\n${skeleton}`, { depth: '精读', status: '在读' });
    return { changed: true, text: next };
  }

  async syncArchive(file, doc, blocks, meta) {
    let text = fs.readFileSync(file, 'utf8');
    const head = await this.headBlock(doc, meta, blocks);
    let dirty = false;

    const headPattern = blockPattern('head');
    if (headPattern.test(text)) {
      const fresh = wrap('head', head.text);
      if (text.match(headPattern)[0] !== fresh) { text = text.replace(headPattern, fresh); dirty = true; }
    } else {
      const lines = text.split(/\r?\n/);
      const h1 = lines.findIndex(line => /^#\s/.test(line));
      const injected = h1 >= 0
        ? [...lines.slice(0, h1 + 1), '', ...wrap('head', head.text).split('\n'), '', ...lines.slice(h1 + 1)]
        : [...lines, '', ...wrap('head', head.text)];
      text = injected.join('\n');
      dirty = true;
    }

    const spans = this.library.highlights(doc.id) ?? [];
    const grouped = { objective: [], method: [], conclusion: [], manual: [] };
    for (const span of spans) {
      const type = String(span?.type ?? '');
      if (grouped[type]) grouped[type].push(span);
    }
    const automatic = grouped.objective.length + grouped.method.length + grouped.conclusion.length;
    // 落到第一条高亮（含手动标记）就把速览档补成精读 8 节骨架。
    if (spans.length > 0) {
      const upgraded = this.upgrade(file, text);
      if (upgraded.changed) { text = upgraded.text; dirty = true; }
    }

    for (const name of ['objective', 'method', 'conclusion']) {
      const body = await this.renderSpans(doc.id, grouped[name]);
      const placeholder = body || '_（暂无）_';
      const next = injectSection(text, SECTIONS[name], name, placeholder);
      if (next && next !== text) { text = next; dirty = true; }
    }

    if (grouped.manual.length) {
      const body = await this.renderSpans(doc.id, grouped.manual);
      const next = injectSection(text, SECTIONS.conclusion, 'manual', body);
      if (next && next !== text) { text = next; dirty = true; }
    }

    const vocab = typeof this.library.vocab === 'function' ? (this.library.vocab(doc.id) ?? []) : [];
    if (vocab.length) {
      const body = await this.renderVocab(doc.id, vocab);
      const next = injectVocabSection(text, body || '_（暂无）_');
      if (next && next !== text) { text = next; dirty = true; }
    }

    if (dirty) fs.writeFileSync(file, text, 'utf8');
    return { file, changed: dirty, spans: spans.length, vocab: vocab.length };
  }

  async ensure(docId, force = false) {
    const info = this.vaultInfo();
    if (!info.ok) return { ok: false, reason: info.error };
    let doc;
    try { doc = this.library.get(docId); } catch (error) { return { ok: false, reason: error.message }; }
    const meta = parseJson(doc.metadata);
    const blocks = this.library.blocks(docId) ?? [];
    const existing = this.findArchive(doc, info.literature);
    try {
      if (!existing) {
        const file = await this.createArchive(doc, blocks, meta, info.literature, info.root);
        const result = await this.syncArchive(file, doc, blocks, meta);
        this.scheduleVocabLibrary();
        return { ok: true, created: true, path: path.relative(info.root, file), spans: result.spans, vocab: result.vocab ?? 0 };
      }
      if (force || this.library.highlights(docId)?.length || this.library.vocab(docId)?.length) {
        const result = await this.syncArchive(existing, doc, blocks, meta);
        this.log('info', `已同步：${path.relative(info.root, existing)}（${result.spans} 条高亮、${result.vocab ?? 0} 个生词）`, docId);
        this.scheduleVocabLibrary();
        return { ok: true, created: false, path: path.relative(info.root, existing), spans: result.spans, vocab: result.vocab ?? 0 };
      }
      return { ok: true, created: false, path: path.relative(info.root, existing), spans: 0 };
    } catch (error) {
      this.log('error', `同步失败：${error.message}`, docId);
      return { ok: false, reason: error.message };
    }
  }

  /** 高亮变化后防抖 900ms 再写盘，避免连划多次触发多轮 IO。 */
  touch(docId) {
    if (!this.config().enabled || !docId) return;
    this.pending.set(docId, Date.now());
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = null;
      this.flushPending().catch(error => this.log('error', `后台同步异常：${error.message}`));
    }, 900);
  }

  async flushPending() {
    if (this.running) return;
    this.running = true;
    const ids = [...this.pending.keys()];
    this.pending.clear();
    try {
      for (const docId of ids) await this.ensure(docId, true);
    } finally {
      this.running = false;
    }
  }

  cancel() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.libTimer) clearTimeout(this.libTimer);
    this.libTimer = null;
    this.pending.clear();
    this.running = false;
  }
}

export { parseJson, readFrontmatter, slugify, yamlString };

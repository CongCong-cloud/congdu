// 自动下载 PDF：按条目里的附件链接抓取 PDF，并入同一条目
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import {fileURLToPath} from 'node:url';
import {Library} from '../electron/library.mjs';
import {ConnectorStore} from '../electron/connector-store.mjs';

const pdf = fs.readFileSync(fileURLToPath(new URL('../assets/reading-guide.pdf', import.meta.url)));

async function serve(handler) {
  const server = http.createServer(handler);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {server, base: `http://127.0.0.1:${server.address().port}`};
}

test('captures the PDF linked by the translator and upgrades the item in place', async () => {
  const {server, base} = await serve((req, res) => {
    if (req.url?.startsWith('/paper.pdf')) { res.writeHead(200, {'Content-Type': 'application/pdf'}); res.end(pdf); return; }
    res.writeHead(404); res.end();
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'congdu-fetchpdf-'));
  const library = await Library.open(root);
  try {
    const store = new ConnectorStore(library);
    const saved = store.saveItems({
      sessionID: 'fetch-1',
      items: [{
        id: 'a', itemType: 'journalArticle', title: 'PDF fetch fixture', DOI: '10.1234/fetch',
        attachments: [{url: `${base}/paper.pdf`, mimeType: 'application/pdf', title: 'Full Text PDF'}],
      }],
    }).items[0];
    assert.equal(store.details(saved.docId).attachments.length, 0, '只有元数据时没有附件');
    const result = await store.fetchPdf(saved.docId);
    assert.equal(result.ok, true);
    assert.equal(result.source, 'Full Text PDF');
    assert.equal(library.get(saved.docId).source_type, 'pdf', '条目升级为 PDF 文献');
    assert.ok(store.details(saved.docId).attachments.some((a) => a.type === 'application/pdf'), '附件已登记');
    assert.equal(library.list().length, 1, '没有产生重复文献');
  } finally {
    library.close();
    server.close();
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('falls back to open access lookup by DOI when no attachment link is present', async () => {
  const {server, base} = await serve((req, res) => {
    if (req.url?.startsWith('/works')) { res.writeHead(200, {'Content-Type': 'application/json'}); res.end(JSON.stringify({best_oa_location: {pdf_url: `${base}/oa.pdf`}})); return; }
    if (req.url?.startsWith('/oa.pdf')) { res.writeHead(200, {'Content-Type': 'application/pdf'}); res.end(pdf); return; }
    res.writeHead(404); res.end();
  });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'congdu-fetchpdf2-'));
  const library = await Library.open(root);
  try {
    const store = new ConnectorStore(library);
    const saved = store.saveItems({sessionID: 'fetch-2', items: [{id: 'b', title: 'OA fixture', DOI: '10.1234/oa'}]}).items[0];
    // 用测试服务器替换 OpenAlex
    const original = store.resolvePdfUrls.bind(store);
    store.resolvePdfUrls = async (metadata) => [
      {url: `${base}/works/doi:${metadata.DOI}`, label: 'OpenAlex', resolve: true},
    ];
    try {
      const result = await store.fetchPdf(saved.docId);
      assert.equal(result.ok, true);
      assert.equal(library.get(saved.docId).source_type, 'pdf');
    } finally {
      store.resolvePdfUrls = original;
    }
  } finally {
    library.close();
    server.close();
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('reports a clear error when nothing can be downloaded', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'congdu-fetchpdf3-'));
  const library = await Library.open(root);
  try {
    const store = new ConnectorStore(library);
    const saved = store.saveItems({sessionID: 'fetch-3', items: [{id: 'c', title: 'No pdf fixture'}]}).items[0];
    await assert.rejects(() => store.fetchPdf(saved.docId), /没有可直接下载/);
  } finally {
    library.close();
    fs.rmSync(root, {recursive: true, force: true});
  }
});

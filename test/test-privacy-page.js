'use strict';
// /privacy 라우트와, 문서에 적은 사실 가운데 코드에서 대조할 수 있는 것. 네트워크 없음(localhost만).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { createHttpServer } = require('../src/http-server');
const q = require('../src/query-log');
const { retentionDays, PRUNE_STATUS } = require('../src/query-log-maintenance');

const root = path.join(__dirname, '..');
const page = fs.readFileSync(path.join(root, 'docs/privacy.html'), 'utf8');
const section = id => {
  const start = page.indexOf(`<h2 id="${id}"`);
  assert.ok(start >= 0, 'section ' + id);
  const end = page.indexOf('<h2 ', start + 4);
  return page.slice(start, end < 0 ? undefined : end);
};
let passed = 0;
async function check(name, fn) { try { await fn(); passed++; } catch (e) { throw new Error('Privacy page test: ' + name, { cause: e }); } }

const listen = server => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
const freePort = () => new Promise(resolve => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
const reply = { content: [{ type: 'text', text: 'BODY' }], structuredContent: { ok: true, data: { rules: [{ title: '합성규정', topArticle: '제1조' }] } } };
function mcp() {
  const server = new Server({ name: 'privacy-test', version: '0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(CallToolRequestSchema, async () => reply);
  return server;
}
const call = (base, args) => fetch(base + '/mcp/rules', {
  method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
  body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'lookup_dongguk_rule', arguments: args } }),
});
// 기록기가 쓰는 저장소만 흉내 낸다. 파일 경로·권한 검사는 test-query-log.js가 본다.
function memoryStorage(lines) {
  return {
    validate: async () => {}, locked: async fn => fn(),
    json: async name => name === PRUNE_STATUS ? { lastSuccess: new Date().toISOString(), consecutiveFailures: 0, remainingExpired: 0 } : {},
    open: async () => ({ writeFile: async text => { lines.push(text); }, close: async () => {} }),
  };
}

async function main() {
  const usageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'privacy-usage-'));
  const lines = [];
  const server = createHttpServer({
    endpointFactories: { '/mcp/rules': mcp }, privacyPage: page, rateLimitPerMinute: 1, rateLimitPerDay: 0,
    usageLogDir: usageDir, queryLogDir: '/unused-by-memory-storage', queryLogStorage: memoryStorage(lines), token: 'synthetic-token',
  });
  const base = await listen(server);
  try {
    await check('served without a token, with a closed policy', async () => {
      for (const route of ['/privacy', '/privacy/']) {
        const res = await fetch(base + route);
        assert.equal(res.status, 200);
        assert.match(res.headers.get('content-type'), /^text\/html; charset=utf-8/);
        assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
        assert.equal(res.headers.get('set-cookie'), null);
        assert.equal(await res.text(), page);
      }
      const head = await fetch(base + '/privacy', { method: 'HEAD' });
      assert.equal(head.status, 200);
      assert.equal(await head.text(), '');
      const post = await fetch(base + '/privacy', { method: 'POST' });
      assert.equal(post.status, 405);
      assert.equal(post.headers.get('allow'), 'GET, HEAD');
    });
    await check('reading the page is not rate limited or logged', async () => {
      for (let i = 0; i < 5; i++) assert.equal((await fetch(base + '/privacy')).status, 200);
      await server.flushUsageLog(); await server.flushQueryLog();
      assert.deepEqual(fs.readdirSync(usageDir), []);
      assert.equal(lines.length, 0);
      assert.equal(server.getStatus().counters.rateLimited, 0);
    });
  } finally { await server.shutdown(); }

  await check('no route without the document', async () => {
    const bare = createHttpServer({ endpointFactories: { '/mcp/rules': mcp } });
    const url = await listen(bare);
    try { assert.equal((await fetch(url + '/privacy')).status, 404); }
    finally { await bare.shutdown(); }
  });

  await check('what a call stores matches the lists on the page', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'privacy-usage-'));
    const stored = [];
    const logged = createHttpServer({ endpointFactories: { '/mcp/rules': mcp }, usageLogDir: dir, queryLogDir: '/unused-by-memory-storage', queryLogStorage: memoryStorage(stored) });
    const url = await listen(logged);
    try {
      const res = await call(url, { query: '합성 문의 someone@example.com 아님', keywords: ['여비'] });
      assert.equal(res.status, 200);
      await res.text();
    } finally { await logged.shutdown(); }
    await logged.flushUsageLog(); await logged.flushQueryLog();
    // 민감 형식이 있는 호출은 질문 행이 없다.
    assert.equal(stored.length, 0);
    const again = createHttpServer({ endpointFactories: { '/mcp/rules': mcp }, usageLogDir: dir, queryLogDir: '/unused-by-memory-storage', queryLogStorage: memoryStorage(stored) });
    const url2 = await listen(again);
    try { await (await call(url2, { query: '합성 출장 숙박비', keywords: ['여비'] })).text(); }
    finally { await again.shutdown(); }
    await again.flushUsageLog(); await again.flushQueryLog();
    assert.equal(stored.length, 1);
    // 필드가 늘면 방침 문서를 먼저 고쳐야 한다.
    assert.deepEqual(Object.keys(JSON.parse(stored[0])).sort(), ['durationMs', 'endpoint', 'id', 'keywords', 'query', 'queryMasked', 'queryTruncated', 'resultCount', 'resultStatus', 'schemaVersion', 'searchMode', 'status', 'tool', 'topRules', 'ts', 'version']);
    const usage = fs.readdirSync(dir).flatMap(name => fs.readFileSync(path.join(dir, name), 'utf8').trim().split('\n')).map(JSON.parse);
    assert.equal(usage.length, 2);
    for (const row of usage) assert.deepEqual(Object.keys(row).sort(), ['capture', 'durationMs', 'httpStatus', 'schemaVersion', 'status', 'tool', 'ts', 'universities']);
  });

  await check('question log tools, retention and lengths match the code', async () => {
    const listed = [...section('query-log').matchAll(/<tr><td><code>([a-z_]+)<\/code><\/td>/g)].map(m => m[1]);
    assert.deepEqual(listed.sort(), Object.keys(q.QUERY_FIELDS).sort());
    assert.equal(retentionDays(undefined), 90);
    assert.match(section('retention'), /<td>90일\./);
    assert.equal(q.MAX_QUERY_CHARS, 200);
    assert.match(section('query-log'), /각각 최대 200자/);
    assert.match(section('ip'), /분당 60회/);
  });

  await check('the extension section names every permission in the manifest', async () => {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, 'extensions/chrome-sidepanel/manifest.json'), 'utf8'));
    const rows = [...section('extension').matchAll(/<tr><td><code>([^<]+)<\/code><\/td>/g)].map(m => m[1]);
    assert.deepEqual(rows.sort(), [...manifest.permissions, ...manifest.host_permissions].sort());
  });

  await check('unofficial notice and self-contained markup', async () => {
    assert.match(page, /동국대학교의 공식 서비스가 아닙니다/);
    assert.doesNotMatch(page, /<script|<img|<iframe|<form|<link|@import|url\(/i);
  });

  await check('the started server serves the document and the guide links to it', async () => {
    const port = await freePort();
    const child = spawn(process.execPath, [path.join(root, 'src/index.js'), '--http', '--port', String(port)], { stdio: 'ignore', env: { PATH: process.env.PATH, DONGGUK_MCP_NO_CACHE: '1' } });
    try {
      const url = `http://127.0.0.1:${port}`;
      let res;
      for (let i = 0; i < 80 && !res; i++) {
        try { res = await fetch(url + '/privacy'); } catch { await new Promise(r => setTimeout(r, 250)); }
      }
      assert.equal(res?.status, 200);
      assert.equal(await res.text(), page);
      assert.match(await (await fetch(url + '/guide')).text(), /href="\/privacy"/);
    } finally { child.kill(); }
  });

  console.log(`개인정보처리방침 페이지: ✅ ${passed}건 통과`);
}

main().catch(error => { console.error(error); process.exit(1); });

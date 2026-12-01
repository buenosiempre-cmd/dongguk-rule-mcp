'use strict';
// Invented rows and fake Notion only; no configured logs, Keychain, or remote fetch.
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const fss = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { EventEmitter } = require('node:events');
const { execFileSync, spawn } = require('node:child_process');
const net = require('node:net');
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');
const { createHttpServer } = require('../src/http-server');
const q = require('../src/query-log');
const { store, checkACL, fail, tempFileClass } = require('../src/query-log-storage');
const m = require('../src/query-log-maintenance');
const sync = require('../scripts/sync-query-log-notion');
const { phone } = require('./fixtures/sensitive-input-cases');
let passed = 0;
async function check(name, fn) { try { await fn(); passed++; } catch (e) { throw new Error('Query log test: ' + name + ' [' + (e.code || 'ASSERTION') + ']', { cause: e }); } }
const now = Date.parse('2026-11-30T00:00:00+09:00');
const mockACL = process.platform === 'darwin' ? checkACL : async () => {};
const makeStore = dir => store(dir, { env: {}, acl: mockACL });
const row = (overrides = {}) => ({ schemaVersion: 2, id: crypto.randomUUID(), ts: new Date(now).toISOString(), query: '합성 출장 문의', keywords: '여비 숙박비', tool: 'lookup_dongguk_rule', topRules: [{ title: '합성규정', article: '제2조' }], status: 'ok', resultStatus: 'retrieved', durationMs: 5, searchMode: 'lexical', version: '0.15.19', ...overrides });
const message = { result: { content: [{ type: 'text', text: 'PRIVATE_BODY' }], structuredContent: { ok: true, data: { search: { mode: '핵심어 색인', semantic: true }, rules: [{ title: '합성규정', topArticle: '제2조', excerpt: { text: 'PRIVATE_BODY' } }], evidenceStatus: 'retrieved' } } } };
function fakeNotion({ createStatuses = [], uncertain = false, schemaBad = false } = {}) {
  const calls = [], pages = new Map(); let createCalls = 0;
  const fetchImpl = async (url, init) => {
    const body = init.body ? JSON.parse(init.body) : null, route = new URL(url).pathname;
    calls.push({ route, method: init.method, body });
    const respond = (status, json, headers = {}) => ({ status, ok: status < 400, json: async () => json, headers: { get: k => headers[k] } });
    if (init.method === 'GET') return respond(200, { properties: Object.fromEntries(Object.entries(sync.PROPS).filter(([k]) => !schemaBad || k !== 'query').map(([k, v]) => [v, { type: sync.TYPES[k] }])) });
    if (route.endsWith('/query')) {
      const id = body.filter?.rich_text?.equals;
      return respond(200, { results: [...pages.values()].filter(p => !p.archived && (id ? p.properties[sync.PROPS.id].rich_text[0].text.content === id : Date.parse(p.properties[sync.PROPS.ts].date.start) <= Date.parse(body.filter.date.on_or_before))), has_more: false });
    }
    if (route.endsWith('/pages')) {
      createCalls++;
      const status = createStatuses.shift(); if (status) return respond(status, {}, { 'retry-after': '1' });
      const p = { id: crypto.randomUUID(), properties: body.properties }; pages.set(p.id, p);
      if (uncertain) { uncertain = false; throw new Error('NEVER_LOG_REMOTE_BODY'); }
      return respond(200, p);
    }
    if (init.method === 'PATCH') { pages.get(route.split('/').at(-1)).archived = true; return respond(200, {}); }
    throw new Error('UNEXPECTED_MOCK_ROUTE');
  };
  return { fetchImpl, calls, pages, createCalls: () => createCalls };
}
const databaseId = 'd'.repeat(32);
const credentialOptions = { platform: 'darwin', security: async (_cmd, args) => ({ stdout: args.includes('notion-token') ? 'synthetic-token-only' : databaseId }) };
const client = mock => sync.notionClient({ token: 'synthetic-token-only', fetchImpl: mock.fetchImpl, sleep: async () => {} });
async function test() {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'query-log-private-'));
  let seq = 0;
  async function setup(rows = [], { fresh = true } = {}) {
    const dir = path.join(root, 's' + seq++), storage = makeStore(dir);
    await storage.validate({ create: true });
    if (fresh) await m.pruneQueryLog({ storage, now: Date.now() });
    if (rows.length) await storage.atomic('queries-2026-11.jsonl', rows.map(r => JSON.stringify(r) + '\n').join(''));
    return storage;
  }
  async function all(storage) { return (await storage.rows()).flatMap(f => f.rows); }
  async function plantTemp(storage, text) {
    const name = `.tmp-${crypto.randomUUID()}`;
    const h = await fs.open(storage.filename(name), fss.constants.O_WRONLY | fss.constants.O_CREAT | fss.constants.O_EXCL, 0o600);
    try { await h.writeFile(text); } finally { await h.close(); }
    assert.equal((await fs.stat(storage.filename(name))).mode & 0o777, 0o600);
    return name;
  }
  async function regularText(storage) {
    const parts = [];
    for (const name of await fs.readdir(storage.dir)) {
      const full = storage.filename(name);
      if (!(await fs.lstat(full)).isFile()) continue;
      parts.push(name + '\n' + await fs.readFile(full, 'utf8'));
    }
    return parts.join('\n');
  }
  async function emit(log, { tool = 'lookup_dongguk_rule', args = { query: '합성 출장', keywords: ['숙박비'] }, payload = JSON.stringify(message), event = 'finish', endpoint = '/mcp/rules' } = {}) {
    const res = new EventEmitter(); res.statusCode = 200; res.write = () => true; res.end = () => {};
    log.track({}, res, endpoint, Date.now(), { method: 'tools/call', params: { name: tool, arguments: args } });
    if (payload !== null) res.end(payload); res.emit(event); res.emit('close'); await log.flush();
  }
  try {
    await check('off, actual context and 90-day defaults', async () => {
      assert.equal(q.createQueryLog(), null); assert.equal(q.queryLogInfo({}).enabled, false);
      const explicitlyOff = q.withQueryLog(null, () => q.queryLogInfo({ DONGGUK_MCP_QUERY_LOG_DIR: '/unused' }));
      assert.equal(explicitlyOff.configured, false); assert.equal(explicitlyOff.suspensionCode, null);
      for (const v of [undefined, '', 'abc', '0', '-1']) assert.equal(q.retentionDays(v), 90);
      const storage = await setup(), log = q.createQueryLog({ dir: storage.dir, storage, env: {} }); await log.flush();
      const info = q.withQueryLog(log, () => q.queryLogInfo({}));
      assert.equal(info.enabled, true); assert.equal(info.retentionDays, 90); assert.equal(info.externalSync, false);
    });
    await check('original Unicode, entire long token, masking before 200 chars', () => {
      const plain = '행정조교Ⅰ Ⅳ ＡＢＣ 제１조'; assert.equal(q.maskQuery(plain).text, plain);
      for (const n of [24, 256, 257, 2000, 2001, 40000]) assert.equal(q.maskQuery('a1' + 'b'.repeat(n)).text, '[비밀값]');
      assert.equal(q.maskQuery(phone).text, '[전화번호]'); assert.equal([...q.maskQuery('가'.repeat(500)).text].length, 201);
      for (const normal of ['숙박비 1,000,000원', '2026-01-01 제10조의2']) assert.equal(q.maskQuery(normal).text, normal);
    });
    await check('v2 allowlist, keywords, enum and no full body/other arguments', async () => {
      const storage = await setup(), log = q.createQueryLog({ dir: storage.dir, storage, env: {} });
      await emit(log, { args: { query: '출장 https://example.invalid/', keywords: ['숙박비', '행정조교Ⅰ'], terms: 'PRIVATE_TERMS', member: 'PRIVATE_MEMBER' } });
      const rows = await all(storage); assert.equal(rows.length, 1);
      const r = rows[0]; assert.equal(r.schemaVersion, 2); assert.equal(r.query, '출장 [URL]'); assert.equal(r.keywords, '숙박비 행정조교Ⅰ');
      assert.deepEqual(r.topRules, [{ title: '합성규정', article: '제2조' }]); assert.equal(r.searchMode, 'lexical+semantic'); assert.match(r.ts, /\+09:00$/);
      assert.doesNotMatch(JSON.stringify(r), /PRIVATE_|headers|127\.0\.0\.1/);
      assert.deepEqual(Object.keys(r).sort(), ['durationMs','endpoint','id','keywords','query','queryMasked','queryTruncated','resultCount','resultStatus','schemaVersion','searchMode','status','tool','topRules','ts','version']);
      const bad = { result: { structuredContent: { ok: false, error: { code: 'secret_code' } } } }; assert.equal(q.summarizeResult(bad, 200).resultStatus, 'ERROR');
    });
    for (const mode of ['sensitive-query','sensitive-keywords','sensitive-result','malformed','overflow','incomplete','excluded','endpoint']) await check('no row: ' + mode, async () => {
      const storage = await setup(), log = q.createQueryLog({ dir: storage.dir, storage, maxCaptureBytes: 1024, env: {} });
      const opts = {};
      if (mode === 'sensitive-query') opts.args = { query: phone };
      if (mode === 'sensitive-keywords') opts.args = { query: '합성', keywords: [phone] };
      if (mode === 'sensitive-result') opts.payload = JSON.stringify({ result: { structuredContent: { ok: false, error: { code: 'SENSITIVE_INPUT' } } } });
      if (mode === 'malformed') opts.payload = 'not-json'; if (mode === 'overflow') opts.payload = 'x'.repeat(1025);
      if (mode === 'incomplete') { opts.payload = null; opts.event = 'close'; }
      if (mode === 'excluded') opts.tool = 'review_finance_case'; if (mode === 'endpoint') opts.endpoint = '/private';
      await emit(log, opts); assert.equal((await all(storage)).length, 0);
    });
    await check('no keywords on the other logged tools; both endpoints', async () => {
      const storage = await setup(), log = q.createQueryLog({ dir: storage.dir, storage, env: {} });
      for (const [tool, fields] of Object.entries(q.QUERY_FIELDS)) await emit(log, { tool, args: { [fields[0]]: '합성', keywords: ['합성'] }, endpoint: '/mcp' });
      const rows = await all(storage); assert.equal(rows.length, Object.keys(q.QUERY_FIELDS).length); assert.equal(rows.filter(r => Object.hasOwn(r, 'keywords')).length, 1);
    });
    await check('HTTP off/on/failure byte-identical response', async () => {
      const storage = await setup(); const responses = [];
      for (const dir of ['', storage.dir, path.join(root, 'bad-file')]) {
        if (dir.endsWith('bad-file')) await fs.writeFile(dir, 'synthetic');
        const factory = () => { const s = new Server({ name: 'synthetic', version: '1' }, { capabilities: { tools: {} } }); s.setRequestHandler(CallToolRequestSchema, async () => message.result); return s; };
        const server = createHttpServer({ createServer: factory, queryLogDir: dir, ...(dir === storage.dir ? { queryLogStorage: storage } : {}), host: '127.0.0.1' });
        await new Promise(r => server.listen(0, '127.0.0.1', r));
        try {
          const r = await fetch('http://127.0.0.1:' + server.address().port + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search_rule', arguments: { keyword: '합성' } } }) });
          responses.push(await r.text()); await new Promise(r => setImmediate(r)); await server.flushQueryLog();
        } finally { await server.shutdown(); }
      }
      assert.equal(responses[0], responses[1]); assert.equal(responses[0], responses[2]); assert.equal((await all(storage)).length, 1);
    });
    for (const mode of ['missing','old','failed']) await check('collection stop/recovery: ' + mode, async () => {
      const storage = await setup([], { fresh: false });
      if (mode !== 'missing') await storage.atomic(m.PRUNE_STATUS, JSON.stringify({ lastSuccess: new Date(Date.now() - (mode === 'old' ? 49 : 0) * 3600000).toISOString(), consecutiveFailures: mode === 'failed' ? 3 : 0 }));
      const log = q.createQueryLog({ dir: storage.dir, storage, env: {} }); await emit(log);
      assert.equal((await all(storage)).length, 0); assert.equal(log.info().enabled, false);
      await m.pruneQueryLog({ storage }); await emit(log); assert.equal((await all(storage)).length, 1); assert.equal(log.info().enabled, true);
    });
    await check('retention exact cutoff, midnight/month boundary and v1 compatibility', async () => {
      const cutoff = now - 90 * m.DAY;
      const rows = [-1,0,1].map(n => row({ schemaVersion: n < 0 ? 1 : 2, ts: new Date(cutoff + n).toISOString() }));
      const storage = await setup(rows); const r = await m.pruneQueryLog({ storage, now });
      assert.equal(r.removed, 2); assert.deepEqual((await all(storage)).map(r => r.id), [rows[2].id]);
      assert.equal(Object.keys(await storage.json(m.TOMBSTONES)).length, 2);
      assert.equal((await fs.stat(storage.filename('queries-2026-11.jsonl'))).mode & 0o777, 0o600);
      assert.doesNotMatch(await storage.read(m.PRUNE_STATUS), /합성|query|id/);
    });
    await check('local deletion without credentials, tombstone before rewrite, aging', async () => {
      const r = row(), storage = await setup([r]), out = [];
      const result = await sync.main(['--dir',storage.dir,'--delete','--id',r.id], { env: {}, storage, now, out: v => out.push(v), credentialOptions: { security: () => { throw Error('MUST_NOT_CALL'); } } });
      assert.equal(result[0].local, 'deleted'); assert.equal(result[0].remote, 'not_configured'); assert.equal((await all(storage)).length, 0);
      assert.equal((await m.deleteLocal({ storage, ids: [r.id], now }))[0].local, 'absent');
      assert.equal(Object.keys(await m.tombstones(storage, { now: now + 121 * m.DAY, days: 90 })).length, 0);
      assert(!out.join('').includes(r.query));
    });
    await check('interrupted atomic replacement preserves original', async () => {
      const r = row({ ts: new Date(now - 91 * m.DAY).toISOString() }), storage = await setup([r]);
      const atomic = storage.atomic; storage.atomic = async (name, text) => { if (name.startsWith('queries-')) throw fail('LOG_IO'); return atomic(name, text); };
      await assert.rejects(m.pruneQueryLog({ storage, now }), /LOG_IO/);
      assert.equal((await all(storage)).length, 1); assert((await storage.json(m.TOMBSTONES))[r.id]);
      assert.equal((await storage.json(m.PRUNE_STATUS)).consecutiveFailures, 1);
      storage.atomic = atomic; await m.pruneQueryLog({ storage, now }); assert.equal((await all(storage)).length, 0);
    });
    await check('incomplete JSONL fails closed, never discarded', async () => {
      const storage = await setup(); await storage.atomic('queries-2026-11.jsonl', '{"synthetic":');
      await assert.rejects(m.pruneQueryLog({ storage, now }), /LOG_STATE_INVALID/);
      assert.equal(await storage.read('queries-2026-11.jsonl'), '{"synthetic":');
    });
    await check('single lock, logging waits, dead PID recovery', async () => {
      const storage = await setup(); let release, entered;
      const ready = new Promise(r => { entered = r; }); const holding = storage.locked(async () => { entered(); await new Promise(r => { release = r; }); }); await ready;
      await assert.rejects(storage.locked(async () => {}), /LOG_BUSY/);
      const log = q.createQueryLog({ dir: storage.dir, storage, env: {} }), writing = emit(log); release(); await holding; await writing;
      assert.equal((await all(storage)).length, 1);
      // Spawn and wait: this PID is known to have exited, rather than assuming a magic PID.
      const pid = Number(execFileSync(process.execPath, ['-e', 'process.stdout.write(String(process.pid))'], { encoding: 'utf8' }));
      await storage.atomic('query-log.lock', JSON.stringify({ pid, startedAt: new Date().toISOString() }));
      await storage.locked(async () => {}); await assert.rejects(fs.stat(storage.filename('query-log.lock')), { code: 'ENOENT' });
    });
    for (const mode of ['relative','git','cloud','forbidden','dir-mode','parent-write','dir-link','file-mode','file-link','hardlink','acl','acl-unavailable']) await check('secure storage rejects ' + mode, async () => {
      const storage = await setup();
      if (mode === 'relative') { assert.throws(() => store('relative'), /LOG_PATH_INVALID/); return; }
      let target = storage;
      if (mode === 'git') await fs.writeFile(path.join(storage.dir, '.git'), 'synthetic');
      if (mode === 'cloud') { const dir = path.join(root, 'Dropbox-fixture'); await fs.mkdir(dir, { mode: 0o700 }); target = makeStore(dir); }
      if (mode === 'forbidden') target = store(storage.dir, { env: { DONGGUK_MCP_QUERY_LOG_FORBIDDEN_PREFIXES: root }, acl: mockACL });
      if (mode === 'dir-mode') await fs.chmod(storage.dir, 0o755);
      if (mode === 'parent-write') { const parent = path.join(root, 'writable-parent'); await fs.mkdir(parent, { mode: 0o700 }); await fs.chmod(parent, 0o777); target = makeStore(path.join(parent, 'child')); }
      if (mode === 'dir-link') { const link = path.join(root, 'link'); await fs.symlink(storage.dir, link); target = makeStore(link); }
      if (mode === 'acl' || mode === 'acl-unavailable') target = store(storage.dir, { env: {}, acl: async () => { throw fail(mode === 'acl' ? 'LOG_ACL' : 'LOG_ACL_UNAVAILABLE'); } });
      if (mode.startsWith('file') || mode === 'hardlink') {
        await storage.atomic('test.json', '{}');
        if (mode === 'file-mode') await fs.chmod(storage.filename('test.json'), 0o644);
        if (mode === 'file-link') { await fs.rename(storage.filename('test.json'), storage.filename('original.json')); await fs.symlink(storage.filename('original.json'), storage.filename('test.json')); }
        if (mode === 'hardlink') await fs.link(storage.filename('test.json'), storage.filename('second.json'));
        await assert.rejects(storage.read('test.json'), /LOG_/); return;
      }
      await assert.rejects(target.validate({ create: true }), /LOG_/);
    });
    if (process.platform === 'darwin') await check('real macOS extended ACL on synthetic directory', async () => {
      const storage = await setup();
      execFileSync('/bin/chmod', ['+a', `user:${os.userInfo().username} allow read`, storage.dir]);
      try { await assert.rejects(storage.validate(), /LOG_ACL/); } finally { execFileSync('/bin/chmod', ['-N', storage.dir]); }
    });
    await check('schema exact ten fields, v1 migration and remasking', () => {
      const r = row({ schemaVersion: 1, topRules: undefined, topRule: '합성규정', keywords: 'https://example.invalid/' });
      const props = sync.toProperties(r); assert.equal(Object.keys(props).length, 10); assert.equal(props[sync.PROPS.keywords].rich_text[0].text.content, '[URL]');
      assert.equal(props[sync.PROPS.topRules].rich_text[0].text.content, '합성규정');
      for (const patch of [{ query: phone }, { keywords: phone }, { tool: 'not_a_tool' }, { resultStatus: 'SENSITIVE_INPUT' }]) assert.equal(sync.sanitizeEntry(row(patch)), null);
      assert.equal(sync.sanitizeEntry(row({ query: 'a1' + 'b'.repeat(3000) })).query, '[비밀값]');
    });
    const statusCases = [
      ['partial evidence with results', { status: 'ok', resultCount: 2, resultStatus: 'partial' }, 'ok'],
      ['retrieved evidence with results', { status: 'ok', resultCount: 1, resultStatus: 'retrieved' }, 'ok'],
      ['zero results despite partial evidence', { status: 'ok', resultCount: 0, resultStatus: 'partial' }, 'NOT_FOUND'],
      ['zero results', { status: 'ok', resultCount: 0, resultStatus: 'no_results' }, 'NOT_FOUND'],
      ['unknown result count', { status: 'ok', resultCount: null, resultStatus: 'partial' }, 'ok'],
      ['missing legacy result count', { status: 'ok', resultCount: undefined, resultStatus: 'retrieved' }, 'ok'],
      ['not found failure', { status: 'error', resultCount: 0, resultStatus: 'NOT_FOUND' }, 'NOT_FOUND'],
      ['upstream failure is not an empty result', { status: 'error', resultCount: 0, resultStatus: 'UPSTREAM_ERROR' }, 'UPSTREAM_ERROR'],
      ['evidence value on failed call', { status: 'error', resultCount: 0, resultStatus: 'partial' }, 'ERROR'],
      ['unrecognized error code', { status: 'error', resultCount: 0, resultStatus: 'PRIVATE_ERROR_VALUE' }, 'ERROR'],
    ];
    for (const schemaVersion of [1, 2]) for (const [label, patch, expected] of statusCases) await check('Notion call status v' + schemaVersion + ': ' + label, () => {
      const r = row({ ...patch, schemaVersion });
      const props = sync.toProperties(r);
      assert.equal(props[sync.PROPS.status].select.name, expected);
      assert.deepEqual(Object.keys(props).sort(), Object.values(sync.PROPS).sort());
      const clean = sync.sanitizeEntry(r);
      assert.equal(Object.hasOwn(clean, 'resultStatus'), false);
      assert.deepEqual(sync.toProperties({ ...clean, schemaVersion: 2 }), props);
    });
    await check('mock Notion receives call outcome after both sanitization passes', async () => {
      const rows = statusCases.map(([, patch]) => row(patch));
      const storage = await setup(rows), mock = fakeNotion();
      assert.equal((await sync.sync({ storage, client: client(mock), databaseId, now })).sent, rows.length);
      const created = mock.calls.filter(c => c.route.endsWith('/pages')).map(c => c.body.properties);
      assert.deepEqual(created.map(p => p[sync.PROPS.status].select.name), statusCases.map(c => c[2]));
      assert(created.every(p => Object.keys(p).length === 10));
      assert.doesNotMatch(JSON.stringify(created), /partial|retrieved|no_results|resultStatus|PRIVATE_ERROR_VALUE/);
    });
    await check('ID idempotency after rewrite, reorder, duplicate local rows', async () => {
      const a = row(), b = row({ schemaVersion: 1, topRules: undefined, topRule: '합성' }); const storage = await setup([a,b]), mock = fakeNotion(), c = client(mock);
      assert.equal((await sync.sync({ storage, client: c, databaseId, now })).sent, 2);
      await storage.atomic('queries-2026-11.jsonl', [b,a,a].map(x => JSON.stringify(x) + '\n').join(''));
      assert.equal((await sync.sync({ storage, client: c, databaseId, now })).sent, 0); assert.equal(mock.pages.size, 2);
    });
    await check('create succeeded but acknowledgement lost: query before any retry', async () => {
      const storage = await setup([row()]), mock = fakeNotion({ uncertain: true });
      await assert.rejects(sync.sync({ storage, client: client(mock), databaseId, now }), /NOTION_CREATE_UNCERTAIN/);
      const r = await sync.sync({ storage, client: client(mock), databaseId, now }); assert.equal(r.existing, 1); assert.equal(mock.createCalls(), 1);
    });
    await check('unresolved creation intent is never blindly resent', async () => {
      const r = row(), storage = await setup([r]), mock = fakeNotion();
      await storage.atomic('notion-sent-ids.json', JSON.stringify({ [r.id]: { state: 'intent', ts: r.ts } }));
      await assert.rejects(sync.sync({ storage, client: client(mock), databaseId, now }), /NOTION_CREATE_UNCERTAIN/); assert.equal(mock.createCalls(), 0);
    });
    await check('429 retry, 4xx/schema fail without creation, status contains no payload', async () => {
      for (const options of [{ createStatuses: [429] }, { createStatuses: [400] }, { schemaBad: true }]) {
        const storage = await setup([row()]), mock = fakeNotion(options);
        if (options.createStatuses?.[0] === 429) assert.equal((await sync.sync({ storage, client: client(mock), databaseId, now })).sent, 1);
        else await assert.rejects(sync.sync({ storage, client: client(mock), databaseId, now }), /NOTION_(4XX|SCHEMA)/);
        assert.doesNotMatch(await storage.read('notion-sync-status.json'), /합성|synthetic|token|query/);
      }
    });
    await check('network/5xx backoff, Retry-After cap and deadline', async () => {
      let n = 0, elapsed = 0; const delays = [];
      const c = sync.notionClient({ token: 'synthetic', clock: () => elapsed, sleep: async d => { delays.push(d); elapsed += d; }, fetchImpl: async () => { n++; if (n === 1) throw Error('secret'); return { ok: n > 2, status: n > 2 ? 200 : 503, headers: { get: () => '1' }, json: async () => ({}) }; } });
      await c.request('/test', { method: 'GET' }); assert.deepEqual(delays, [250,1000]);
      const capped = sync.notionClient({ token: 'synthetic', fetchImpl: async () => ({ ok: false, status: 429, headers: { get: () => '3600' } }), sleep: async () => { throw Error('MUST_NOT_SLEEP'); } });
      await assert.rejects(capped.request('/test'), /NOTION_DEADLINE/);
    });
    await check('expiry/tombstones/sensitive entries never created; remote delete retry', async () => {
      const a = row(), old = row({ ts: new Date(now - 90 * m.DAY).toISOString() }), bad = row({ keywords: phone });
      const storage = await setup([a,old,bad]), mock = fakeNotion();
      assert.equal((await sync.sync({ storage, client: client(mock), databaseId, now })).sent, 1);
      await m.deleteLocal({ storage, ids: [a.id], now });
      await sync.sync({ storage, client: client(mock), databaseId, now });
      assert.equal([...mock.pages.values()].filter(p => !p.archived).length, 0); assert.equal(mock.createCalls(), 1);
    });
    for (const mode of [[], ['--prune'], ['--prune-notion'], ['--delete','--id',crypto.randomUUID(),'--notion']]) await check('dry-run zero mutation/network/secret-read ' + (mode[0] || 'sync'), async () => {
      const storage = await setup([row()]); const names = await fs.readdir(storage.dir), before = await Promise.all(names.map(n => storage.read(n))), output = [];
      await sync.main(['--dir',storage.dir,'--dry-run',...mode], { storage, env: {}, now, out: s => output.push(s), fetchImpl: () => { throw Error('NETWORK'); }, credentialOptions: { security: () => { throw Error('KEYCHAIN'); } } });
      assert.deepEqual(await fs.readdir(storage.dir), names); assert.deepEqual(await Promise.all(names.map(n => storage.read(n))), before); assert.doesNotMatch(output.join(''), /합성|query|token/);
    });
    await check('conflicting/removed options rejected before side effects', () => {
      for (const args of [['--prune','--prune-notion'],['--export-wrong','x'],['--database-id','x'],['--notion'],['--id','bad'],['--max','0']]) assert.throws(() => sync.parseArgs(['--dir',root,'--dry-run',...args], {}), /INVALID_OPTIONS/);
    });
    await check('Keychain names mocked, missing settings fixed code, no plain env token', async () => {
      const calls = [];
      const c = await sync.credentials({}, { platform: 'darwin', security: async (cmd, args) => { calls.push({ cmd,args }); return { stdout: args.includes('notion-token') ? 'synthetic-token-only' : databaseId }; } });
      assert.equal(c.databaseId, databaseId); assert.equal(calls.length, 2); assert(calls.every(c => c.cmd === '/usr/bin/security' && c.args.includes('dongguk-rule-mcp-query-log') && c.args.at(-1) === '-w'));
      await assert.rejects(sync.credentials({ NOTION_QUERY_LOG_TOKEN: 'ignored', NOTION_QUERY_LOG_DATABASE_ID: databaseId }, { platform: 'darwin', security: async () => { throw Error('DO_NOT_ECHO'); } }), /^Error: NOTION_NOT_CONFIGURED$/);
    });
    await check('0600 credential file, existing permissions never repaired', async () => {
      const storage = await setup(); const file = storage.filename('synthetic.env');
      await storage.atomic('synthetic.env', 'NOTION_TOKEN=synthetic-token-only\nNOTION_QUERY_LOG_DATABASE_ID=' + databaseId + '\n');
      assert.equal((await sync.credentials({ DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE: file }, { acl: mockACL })).databaseId, databaseId);
      await fs.chmod(file, 0o644); await assert.rejects(sync.credentials({ DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE: file }, { acl: mockACL }), /NOTION_CREDENTIALS_UNSAFE/);
      assert.equal((await fs.stat(file)).mode & 0o777, 0o644);
    });
    await check('remote expiry and local+remote per-ID deletion', async () => {
      const r = row(), storage = await setup([r]), mock = fakeNotion();
      await sync.sync({ storage, client: client(mock), databaseId, now });
      const result = await sync.main(['--dir',storage.dir,'--delete','--id',r.id,'--notion'], { env: {}, storage, now, out: () => {}, fetchImpl: mock.fetchImpl, credentialOptions });
      assert.equal(result[0].local, 'deleted'); assert.equal(result[0].remote, 'deleted');
      const old = [...mock.pages.values()][0]; old.archived = false; old.properties[sync.PROPS.ts].date.start = new Date(now - 90 * m.DAY).toISOString();
      assert.equal((await sync.pruneNotion({ storage, client: client(mock), databaseId, now })).archived, 1);
    });
    await check('lock name created before PID write is busy, never stolen', async () => {
      const storage = await setup(); await storage.atomic('query-log.lock', '');
      await assert.rejects(storage.locked(async () => {}), /LOG_BUSY/);
      assert.equal(await storage.read('query-log.lock'), '');
    });
    await check('FIFO target is rejected without blocking open', async () => {
      const storage = await setup(); execFileSync('/usr/bin/mkfifo', [storage.filename('pipe')]);
      await assert.rejects(storage.read('pipe'), /LOG_LINK/);
    });
    await check('UID mismatch is rejected after opening', async () => {
      await assert.rejects(require('../src/query-log-storage').assertFile({ stat: async () => ({ isFile: () => true, nlink: 1, uid: process.getuid() + 1, mode: 0o600 }) }), /LOG_OWNER/);
    });
    await check('replaced directory inode cannot be reused', async () => {
      const storage = await setup(); await fs.rename(storage.dir, storage.dir + '-saved'); await fs.mkdir(storage.dir, { mode: 0o700 });
      await assert.rejects(storage.validate(), /LOG_PATH_UNSAFE/);
    });
    await check('exact 48h boundary, failure threshold and unknown residuals', () => {
      const state = { lastSuccess: new Date(now - 48 * 3600000).toISOString(), consecutiveFailures: 2, remainingExpired: 0 };
      assert.equal(m.collectionCode(state, { now, env: {} }), null);
      assert.equal(m.collectionCode(state, { now: now + 1, env: {} }), 'PRUNE_STALE');
      assert.equal(m.collectionCode({ ...state, consecutiveFailures: 3 }, { now, env: {} }), 'PRUNE_FAILED');
      assert.equal(m.collectionCode({ ...state, remainingExpired: null }, { now, env: {} }), 'PRUNE_FAILED');
    });
    await check('schema type mismatch and unknown search mode never sent as free text', async () => {
      const props = sync.toProperties(row({ searchMode: 'PRIVATE_FREE_TEXT' })); assert.equal(props[sync.PROPS.searchMode].select, null);
      const badClient = { request: async () => ({ properties: Object.fromEntries(Object.entries(sync.PROPS).map(([k,v]) => [v, { type: k === 'id' ? 'title' : sync.TYPES[k] }])) }) };
      await assert.rejects(sync.schema(badClient, databaseId), /NOTION_SCHEMA/);
    });
    await check('missing credentials has zero HTTP calls and fixed failure monitor', async () => {
      const storage = await setup([row()]); let network = 0;
      await assert.rejects(sync.main(['--dir',storage.dir], { storage, env: {}, now, out: () => {}, fetchImpl: async () => { network++; }, credentialOptions: { platform: 'darwin', security: async () => { throw Error('SYNTHETIC_SECRET'); } } }), /NOTION_NOT_CONFIGURED/);
      assert.equal(network, 0); assert.equal((await storage.json('notion-sync-status.json')).lastError, 'NOTION_NOT_CONFIGURED');
      assert.equal((await all(storage)).length, 1);
    });
    await check('readonly preview refuses unsafe file without repairing it', async () => {
      const storage = await setup([row()]); await fs.chmod(storage.filename('queries-2026-11.jsonl'), 0o644);
      await assert.rejects(sync.main(['--dir',storage.dir,'--dry-run'], { storage, env: {}, out: () => {} }), /LOG_MODE/);
      assert.equal((await fs.stat(storage.filename('queries-2026-11.jsonl'))).mode & 0o777, 0o644);
    });
    await check('durable completed remote deletions are not queried every run', async () => {
      const r = row(), storage = await setup([r]), mock = fakeNotion();
      await m.deleteLocal({ storage, ids: [r.id], now });
      await sync.sync({ storage, client: client(mock), databaseId, now });
      const queries = mock.calls.filter(c => c.route.endsWith('/query')).length;
      await sync.sync({ storage, client: client(mock), databaseId, now });
      assert.equal(mock.calls.filter(c => c.route.endsWith('/query')).length, queries);
    });
    await check('temp class keeps other owners, links and special files', () => {
      const owner = process.getuid();
      const base = { isFile: () => true, isSymbolicLink: () => false, nlink: 1, uid: owner, mode: 0o100600 };
      assert.equal(tempFileClass(base, owner), 'owned');
      assert.equal(tempFileClass({ ...base, uid: owner + 1 }, owner), 'foreign');
      assert.equal(tempFileClass({ ...base, nlink: 2 }, owner), 'refuse');
      assert.equal(tempFileClass({ ...base, mode: 0o100644 }, owner), 'refuse');
      assert.equal(tempFileClass({ ...base, isFile: () => false }, owner), 'refuse');
      assert.equal(tempFileClass({ ...base, isSymbolicLink: () => true }, owner), 'refuse');
    });
    await check('interrupted replace keeps monthly bytes and drops product temp copies', async () => {
      for (const stage of ['afterWrite', 'afterSync', 'beforeRename']) {
        const keep = row({ query: '합성 유지 ' + stage });
        const drop = row({ query: '합성 만료 ' + stage, ts: new Date(now - 91 * m.DAY).toISOString() });
        const storage = await setup([keep, drop]);
        const monthly = storage.filename('queries-2026-11.jsonl');
        const before = await fs.readFile(monthly);
        let saw = '';
        const faults = { [stage]: async (tmp, dest) => {
          if (!String(dest).startsWith('queries-')) return;
          saw = await fs.readFile(storage.filename(tmp), 'utf8');
          throw fail('LOG_IO');
        } };
        const faulty = store(storage.dir, { env: {}, acl: mockACL, faults });
        await assert.rejects(m.pruneQueryLog({ storage: faulty, now }), /LOG_IO/);
        assert.deepEqual(await fs.readFile(monthly), before);
        assert.equal((await fs.readdir(storage.dir)).some(n => n.startsWith('.tmp-')), false);
        assert.match(saw, new RegExp('합성 유지 ' + stage));
        assert.doesNotMatch(saw, new RegExp('합성 만료 ' + stage));
        assert.equal((await storage.json(m.PRUNE_STATUS)).remainingExpired, null);
        assert.equal(m.collectionCode(await storage.json(m.PRUNE_STATUS), { now, env: {} }), 'PRUNE_FAILED');
        assert.doesNotMatch((await regularText(storage)).replace(before.toString(), ''), new RegExp('합성 유지 ' + stage));
      }
    });
    await check('EIO before monthly rename, after write and after fsync leaves no question copy', async () => {
      const fsp = require('node:fs').promises;
      const keep = row({ query: '합성 유지 rename' });
      const drop = row({ query: '합성 만료 rename', ts: new Date(now - 91 * m.DAY).toISOString() });
      const storage = await setup([keep, drop]);
      const monthly = storage.filename('queries-2026-11.jsonl');
      const before = await fs.readFile(monthly);
      const origRename = fsp.rename;
      fsp.rename = async (from, to, ...rest) => {
        if (String(to) === monthly) { const err = new Error('EIO'); err.code = 'EIO'; throw err; }
        return origRename(from, to, ...rest);
      };
      try { await assert.rejects(m.pruneQueryLog({ storage, now }), /LOG_IO/); }
      finally { fsp.rename = origRename; }
      assert.deepEqual(await fs.readFile(monthly), before);
      assert.equal((await fs.readdir(storage.dir)).some(n => n.startsWith('.tmp-')), false);
      assert.equal((await storage.json(m.PRUNE_STATUS)).remainingExpired, null);
      const probe = await fs.open(monthly, 'r');
      const proto = Object.getPrototypeOf(probe);
      await probe.close();
      for (const method of ['writeFile', 'sync']) {
        const marker = '합성 유지 ' + method;
        const again = await setup([row({ query: marker }), row({ query: '합성 만료 ' + method, ts: new Date(now - 91 * m.DAY).toISOString() })]);
        const target = again.filename('queries-2026-11.jsonl');
        const originalBytes = await fs.readFile(target);
        const origWrite = proto.writeFile, origSync = proto.sync;
        let arm = false;
        proto.writeFile = async function (data, ...args) {
          const out = await origWrite.call(this, data, ...args);
          if (method === 'writeFile' && String(data).includes(marker)) { const err = new Error('EIO'); err.code = 'EIO'; throw err; }
          if (method === 'sync' && String(data).includes(marker)) arm = true;
          return out;
        };
        proto.sync = async function (...args) {
          const out = await origSync.call(this, ...args);
          if (arm) { arm = false; const err = new Error('EIO'); err.code = 'EIO'; throw err; }
          return out;
        };
        try { await assert.rejects(m.pruneQueryLog({ storage: again, now }), /LOG_IO/); }
        finally { proto.writeFile = origWrite; proto.sync = origSync; }
        assert.deepEqual(await fs.readFile(target), originalBytes);
        assert.equal((await fs.readdir(again.dir)).some(n => n.startsWith('.tmp-')), false);
        assert.equal((await again.json(m.PRUNE_STATUS)).remainingExpired, null);
        assert.doesNotMatch((await regularText(again)).replace(originalBytes.toString(), ''), new RegExp(marker));
      }
    });
    await check('prune and ID deletion remove expired and deleted questions from leftover temps', async () => {
      const current = row({ query: '합성 현재 질문' });
      const expired = row({ query: '합성 만료 사본', ts: new Date(now - 91 * m.DAY).toISOString() });
      const storage = await setup([current, expired]);
      await plantTemp(storage, JSON.stringify(expired) + '\n' + JSON.stringify(current) + '\n');
      const pruned = await m.pruneQueryLog({ storage, now });
      assert.equal(pruned.remainingExpired, 0);
      assert.equal((await fs.readdir(storage.dir)).some(n => n.startsWith('.tmp-')), false);
      assert.doesNotMatch(await regularText(storage), /합성 만료 사본/);
      assert.match(await regularText(storage), /합성 현재 질문/);
      const doomed = row({ query: '합성 삭제 대상' });
      const other = await setup([doomed, row({ query: '합성 다른 질문' })]);
      await plantTemp(other, JSON.stringify(doomed) + '\n');
      const deleted = await m.deleteLocal({ storage: other, ids: [doomed.id], now });
      assert.equal(deleted[0].local, 'deleted');
      assert.equal((await fs.readdir(other.dir)).some(n => n.startsWith('.tmp-')), false);
      assert.doesNotMatch(await regularText(other), /합성 삭제 대상/);
      assert.match(await regularText(other), /합성 다른 질문/);
      assert.equal((await other.json(m.PRUNE_STATUS)).remainingExpired, 0);
    });
    await check('temp cleanup leaves other files and fails closed while a copy is in use', async () => {
      const kept = row({ query: '합성 열린 질문' });
      const storage = await setup([kept]);
      const outside = path.join(root, 'outside-keep.txt');
      await fs.writeFile(outside, 'OTHER_USER_KEEP 합성 열린 질문');
      await fs.writeFile(storage.filename('operator-notes.txt'), 'KEEP_NOTES', { mode: 0o600 });
      await fs.writeFile(storage.filename('.tmp-manual'), 'KEEP_MANUAL', { mode: 0o600 });
      const linked = await plantTemp(storage, JSON.stringify(kept) + '\n');
      await fs.link(storage.filename(linked), storage.filename('user-alias'));
      const fifo = `.tmp-${crypto.randomUUID()}`;
      execFileSync('/usr/bin/mkfifo', [storage.filename(fifo)]);
      await fs.symlink(outside, storage.filename(`.tmp-${crypto.randomUUID()}`));
      const openName = await plantTemp(storage, JSON.stringify(kept) + '\n');
      const held = await fs.open(storage.filename(openName), 'r');
      const started = Date.now();
      try {
        await assert.rejects(m.pruneQueryLog({ storage, now }), /LOG_IO/);
        assert.ok(Date.now() - started < 1500);
        assert.match(await held.readFile({ encoding: 'utf8' }), /합성 열린 질문/);
        assert.equal(await fs.readFile(outside, 'utf8'), 'OTHER_USER_KEEP 합성 열린 질문');
        assert.equal(await fs.readFile(storage.filename('operator-notes.txt'), 'utf8'), 'KEEP_NOTES');
        assert.equal(await fs.readFile(storage.filename('.tmp-manual'), 'utf8'), 'KEEP_MANUAL');
        assert.match(await fs.readFile(storage.filename(linked), 'utf8'), /합성 열린 질문/);
        assert.match(await fs.readFile(storage.filename('user-alias'), 'utf8'), /합성 열린 질문/);
        assert.equal((await fs.lstat(storage.filename(fifo))).isFIFO(), true);
        assert.equal(m.collectionCode(await storage.json(m.PRUNE_STATUS), { now, env: {} }), 'PRUNE_FAILED');
      } finally { await held.close(); }
      const fsp = require('node:fs').promises;
      const orig = fsp.lstat;
      const foreign = await plantTemp(storage, JSON.stringify(row({ query: '합성 다른소유 질문' })) + '\n');
      fsp.lstat = async (p, ...args) => {
        const st = await orig(p, ...args);
        if (typeof p === 'string' && p.endsWith('/' + foreign)) {
          const copy = Object.assign(Object.create(Object.getPrototypeOf(st)), st);
          copy.uid = st.uid + 1;
          return copy;
        }
        return st;
      };
      try { await assert.rejects(m.deleteLocal({ storage, ids: [kept.id], now }), /LOG_IO/); }
      finally { fsp.lstat = orig; }
      assert.match(await fs.readFile(storage.filename(foreign), 'utf8'), /합성 다른소유 질문/);
      assert.match(await fs.readFile(storage.filename('queries-2026-11.jsonl'), 'utf8'), /합성 열린 질문/);
      assert.equal(m.collectionCode(await storage.json(m.PRUNE_STATUS), { now, env: {} }), 'PRUNE_FAILED');
    });
    await check('temp held open by another process is kept and prune stays failed', async () => {
      const storage = await setup([row({ query: '합성 자식 질문' })]);
      const name = await plantTemp(storage, '합성 자식 질문\n');
      const child = spawn(process.execPath, ['-e', `const fs=require('fs'); fs.openSync(${JSON.stringify(storage.filename(name))}, 'r'); process.send('open'); setInterval(()=>{}, 1000);`], { stdio: ['ignore', 'ignore', 'ignore', 'ipc'] });
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('CHILD_TIMEOUT')), 1500);
          child.once('message', () => { clearTimeout(timer); resolve(); });
          child.once('exit', code => reject(new Error('CHILD_EXIT_' + code)));
        });
        const started = Date.now();
        await assert.rejects(m.pruneQueryLog({ storage, now }), /LOG_IO/);
        assert.ok(Date.now() - started < 1500);
        assert.match(await fs.readFile(storage.filename(name), 'utf8'), /합성 자식 질문/);
        assert.equal(m.collectionCode(await storage.json(m.PRUNE_STATUS), { now, env: {} }), 'PRUNE_FAILED');
      } finally { child.kill(); }
    });
    await check('credential FIFO, socket, device and directory reject without blocking', async () => {
      const storage = await setup();
      const fifo = storage.filename('cred.pipe');
      execFileSync('/usr/bin/mkfifo', [fifo]);
      const script = `
        const sync = require(${JSON.stringify(path.join(__dirname, '../scripts/sync-query-log-notion.js'))});
        const started = Date.now();
        sync.credentials({ DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE: ${JSON.stringify(fifo)} }, { acl: async () => {} })
          .then(() => process.exit(2))
          .catch(e => {
            if (Date.now() - started > 1000) process.exit(4);
            if (e && (e.code === 'NOTION_CREDENTIALS_UNSAFE' || String(e.message).includes('NOTION_CREDENTIALS_UNSAFE'))) process.exit(0);
            process.exit(3);
          });
      `;
      execFileSync(process.execPath, ['-e', script], { timeout: 1500 });
      const sock = storage.filename('cred.sock');
      const server = net.createServer();
      await new Promise(resolve => server.listen(sock, resolve));
      try {
        const started = Date.now();
        await assert.rejects(sync.credentials({ DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE: sock }, { acl: mockACL }), /NOTION_CREDENTIALS_UNSAFE/);
        await assert.rejects(sync.credentials({ DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE: storage.dir }, { acl: mockACL }), /NOTION_CREDENTIALS_UNSAFE/);
        await assert.rejects(sync.credentials({ DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE: '/dev/null' }, { acl: mockACL }), /NOTION_CREDENTIALS_UNSAFE/);
        assert.ok(Date.now() - started < 1000);
      } finally { await new Promise(resolve => server.close(resolve)); }
    });
    console.log(`Query log private storage: ${passed} passed / 0 failed`);
  } finally { await fs.rm(root, { recursive: true, force: true }); }
}
test().catch(e => { console.error(e.message); console.error(e.cause?.stack?.replace(/\n[\s\S]*/, '') || ''); process.exitCode = 1; });

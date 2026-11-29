#!/usr/bin/env node
'use strict';
// No HTTP server imports this command. All remote I/O is explicitly operator-run.
const fs = require('node:fs');
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const { store, fail, assertFile, checkACL, UUID, safeCode } = require('../src/query-log-storage');
const { maskQuery, QUERY_FIELDS, RESULT_CODES, SEARCH_MODES } = require('../src/query-log');
const { blocksToolInput } = require('../src/sensitive-input');
const { safeTime, retentionDays, DAY, tombstones, pruneQueryLog, deleteLocal } = require('../src/query-log-maintenance');
const PROPS = Object.freeze({ id: '행 ID', ts: '시각', query: '가린 질문', keywords: '가린 핵심어', tool: '도구', topRules: '찾은 규정·조문', status: '결과 상태', durationMs: '응답 시간(ms)', searchMode: '검색 방식', version: '버전' });
const TYPES = Object.freeze({ id: 'rich_text', ts: 'date', query: 'title', keywords: 'rich_text', tool: 'select', topRules: 'rich_text', status: 'select', durationMs: 'number', searchMode: 'select', version: 'rich_text' });
const ARCHIVED = 'notion-archived-ids.json';
const LEDGER = 'notion-sent-ids.json', STATUS = 'notion-sync-status.json', PRUNE_STATUS = 'notion-prune-status.json';
const NOTION_CODES = new Set(['NOTION_NOT_CONFIGURED','NOTION_CREDENTIALS_UNSAFE','NOTION_SCHEMA','NOTION_4XX','NOTION_RETRY_EXHAUSTED','NOTION_DEADLINE','NOTION_CREATE_UNCERTAIN','NOTION_RESPONSE','INVALID_OPTIONS','INVALID_IDS']);
const RESULT_ERROR_CODES = new Set([...RESULT_CODES].filter(code => /^[A-Z_]+$/.test(code)));
const codeOf = e => NOTION_CODES.has(e?.code) ? e.code : safeCode(e);
function parseArgs(argv, env = process.env) {
  const o = { dir: env.DONGGUK_MCP_QUERY_LOG_DIR || '', max: 500, dryRun: false, mode: 'sync', ids: [], notion: false };
  const seen = new Set();
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i];
    if (seen.has(flag) && flag !== '--id') throw fail('INVALID_OPTIONS');
    seen.add(flag);
    if (['--dir','--max','--id'].includes(flag)) {
      const value = argv[++i]; if (!value || value.startsWith('--')) throw fail('INVALID_OPTIONS');
      if (flag === '--id') o.ids.push(value);
      else o[flag.slice(2)] = flag === '--max' ? Number(value) : value;
    } else if (flag === '--dry-run') o.dryRun = true;
    else if (['--prune','--prune-notion','--delete'].includes(flag)) {
      if (o.mode !== 'sync') throw fail('INVALID_OPTIONS'); o.mode = flag.slice(2);
    } else if (flag === '--notion') o.notion = true;
    else throw fail('INVALID_OPTIONS'); // Includes removed --export-wrong, --state, --database-id.
  }
  if (!path.isAbsolute(o.dir) || !Number.isSafeInteger(o.max) || o.max < 1 || o.max > 10000 || (o.mode === 'delete') !== Boolean(o.ids.length) || o.ids.some(id => !UUID.test(id)) || (o.notion && o.mode !== 'delete')) throw fail('INVALID_OPTIONS');
  return o;
}
function sanitizeEntry(entry) {
  if (![1, 2].includes(entry?.schemaVersion) || !UUID.test(entry?.id) || !Number.isFinite(Date.parse(entry?.ts)) || !Object.hasOwn(QUERY_FIELDS, entry?.tool) || typeof entry?.query !== 'string') return null;
  if (entry.resultStatus === 'SENSITIVE_INPUT' || entry.errorCode === 'SENSITIVE_INPUT') return null;
  const keywords = typeof entry.keywords === 'string' ? entry.keywords : '';
  if (blocksToolInput(entry.tool, { [QUERY_FIELDS[entry.tool][0]]: entry.query, ...(keywords ? { keywords } : {}) })) return null;
  const query = maskQuery(entry.query).text;
  if (!query) return null;
  const titles = Array.isArray(entry.topRules) ? entry.topRules : entry.topRule ? [{ title: entry.topRule }] : [];
  const topRules = titles.slice(0, 3).filter(r => typeof r?.title === 'string').map(r => ({ title: maskQuery(r.title, { maxChars: 100 }).text, article: typeof r.article === 'string' && /^제\d{1,5}조(?:의\d{1,5})?$/.test(r.article) ? r.article : null }));
  // Local resultStatus mixes evidence quality and error codes. Only use its
  // allowlisted error code when the call itself failed; never upload evidence quality.
  const errorCode = entry.status === 'error' ? entry.resultStatus ?? entry.errorCode : null;
  return { id: entry.id, ts: new Date(entry.ts).toISOString(), query, keywords: maskQuery(keywords).text, tool: entry.tool, topRules,
    status: entry.status === 'ok' ? 'ok' : 'error',
    resultCount: Number.isSafeInteger(entry.resultCount) && entry.resultCount >= 0 ? entry.resultCount : null,
    errorCode: RESULT_ERROR_CODES.has(errorCode) ? errorCode : 'ERROR',
    durationMs: Number.isFinite(entry.durationMs) && entry.durationMs >= 0 ? Math.min(Math.floor(entry.durationMs), 86400000) : 0,
    searchMode: SEARCH_MODES.has(entry.searchMode) ? entry.searchMode : null,
    version: typeof entry.version === 'string' && /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(entry.version) ? entry.version : 'unknown' };
}
const rich = text => text ? [{ type: 'text', text: { content: text } }] : [];
function toProperties(entry) {
  const e = sanitizeEntry(entry); if (!e) throw fail('LOG_STATE_INVALID');
  const status = e.status === 'ok' ? (e.resultCount === 0 ? 'NOT_FOUND' : 'ok') : e.errorCode;
  return { [PROPS.id]: { rich_text: rich(e.id) }, [PROPS.ts]: { date: { start: e.ts } }, [PROPS.query]: { title: rich(e.query) }, [PROPS.keywords]: { rich_text: rich(e.keywords) }, [PROPS.tool]: { select: { name: e.tool } }, [PROPS.topRules]: { rich_text: rich(e.topRules.map(r => r.title + (r.article ? ' ' + r.article : '')).join('\n')) }, [PROPS.status]: { select: { name: status } }, [PROPS.durationMs]: { number: e.durationMs }, [PROPS.searchMode]: { select: e.searchMode ? { name: e.searchMode } : null }, [PROPS.version]: { rich_text: rich(e.version) } };
}
async function credentials(env, { security = execFile, platform = process.platform, acl = checkACL } = {}) {
  let token, databaseId;
  const file = env.DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE;
  if (file) {
    let h;
    try {
      if (!path.isAbsolute(file)) throw fail('NOTION_CREDENTIALS_UNSAFE');
      const leaf = await fs.promises.lstat(file);
      // Reject FIFO, socket, device and directory before open. A blocking open would hang.
      if (leaf.isSymbolicLink() || !leaf.isFile()) throw fail('NOTION_CREDENTIALS_UNSAFE');
      let p = path.dirname(file);
      while (p !== path.dirname(p)) { if ((await fs.promises.lstat(p)).isSymbolicLink()) throw fail('NOTION_CREDENTIALS_UNSAFE'); p = path.dirname(p); }
      h = await fs.promises.open(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
      const s = await assertFile(h); if (s.size > 8192) throw fail('NOTION_CREDENTIALS_UNSAFE');
      await acl(file);
      const values = {};
      for (const line of (await h.readFile('utf8')).split(/\r?\n/).filter(l => l.trim() && !l.trim().startsWith('#'))) {
        const m = /^(NOTION_TOKEN|NOTION_QUERY_LOG_DATABASE_ID)=([^\r\n]+)$/.exec(line);
        if (!m || values[m[1]]) throw fail('NOTION_CREDENTIALS_UNSAFE');
        values[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
      }
      token = values.NOTION_TOKEN; databaseId = values.NOTION_QUERY_LOG_DATABASE_ID;
    } catch { throw fail('NOTION_CREDENTIALS_UNSAFE'); } finally { await h?.close(); }
  } else {
    if (platform !== 'darwin') throw fail('NOTION_NOT_CONFIGURED');
    const service = env.DONGGUK_MCP_QUERY_LOG_KEYCHAIN_SERVICE || 'dongguk-rule-mcp-query-log';
    const accounts = [env.DONGGUK_MCP_QUERY_LOG_KEYCHAIN_TOKEN_ACCOUNT || 'notion-token', env.DONGGUK_MCP_QUERY_LOG_KEYCHAIN_DATABASE_ACCOUNT || 'notion-database-id'];
    try {
      const values = [];
      for (const account of accounts) {
        const r = await security('/usr/bin/security', ['find-generic-password','-s',service,'-a',account,'-w'], { timeout: 5000, maxBuffer: 8192, env: { PATH: '/usr/bin:/bin' } });
        values.push(r.stdout.trim());
      }
      [token, databaseId] = values;
    } catch { throw fail('NOTION_NOT_CONFIGURED'); }
  }
  if (typeof token !== 'string' || !/^[\x21-\x7e]{8,1024}$/.test(token) || !/^(?:[a-fA-F0-9]{32}|[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})$/.test(databaseId || '')) throw fail('NOTION_NOT_CONFIGURED');
  return { token, databaseId };
}
function notionClient({ token, fetchImpl = globalThis.fetch, sleep = ms => new Promise(r => setTimeout(r, ms)), clock = Date.now, budgetMs = 120000 } = {}) {
  const deadline = clock() + budgetMs;
  async function request(route, { method = 'POST', body, create = false } = {}) {
    for (let attempt = 0; attempt < 5; attempt++) {
      const remaining = deadline - clock(); if (remaining <= 0) throw fail('NOTION_DEADLINE');
      let res, retry;
      try {
        res = await fetchImpl('https://api.notion.com/v1' + route, { method, redirect: 'error', headers: { Authorization: 'Bearer ' + token, 'Notion-Version': '2022-06-28', 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(Math.min(15000, Math.ceil(remaining))) });
      } catch { if (create) throw fail('NOTION_CREATE_UNCERTAIN'); retry = true; }
      if (res?.ok) { try { return await res.json(); } catch { throw fail(create ? 'NOTION_CREATE_UNCERTAIN' : 'NOTION_RESPONSE'); } }
      if (res && res.status !== 429 && res.status < 500) throw fail('NOTION_4XX');
      if (create && res?.status >= 500) throw fail('NOTION_CREATE_UNCERTAIN');
      if (retry || res?.status === 429 || res?.status >= 500) {
        if (attempt === 4) throw fail('NOTION_RETRY_EXHAUSTED');
        const raw = res?.headers?.get('retry-after');
        const retryMs = raw && Number.isFinite(Number(raw)) ? Number(raw) * 1000 : raw ? Date.parse(raw) - clock() : 0;
        // Never retry sooner than Retry-After. If it exceeds this run's cap, defer.
        const delay = Math.max(250 * 2 ** attempt, Number.isFinite(retryMs) ? retryMs : 0);
        if (delay > 30000 || clock() + delay >= deadline) throw fail('NOTION_DEADLINE');
        await sleep(delay);
      } else throw fail('NOTION_RESPONSE');
    }
  }
  return { request };
}
async function schema(client, databaseId) {
  const db = await client.request('/databases/' + databaseId, { method: 'GET' });
  const p = db?.properties;
  if (!p || Object.keys(p).length !== 10 || Object.entries(PROPS).some(([key, name]) => p[name]?.type !== TYPES[key])) throw fail('NOTION_SCHEMA');
}
async function queryAll(client, databaseId, filter) {
  const rows = []; let cursor;
  do {
    const r = await client.request('/databases/' + databaseId + '/query', { body: { filter, page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) } });
    if (!Array.isArray(r?.results) || (r.has_more && (!r.next_cursor || r.next_cursor === cursor))) throw fail('NOTION_RESPONSE');
    rows.push(...r.results); cursor = r.has_more ? r.next_cursor : null;
  } while (cursor);
  return rows;
}
async function byId(client, databaseId, id) { return queryAll(client, databaseId, { property: PROPS.id, rich_text: { equals: id } }); }
async function archive(client, rows) {
  for (const row of rows) { if (!/^[a-f0-9-]{32,36}$/i.test(row.id || '')) throw fail('NOTION_RESPONSE'); await client.request('/pages/' + row.id, { method: 'PATCH', body: { archived: true } }); }
}
async function sync({ storage, client, databaseId, now = Date.now(), days = retentionDays(), max = 500 }) {
  return storage.locked(async () => {
    const prior = await storage.json(STATUS), ledger = await storage.json(LEDGER);
    let pending = null, sent = 0, existing = 0, skipped = 0;
    try {
      for (const [id, value] of Object.entries(ledger)) if (!UUID.test(id) || !['sent','intent'].includes(value.state) || !Number.isFinite(Date.parse(value.ts))) throw fail('LOG_STATE_INVALID');
      await schema(client, databaseId);
      const deleted = await tombstones(storage, { now, days });
      // Complete failed individual deletion even if its local row is already gone.
      const archived = await storage.json(ARCHIVED);
      for (const [id, ts] of Object.entries(archived)) {
        if (!UUID.test(id) || !Number.isFinite(Date.parse(ts))) throw fail('LOG_STATE_INVALID');
        if (!deleted[id]) delete archived[id];
      }
      for (const id of Object.keys(deleted)) {
        if (archived[id]) continue;
        await archive(client, await byId(client, databaseId, id));
        archived[id] = new Date(now).toISOString();
        await storage.atomic(ARCHIVED, JSON.stringify(archived));
      }
      await storage.atomic(ARCHIVED, JSON.stringify(archived));
      const entries = (await storage.rows()).flatMap(f => f.rows);
      const seen = new Set(); const todo = [];
      for (const row of entries) {
        if (seen.has(row.id)) continue; seen.add(row.id);
        if (deleted[row.id] || Date.parse(row.ts) <= now - days * DAY || ledger[row.id]?.state === 'sent') { skipped++; continue; }
        const clean = sanitizeEntry(row);
        if (!clean) { skipped++; continue; }
        todo.push({ ...clean, schemaVersion: 2 });
      }
      pending = todo.length;
      for (const row of todo.slice(0, max)) {
        const found = await byId(client, databaseId, row.id);
        if (found.length) { existing++; }
        else {
          // A prior POST may have committed even when its acknowledgement was lost.
          // Query again on later runs; never blindly POST an unresolved intent twice.
          if (ledger[row.id]?.state === 'intent') throw fail('NOTION_CREATE_UNCERTAIN');
          ledger[row.id] = { state: 'intent', ts: new Date(now).toISOString() };
          await storage.atomic(LEDGER, JSON.stringify(ledger));
          try {
            const made = await client.request('/pages', { create: true, body: { parent: { database_id: databaseId }, properties: toProperties(row) } });
            if (!made?.id) throw fail('NOTION_CREATE_UNCERTAIN');
          } catch (e) {
            if (['NOTION_4XX','NOTION_RETRY_EXHAUSTED','NOTION_DEADLINE'].includes(e.code)) { delete ledger[row.id]; await storage.atomic(LEDGER, JSON.stringify(ledger)); }
            throw e;
          }
          sent++;
        }
        ledger[row.id] = { state: 'sent', ts: new Date(now).toISOString() };
        await storage.atomic(LEDGER, JSON.stringify(ledger)); pending--;
      }
      for (const [id, value] of Object.entries(ledger)) if (value.state === 'sent' && Date.parse(value.ts) < now - (days + 30) * DAY) delete ledger[id];
      await storage.atomic(LEDGER, JSON.stringify(ledger));
      await storage.atomic(STATUS, JSON.stringify({ lastSuccess: new Date(now).toISOString(), consecutiveFailures: 0, pending, sent, lastError: null }));
      return { sent, existing, pending, skipped };
    } catch (e) {
      const code = codeOf(e);
      await storage.atomic(STATUS, JSON.stringify({ lastSuccess: safeTime(prior.lastSuccess), consecutiveFailures: (Number.isSafeInteger(prior.consecutiveFailures) ? prior.consecutiveFailures : 0) + 1, pending, sent, lastError: code })).catch(() => {});
      throw fail(code);
    }
  });
}
async function pruneNotion({ storage, client, databaseId, now = Date.now(), days = retentionDays() }) {
  return storage.locked(async () => {
    const previous = await storage.json(PRUNE_STATUS);
    try {
      await schema(client, databaseId);
      const rows = await queryAll(client, databaseId, { property: PROPS.ts, date: { on_or_before: new Date(now - days * DAY).toISOString() } });
      await archive(client, rows);
      await storage.atomic(PRUNE_STATUS, JSON.stringify({ lastSuccess: new Date(now).toISOString(), consecutiveFailures: 0, pending: 0, sent: rows.length, lastError: null }));
      return { archived: rows.length };
    } catch (e) {
      await storage.atomic(PRUNE_STATUS, JSON.stringify({ lastSuccess: safeTime(previous.lastSuccess), consecutiveFailures: (Number.isSafeInteger(previous.consecutiveFailures) ? previous.consecutiveFailures : 0) + 1, pending: null, sent: 0, lastError: codeOf(e) })).catch(() => {});
      throw fail(codeOf(e));
    }
  });
}
async function main(argv = process.argv.slice(2), { env = process.env, out = console.log, fetchImpl, sleep, clock, credentialOptions, storage: suppliedStorage, now = Date.now() } = {}) {
  const o = parseArgs(argv, env), storage = suppliedStorage || store(o.dir, { env }), days = retentionDays(env.DONGGUK_MCP_QUERY_LOG_RETENTION_DAYS);
  if (o.dryRun) {
    // No lock, mkdir, status write, credentials, or network in this branch.
    await storage.validate();
    const rows = (await storage.rows()).flatMap(f => f.rows), deleted = await tombstones(storage, { now, days });
    const counts = { rows: rows.length, expired: rows.filter(r => Date.parse(r.ts) <= now - days * DAY).length, eligible: rows.filter(r => !deleted[r.id] && Date.parse(r.ts) > now - days * DAY && sanitizeEntry(r)).length, selected: rows.filter(r => o.ids.includes(r.id)).length, remoteChecked: 0 };
    out(JSON.stringify(counts)); return counts;
  }
  if (o.mode === 'prune') { const r = await pruneQueryLog({ storage, days, now }); out(JSON.stringify(r)); return r; }
  let deletion;
  if (o.mode === 'delete') {
    deletion = await deleteLocal({ storage, ids: o.ids, now, days });
    if (!o.notion) { out(JSON.stringify(deletion)); return deletion; }
  }
  try {
    const { token, databaseId } = await credentials(env, credentialOptions);
    const client = notionClient({ token, fetchImpl, sleep, clock });
    let r;
    if (o.mode === 'delete') {
      await storage.locked(async () => {
        await schema(client, databaseId);
        for (const row of deletion) { const pages = await byId(client, databaseId, row.id); await archive(client, pages); row.remote = pages.length ? 'deleted' : 'absent'; }
      }); r = deletion;
    } else r = o.mode === 'prune-notion' ? await pruneNotion({ storage, client, databaseId, now, days }) : await sync({ storage, client, databaseId, now, days, max: o.max });
    out(JSON.stringify(r)); return r;
  } catch (e) {
    if (deletion) { for (const row of deletion) if (row.remote === 'not_configured') row.remote = e.code === 'NOTION_NOT_CONFIGURED' ? 'not_configured' : 'failed'; out(JSON.stringify(deletion)); }
    if (['sync','prune-notion'].includes(o.mode) && ['NOTION_NOT_CONFIGURED','NOTION_CREDENTIALS_UNSAFE'].includes(e.code)) {
      await storage.locked(async () => {
        const statusFile = o.mode === 'prune-notion' ? PRUNE_STATUS : STATUS;
        const previous = await storage.json(statusFile);
        await storage.atomic(statusFile, JSON.stringify({ lastSuccess: safeTime(previous.lastSuccess), consecutiveFailures: (Number.isSafeInteger(previous.consecutiveFailures) ? previous.consecutiveFailures : 0) + 1, pending: null, sent: 0, lastError: e.code }));
      }).catch(() => {});
    }
    throw fail(codeOf(e));
  }
}
if (require.main === module) main().catch(e => { console.error(codeOf(e)); process.exitCode = 1; });
module.exports = { parseArgs, sanitizeEntry, toProperties, credentials, notionClient, schema, sync, pruneNotion, main, PROPS, TYPES, codeOf };

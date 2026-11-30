'use strict';
const { store, fail, safeCode, UUID } = require('./query-log-storage');
const DAY = 86400000;
const PRUNE_STATUS = 'prune-status.json';
const TOMBSTONES = 'deleted-ids.json';
const safeTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? new Date(value).toISOString() : null;
function retentionDays(value = process.env.DONGGUK_MCP_QUERY_LOG_RETENTION_DAYS) {
  const n = Number(value); return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : 90;
}
function positive(value, fallback) { const n = Number(value); return Number.isFinite(n) && n > 0 ? n : fallback; }
function collectionCode(status, { now = Date.now(), env = process.env } = {}) {
  if (!Number.isFinite(Date.parse(status.lastSuccess))) return 'PRUNE_REQUIRED';
  if (!Number.isSafeInteger(status.consecutiveFailures) || status.consecutiveFailures < 0 || status.remainingExpired !== 0) return 'PRUNE_FAILED';
  if (status.consecutiveFailures >= positive(env.DONGGUK_MCP_QUERY_LOG_PRUNE_MAX_FAILURES, 3)) return 'PRUNE_FAILED';
  if (now - Date.parse(status.lastSuccess) > positive(env.DONGGUK_MCP_QUERY_LOG_PRUNE_MAX_AGE_HOURS, 48) * 3600000 || Date.parse(status.lastSuccess) > now) return 'PRUNE_STALE';
  return null;
}
async function tombstones(storage, { now = Date.now(), days = retentionDays() } = {}) {
  const data = await storage.json(TOMBSTONES);
  for (const [id, ts] of Object.entries(data)) {
    if (!UUID.test(id) || !Number.isFinite(Date.parse(ts))) throw fail('LOG_STATE_INVALID');
    if (Date.parse(ts) < now - (days + 30) * DAY) delete data[id];
  }
  return data;
}
async function recordPruneFailure(storage, previous, removed = 0) {
  await storage.atomic(PRUNE_STATUS, JSON.stringify({ lastSuccess: safeTime(previous?.lastSuccess), consecutiveFailures: (Number.isSafeInteger(previous?.consecutiveFailures) ? previous.consecutiveFailures : 0) + 1, remainingExpired: null, removed })).catch(() => {});
}
async function pruneQueryLog({ dir, days = retentionDays(), now = Date.now(), storage = store(dir) } = {}) {
  days = retentionDays(days);
  return storage.locked(async () => {
    const previous = await storage.json(PRUNE_STATUS);
    let removed = 0;
    try {
      await storage.discardIdleTemps();
      const files = await storage.rows();
      const deleted = await tombstones(storage, { now, days });
      const cutoff = now - retentionDays(days) * DAY;
      for (const file of files) for (const row of file.rows) if (Date.parse(row.ts) <= cutoff) deleted[row.id] = new Date(now).toISOString();
      // Persist first: interrupted rewriting cannot resurrect any expired row.
      await storage.atomic(TOMBSTONES, JSON.stringify(deleted));
      for (const file of files) {
        const keep = file.rows.filter(row => Date.parse(row.ts) > cutoff && !deleted[row.id]);
        removed += file.rows.length - keep.length;
        if (keep.length !== file.rows.length) await storage.atomic(file.name, keep.map(r => JSON.stringify(r) + '\n').join(''));
      }
      await storage.discardIdleTemps();
      const result = { lastSuccess: new Date(now).toISOString(), consecutiveFailures: 0, remainingExpired: 0, removed };
      await storage.atomic(PRUNE_STATUS, JSON.stringify(result));
      return result;
    } catch (e) {
      await recordPruneFailure(storage, previous, removed);
      throw fail(safeCode(e));
    }
  });
}
async function deleteLocal({ dir, ids, now = Date.now(), days = retentionDays(), storage = store(dir) }) {
  if (!Array.isArray(ids) || !ids.length || ids.some(id => !UUID.test(id))) throw fail('INVALID_IDS');
  return storage.locked(async () => {
    const previous = await storage.json(PRUNE_STATUS);
    try {
      await storage.discardIdleTemps();
      const files = await storage.rows(), deleted = await tombstones(storage, { now, days: retentionDays(days) });
      const found = new Set(files.flatMap(f => f.rows).filter(r => ids.includes(r.id)).map(r => r.id));
      for (const id of ids) deleted[id] = new Date(now).toISOString();
      await storage.atomic(TOMBSTONES, JSON.stringify(deleted));
      for (const f of files) {
        const keep = f.rows.filter(r => !ids.includes(r.id));
        if (keep.length !== f.rows.length) await storage.atomic(f.name, keep.map(r => JSON.stringify(r) + '\n').join(''));
      }
      await storage.discardIdleTemps();
      return [...new Set(ids)].map(id => ({ id, local: found.has(id) ? 'deleted' : 'absent', remote: 'not_configured' }));
    } catch (e) {
      await recordPruneFailure(storage, previous, 0);
      throw fail(safeCode(e));
    }
  });
}
module.exports = { safeTime, DAY, PRUNE_STATUS, TOMBSTONES, retentionDays, collectionCode, tombstones, pruneQueryLog, deleteLocal };

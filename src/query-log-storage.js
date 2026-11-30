'use strict';
// Private local storage. Every consumer uses the same lock and descriptor checks.
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);
const C = fs.constants;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const TEMP = new RegExp('^\\.tmp-' + UUID.source.slice(1), 'i');
const MONTH = /^queries-\d{4}-(?:0[1-9]|1[0-2])\.jsonl$/;
const fail = code => Object.assign(new Error(code), { code });
const allowedCodes = new Set(['LOG_PATH_INVALID','LOG_PATH_FORBIDDEN','LOG_PATH_UNSAFE','LOG_OWNER','LOG_MODE','LOG_LINK','LOG_ACL','LOG_ACL_UNAVAILABLE','LOG_BUSY','LOG_STATE_INVALID','LOG_IO','PRUNE_REQUIRED','PRUNE_STALE','PRUNE_FAILED']);
const safeCode = e => allowedCodes.has(e?.code) ? e.code : 'LOG_IO';
const inside = (p, base) => p === base || p.startsWith(base + path.sep);
const uid = () => process.getuid?.();
// Product temps are regular 0600 files this uid created. Anything else stays on disk.
function tempFileClass(stat, owner = uid()) {
  if (!stat || typeof stat.isFile !== 'function' || !stat.isFile() || (typeof stat.isSymbolicLink === 'function' && stat.isSymbolicLink()) || stat.nlink !== 1) return 'refuse';
  if (stat.uid !== owner) return 'foreign';
  if ((stat.mode & 0o7777) !== 0o600) return 'refuse';
  return 'owned';
}
async function inodeBusy(dev, ino, full) {
  try {
    if (process.platform === 'linux') {
      const pids = await fsp.readdir('/proc');
      for (const pid of pids) {
        if (!/^[1-9]\d*$/.test(pid)) continue;
        let fds;
        try { fds = await fsp.readdir(`/proc/${pid}/fd`); } catch { continue; }
        for (const fd of fds) {
          try {
            const st = await fsp.stat(`/proc/${pid}/fd/${fd}`);
            if (st.dev === dev && st.ino === ino) return true;
          } catch { /* descriptor closed while scanning */ }
        }
      }
      return false;
    }
    if (process.platform === 'darwin') {
      try {
        await execFile('/usr/sbin/lsof', ['-t', '--', full], { timeout: 3000, maxBuffer: 65536, env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', LC_ALL: 'C' } });
        return true;
      } catch (e) { return e.code !== 1; }
    }
  } catch { /* cannot prove the file is idle */ }
  return true;
}

async function checkACL(filename) {
  try {
    if (process.platform === 'darwin') {
      const { stdout } = await execFile('/bin/ls', ['-lde', filename], { timeout: 3000, maxBuffer: 65536, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
      if (!/^[-d][rwxStTs-]{9}[+@ ]/.test(stdout)) throw fail('LOG_ACL_UNAVAILABLE');
      if (/^[^\n]{10}\+|^\s*\d+: /m.test(stdout)) throw fail('LOG_ACL');
    } else if (process.platform === 'linux') {
      // No shell or untrusted executable lookup. Missing getfacl fails closed.
      const { stdout } = await execFile('/usr/bin/getfacl', ['--absolute-names', '--omit-header', '--', filename], { timeout: 3000, maxBuffer: 65536, env: { PATH: '/usr/bin:/bin', LC_ALL: 'C' } });
      if (stdout.split('\n').filter(Boolean).length !== 3 || stdout.split('\n').some(l => l && !/^(user::|group::|other::)[rwx-]{3}$/.test(l))) throw fail('LOG_ACL');
    } else throw fail('LOG_ACL_UNAVAILABLE');
  } catch (e) { throw fail(e.code === 'LOG_ACL' ? 'LOG_ACL' : 'LOG_ACL_UNAVAILABLE'); }
}
async function assertFile(handle) {
  const s = await handle.stat();
  if (!s.isFile() || s.nlink !== 1) throw fail('LOG_LINK');
  if (s.uid !== uid()) throw fail('LOG_OWNER');
  if ((s.mode & 0o7777) !== 0o600) throw fail('LOG_MODE');
  return s;
}
function store(dir, { env = process.env, acl = checkACL, forbidden = [], faults = {} } = {}) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir) || path.normalize(dir) !== dir || uid() === undefined) throw fail('LOG_PATH_INVALID');
  const extra = (env.DONGGUK_MCP_QUERY_LOG_FORBIDDEN_PREFIXES || '').split(path.delimiter).filter(Boolean);
  if (extra.some(p => !path.isAbsolute(p))) throw fail('LOG_PATH_INVALID');
  // The HTTP server serves a string, not a filesystem directory. Ban packaged web assets too.
  const banned = [path.resolve(__dirname, '../docs'), path.resolve(__dirname, '../public'), ...forbidden, ...extra];
  let identity;
  async function validate({ create = false } = {}) {
    const herdr = path.join(os.homedir(), 'herdr-work');
    const roots = [...banned, herdr];
    for (const root of [...roots]) { try { roots.push(await fsp.realpath(root)); } catch (e) { if (e.code !== 'ENOENT') throw fail('LOG_PATH_UNSAFE'); } }
    if (roots.some(p => inside(dir, path.resolve(p)))) throw fail('LOG_PATH_FORBIDDEN');
    let current = path.parse(dir).root;
    const parts = dir.slice(current.length).split(path.sep).filter(Boolean);
    for (let i = 0; i <= parts.length; i++) {
      if (i) current = path.join(current, parts[i - 1]);
      if (/(?:CloudStorage|Mobile Documents|Google\s*Drive|Dropbox|OneDrive|herdr-work)/i.test(path.basename(current))) throw fail('LOG_PATH_FORBIDDEN');
      let s;
      try { s = await fsp.lstat(current); }
      catch (e) {
        if (e.code !== 'ENOENT' || !create || i !== parts.length) throw fail('LOG_PATH_UNSAFE');
        try { await fsp.mkdir(current, { mode: 0o700 }); } catch (err) { if (err.code !== 'EEXIST') throw err; }
        s = await fsp.lstat(current);
      }
      if (!s.isDirectory() || s.isSymbolicLink()) throw fail('LOG_LINK');
      try { await fsp.lstat(path.join(current, '.git')); throw fail('LOG_PATH_FORBIDDEN'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
      if (i < parts.length && (s.mode & 0o022) && !(s.mode & 0o1000)) throw fail('LOG_PATH_UNSAFE');
      if (i === parts.length) {
        if (s.uid !== uid()) throw fail('LOG_OWNER');
        if ((s.mode & 0o7777) !== 0o700) throw fail('LOG_MODE');
        await acl(current);
        if (identity && (identity.dev !== s.dev || identity.ino !== s.ino)) throw fail('LOG_PATH_UNSAFE');
        identity = { dev: s.dev, ino: s.ino };
      }
    }
  }
  function filename(name) { if (!/^[a-zA-Z0-9_.-]+$/.test(name) || name === '.' || name === '..') throw fail('LOG_PATH_INVALID'); return path.join(dir, name); }
  async function open(name, flags) {
    await validate();
    let h;
    try {
      h = await fsp.open(filename(name), flags | C.O_NOFOLLOW | C.O_NONBLOCK, 0o600);
      const s = await assertFile(h);
      await acl(filename(name));
      const named = await fsp.lstat(filename(name));
      if (s.ino !== named.ino || s.dev !== named.dev || named.isSymbolicLink()) throw fail('LOG_LINK');
      await validate();
      return h;
    } catch (e) { await h?.close(); if (e.code === 'ELOOP') throw fail('LOG_LINK'); throw e; }
  }
  async function read(name, fallback) {
    let h;
    try { h = await open(name, C.O_RDONLY); return await h.readFile('utf8'); }
    catch (e) { if (e.code === 'ENOENT' && fallback !== undefined) return fallback; throw e; }
    finally { await h?.close(); }
  }
  async function json(name, fallback = {}) {
    try { const value = JSON.parse(await read(name, JSON.stringify(fallback))); if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail('LOG_STATE_INVALID'); return value; }
    catch (e) { if (e instanceof SyntaxError) throw fail('LOG_STATE_INVALID'); throw e; }
  }
  const liveTemps = new Set();
  async function syncDir() {
    const dh = await fsp.open(dir, C.O_RDONLY | C.O_NOFOLLOW);
    try { await dh.sync(); } finally { await dh.close(); }
  }
  async function unlinkOwnTemp(name) {
    if (!TEMP.test(name)) throw fail('LOG_IO');
    const full = filename(name);
    let lst;
    try { lst = await fsp.lstat(full); } catch (e) { if (e.code === 'ENOENT') return; throw e; }
    if (tempFileClass(lst) !== 'owned' || await inodeBusy(lst.dev, lst.ino, full)) throw fail('LOG_IO');
    await fsp.unlink(full);
    await syncDir();
  }
  // Idle product temps can still hold question text after a crashed replace.
  // In-use, foreign, linked, or non-0600 names are left in place and fail the caller.
  async function discardIdleTemps() {
    await validate();
    const names = await fsp.readdir(dir);
    let blocked = false, removed = 0;
    for (const name of names) {
      if (!TEMP.test(name) || liveTemps.has(name)) { if (TEMP.test(name)) blocked = true; continue; }
      const full = filename(name);
      try {
        let lst;
        try { lst = await fsp.lstat(full); } catch (e) { if (e.code === 'ENOENT') continue; throw e; }
        if (tempFileClass(lst) !== 'owned' || await inodeBusy(lst.dev, lst.ino, full)) throw fail('LOG_IO');
        try { await acl(full); } catch { throw fail('LOG_IO'); }
        const again = await fsp.lstat(full);
        if (again.dev !== lst.dev || again.ino !== lst.ino || tempFileClass(again) !== 'owned' || await inodeBusy(again.dev, again.ino, full)) throw fail('LOG_IO');
        await fsp.unlink(full);
        removed++;
      } catch (e) { if (e.code !== 'ENOENT') blocked = true; }
    }
    if (removed) await syncDir();
    if (blocked) throw fail('LOG_IO');
  }
  async function atomic(name, text) {
    // Validate the existing destination, never silently repair insecure permissions.
    let old;
    try { old = await open(name, C.O_RDONLY); } catch (e) { if (e.code !== 'ENOENT') throw e; } finally { await old?.close(); }
    const tmp = `.tmp-${crypto.randomUUID()}`;
    liveTemps.add(tmp);
    let h, committed = false;
    try {
      h = await open(tmp, C.O_WRONLY | C.O_CREAT | C.O_EXCL);
      await h.writeFile(text);
      if (faults.afterWrite) await faults.afterWrite(tmp, name);
      await h.sync();
      if (faults.afterSync) await faults.afterSync(tmp, name);
      await h.close();
      h = undefined;
      await validate();
      let destination;
      try { destination = await open(name, C.O_RDONLY); } catch (e) { if (e.code !== 'ENOENT') throw e; } finally { await destination?.close(); }
      if (faults.beforeRename) await faults.beforeRename(tmp, name);
      await fsp.rename(filename(tmp), filename(name));
      committed = true;
      await syncDir();
    } catch (e) {
      if (h) await h.close().catch(() => {});
      // A failed replace must not leave the uncommitted question copy behind.
      if (!committed) await unlinkOwnTemp(tmp).catch(() => {});
      throw e;
    } finally { liveTemps.delete(tmp); }
  }
  async function locked(fn) {
    await validate({ create: true });
    const lock = 'query-log.lock';
    let h;
    try { h = await open(lock, C.O_WRONLY | C.O_CREAT | C.O_EXCL); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      const before = await fsp.lstat(filename(lock));
      const contents = await read(lock);
      // O_EXCL creates the name before the owner finishes validation/PID write.
      // Treat that window as busy, never as a corrupt log or a stale lock.
      if (!contents.trim()) throw fail('LOG_BUSY');
      let data;
      try { data = JSON.parse(contents); } catch { throw fail('LOG_STATE_INVALID'); }
      if (!data || !Number.isSafeInteger(data.pid) || data.pid <= 0 || !Number.isFinite(Date.parse(data.startedAt))) throw fail('LOG_STATE_INVALID');
      try { process.kill(data.pid, 0); throw fail('LOG_BUSY'); } catch (err) { if (err.code !== 'ESRCH') throw fail('LOG_BUSY'); }
      // Serialize stale-lock recovery; otherwise two recoverers can unlink a new owner's lock.
      let recovery;
      try { recovery = await open('query-log.recovery', C.O_WRONLY | C.O_CREAT | C.O_EXCL); }
      catch (err) { if (err.code === 'EEXIST') throw fail('LOG_BUSY'); throw err; }
      try {
        const after = await fsp.lstat(filename(lock));
        if (before.ino !== after.ino || before.dev !== after.dev) throw fail('LOG_BUSY');
        await fsp.unlink(filename(lock));
        h = await open(lock, C.O_WRONLY | C.O_CREAT | C.O_EXCL);
      } finally { await recovery.close(); await fsp.unlink(filename('query-log.recovery')); }
    }
    const own = await h.stat();
    try {
      await h.writeFile(JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })); await h.sync();
      return await fn();
    } finally {
      await h.close();
      const s = await fsp.lstat(filename(lock));
      if (s.ino === own.ino && s.dev === own.dev) await fsp.unlink(filename(lock));
    }
  }
  async function rows() {
    await validate();
    const files = [];
    for (const name of (await fsp.readdir(dir)).filter(n => MONTH.test(n)).sort()) {
      const text = await read(name);
      // An incomplete/crashed append is preserved, and requires operator inspection.
      const parsed = text.split('\n').filter(Boolean).map(line => { try { return JSON.parse(line); } catch { throw fail('LOG_STATE_INVALID'); } });
      if (parsed.some(r => !r || !UUID.test(r.id) || !Number.isFinite(Date.parse(r.ts)))) throw fail('LOG_STATE_INVALID');
      files.push({ name, rows: parsed });
    }
    return files;
  }
  return { dir, validate, open, read, json, atomic, locked, rows, filename, discardIdleTemps };
}
module.exports = { store, checkACL, assertFile, fail, safeCode, UUID, MONTH, TEMP, tempFileClass };

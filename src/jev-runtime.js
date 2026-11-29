'use strict';
const { Worker } = require('node:worker_threads');
const fs = require('node:fs');
const path = require('node:path');
const { corpusPath } = require('./corpus');
const { ruleFamily } = require('./lookup');
const { semanticQueryVector } = require('./semantic');

const { AsyncLocalStorage } = require('node:async_hooks');
const requests = new AsyncLocalStorage();
const modelPath = () => process.env.DONGGUK_MCP_JEV_MODEL || path.join(__dirname, 'jev-model.json');
const mode = () => ['articles','full'].includes(process.env.DONGGUK_MCP_JEV) ? process.env.DONGGUK_MCP_JEV : null;
const DEADLINE_MS = 2000;
let worker = null, generation = null, ready = null, active = false, pausedUntil = 0;
const stats = { applied: 0, fallback: 0, busy: 0, lastCode: null, modelLoadMs: null, modelBytes: null };
const enabled = () => !!mode();
function withRequest(work) { return requests.run({ mode: mode(), applied: false, reason: 'NOT_ELIGIBLE', sources: new Map(), rules: null }, () => work(requests.getStore())); }
function fullAllowed() { return requests.getStore()?.rankingAllowed === true; }
function captureSource(lawId, historyId, markdown) { requests.getStore()?.sources.set(lawId, { historyId, markdown }); }

function stop() {
  const previous = worker;
  worker = null; generation = null; ready = null;
  if (previous) void previous.terminate();
}
function stamp(directory) {
  return [corpusPath(directory), path.join(directory, 'semantic', 'semantic-v1.json'), modelPath()]
    .map(file => { const s = fs.statSync(file); return `${file}:${s.size}:${s.mtimeMs}:${s.ctimeMs}`; }).join('|');
}
function start(directory, key) {
  if (worker && generation === key) return;
  stop(); generation = key;
  const current = worker = new Worker(path.join(__dirname, 'jev-worker.js'), {
    workerData: { directory, modelPath: modelPath() }, execArgv: [], env: { ...process.env, NODE_OPTIONS: '' },
  });
  ready = new Promise((resolve, reject) => {
    current.once('error', reject);
    current.once('exit', () => reject(Error('JEV_WORKER_EXIT')));
    current.once('message', message => {
      if (!message.ready) return reject(Error(message.error || 'JEV_LOAD_FAILED'));
      stats.modelLoadMs = message.loadMs; stats.modelBytes = message.modelBytes; resolve();
    });
  });
  ready.catch(() => {});
}
async function jevScores({ directory, query }) {
  if (!enabled()) return null;
  if (active || Date.now() < pausedUntil) { stats.fallback++; stats.busy++; const context=requests.getStore(); if(context) context.reason=active?'BUSY':'PAUSED'; return null; }
  active = true;
  let timer;
  try {
    const key = stamp(directory);
    start(directory, key);
    worker.ref();
    const current = worker;
    const work = (async () => {
      const [vector] = await Promise.all([semanticQueryVector(directory, query), ready]);
      if (!vector) throw Error('JEV_VECTOR_UNAVAILABLE');
      if (worker !== current) throw Error('JEV_WORKER_EXIT');
      return new Promise((resolve, reject) => {
        const done = message => { cleanup(); message.rules ? resolve(message.rules) : reject(Error('JEV_RETRIEVAL_FAILED')); };
        const fail = () => { cleanup(); reject(Error('JEV_WORKER_EXIT')); };
        const cleanup = () => { current.off('message', done); current.off('exit', fail); current.off('error', fail); };
        current.once('message', done); current.once('exit', fail); current.once('error', fail);
        current.postMessage({ query, vector });
      });
    })();
    const result = await Promise.race([work, new Promise((_, reject) => {
      timer = setTimeout(() => reject(Error('JEV_DEADLINE')), DEADLINE_MS);
    })]);
    // A refresh during a query must never attach scores to another corpus generation.
    if (stamp(directory) !== key) throw Error('JEV_GENERATION_CHANGED');
    stats.applied++; stats.lastCode = null;
    const context=requests.getStore(); if(context){context.rules=result; context.reason='NO_ADDITION';}
    return result;
  } catch (error) {
    stats.fallback++; stats.lastCode = /^JEV_[A-Z_]+$/.test(error.message) ? error.message : 'JEV_UNAVAILABLE';
    const context=requests.getStore(); if(context) context.reason=stats.lastCode;
    pausedUntil = Date.now() + 30000; stop(); return null;
  } finally { clearTimeout(timer); active = false; worker?.unref(); }
}

// Keep the existing fusion, edition selection, excerpt renderer and current-revision checks.
// Scores are experimental ranking evidence, never a confidence statement to the user.
function applyJev(found, corpus, rules) {
  if (!rules?.length) return found;
  if (!found.hits.length) return found;
  const scores = new Map(rules.map(rule => [rule.lawId, rule.score]));
  // Only existing word candidates enter the experiment. Dense-only proposals are counted.
  const context = requests.getStore();
  if (context) {
    context.applied = true; context.reason = null;
    const ids = new Set(found.hits.map(hit => hit.lawId));
    context.denseOnlyTop3 = rules.slice(0, 3).filter(rule => !ids.has(rule.lawId)).length;
  }
  return { ...found, hits: found.hits.map(hit => ({ ...hit, score: scores.get(hit.lawId) ?? 0 })), jev: true };
}

function jevStatus() { return { enabled: enabled(), ...stats }; }
module.exports = { jevScores, applyJev, jevStatus, enabled, mode, withRequest, fullAllowed, captureSource, stop };

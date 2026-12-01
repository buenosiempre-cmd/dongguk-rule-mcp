'use strict';
// Opt-in question log (DONGGUK_MCP_QUERY_LOG_DIR). Records only the question
// string of allowlisted search/lookup tools after masking personal data, plus a
// fixed-schema result summary. Never stores other arguments, response bodies,
// IPs, headers, tokens or member identifiers. Never calls remote services: the
// Notion upload is a separate script (scripts/sync-query-log-notion.js).
const fs = require('node:fs');
const { AsyncLocalStorage } = require('node:async_hooks');
const context = new AsyncLocalStorage();
const { store, safeCode } = require('./query-log-storage');
const { retentionDays, pruneQueryLog, collectionCode, PRUNE_STATUS } = require('./query-log-maintenance');
const VERSION = require('../package.json').version;
const crypto = require('node:crypto');
const { kst } = require('./usage-log');

const MAX_QUERY_CHARS = 200;
const MAX_RULE_CHARS = 100;
const MAX_INPUT_CHARS = 2000;

// Tool → ordered argument names; the first nonempty string is the question.
// review_finance_case (draft text/facts), get_rule_content grep, verify_rule_citations
// text and every other tool are deliberately excluded.
const QUERY_FIELDS = Object.freeze({
  lookup_dongguk_rule: ['query', 'rule_keyword'],
  search_rule: ['keyword'],
  search_rule_deep: ['query'],
  applicable_rule: ['query', 'rule_keyword'],
  compare_university_rules: ['topic'],
  compare_university_topic: ['topic'],
  search_finance_handbook: ['query'],
  get_finance_context: ['query'],
  get_finance_evidence: ['query'],
});
const ENDPOINTS = new Set(['/mcp', '/mcp/rules']);

const {maskSensitiveText,blocksToolInput} = require('./sensitive-input');

function maskQuery(value, { maxChars = MAX_QUERY_CHARS } = {}) {
  if (typeof value !== 'string') return { text: '', masked: [], truncated: false };
  // Detect before cutting: a token's digit/letter may lie past the storage window.
  const result=maskSensitiveText(value,{maxInputChars:MAX_INPUT_CHARS});
  let text=result.text.replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim();
  const masked=result.masked;
  const chars = [...text];
  const truncated = chars.length > maxChars || value.length > MAX_INPUT_CHARS;
  if (chars.length > maxChars) text = chars.slice(0, maxChars).join('') + '…';
  return { text, masked, truncated };
}

function extractQuestion(name, args) {
  const fields = QUERY_FIELDS[name];
  if (!fields || !args || typeof args !== 'object' || Array.isArray(args)) return null;
  for (const field of fields) if (typeof args[field] === 'string' && args[field].trim()) return args[field];
  return null;
}

const RESULT_CODES = new Set(['ok','retrieved','partial','no_results','NOT_FOUND','INVALID_ARGUMENT','UPSTREAM_ERROR','UPSTREAM_TIMEOUT','NETWORK_ERROR','TIMEOUT','INTERNAL_ERROR','NOT_CONFIGURED','UNAVAILABLE','UNSUPPORTED','RPC_ERROR','ERROR','unobserved']);
const resultCode = value => RESULT_CODES.has(value) ? value : null;
const ruleName = value => typeof value === 'string' && value.trim() ? maskQuery(value, { maxChars: MAX_RULE_CHARS }).text : null;
const SEARCH_MODES = new Set(['lexical','lexical+semantic','title']);
function searchMode(data) {
  const mode = data?.search?.mode || data?.searchMode;
  if (data?.search?.semantic === true || data?.semantic === true) return 'lexical+semantic';
  if (['제목','현행 목록 제목','title'].includes(mode)) return 'title';
  if (mode === 'LAW_ID') return 'title';
  if (['index','핵심어 색인','lexical'].includes(mode)) return 'lexical';
  if (['전문','핵심어 전문','content_terms','phrase'].includes(mode)) return 'lexical';
  return null;
}
function summarizeResult(message, httpStatus) {
  const result = message?.result, sc = result?.structuredContent, data = sc?.data;
  if (!message || message.error || result?.isError || sc?.ok === false || httpStatus >= 400) {
    return { status: 'error', resultStatus: resultCode(sc?.error?.code) || (message?.error ? 'RPC_ERROR' : 'ERROR'), resultCount: 0, topRules: [], searchMode: null };
  }
  const found = data?.rules || data?.documents || data?.results || (data?.columns?.flatMap(c => c?.articles || [])) || (data?.title ? [data] : []);
  const rows = Array.isArray(found) ? found : [];
  const topRules = rows.slice(0, 3).map(r => {
    const article = r?.articles?.[0]?.article || r?.topArticle || r?.excerpt?.text?.match(/(?:^|\n)\s*(?:#{1,6}\s*)?(제\s*\d+조(?:의\d+)?)/)?.[1];
    return { title: ruleName(r?.title || r?.universityRule), article: typeof article === 'string' && /^제\s*\d{1,5}조(?:의\d{1,5})?$/.test(article) ? article.replace(/\s/g, '') : null };
  }).filter(r => r.title);
  return { status: 'ok', resultStatus: (data?.evidenceStatus === 'retrieved' ? 'ok' : resultCode(data?.evidenceStatus)) || resultCode(data?.status) || (rows.length ? 'ok' : 'no_results'), resultCount: rows.length, topRules, searchMode: searchMode(data) };
}
function withQueryLog(log, fn) { return context.run({ log }, fn); }
function queryLogInfo(env = process.env) {
  const request = context.getStore(), active = request?.log;
  const configured = request ? Boolean(active) : Boolean(env.DONGGUK_MCP_QUERY_LOG_DIR?.trim());
  const state = active ? active.info() : { enabled: false, configured, suspensionCode: configured ? 'LOG_NOT_ATTACHED' : null };
  const days = active?.days || retentionDays(env.DONGGUK_MCP_QUERY_LOG_RETENTION_DAYS);
  return {
    ...state, retentionDays: days,
    externalSync: active ? active.externalSync : env.DONGGUK_MCP_QUERY_LOG_EXTERNAL_SYNC === '1',
    stored: ['시각','도구','가린 질문·핵심어(각 최대 200문자 + 말줄임표)','상위 3개 규정명·첫 조문 번호','결과 상태','응답 시간','검색 방식','버전'],
    notStored: ['민감 입력 거절 호출의 질문 행','다른 입력값','답변 본문','IP','헤더','토큰','회원 식별자'],
    notice: `질문은 개인정보를 가린 뒤 품질 개선 목적으로 기록될 수 있으며, 민감 입력 거절·응답 판독 실패 호출은 기록하지 않습니다. 보관 기준은 ${days}일입니다. 만료 행은 별도 파기 작업으로 지웁니다(자동 예약 없음). 외부 동기화 표시는 운영자가 설정한 값이며 전송 성공을 뜻하지 않습니다. 이름·사건 서술과 같은 계정의 다른 프로세스 접근은 막지 못합니다.`,
  };
}

function createQueryLog({ dir, maxCaptureBytes = 8 * 1024 * 1024, env = process.env, storage: providedStorage } = {}) {
  if (!dir) return null;
  let chain = Promise.resolve(), queued = 0, suspensionCode = 'PRUNE_REQUIRED', storage;
  try { storage = providedStorage || store(dir, { env }); } catch (e) { suspensionCode = safeCode(e); }
  const days = retentionDays(env.DONGGUK_MCP_QUERY_LOG_RETENTION_DAYS);
  async function refresh() {
    if (!storage) return;
    try {
      await storage.validate({ create: true });
      suspensionCode = collectionCode(await storage.json(PRUNE_STATUS), { env });
      let current;
      try { current = await storage.open(`queries-${kst(Date.now()).slice(0, 7)}.jsonl`, fs.constants.O_RDONLY); }
      catch (e) { if (e.code !== 'ENOENT') throw e; }
      finally { await current?.close(); }
    }
    catch (e) { suspensionCode = safeCode(e); }
  }
  chain = refresh();
  function track(req, res, endpoint, startedAt, body) {
    try {
      if (!body || Array.isArray(body) || body.method !== 'tools/call') return;
      const tool = body.params?.name;
      if(blocksToolInput(tool,body.params?.arguments)) return;
      const raw = extractQuestion(tool, body.params?.arguments);
      if (raw === null || !ENDPOINTS.has(endpoint)) return;
      const keywordsRaw = tool === 'lookup_dongguk_rule' ? body.params?.arguments?.keywords : null;
      const keywords = typeof keywordsRaw === 'string' ? maskQuery(keywordsRaw).text : Array.isArray(keywordsRaw) ? maskQuery(keywordsRaw.filter(v => typeof v === 'string').join(' ')).text : '';
      const question = maskQuery(raw); // mask immediately; the raw string is not retained
      if (!question.text) return;
      let chunks = [], size = 0, overflow = false, done = false;
      const keep = (chunk, encoding) => {
        if (overflow || chunk == null || typeof chunk === 'function') return;
        const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, typeof encoding === 'string' ? encoding : undefined);
        size += b.length;
        if (size > maxCaptureBytes) { overflow = true; chunks = []; } else chunks.push(b);
      };
      const write = res.write, end = res.end;
      res.write = function(chunk, encoding, cb) { try { keep(chunk, encoding); } catch { overflow = true; chunks = []; } return write.call(this, chunk, encoding, cb); };
      res.end = function(chunk, encoding, cb) { try { keep(chunk, encoding); } catch { overflow = true; chunks = []; } return end.call(this, chunk, encoding, cb); };
      const finish = () => {
        if (done) return; done = true;
        if (queued >= 128) { suspensionCode = 'LOG_QUEUE_FULL'; chunks = []; return; }
        queued++;
        const ts = kst(startedAt), durationMs = Math.max(0, Date.now() - startedAt), httpStatus = res.statusCode;
        chain = chain.then(async () => {
          let message;
          if (!overflow) {
            const text = Buffer.concat(chunks).toString('utf8');
            const json = text.trimStart().startsWith('{') ? text : text.split('\n').filter(l => l.startsWith('data:')).at(-1)?.slice(5);
            try { message = JSON.parse(json); } catch {}
          }
          chunks = [];
          if(typeof message?.result?.structuredContent?.ok!=='boolean'||message.result.structuredContent.error?.code==='SENSITIVE_INPUT') return;
          const entry = {
            schemaVersion: 2, id: crypto.randomUUID(), ts, tool, endpoint,
            query: question.text, queryMasked: question.masked, queryTruncated: question.truncated,
            ...summarizeResult(message, httpStatus), durationMs, ...(keywords ? { keywords } : {}), version: VERSION,
          };
          if (!storage) return;
          const deadline = Date.now() + 125000;
          while (true) {
            try {
              await storage.locked(async () => {
                suspensionCode = collectionCode(await storage.json(PRUNE_STATUS), { env });
                if (suspensionCode) return;
                const h = await storage.open(`queries-${ts.slice(0, 7)}.jsonl`, fs.constants.O_APPEND | fs.constants.O_CREAT | fs.constants.O_WRONLY);
                try { await h.writeFile(JSON.stringify(entry) + '\n'); } finally { await h.close(); }
              });
              break;
            } catch (e) {
              if (e.code !== 'LOG_BUSY' || Date.now() >= deadline) throw e;
              await new Promise(resolve => setTimeout(resolve, 50));
            }
          }
        }).catch(e => { suspensionCode = safeCode(e); }).finally(() => { queued--; chunks = []; });
      };
      res.once('finish', finish); res.once('close', finish);
    } catch {} // Logging can never change an MCP response.
  }
  return { track, flush: () => chain, refresh, days, externalSync: env.DONGGUK_MCP_QUERY_LOG_EXTERNAL_SYNC === '1', info: () => ({ configured: true, enabled: suspensionCode === null, suspensionCode }) };
}

module.exports = { createQueryLog, withQueryLog, maskQuery, extractQuestion, summarizeResult, queryLogInfo, pruneQueryLog, retentionDays, QUERY_FIELDS, MAX_QUERY_CHARS, RESULT_CODES, SEARCH_MODES };

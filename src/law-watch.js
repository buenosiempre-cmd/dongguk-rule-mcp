'use strict';

// National-law amendments: reads the law server's answers and finds the amendments
// that appeared since the last run. A law that could not be read is reported as
// unread, never as "no amendment".
const { normalizeName } = require('./references.js');

const WATCH_VERSION = 1;
const REMIND_DAYS = 30;
// The law database can list an amendment some days after its promulgation.
const LISTING_LAG_DAYS = 14;
const BULK_SIZE = 15;
const iso = value => { const m = /(\d{4})\D?(\d{2})\D?(\d{2})/.exec(String(value || '')); return m ? `${m[1]}-${m[2]}-${m[3]}` : null; };
const ARTICLE = /제\d+조(?:의\d+)?/;
const unread = (code, message) => Object.assign(new Error(message || code), { code });

// --- provider answers ---
// "1. 법령명 [현행] ⚠️[부분매칭 …]\n   ID 000899 | MST 292779 | 시행 2026-12-16\n   🔜 일부개정 시행예정 2027-06-17 (MST 292779, 2026-12-16 공포)"
function parseBulk(text, queries = []) {
  if (!/^법령 대량 조회/m.test(text)) throw unread('LEGAL_FORMAT_CHANGED');
  const laws = [];
  for (const row of text.matchAll(/^\d+\. (.+?) \[현행\]([^\r\n]*)\r?\n\s+ID (\d+) \| MST (\d+) \| 시행 (\d{4}-\d{2}-\d{2})((?:\r?\n\s+🔜[^\r\n]*)*)/gm)) {
    const pending = [...row[6].matchAll(/🔜 (\S+) 시행예정 ([\d\-· ]+?)\s*\(MST (\d+), (\d{4}-\d{2}-\d{2}) 공포\)/g)]
      .map(m => ({ kind: m[1], effectiveDates: m[2].split('·').map(iso).filter(Boolean), mst: m[3], promulgatedAt: m[4] }));
    if (pending.length !== (row[6].match(/🔜/g) || []).length) throw unread('LEGAL_FORMAT_CHANGED');
    laws.push({ name: row[1].trim(), partial: /부분매칭/.test(row[2]), lawId: row[3], mst: row[4], effectiveAt: row[5], pending });
  }
  const notFound = [...text.matchAll(/검색 0건[^\r\n]*/g)].flatMap(m => [...m[0].matchAll(/「([^」]+)」/g)].map(x => x[1]));
  const byQuery = new Map(), used = new Set();
  for (const query of queries) {
    const law = laws.find(x => normalizeName(x.name) === normalizeName(query));
    // 「사학기관 재무회계 규칙」 and 「사학기관 재무ㆍ회계 규칙」 are one name; the provider marks it partial.
    if (law) { byQuery.set(query, { ...law, partial: false }); used.add(law); }
  }
  // Rows keep the order of the queries. A short name ("산학협력법") comes back under its
  // official name; it is accepted only when every remaining row has one remaining query.
  const rest = queries.filter(query => !byQuery.has(query) && !notFound.some(name => normalizeName(name) === normalizeName(query)));
  const others = laws.filter(law => !used.has(law));
  if (rest.length === others.length) rest.forEach((query, i) => byQuery.set(query, others[i]));
  return { laws, notFound, byQuery, unanswered: queries.filter(query => !byQuery.has(query) && !notFound.some(name => normalizeName(name) === normalizeName(query))) };
}

// "제11조의2(평가)", "제12조 삭제": the text is that article's own, not a sentence that mentions it.
const opensWith = (side, article) => new RegExp(`^${article.replace(/\d+|의/g, part => `\\s*${part}\\s*`)}(?![\\d의제])`).test(side);
// Before/after text by article. The provider prints 40 articles and only names the rest.
function parseComparison(text) {
  if (!/^신구법 대조/m.test(text)) throw unread('LEGAL_FORMAT_CHANGED');
  if (/^\[(?:UNCONFIRMED|UPSTREAM_NO_DATA)\]/m.test(text)) throw unread('LEGAL_COMPARISON_UNCONFIRMED');
  // Older korean-law-mcp versions label a row by the first article its text mentions, or by a
  // row number ("조문 2"). Such a row cannot be tied to an article. Current versions print only
  // "조문 1", for rows before the first article, such as a chapter title.
  if (/^---\r?\n조문 (?!1\r?\n)\d+\r?\n---/m.test(text)) throw unread('LEGAL_COMPARISON_UNLABELED');
  const head = label => new RegExp(`^${label}:\\s*(.+)$`, 'm').exec(text)?.[1].trim() || null;
  const articles = [];
  for (const m of text.matchAll(/^---\r?\n(제\d+조(?:의\d+)?)\r?\n---\r?\n([\s\S]*?)(?=^---\r?\n제\d+조(?:의\d+)?\r?\n---|^\.\.\. 외 |^전체 \d+개 조문 중|(?![\s\S]))/gm)) {
    const body = /\[개정 전\]\r?\n([\s\S]*?)\r?\n\s*\[개정 후\]\r?\n([\s\S]*)$/.exec(m[2]);
    if (!body) throw unread('LEGAL_FORMAT_CHANGED');
    const before = body[1].trim(), after = body[2].trim();
    if (![before, after].some(side => opensWith(side, m[1]))) throw unread('LEGAL_COMPARISON_UNLABELED');
    articles.push({ article: m[1], before, after });
  }
  const more = /^\.\.\. 외 (\d+)개 조문[^:\r\n]*:([^\r\n]*)/m.exec(text);
  const omitted = more ? [...more[2].matchAll(/제\d+조(?:의\d+)?/g)].map(x => x[0]) : [];
  const total = Number(/^전체 (\d+)개 조문/m.exec(text)?.[1]) || articles.length + (more ? Number(more[1]) : 0);
  // "…외 N개" whose list was itself cut cannot be called complete.
  if (articles.length + omitted.length < total) throw unread('LEGAL_COMPARISON_INCOMPLETE');
  const unchanged = /^\[NOT_FOUND\] 이 개정에서 (제\d+조(?:의\d+)?)\s*는 바뀌지 않았습니다/m.exec(text)?.[1] || null;
  return {
    lawName: head('법령명'), kind: head('개정구분'), previousPromulgatedAt: iso(head('구법 공포일')), promulgatedAt: iso(head('신법 공포일')),
    articles, omitted, total, unchanged, 
    // An answer that prints no article says nothing about what changed.
    available: Boolean(total || unchanged),
  };
}

// "제26조제1항제5호차목", "제37조제3항 각 호 외의 부분 단서", "제17조의2"
function parseUnit(raw) {
  const m = /^(제\d+조(?:의\d+)?)(?:제(\d+)항)?(?:제(\d+)호(?:의(\d+))?)?(?:([가-하])목)?\s*(.*)$/.exec(raw.trim());
  if (!m) return null;
  return {
    raw: raw.trim(), article: m[1], paragraph: m[2] ? Number(m[2]) : null, item: m[3] ? m[3] + (m[4] ? `의${m[4]}` : '') : null, sub: m[5] || null,
    leaf: /^(\d+)\)/.exec(m[6])?.[1] || null, proviso: /단서/.test(m[6]), rest: m[6].trim(), whole: !m[2] && !m[3] && !m[5] && !m[6].trim(),
  };
}
function parseLawInfo(text) {
  const head = /^법령 기본정보:\s*(.+?) \([^()]*법령ID (\d+), MST (\d+)\)/m.exec(text);
  const dates = /^공포:\s*(\d{4}-\d{2}-\d{2})[^(\r\n]*\(([^)]+)\) · 시행:\s*(\d{4}-\d{2}-\d{2})/m.exec(text);
  if (!head || !dates) throw unread('LEGAL_FORMAT_CHANGED');
  const block = /^조문별 시행일[^\r\n]*\r?\n((?:- [^\r\n]+(?:\r?\n|$))*)/m.exec(text);
  const units = [];
  for (const line of (block?.[1] || '').matchAll(/^- (\d{4}-\d{2}-\d{2}):\s*(.+)$/gm)) {
    for (const raw of line[2].split(/,\s*/)) {
      const range = /^(제\d+조(?:의\d+)?)부터\s*(제\d+조(?:의\d+)?)까지$/.exec(raw.trim());
      const unit = range ? { raw: raw.trim(), article: range[1], to: range[2], paragraph: null, item: null, sub: null, whole: true } : parseUnit(raw);
      units.push(unit ? { ...unit, date: line[1] } : { raw: raw.trim(), article: ARTICLE.exec(raw)?.[0] || null, date: line[1], unclear: true });
    }
  }
  return { name: head[1], lawId: head[2], mst: head[3], promulgatedAt: dates[1], kind: dates[2], effectiveAt: dates[3], units };
}

// Versions newest first. One MST appears once per effective date.
function parseHistory(text) {
  const rows = [...text.matchAll(/^시행:\s*([\d.]+) \| ([^\r\n\[]+?)\s*(?:\[([^\]]+)\])?\r?\n\s+공포:\s*([\d.]+)[^\r\n]*\r?\n\s+MST:\s*(\d+)/gm)]
    .map(m => ({ effectiveAt: iso(m[1]), kind: m[2].trim(), state: m[3] || null, promulgatedAt: iso(m[4]), mst: m[5] }));
  if (!rows.length) throw unread('LEGAL_FORMAT_CHANGED');
  const versions = new Map();
  for (const row of rows) {
    const version = versions.get(row.mst) || { mst: row.mst, kind: row.kind, promulgatedAt: row.promulgatedAt, effectiveDates: [] };
    version.effectiveDates.push(row.effectiveAt);
    versions.set(row.mst, version);
  }
  for (const version of versions.values()) version.effectiveDates.sort();
  return { name: /^(.+?) 연혁 \(법령ID (\d+)/m.exec(text)?.[1] || null, lawId: /법령ID (\d+)/.exec(text)?.[1] || null, versions: [...versions.values()], cut: /전체 \d+개 중 최근 \d+개 표시/.test(text) };
}

// --- current version and coming amendments of many laws ---
async function currentVersions(names, tools, { size = BULK_SIZE } = {}) {
  const found = new Map(), failed = new Map();
  const ask = async batch => {
    const result = parseBulk(await tools('search_law_bulk', { queries: batch }), batch);
    for (const name of batch) {
      const law = result.byQuery.get(name);
      if (law && !law.partial) found.set(name, law);
      else failed.set(name, result.notFound.some(x => normalizeName(x) === normalizeName(name)) ? 'LAW_NOT_LISTED' : law ? 'LAW_PARTIAL_MATCH' : 'LAW_NOT_ANSWERED');
    }
  };
  for (let i = 0; i < names.length; i += size) {
    const batch = names.slice(i, i + size);
    try { await ask(batch); } catch (error) { for (const name of batch) failed.set(name, error.code || 'LEGAL_LOOKUP_FAILED'); }
  }
  // The server gives up on part of a heavy batch: ask those again a few at a time.
  const again = [...failed].filter(([, code]) => !['LAW_NOT_LISTED', 'LAW_PARTIAL_MATCH'].includes(code)).map(([name]) => name);
  for (let i = 0; i < again.length; i += 4) {
    const batch = again.slice(i, i + 4);
    try { for (const name of batch) failed.delete(name); await ask(batch); } catch (error) { for (const name of batch) failed.set(name, error.code || 'LEGAL_LOOKUP_FAILED'); }
  }
  return { found, failed };
}
const history = async (name, tools) => parseHistory(await tools('search_historical_law', { lawName: name }));

// Only an answer that can be read is kept in the cache: a server that is upgraded is asked again.
const readable = { validate: text => { try { parseComparison(text); return true; } catch { return false; } } };
// One amendment with its comparison and effective dates. `articles` limits the extra
// reads for articles past the 40 the provider prints.
async function loadAmendment(tools, { mst, lawId, lawName, wanted = () => true, needInfo = () => true }) {
  const comparison = parseComparison(await tools('compare_old_new', { mst }, readable));
  const otherName = comparison.available && lawName && normalizeName(comparison.lawName) !== normalizeName(lawName);
  const unreadArticles = [];
  for (const article of comparison.omitted.filter(wanted)) {
    try {
      const one = parseComparison(await tools('compare_old_new', { mst, jo: article }, readable)).articles.find(x => x.article === article);
      if (one) comparison.articles.push(one); else unreadArticles.push(article);
    } catch { unreadArticles.push(article); }
  }
  let info = null, infoCode = null;
  if (otherName || needInfo(comparison)) {
    try {
      info = parseLawInfo(await tools('get_law_info', { mst }));
      if (info.mst !== String(mst)) { info = null; infoCode = 'LAW_MISMATCH'; }
    } catch (error) { infoCode = error.code || 'LEGAL_LOOKUP_FAILED'; }
  }
  // An older version can carry an earlier name; only the same law id proves it is this law.
  if (info && lawId ? info.lawId !== lawId : otherName) throw unread(info || !lawId ? 'LAW_MISMATCH' : infoCode);
  return { ...comparison, mst: String(mst), info, infoCode, unreadArticles };
}

// --- what is new since the stored record ---
// state.laws[lawId] = { name, mst, effectiveAt, seen: { mst: [effective dates] }, reminded: { "mst|date": day }, retry: [amendment], checkedAt }
// `retry` holds the amendments whose content could not be read; only those come again.
// state.waiting[lawId] = day: a law whose versions could not be read since that day.
const emptyState = () => ({ version: WATCH_VERSION, updatedAt: null, laws: {}, waiting: {} });
const addDays = (day, days) => { const date = new Date(`${day}T00:00:00Z`); date.setUTCDate(date.getUTCDate() + days); return date.toISOString().slice(0, 10); };
const earliest = (...days) => days.filter(Boolean).sort()[0] || null;

/**
 * Amendments to report for `laws` ([{ lawId, name }]). The first look at a law lists
 * what is promulgated but not yet in force (status "baseline"). Later looks list what was
 * not seen ("new"), and an amendment again once a date comes within 30 days ("reminder").
 * `since` lists everything promulgated or in force since that day, seen or not. A law
 * without a record in a later run, because it could not be read or was not cited before,
 * is read from the day it was left unread or from the previous run. `comingFrom` on an
 * amendment: only its parts with a date from that day on belong in the report.
 * Returns the record to store per law; nothing is written here.
 */
async function findAmendments({ laws, state = emptyState(), tools, today, since = null }) {
  const { found, failed } = await currentVersions(laws.map(law => law.name), tools);
  const amendments = [], next = {}, unconfirmed = [];
  for (const law of laws) {
    const current = found.get(law.name), stored = state.laws[law.lawId] || null, waiting = state.waiting?.[law.lawId] || null;
    if (!current || current.lawId !== law.lawId) { unconfirmed.push({ ...law, code: current ? 'LAW_MISMATCH' : failed.get(law.name) || 'LEGAL_LOOKUP_FAILED' }); continue; }
    const listed = new Map();
    const list = (version, status, extra = {}) => { if (!listed.has(version.mst)) listed.set(version.mst, { ...version, status, ...extra }); };
    for (const { mst, kind, promulgatedAt, effectiveDates, status, dueDates, comingFrom } of stored?.retry || []) list({ mst, kind, promulgatedAt, effectiveDates }, status, { ...(dueDates ? { dueDates } : {}), ...(comingFrom ? { comingFrom } : {}), retried: true });
    const from = earliest(since, waiting) || (stored ? null : state.updatedAt);
    let historyCut = false;
    try {
      // The version in force can change and change back between two runs; its date tells.
      const moved = stored && (stored.mst !== current.mst || stored.effectiveAt !== current.effectiveAt);
      if (moved || from) {
        const { versions, cut } = await history(law.name, tools);
        if (!versions.some(version => version.mst === current.mst)) throw unread('HISTORY_INCOMPLETE');
        if (from) {
          const lastLook = stored?.checkedAt || waiting || state.updatedAt;
          historyCut = cut && versions.every(version => version.promulgatedAt > from);
          for (const version of versions) {
            const recent = version.promulgatedAt >= from;
            if (!recent && !version.effectiveDates.some(date => date >= from)) continue;
            const fresh = lastLook && !stored?.seen[version.mst] && version.promulgatedAt >= lastLook;
            list(version, fresh ? 'new' : 'baseline', recent ? {} : { comingFrom: from });
          }
        }
        if (moved) {
          // The current version can also move back to an older amendment whose second date
          // came, so the last check decides what is new, not the stored version.
          if (!versions.some(version => version.promulgatedAt <= stored.checkedAt)) throw unread('HISTORY_INCOMPLETE');
          const lagged = addDays(stored.checkedAt, -LISTING_LAG_DAYS);
          for (const version of versions) if (!stored.seen[version.mst] && (version.promulgatedAt >= lagged || version.effectiveDates[0] > stored.checkedAt)) list(version, 'new');
        }
      }
    } catch (error) { unconfirmed.push({ ...law, code: error.code || 'LEGAL_LOOKUP_FAILED' }); continue; }
    if (historyCut) unconfirmed.push({ ...law, code: 'HISTORY_CUT' });
    for (const pending of current.pending) if (!stored?.seen[pending.mst]) list(pending, stored ? 'new' : 'baseline', stored ? {} : { comingFrom: addDays(today, 1) });
    const limit = addDays(today, REMIND_DAYS), reminded = { ...(stored?.reminded || {}) };
    const near = version => version.effectiveDates.filter(date => date > today && date <= limit);
    for (const pending of current.pending) {
      const due = near(pending).filter(date => !reminded[`${pending.mst}|${date}`]);
      if (due.length && !listed.has(pending.mst)) list({ ...pending, dueDates: due }, 'reminder');
      for (const date of due) reminded[`${pending.mst}|${date}`] = today;
    }
    for (const version of listed.values()) amendments.push({ lawId: law.lawId, lawName: law.name, ...version });
    const seen = { ...(stored?.seen || {}) };
    for (const version of [...current.pending, ...listed.values()]) seen[version.mst] = version.effectiveDates;
    seen[current.mst] = seen[current.mst] || [current.effectiveAt];
    next[law.lawId] = { name: current.name, mst: current.mst, effectiveAt: current.effectiveAt, seen, reminded, checkedAt: today };
  }
  return { amendments, next, unconfirmed };
}

module.exports = { WATCH_VERSION, addDays, REMIND_DAYS, parseBulk, parseComparison, parseLawInfo, parseHistory, parseUnit, currentVersions, history, loadAmendment, findAmendments, emptyState, earliest };

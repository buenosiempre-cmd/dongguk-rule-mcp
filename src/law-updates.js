'use strict';

// The amendment watch: every law the rules cite, what changed since the last run, and the
// rule articles to look at again. It prints; it does not post or change any rule.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { normalizeName } = require('./references.js');
const { linksOf, citesArticle, citedLaws, EFFECT_LABEL } = require('./law-links.js');
const { WATCH_VERSION, findAmendments, loadAmendment, currentVersions, emptyState, earliest } = require('./law-watch.js');
const { matchAmendment, effectiveFrom, countRules, countArticles, CHANGE_LABEL, PRIORITY_LABEL } = require('./law-impact.js');
const { confirmedTopics, topicLinks } = require('./law-topics.js');
const { at, dateText } = require('./find-rules-by-law.js');

function loadState(filename) {
  if (!fs.existsSync(filename)) return emptyState();
  // A damaged record must not look like a first run: that would hide a missed amendment.
  let state = null;
  try { state = JSON.parse(fs.readFileSync(filename, 'utf8')); } catch { /* reported below */ }
  if (state?.version !== WATCH_VERSION || typeof state.laws !== 'object' || !state.laws || (state.waiting && typeof state.waiting !== 'object')) throw new Error(`이전 기록을 읽을 수 없습니다: ${filename}. 파일을 확인하거나 다른 이름으로 옮긴 뒤 다시 실행하세요.`);
  return state;
}
function saveState(filename, state) {
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const temp = `${filename}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try { fs.writeFileSync(temp, JSON.stringify(state, null, 2), { encoding: 'utf8', mode: 0o600 }); fs.renameSync(temp, filename); }
  finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}

/** Returns { report, state }. `state` is the record to save once the report is out. */
async function checkLawUpdates({ index, tools, state = emptyState(), today, since = null, laws: only = null, topics = confirmedTopics(), catalog = null, onProgress }) {
  const laws = citedLaws(index), unlisted = [];
  const waiting = { ...(state.waiting || {}) };
  // A confirmed topic can name a law that no rule cites.
  const extra = [...new Set(topics.map(row => row.law))].filter(name => !laws.some(law => normalizeName(law.name) === normalizeName(name)) && (!only || only.includes(name)));
  if (extra.length) {
    const { found, failed } = await currentVersions(extra, tools);
    for (const name of extra) {
      const law = found.get(name);
      if (!law) unlisted.push({ lawId: null, name, code: failed.get(name) || 'LEGAL_LOOKUP_FAILED' });
      else {
        // It was left unread under its name while its id was unknown.
        const day = earliest(waiting[law.lawId], waiting[`name:${name}`]);
        delete waiting[`name:${name}`];
        if (day) waiting[law.lawId] = day;
        if (!laws.some(item => item.lawId === law.lawId)) laws.push({ lawId: law.lawId, name: law.name, rules: 0, articleLinks: 0 });
      }
    }
  }
  const chosen = only ? laws.filter(law => only.includes(law.name)) : laws;
  const checkedBefore = chosen.filter(law => state.laws[law.lawId]).length;
  const { amendments, next, unconfirmed } = await findAmendments({ laws: chosen, state: { ...state, waiting }, tools, today, since });
  unconfirmed.push(...unlisted);
  const entries = [], incomplete = [];
  for (const [i, amendment] of amendments.entries()) {
    onProgress?.({ done: i, total: amendments.length, law: amendment.lawName });
    const links = [...linksOf(index, { lawId: amendment.lawId, name: amendment.lawName }), ...topicLinks(topics, { lawId: amendment.lawId, name: amendment.lawName }, catalog)];
    const cited = links.filter(link => link.lawArticle);
    const wholeRules = [...new Map(links.filter(link => !link.lawArticle).map(link => [link.rule.lawId, link.rule.title])).values()];
    const entry = { lawId: amendment.lawId, lawName: amendment.lawName, mst: amendment.mst, kind: amendment.kind || null, promulgatedAt: amendment.promulgatedAt || null, effectiveDates: amendment.effectiveDates, status: amendment.status, ...(amendment.dueDates ? { dueDates: amendment.dueDates } : {}), ...(amendment.retried ? { retried: true } : {}), matches: [], wholeRules };
    entries.push(entry);
    if (!cited.length) { entry.detail = 'no_cited_article'; continue; }
    try {
      const read = await loadAmendment(tools, {
        mst: amendment.mst, lawId: amendment.lawId, lawName: amendment.lawName,
        wanted: article => cited.some(link => citesArticle(link, article)),
        // Effective dates by article matter only when a cited article changed.
        needInfo: comparison => comparison.articles.some(item => cited.some(link => citesArticle(link, item.article))),
      });
      if (!read.available) { entry.detail = 'no_comparison'; entry.citingRules = [...new Set(cited.map(link => link.rule.title))]; continue; }
      entry.changedArticles = read.total;
      if (read.info) entry.effectiveDates = [...new Set([...entry.effectiveDates, read.info.effectiveAt, ...read.info.units.map(unit => unit.date)])].sort();
      entry.matches = matchAmendment(cited, read);
      if (read.unreadArticles.length) { entry.unreadArticles = read.unreadArticles; incomplete.push([amendment, 'ARTICLE_UNREAD']); }
      if (entry.matches.length && !read.info) { entry.effectiveUnconfirmed = true; incomplete.push([amendment, 'EFFECTIVE_DATE_UNREAD']); }
      if (amendment.comingFrom) {
        const coming = entry.matches.filter(match => effectiveFrom(match, amendment.comingFrom));
        if (coming.length < entry.matches.length) entry.inForce = countArticles(entry.matches) - countArticles(coming);
        entry.matches = coming;
      }
      if (entry.dueDates) entry.matches = entry.matches.filter(match => match.effective.some(row => !row.date || entry.dueDates.includes(row.date)));
    } catch (error) { entry.detail = 'unread'; incomplete.push([amendment, error.code || 'LEGAL_LOOKUP_FAILED']); }
  }
  // The record moves on, but keeps what was not read in full; those amendments come again.
  const unlistedLaws = unconfirmed.filter(law => law.code !== 'HISTORY_CUT').length;
  for (const [amendment, code] of incomplete) {
    const retry = next[amendment.lawId].retry ||= [];
    if (!retry.some(item => item.mst === amendment.mst)) retry.push(Object.fromEntries(['mst', 'kind', 'promulgatedAt', 'effectiveDates', 'status', 'dueDates', 'comingFrom'].filter(key => amendment[key]).map(key => [key, amendment[key]])));
    if (!unconfirmed.some(law => law.lawId === amendment.lawId)) unconfirmed.push({ lawId: amendment.lawId, name: amendment.lawName, code });
  }
  // Remembered so that the next run reads the history from that day on.
  for (const lawId of Object.keys(next)) delete waiting[lawId];
  for (const { lawId, name, code } of unconfirmed) {
    const key = lawId || `name:${name}`;
    if (next[lawId] || code === 'HISTORY_CUT') continue;
    if (since || waiting[key] || !state.laws[lawId]) waiting[key] = earliest(waiting[key], since, state.laws[lawId] ? null : state.updatedAt || today);
  }
  const all = entries.flatMap(entry => entry.matches), again = all.filter(match => match.change !== 'naming');
  // Moved or deleted articles first, then the nearest coming date.
  const rank = entry => [entry.matches.some(match => ['moved', 'deleted'].includes(match.change)) ? 0 : 1, entry.effectiveDates.find(date => date > today) || '9999'].join('|');
  entries.sort((a, b) => rank(a).localeCompare(rank(b)) || a.lawName.localeCompare(b.lawName, 'ko'));
  const report = {
    today, previousAt: state.updatedAt, first: !state.updatedAt, since, laws: chosen.length + unlisted.length, lawsRead: chosen.length + unlisted.length - unlistedLaws, ...(checkedBefore && !state.updatedAt ? { checkedBefore } : {}),
    counts: { amendments: entries.length, rules: countRules(again), ruleArticles: countArticles(again), naming: countArticles(all.filter(match => match.change === 'naming')) },
    amendments: entries, unconfirmed: unconfirmed.map(({ lawId, name, code }) => ({ lawId, name, code })),
    coverage: { indexedAt: index.corpusBuiltAt, rules: index.coverage.rules, unresolvedCitations: index.coverage.unresolved, unreadCitations: index.coverage.unread, appendixText: false },
  };
  return { report, state: { version: WATCH_VERSION, updatedAt: only ? state.updatedAt : today, laws: { ...state.laws, ...next }, waiting } };
}

const REASON = { LAW_NOT_LISTED: '현행 목록에 없음(폐지·이름 변경 가능)', LAW_PARTIAL_MATCH: '이름이 정확히 맞지 않음', HISTORY_INCOMPLETE: '이전 점검 뒤 연혁을 다 받지 못함', ARTICLE_UNREAD: '바뀐 조문 일부를 받지 못함', EFFECTIVE_DATE_UNREAD: '조문별 시행일을 받지 못함', HISTORY_CUT: '법령 서버가 최근 연혁만 돌려주어 오래된 개정은 보지 못함' };
const STATUS = { baseline: '', new: ' [새 개정]', reminder: ' [시행 임박]' };
const RETRIED = ' [지난 점검에서 다 읽지 못해 다시 봄]';

function formatLawUpdates(report) {
  const out = [`**상위 법령 개정 점검** (${report.today}${report.previousAt ? `, 지난 점검 ${report.previousAt}` : ', 첫 점검'})`, ''];
  if (report.first) out.push(`첫 점검이라 ${report.since ? `${report.since} 이후 공포되거나 시행된 개정과 ` : ''}공포됐지만 아직 시행 전인 개정을 한 번에 정리했습니다. 다음부터는 새 개정과 30일 안에 시행될 개정만 나옵니다.${report.since ? '' : ' 이미 시행이 끝난 지난 개정은 빠져 있으니 필요하면 --since 날짜로 한 번 더 보세요.'}${report.checkedBefore && !report.since ? ` 따로 먼저 점검한 법령 ${report.checkedBefore}개는 그 뒤 새로 생긴 개정만 나옵니다.` : ''}`, '');
  const { counts } = report;
  const missing = new Set([...report.unconfirmed.map(law => law.name), ...report.amendments.filter(entry => ['unread', 'no_comparison'].includes(entry.detail)).map(entry => entry.lawName)]).size;
  const rest = missing ? `. 다 확인하지 못한 법령이 ${missing}개 있어 더 있을 수 있습니다.` : '';
  out.push(counts.ruleArticles ? `다시 볼 규정 ${counts.rules}개, 조문 ${counts.ruleArticles}개${rest}` : missing ? `확인한 범위에서는 다시 볼 규정이 없습니다. 다만 법령 ${missing}개는 개정 내용을 다 확인하지 못했습니다.` : report.amendments.some(entry => entry.matches.length || entry.inForce) ? '새로 다시 볼 규정은 없습니다. 참고할 것만 아래에 적었습니다.' : '바뀐 법령 조문을 인용한 규정 조문은 없습니다.');
  const shown = report.amendments.filter(entry => entry.matches.some(match => match.change !== 'naming') || ['unread', 'no_comparison'].includes(entry.detail));
  for (const entry of shown) {
    out.push('', `■ ${entry.lawName}${entry.retried ? RETRIED : STATUS[entry.status]} (${entry.promulgatedAt || '공포일 미상'} 공포${entry.kind ? ` ${entry.kind}` : ''}, 시행 ${entry.effectiveDates.join(' · ') || '미상'})`);
    if (entry.detail === 'unread') { out.push('- 개정 내용을 받지 못했습니다. 개정이 없다는 뜻이 아닙니다.'); continue; }
    if (entry.detail === 'no_comparison') { out.push(`- 신구 대조 자료가 없어 비교하지 못했습니다. 다음 점검에는 다시 나오지 않으니 법령 원문을 확인하세요. 이 법령의 조문을 인용한 규정: ${entry.citingRules.join(', ')}`); continue; }
    // One line per rule article and law article; its 항 are joined.
    const rows = new Map();
    for (const match of entry.matches.filter(item => item.change !== 'naming')) {
      const key = `${match.rule.lawId}|${match.ruleArticle}|${match.lawArticle}|${match.sameParagraph === false}`;
      if (!rows.has(key)) rows.set(key, { ...match, ruleParagraphs: new Set(), cited: new Set() });
      const row = rows.get(key);
      if (match.ruleParagraph) row.ruleParagraphs.add(match.ruleParagraph);
      for (const number of match.lawParagraphs) row.cited.add(number);
    }
    const sorted = set => [...set].sort((a, b) => a - b);
    for (const row of rows.values()) {
      out.push(`- ${at(`${row.rule.title} ${row.ruleArticle || '본문'}`, sorted(row.ruleParagraphs))} ← ${at(row.lawArticle, sorted(row.cited))} | ${row.effective.map(item => dateText(item, report.today)).join(' / ')} | ${CHANGE_LABEL[row.change]}(${PRIORITY_LABEL[row.priority]}) | ${EFFECT_LABEL[row.effect]}${row.sameParagraph === false ? ' | 같은 조, 다른 항' : ''}${row.checkPoint ? ` | ${row.checkPoint}` : ''}${row.revisedAfter ? ` | 이 규정은 개정 공포 뒤 ${row.revisedAfter}에 고쳐졌으니 이미 반영됐는지 먼저 확인` : ''}`);
    }
  }
  const inForce = report.amendments.filter(entry => entry.inForce);
  if (inForce.length) out.push('', `이미 시행된 부분만 인용해 뺀 규정 조문: ${inForce.map(entry => `${entry.lawName} ${entry.promulgatedAt || ''} 공포 ${entry.inForce}개`).join(', ')}`);
  const naming = report.amendments.filter(entry => entry.matches.some(match => match.change === 'naming'));
  if (naming.length) out.push('', `참고(부처 이름만 바뀜): ${naming.map(entry => `${entry.lawName} ${entry.promulgatedAt || ''} 공포, 규정 조문 ${countArticles(entry.matches.filter(match => match.change === 'naming'))}개`).join(' / ')}`);
  const whole = [...new Map(report.amendments.filter(entry => entry.wholeRules.length && entry.status !== 'reminder').map(entry => [entry.lawId, entry])).values()];
  if (whole.length) out.push('', `조문 번호 없이 인용한 법령의 개정(내용은 비교하지 않음): ${whole.slice(0, 10).map(entry => `${entry.lawName}(규정 ${entry.wholeRules.length}개)`).join(', ')}${whole.length > 10 ? ` 외 ${whole.length - 10}개` : ''}`);
  out.push('', report.unconfirmed.length ? `이번 점검에서 확인 못 한 법령 ${report.unconfirmed.length}개: ${report.unconfirmed.map(law => `${law.name}(${REASON[law.code] || '법령 서버 응답 없음'})`).join(', ')}. 개정이 없다는 뜻이 아니며 다음 점검에서 다시 봅니다.` : '법령 서버가 답하지 않아 확인 못 한 법령: 0개');
  out.push('', `※ 다시 볼 후보이며 규정이 잘못됐다는 판정이 아닙니다. 법령 ${report.laws}개 가운데 ${report.lawsRead}개의 개정 목록을 봤고, 법령을 확정하지 못한 인용 ${report.coverage.unresolvedCitations}건과 별표 안의 인용은 빠져 있습니다. 규정 색인 기준 ${String(report.coverage.indexedAt).slice(0, 10)}.`);
  return out.join('\n');
}

module.exports = { loadState, saveState, checkLawUpdates, formatLawUpdates };

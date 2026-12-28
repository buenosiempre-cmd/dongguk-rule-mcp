'use strict';

// find_rules_by_law: which rule articles cite a national law, and which of them cite an
// article that an amendment changed. Any law that a rule names, for any department.
const { normalizeName } = require('./references.js');
const { listedLaws, renameNotice } = require('./legal-client.js');
const { linksOf, citesArticle, citedLaws, articleOrder, EFFECT_LABEL } = require('./law-links.js');
const { addDays, currentVersions, history, loadAmendment, parseLawInfo } = require('./law-watch.js');
const { matchAmendment, effectiveFrom, countArticles, countRules, CHANGE_LABEL, PRIORITY_LABEL } = require('./law-impact.js');
const { confirmedTopics, topicLinks } = require('./law-topics.js');

const MAX_AMENDMENTS = 6;
// The largest offset the tool schema accepts. A page past it is not offered.
const MAX_OFFSET = 500;
const NOTICE = '규정에 적힌 인용과 담당자가 확인한 연결만 찾습니다. 별표·서식 안의 인용은 읽지 않습니다. 결과가 없어도 관련 규정이 없다는 뜻은 아니며, 규정이 잘못됐다거나 개정 법령이 자동으로 적용된다는 뜻도 아닙니다.';
const FULLVIEW_URL = 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv';
const problem = (code, message, details) => Object.assign(new Error(message), { code, details, forUser: true });
const lawUrl = (name, article) => `https://www.law.go.kr/법령/${encodeURIComponent(name)}${article ? `/${encodeURIComponent(article)}` : ''}`;

function parseAmendment(value) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (text === 'latest' || text === 'pending') return { type: text };
  if (/^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(Date.parse(text)) && new Date(`${text}T00:00:00Z`).toISOString().startsWith(text)) return { type: 'since', since: text };
  if (/^\d{4,7}$/.test(text)) return { type: 'mst', mst: text };
  return false;
}

// The law the caller means: by a name the rules use, else by the law server
// (which also knows short names such as "국가계약법 시행령").
async function identify(index, topics, name, tools) {
  const key = normalizeName(name);
  const known = index.links.find(link => normalizeName(link.law.name) === key) || index.links.find(link => normalizeName(link.law.citedAs) === key);
  if (known) return { lawId: known.law.lawId, name: known.law.name, confirmed: true, ...(normalizeName(known.law.name) !== key ? { askedAs: name } : {}) };
  const cited = index.unresolved.some(link => normalizeName(link.law.name) === key);
  if (tools) {
    let text = null;
    try { text = await tools('search_law', { query: name, display: 100 }, { direct: true }); }
    catch (error) { if (!cited) return { lawId: null, name, confirmed: false, code: error.code }; }
    if (text !== null) {
      const laws = listedLaws(text), renamed = renameNotice(text, name);
      const exact = laws.find(law => normalizeName(law.name) === key)
        || (renamed && laws.find(law => normalizeName(law.name) === normalizeName(renamed.to)))
        // One exact match under another name is the provider's reading of a short name.
        || (/정확매칭 \(1건\)/.test(text) ? laws[0] : null);
      if (exact) return { lawId: exact.lawId, name: exact.name, confirmed: true, ...(normalizeName(exact.name) !== key ? { askedAs: name } : {}) };
      if (!cited) return { lawId: null, name, confirmed: false, similar: laws.slice(0, 5).map(law => law.name) };
    }
  }
  return { lawId: null, name, confirmed: false, cited };
}
const nearNames = (index, name) => {
  const key = normalizeName(name);
  return key.length < 2 ? [] : citedLaws(index).filter(law => normalizeName(law.name).includes(key) || key.includes(normalizeName(law.name))).sort((a, b) => b.rules - a.rules).slice(0, 5).map(law => law.name);
};

async function amendmentsFor(law, asked, tools, today) {
  if (asked.type === 'mst') return [{ mst: asked.mst, effectiveDates: [] }];
  if (asked.type === 'since') {
    const { versions, cut } = await history(law.name, tools);
    const older = cut && versions.every(version => version.promulgatedAt > asked.since);
    return Object.assign(versions.filter(version => version.promulgatedAt >= asked.since || version.effectiveDates.some(date => date >= asked.since)).map(version => ({ ...version })), { older });
  }
  const { found, failed } = await currentVersions([law.name], tools);
  const current = found.get(law.name);
  if (!current || current.lawId !== law.lawId) throw Object.assign(new Error('current version'), { code: failed.get(law.name) || 'LAW_MISMATCH' });
  if (asked.type === 'latest') {
    const rest = current.pending.find(version => version.mst === current.mst);
    return [{ mst: current.mst, effectiveDates: [...new Set([current.effectiveAt, ...(rest?.effectiveDates || [])])], ...(rest ? { promulgatedAt: rest.promulgatedAt } : {}) }];
  }
  return current.pending.map(version => ({ ...version, effectiveDates: version.effectiveDates.filter(date => date > today) })).filter(version => version.effectiveDates.length);
}

/**
 * options: { lawName, article, amendment, includeTopics, limit, offset }
 * context: { index, catalog (current rules or null), tools (law server or null), today }
 */
async function findRulesByLaw({ lawName, article = null, amendment, includeTopics = true, limit = 20, offset = 0 }, { index, catalog = null, tools = null, today, indexStale = false }) {
  const asked = parseAmendment(amendment);
  if (asked === false) throw problem('INVALID_ARGUMENT', 'amendment는 latest(현행 개정), pending(시행 전 개정), 법령 일련번호(MST), YYYY-MM-DD(그날 이후 개정) 중 하나여야 합니다.');
  if (asked && !tools) throw problem('LAW_LINK_NOT_CONFIGURED', '개정 내용을 보려면 법령 서버 연결이 필요합니다. amendment를 빼면 규정에 적힌 인용은 찾을 수 있습니다.');
  const topics = includeTopics ? confirmedTopics() : [];
  const law = await identify(index, topics, lawName, tools);
  const links = [...linksOf(index, { lawId: law.lawId, name: law.name }), ...(law.askedAs ? linksOf(index, { name: law.askedAs }).filter(link => !link.law.lawId) : []), ...topicLinks(topics, law, catalog)];
  const whole = links.filter(link => !link.lawArticle);
  let matches, amendments = null, omittedAmendments = 0, historyCut = false;
  if (asked) {
    if (!law.confirmed) throw problem('LAW_NOT_CONFIRMED', `「${lawName}」의 공식 법령명을 확인하지 못해 개정을 조회하지 않았습니다.`, { similarLaws: [...new Set([...(law.similar || []), ...nearNames(index, lawName)])].slice(0, 5) });
    const cited = links.filter(link => link.lawArticle && (!article || citesArticle(link, article)));
    let versions;
    try { versions = await amendmentsFor(law, asked, tools, today); }
    catch (error) { throw problem('AMENDMENT_LOOKUP_FAILED', `「${law.name}」의 개정 정보를 받지 못했습니다. 개정이 없다는 뜻이 아니니 잠시 뒤 다시 조회하세요.`, { reason: error.code || 'LEGAL_LOOKUP_FAILED' }); }
    historyCut = Boolean(versions.older);
    omittedAmendments = Math.max(0, versions.length - MAX_AMENDMENTS);
    matches = []; amendments = [];
    for (const version of versions.slice(0, MAX_AMENDMENTS)) {
      const entry = { mst: version.mst, kind: version.kind || null, promulgatedAt: version.promulgatedAt || null, effectiveDates: [...(version.effectiveDates || [])].sort(), status: 'read' };
      amendments.push(entry);
      const wrongLaw = () => problem('INVALID_ARGUMENT', `법령 일련번호 ${version.mst}은(는) 「${law.name}」의 것이 아닙니다.`);
      if (!cited.length) {
        entry.status = 'no_cited_article';
        // Nothing to compare, but a number of another law must not pass as this law's.
        if (asked.type === 'mst') {
          let info = null;
          try { info = parseLawInfo(await tools('get_law_info', { mst: version.mst })); } catch (error) { Object.assign(entry, { status: 'unread', code: error.code || 'LEGAL_LOOKUP_FAILED' }); }
          if (info && info.lawId !== law.lawId) throw wrongLaw();
          if (info) Object.assign(entry, { kind: info.kind, promulgatedAt: info.promulgatedAt, effectiveDates: [...new Set([info.effectiveAt, ...info.units.map(unit => unit.date)])].sort() });
        }
        continue;
      }
      let read;
      try { read = await loadAmendment(tools, { mst: version.mst, lawId: law.lawId, lawName: law.name, wanted: x => cited.some(link => citesArticle(link, x)), needInfo: () => true }); }
      catch (error) {
        if (error.code === 'LAW_MISMATCH') throw wrongLaw();
        Object.assign(entry, { status: 'unread', code: error.code || 'LEGAL_LOOKUP_FAILED' });
        continue;
      }
      if (!read.available) { entry.status = 'no_comparison'; continue; }
      const dates = read.info ? [read.info.effectiveAt, ...read.info.units.map(unit => unit.date)] : [];
      Object.assign(entry, {
        kind: read.kind || entry.kind, promulgatedAt: read.promulgatedAt || entry.promulgatedAt,
        effectiveDates: [...new Set(dates.length ? dates : entry.effectiveDates)].sort(), changedArticles: read.total,
        ...(read.info ? {} : { effectiveUnconfirmed: true }), ...(read.unreadArticles.length ? { unreadArticles: read.unreadArticles } : {}),
      });
      const all = matchAmendment(cited, read).map(match => ({ ...match, amendment: entry.mst }));
      // "Still to come" leaves out the parts of the same amendment that are already in force.
      const found = asked.type === 'pending' ? all.filter(match => effectiveFrom(match, addDays(today, 1))) : all;
      entry.matches = found.length;
      if (found.length < all.length) entry.alreadyInForce = all.length - found.length;
      matches.push(...found);
    }
  } else {
    matches = links.filter(link => (article ? link.lawArticle && citesArticle(link, article) : true))
      .map(({ law: cited, basis, ...link }) => ({ ...link, basis, ...(cited.citedAs ? { citedAs: cited.citedAs } : {}) }))
      .sort((a, b) => articleOrder(a.lawArticle) - articleOrder(b.lawArticle) || Number(Boolean(a.supplementary)) - Number(Boolean(b.supplementary)) || a.rule.title.localeCompare(b.rule.title, 'ko') || articleOrder(a.ruleArticle) - articleOrder(b.ruleArticle));
  }
  const current = catalog && new Map(catalog.map(rule => [rule.lawId, rule]));
  let changedRules = 0;
  matches = matches.map(match => {
    const latest = current?.get(match.rule.lawId);
    const version = !current ? 'unverified' : !latest ? 'not_in_current_catalog' : latest.historyId !== match.rule.historyId ? 'revised_since_index' : 'current';
    if (version !== 'current') changedRules++;
    return { ...match, ruleVersion: version, ruleUrl: match.rule.lawId ? `${FULLVIEW_URL}?SEQ=${match.rule.lawId}&SEQ_HISTORY=${match.rule.historyId}` : null, lawUrl: lawUrl(law.name, match.movedTo || match.lawArticle) };
  });
  const page = matches.slice(offset, offset + limit), shownTo = offset + page.length, more = page.length > 0 && shownTo < matches.length;
  const incomplete = Boolean(omittedAmendments || historyCut || amendments?.some(entry => ['unread', 'no_comparison'].includes(entry.status) || entry.unreadArticles || entry.effectiveUnconfirmed));
  return {
    law, article, amendments, ...(omittedAmendments ? { omittedAmendments } : {}), ...(historyCut ? { historyCut } : {}),
    counts: { matches: matches.length, rules: countRules(matches), ruleArticles: countArticles(matches), returned: page.length },
    matches: page, nextOffset: more && shownTo <= MAX_OFFSET ? shownTo : null, ...(more && shownTo > MAX_OFFSET ? { offsetLimitReached: true } : {}),
    // With an article or an amendment asked, rules that cite the law as a whole are only named.
    wholeLawCitations: (article || asked) ? [...new Map(whole.map(link => [link.rule.lawId, { lawId: link.rule.lawId, title: link.rule.title }])).values()] : [],
    ...(matches.length || law.confirmed ? {} : { similarLaws: [...new Set([...(law.similar || []), ...nearNames(index, lawName)])].slice(0, 5) }),
    coverage: {
      indexedAt: index.corpusBuiltAt, indexedRules: index.coverage.rules, totalRules: index.coverage.totalRules ?? null, failedRules: index.coverage.failedRules.length,
      stale: indexStale, appendixText: false, unresolvedCitations: index.coverage.unresolved, unreadCitations: index.coverage.unread,
      rulesToRecheck: changedRules, topicLinks: topics.length, amendmentsComplete: asked ? !incomplete : null,
    },
    evidenceStatus: 'partial', applicability: 'requires_review', notice: NOTICE,
  };
}

const cell = value => String(value ?? '').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const circled = number => (number >= 1 && number <= 20 ? String.fromCharCode(0x245f + number) : ` 제${number}항`);
const at = (article, paragraphs) => `${article || '법령 전체'}${(paragraphs || []).map(circled).join('')}`;
const where = match => `${match.rule.title} ${match.ruleArticle || '본문'}${match.ruleParagraph ? circled(match.ruleParagraph) : ''}`;
const dateText = (row, today) => `${row.unit ? `${row.unit}: ` : ''}${!row.date ? '시행일 확인 못 함' : row.date <= today ? `${row.date} 시행됨` : `${row.date} 시행 예정`}`;
const basisText = match => (match.basis === 'topic' ? `담당자 확인 연결 (${match.topic.confirmedAt})` : '규정에 적힌 인용');

function formatRulesByLaw(result, { today }) {
  const { law, matches, counts, amendments, coverage } = result;
  let out = `## 「${law.name}」${result.article ? ` ${result.article}` : ''}을(를) 인용한 교내 규정\n`;
  if (law.askedAs) out += `- 입력한 이름: ${law.askedAs}\n`;
  if (!law.confirmed) out += `- 공식 법령명과 대조하지 못해, 규정에 적힌 이름으로만 찾았습니다.\n`;
  if (amendments) {
    if (!amendments.length) out += '\n조건에 맞는 개정이 없습니다.\n';
    for (const entry of amendments) {
      const state = { unread: '개정 내용을 받지 못함(개정 없음이 아님)', no_comparison: '신구 대조 자료가 없어 원문 확인 필요', no_cited_article: result.article ? `${result.article}를 인용한 규정이 없음` : '조문 번호로 인용한 규정이 없음' }[entry.status];
      out += `- 개정: ${[entry.promulgatedAt ? `${entry.promulgatedAt} 공포` : '', entry.kind, `MST ${entry.mst}`].filter(Boolean).join(' · ')}${entry.effectiveDates.length ? ` · 시행 ${entry.effectiveDates.join(', ')}` : ''} — ${state || `바뀐 조문 ${entry.changedArticles}개 중 인용 ${entry.matches}건`}${entry.unreadArticles ? `, 전후 문구를 못 받은 조문: ${entry.unreadArticles.join(', ')}` : ''}${entry.effectiveUnconfirmed ? ', 조문별 시행일 확인 못 함' : ''}${entry.alreadyInForce ? `, 이미 시행된 부분을 인용한 ${entry.alreadyInForce}건은 뺌(amendment=${entry.mst}로 모두 볼 수 있음)` : ''}\n`;
    }
    if (result.historyCut) out += '- 법령 서버가 최근 연혁만 돌려주어, 그보다 오래된 개정은 확인하지 못했습니다.\n';
    if (result.omittedAmendments) out += `- 그 밖의 개정 ${result.omittedAmendments}건은 조회하지 않았습니다. 날짜를 좁히거나 MST로 하나씩 조회하세요.\n`;
  }
  if (!matches.length) {
    out += counts.matches ? '\n이 위치에는 결과가 없습니다.\n' : '\n인용·확인된 연결에서는 찾지 못했습니다.\n';
    if (result.similarLaws?.length) out += `비슷한 이름: ${result.similarLaws.join(', ')}\n`;
  } else {
    out += `\n${counts.rules}개 규정, 조문 ${counts.ruleArticles}개 (인용 ${counts.matches}건 중 ${counts.returned}건 표시)\n\n`;
    if (amendments) {
      const detailed = matches.filter(match => match.change !== 'naming'), naming = matches.filter(match => match.change === 'naming');
      for (const match of detailed) {
        out += `### ${where(match)} ← ${at(match.lawArticle, match.lawParagraphs)}${match.citedRange ? ` (${match.citedRange.from}부터 ${match.citedRange.to}까지 인용)` : ''}\n`;
        out += `- ${CHANGE_LABEL[match.change]} · 우선순위 ${PRIORITY_LABEL[match.priority]} · ${EFFECT_LABEL[match.effect]}${match.sameParagraph === false ? ' · **같은 조, 다른 항**' : ''} · ${basisText(match)}\n`;
        out += `- 시행: ${match.effective.map(row => dateText(row, today)).join(' / ')}\n`;
        if (match.checkPoint) out += `- 확인할 점: ${match.checkPoint}\n`;
        if (match.revisedAfter) out += `- 이 규정은 개정 공포 뒤 ${match.revisedAfter}에 고쳐졌습니다. 이미 반영됐는지 먼저 확인하세요.\n`;
        out += `- 규정: ${cell(match.excerpt)}\n`;
        if (match.before) out += `- 개정 전: ${cell(match.before)}\n`;
        if (match.after) out += `- 개정 후: ${cell(match.after)}\n`;
        out += '\n';
      }
      if (naming.length) out += `### 참고: 부처 이름만 바뀐 조문\n${naming.map(match => `${where(match)} ← ${at(match.lawArticle, match.lawParagraphs)}`).join(', ')}\n\n`;
    } else {
      out += `| 규정 조문 | 인용한 법령 조문 | 성격 | 근거 | 원문 |\n|---|---|---|---|---|\n${matches.map(match => `| ${cell(where(match))} (LAW_ID ${match.rule.lawId}) | ${match.lawArticleRange ? `${match.lawArticleRange.from}부터 ${match.lawArticleRange.to}까지` : at(match.lawArticle, match.lawParagraphs)} | ${EFFECT_LABEL[match.effect]} | ${basisText(match)} | ${cell(match.excerpt)} |`).join('\n')}\n`;
    }
  }
  if (result.nextOffset !== null) out += `\n다음: offset=${result.nextOffset}\n`;
  if (result.offsetLimitReached) out += `\n이 뒤에도 결과가 있지만 offset은 ${MAX_OFFSET}까지입니다. article로 조문을 좁혀 주세요.\n`;
  if (result.wholeLawCitations.length) out += `\n조문 번호 없이 이 법령을 인용한 규정 ${result.wholeLawCitations.length}개: ${result.wholeLawCitations.slice(0, 15).map(rule => rule.title).join(', ')}${result.wholeLawCitations.length > 15 ? ' 외' : ''}\n`;
  if (matches.length && amendments) out += '\n참조형은 규정 문구를 고치지 않아도 적용 기준이 달라질 수 있는 인용, 고정형은 금액·비율·기간을 규정에 직접 적은 경우입니다. 실제 적용은 부칙과 소관 부서 해석을 확인하세요.\n';
  out += `\n- 색인 기준: ${coverage.indexedAt}, ${coverage.indexedRules}개 규정${coverage.stale ? ' (오래됨)' : ''}${coverage.rulesToRecheck ? ` · 색인 뒤 개정됐거나 현행 여부를 확인하지 못한 결과 ${coverage.rulesToRecheck}건` : ''}\n`;
  if (coverage.unresolvedCitations || coverage.unreadCitations) out += `- 전체 규정에서 법령을 확정하지 못한 인용 ${coverage.unresolvedCitations}건, 읽지 못한 인용 ${coverage.unreadCitations}건은 빠졌을 수 있습니다.\n`;
  return `${out}\n근거 상태: partial\n${result.notice}`;
}

module.exports = { findRulesByLaw, formatRulesByLaw, parseAmendment, MAX_AMENDMENTS, NOTICE, where, at, dateText, lawUrl };

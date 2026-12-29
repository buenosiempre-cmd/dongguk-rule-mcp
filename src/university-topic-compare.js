'use strict';

// One topic across many universities. Quotes are slices of text the loader
// already read (article markdown, appendix/table text, or a precomputed index
// whose original field contains the quote). Amounts are never rewritten.
const { SOURCES, loadExternal, expandTopic, selectArticles, safeCode, publicClient, normalizeUniversities, isSchoolName } = require('./university-rules');
const INDEX = require('./data/university-topic-index.json');
// 표시의 뜻으로 팀장이 결정한다고 볼 수 있는 낱말. 원문 범례의 낱말을 그대로 쓴다(전결·결재·승인).
const DECIDED = new Set(['전결', '결재', '승인']);

const amountPattern = () => /[0-9０-９][0-9０-９,，]{0,14}\s*(?:만\s*|억\s*)?원/g;
const compact = value => String(value ?? '').replace(/\s+/g, '');
const SCHOOLS = Object.freeze(SOURCES.filter(s => s.key !== 'dongguk').map(s => s.key));
const SOURCE_BY_KEY = new Map(SOURCES.map(s => [s.key, s]));
const CACHE_TTL_MS = 600000;
const cacheDisabled = () => ['1', 'true', 'yes'].includes((process.env.DONGGUK_MCP_NO_CACHE || '').trim().toLowerCase());
const resultCache = new Map();

const PROFILES = Object.freeze([
  {
    id: 'delegation_amount',
    label: '위임전결 금액',
    queries: ['위임전결금액', '위임전결 금액', '전결금액', '전결 금액', '팀장 위임전결', '위임전결'],
    title: /위임전결|전결처리|사무전결|전결규정/,
    // 규정 이름이 「전결규정」·「사무전결처리규정」처럼 '위임' 없이 적힌 학교가 있어 제목은 '전결'로도 찾는다.
    titleQueries: ['위임전결', '전결'],
    // 제목이 전결 규정이 아닌 규정(문서규정의 금액 표기 예시 등)의 금액을 전결 금액으로 인용하지 않는다.
    requireTitle: true,
    anchors: /위임전결|전결|결재/,
    sentence: /위임전결|전결권|결재권/,
    prefer: /팀장/,
  },
  {
    id: 'approval_authority',
    label: '결재권한',
    queries: ['결재권한', '전결권', '결재권'],
    title: /결재|전결|위임/,
    requireTitle: true,
    anchors: /결재|전결|위임/,
    sentence: /결재권|전결권|위임전결/,
    prefer: /팀장/,
  },
  {
    id: 'contract_amount',
    label: '계약 금액 기준',
    queries: ['계약금액', '계약 금액', '수의계약'],
    title: /구매|계약사무|공사계약|용역계약|조달|계약규정|계약업무|계약심의|입찰|회계/,
    titleReject: /계약학과|계약직원|계약임용|계약정원|계약직/,
    requireTitle: true,
    anchors: /수의계약|추정가격|예정가격|계약금액|구매|입찰|낙찰/,
    sentence: /수의계약|추정가격|예정가격|계약금액/,
    prefer: /수의계약|추정가격|예정가격/,
  },
]);

const NOTICE = '금액은 저장했거나 이번에 읽은 원문에서 그대로 잘라 낸 문장만 인용합니다. 원문에 없는 금액은 추정하거나 환산하지 않습니다. 인용에서 줄바꿈·빈칸만 정리합니다. 팀장이 적히지 않은 금액 문장을 팀장 기준으로 바꾸지 않습니다. 자료 없음은 그 조회 범위에서 해당 규정을 찾지 못했다는 뜻이고, 접속 실패는 자료 없음이 아닙니다. 나란히 둔 문장이 대학 간 법적 동등성을 뜻하지 않습니다.';

function validateTopicArguments(a) {
  if (!a || typeof a.topic !== 'string' || !a.topic.trim() || a.topic.length > 100) return 'topic은 1~100자 주제어여야 합니다.';
  if (a.universities !== undefined) {
    if (!Array.isArray(a.universities) || a.universities.length < 1 || a.universities.length > SCHOOLS.length || !normalizeUniversities(a.universities).every(isSchoolName)) return `universities에는 타대학 이름(예: 연세대)이나 키(예: yonsei)를 1~${SCHOOLS.length}개 넣으세요. 생략하면 등록된 대학 전체입니다. dongguk은 자동 포함됩니다.`;
  }
  if (a.refresh !== undefined && typeof a.refresh !== 'boolean') return 'refresh는 boolean이어야 합니다.';
  return null;
}

function resolveProfile(topic) {
  const c = compact(topic);
  let best = null, len = 0;
  for (const profile of PROFILES) {
    for (const query of profile.queries) {
      const cq = compact(query);
      if (cq.length >= 2 && c.includes(cq) && cq.length > len) { best = profile; len = cq.length; }
    }
  }
  return best;
}

function resolveIndexedTopic(index, topic) {
  const profile = resolveProfile(topic);
  const topics = index?.topics || [];
  if (profile) {
    const found = topics.find(item => item.id === profile.id);
    if (found) return found;
  }
  const c = compact(topic);
  let best = null, len = 0;
  for (const item of topics) {
    for (const query of item.queries || []) {
      const cq = compact(query);
      if (cq.length >= 2 && c.includes(cq) && cq.length > len) { best = item; len = cq.length; }
    }
  }
  return best;
}

function emptyRow(university, name, status, extra = {}) {
  return {
    university, name: name || null, status,
    ruleName: null, article: null, quote: null, amountQuote: null, amountQuotes: [],
    teamLeader: false, revisedAt: null, effectiveAt: null, url: null,
    ...extra,
  };
}

function groundedQuotes(text, profile) {
  const source = String(text || '').slice(0, 500000);
  const found = [];
  if (profile) {
    for (const match of source.matchAll(amountPattern())) {
      const aroundStart = Math.max(0, match.index - 180);
      const aroundEnd = Math.min(source.length, match.index + match[0].length + 180);
      const around = source.slice(aroundStart, aroundEnd);
      if (profile.anchors && !profile.anchors.test(around)) continue;
      const start = Math.max(0, match.index - 70);
      const end = Math.min(source.length, match.index + match[0].length + 90);
      const quote = source.slice(start, end);
      const amountQuote = quote.slice(match.index - start, match.index - start + match[0].length);
      if (amountQuote !== match[0] || !quote.includes(amountQuote)) continue;
      found.push({ quote, amountQuote, teamLeader: profile.prefer ? profile.prefer.test(around) : false, at: match.index });
    }
  }
  return found;
}

function sentenceQuote(text, profile) {
  if (!profile?.sentence) return null;
  const source = String(text || '').slice(0, 500000);
  const match = profile.sentence.exec(source);
  if (!match) return null;
  const start = Math.max(0, match.index - 40);
  const end = Math.min(source.length, match.index + match[0].length + 140);
  const quote = source.slice(start, end);
  if (!quote.includes(match[0])) return null;
  const amount = amountPattern().exec(quote);
  return { quote, amountQuote: amount ? quote.slice(amount.index, amount.index + amount[0].length) : null, teamLeader: profile.prefer ? profile.prefer.test(quote) : false, at: match.index };
}

// 한글 원문의 표는 "| 행 | 열 | 행 병합 | 열 병합 | 내용 |" 줄로 옮겨 온다. 인용에는 칸에 적힌 글자만 쓰고 자리 숫자와 칸막이는 뺀다.
function cellTextOnly(text) {
  const lines = [];
  for (const line of String(text).split('\n')) {
    // 표 머리 줄과, 길이 제한에 잘려 자리 숫자만 남은 줄은 버린다.
    if (/^\|\s*(?:행\s*\|\s*열|---)/.test(line) || /^\|(?:\s*[\d?]+\s*\|){1,4}\s*$/.test(line)) continue;
    const cell = /^\|\s*[\d?]+\s*\|\s*[\d?]+\s*\|\s*[\d?]+\s*\|\s*[\d?]+\s*\|\s?(.*?)\s?\|\s*$/.exec(line);
    lines.push(cell ? cell[1].replace(/<br>/g, '\n').replace(/\\\|/g, '|') : line);
  }
  return lines.join('\n');
}

function bodiesOf(rule) {
  return [rule.sourceText, rule.appendixText, rule.markdown].filter(text => typeof text === 'string' && text.trim()).map(cellTextOnly);
}

function articleLabel(rule, quote) {
  const { listArticleBlocks } = require('./parsers');
  const markdown = String(rule.markdown || '');
  if (quote && markdown.includes(quote)) {
    for (const block of listArticleBlocks(markdown)) {
      if (!block.supplementary && block.content.includes(quote)) return block.canonical;
    }
  }
  const heading = quote && /제\s*\d+\s*조(?:\s*의\s*\d+)?|별\s*표\s*\d*/.exec(quote);
  return heading ? heading[0] : null;
}

function pickLiveRow(source, result, profile, topic, terms, spec) {
  const name = source.name;
  if (!result || !Array.isArray(result.rules)) return emptyRow(source.key, name, 'unavailable', { code: 'UPSTREAM_UNAVAILABLE' });
  if (!result.rules.length) {
    if (result.failures?.length) return emptyRow(source.key, name, 'unavailable', { code: result.failures[0].code || 'UPSTREAM_UNAVAILABLE' });
    return emptyRow(source.key, name, '자료 없음', result.coverage?.publicOnly ? { note: '공개 목록에서 찾지 못했습니다. 비공개 규정은 확인하지 않았습니다.' } : {});
  }
  if (profile) {
    const ranked = result.rules.map(rule => {
      const fromAppendix = profile.id === 'delegation_amount'
        ? (rule.appendixFiles || []).flatMap(file => (file.amounts || []).map(item => ({
          ...item,
          url: file.url || rule.url,
          citation: item.citation && item.citation !== '별표' ? item.citation : appendixCitation(file, rule),
          at: 0,
          teamLeader: DECIDED.has(item.legend) || (item.legend == null && item.teamLeader === true),
        })))
        : [];
      const amounts = fromAppendix.length ? fromAppendix : bodiesOf(rule).flatMap(text => groundedQuotes(text, profile));
      const sentence = amounts.length ? null : bodiesOf(rule).map(text => sentenceQuote(text, profile)).find(Boolean) || null;
      // 「위임 전결 규정」「위임 전결사항 규정」처럼 띄어 쓴 이름도 같은 이름으로 본다.
      const title = String(rule.title || '').replace(/\s+/g, '');
      if (profile.titleReject?.test(title)) return { rule, amounts: [], sentence: null, titleHit: false, score: 0 };
      const titleHit = profile.title.test(title);
      if (profile.requireTitle && !titleHit) return { rule, amounts: [], sentence: null, titleHit: false, score: 0 };
      const score = (amounts.some(q => q.teamLeader) ? 1000 : 0) + (amounts.length ? 400 : 0) + (titleHit ? 80 : 0) + (sentence ? 10 : 0);
      // 산학협력단 등 부속 조직의 규정은 대학 본부 규정이 있으면 그 다음으로 둔다(금액이 더 많이 적혀 있어도).
      const subEntity = /산학협력단|기술지주|학교기업|부속병원|의료원/.test(title);
      return { rule, amounts, sentence, titleHit, score, subEntity };
    }).filter(item => item.score > 0);
    ranked.sort((a, b) => Number(a.subEntity) - Number(b.subEntity) || b.score - a.score);
    const best = ranked[0];
    if (!best) return emptyRow(source.key, name, '자료 없음');
    const sorted = [...best.amounts].sort((a, b) => Number(b.teamLeader) - Number(a.teamLeader) || a.at - b.at);
    const matrix = sorted.filter(item => item.matter && item.mark && item.amountCondition);
    const amounts = [];
    for (const quote of (matrix.length ? matrix : sorted)) {
      if (amounts.some(item => item.amountQuote === quote.amountQuote && item.matter === quote.matter && Math.abs(item.at - quote.at) < 40)) continue;
      amounts.push(quote);
      if (!matrix.length && amounts.length >= 2) break;
      if (matrix.length && amounts.length >= 20) break;
    }
    const chosen = amounts[0] || best.sentence || (best.titleHit && best.rule.title ? { quote: best.rule.title, amountQuote: null, teamLeader: false } : null);
    if (!chosen?.quote) return emptyRow(source.key, name, '자료 없음');
    const delegationRows = matrix.slice(0, 20).map(item => ({
      matter: item.matter,
      amountCondition: item.amountCondition,
      mark: item.mark,
      roleHeader: item.roleHeader,
      legend: item.legend,
      ...(item.confirmBasis ? { confirmBasis: item.confirmBasis } : {}),
      ...(item.legendQuote ? { legendQuote: item.legendQuote } : {}),
      ...(item.headerGroup ? { headerGroup: item.headerGroup } : {}),
      ...(item.context ? { context: item.context } : {}),
      ...(item.occurrences > 1 ? { occurrences: item.occurrences } : {}),
      ...(item.pages?.length ? { pages: item.pages } : {}),
      citation: item.citation || '별표',
    }));
    const amountQuotes = amounts.length ? [...new Set(amounts.flatMap(item => item.amountQuotes || (item.amountQuote ? [item.amountQuote] : [])))] : (chosen.amountQuote ? [chosen.amountQuote] : []);
    const quotes = [...new Set((amounts.length ? amounts.map(item => item.quote) : [chosen.quote]).filter(Boolean))];
    const notes = [];
    if (best.rule.appendixFiles?.some(file => file.status === 'OCR needed')) notes.push('OCR needed');
    if (delegationRows.length) {
      // 무엇으로 확인한 행인지 나눠 적는다: 범례 문구 / 상위 머리칸 '전결권자' / 미확인.
      const byLegend = delegationRows.filter(item => item.confirmBasis === 'legend').length;
      const byHeader = delegationRows.filter(item => item.confirmBasis === 'headerGroup').length;
      const unknown = delegationRows.filter(item => item.legend === 'legend 미확인').length;
      const parts = [byLegend ? `범례 확인 ${byLegend}행` : '', byHeader ? `머리칸 기준(전결권자) ${byHeader}행` : '', unknown ? `legend 미확인 ${unknown}행` : ''].filter(Boolean);
      notes.push(`팀장 열의 표시를 같은 행 금액과 짝지었습니다. ${parts.join(', ')}`);
    }
    return {
      university: source.key, name, status: 'quoted',
      ruleName: best.rule.title || null,
      article: delegationRows.length ? '별표' : articleLabel(best.rule, chosen.quote),
      quote: chosen.quote,
      quotes,
      amountQuote: chosen.amountQuote,
      amountQuotes,
      ...(delegationRows.length ? { delegationRows } : {}),
      teamLeader: profile.id === 'delegation_amount' && (delegationRows.some(item => DECIDED.has(item.legend)) || (!delegationRows.length && Boolean(chosen.teamLeader && chosen.amountQuote))),
      revisedAt: best.rule.revisedAt || null,
      effectiveAt: best.rule.effectiveAt || null,
      url: (POST_ONLY.test(chosen.url || '') && best.rule.url) || chosen.url || best.rule.url || null,
      original: [...quotes, ...delegationRows.map(item => item.mark)].join('\n'),
      ...(notes.length ? { note: notes.join(' ') } : {}),
    };
  }
  const selected = selectArticles(result.rules, terms, 2, spec.titleHints, spec.frame, topic);
  const article = selected.articles[0];
  if (!article) return emptyRow(source.key, name, '자료 없음');
  const inAppendix = amountWindow(article.text) ? [] : appendixAmounts(result.rules.find(rule => rule.title === article.universityRule), spec.frame ? spec.frame.terms.concat(topic) : terms);
  const window = amountWindow(article.text) || { quote: article.text.slice(0, 240), amountQuote: null };
  if (!article.text.includes(window.quote)) return emptyRow(source.key, name, '자료 없음');
  return {
    university: source.key, name, status: 'quoted',
    ruleName: article.universityRule, article: article.article,
    quote: window.quote, amountQuote: window.amountQuote,
    amountQuotes: window.amountQuote ? [window.amountQuote] : [],
    teamLeader: false,
    revisedAt: article.revisedAt || null, effectiveAt: article.effectiveAt || null, url: article.url || null,
    original: window.quote,
    ...(inAppendix.length ? { appendixAmounts: inAppendix, note: `이 주제의 금액은 ${inAppendix.join(', ')}에 적혀 있습니다.` } : {}),
  };
}

// 본문에 금액이 없어도 별표에 있으면 "금액 없음"이 아니다. 주제어와 금액이 함께 있는 별표의 이름만 적는다.
function appendixAmounts(rule, terms) {
  const text = [rule?.sourceText, rule?.appendixText].filter(value => typeof value === 'string').join('\n');
  if (!text) return [];
  return [...new Set(require('./appendices').extractAppendices(text)
    .filter(item => /^별표/.test(item.key) && amountPattern().test(item.text) && terms.some(term => compact(item.text).includes(compact(term))))
    .map(item => cellTextOnly(item.heading).slice(0, 60)))].slice(0, 5);
}

function amountWindow(text) {
  const source = String(text || '');
  const match = amountPattern().exec(source);
  if (!match) return null;
  const start = Math.max(0, match.index - 70);
  const end = Math.min(source.length, match.index + match[0].length + 90);
  const quote = source.slice(start, end);
  const amountQuote = quote.slice(match.index - start, match.index - start + match[0].length);
  if (amountQuote !== match[0] || !quote.includes(amountQuote)) return null;
  return { quote, amountQuote };
}

function indexRowIsGrounded(row) {
  if (!row || row.status === '자료 없음' || row.status === 'unavailable') return row?.status === '자료 없음' || row?.status === 'unavailable';
  if (row.status !== 'quoted' || typeof row.quote !== 'string' || !row.quote) return false;
  if (row.amountQuote != null && (typeof row.amountQuote !== 'string' || !row.quote.includes(row.amountQuote))) return false;
  if (typeof row.original === 'string' && !row.original.includes(row.quote)) return false;
  if (Array.isArray(row.quotes) && typeof row.original === 'string' && row.quotes.some(item => typeof item !== 'string' || !row.original.includes(item))) return false;
  const haystack = `${row.quote}\n${typeof row.original === 'string' ? row.original : ''}`;
  if (Array.isArray(row.amountQuotes) && row.amountQuotes.some(item => typeof item !== 'string' || !haystack.includes(item))) return false;
  if (Array.isArray(row.delegationRows)) {
    for (const item of row.delegationRows) {
      if (!item || typeof item.matter !== 'string' || typeof item.mark !== 'string' || typeof item.amountCondition !== 'string' || typeof item.citation !== 'string') return false;
      if (!DECIDED.has(item.legend) && item.legend !== 'legend 미확인') return false;
      // 확인 근거는 뜻이 적힌 행에만 있고, 머리칸 기준은 전결로만 적는다.
      if (DECIDED.has(item.legend) !== ['legend', 'headerGroup'].includes(item.confirmBasis)) return false;
      if (item.confirmBasis === 'headerGroup' && (item.legend !== '전결' || String(item.headerGroup || '').replace(/\s/g, '') !== '전결권자')) return false;
      const tokens = item.amountCondition.split(', ').filter(Boolean);
      if (!tokens.length || tokens.some(token => !item.matter.includes(token))) return false;
      if (!haystack.includes(item.matter) || !haystack.includes(item.mark)) return false;
    }
  }
  return true;
}

function appendixCitation(file, rule) {
  const label = file?.fileName && /별표|별지/.test(file.fileName) ? file.fileName : '별표';
  const url = file?.url || rule?.url || '';
  return url ? `${label} ${url}` : label;
}

// "결재권한" and "위임전결 금액" are answered by the same 전결 rules. When the 결재권한 index has
// no quote with an amount for a school, its stored 위임전결 row is the better answer, not "자료 없음".
function storedRow(index, indexed, key) {
  const own = indexed?.schools?.[key];
  if (indexed?.id !== 'approval_authority' || own?.amountQuote) return own;
  const delegation = index?.topics?.find(item => item.id === 'delegation_amount')?.schools?.[key];
  if (delegation?.status !== 'quoted' || (own?.status === 'quoted' && !delegation.amountQuote)) return own;
  return { ...delegation, note: [delegation.note, '결재권한은 위임전결 규정의 저장 인용으로 답했습니다.'].filter(Boolean).join(' ') };
}

// Extracted text carries the page's layout spaces and tabs. Words and figures are untouched.
const tidy = value => typeof value === 'string' ? value.replace(/[^\S\n]+/g, ' ').replace(/ *\n[ \n]*/g, '\n').trim() : value;
// The attachment address answers only to a form post, so a click on it opens nothing.
const POST_ONLY = /^(https?:\/\/[^/]+)\/lmxsrv\/fileDown\.(?:do|srv)$/;
function openableUrl(row, index) {
  const post = POST_ONLY.exec(row.url || '');
  if (!post) return {};
  const page = (index?.topics || []).map(item => item.schools?.[row.university])
    .find(item => item?.ruleName === row.ruleName && /lawFullView/.test(item?.url || ''));
  return page ? { url: page.url } : { url: `${post[1]}/`, urlNote: '별표 파일은 주소만으로 열리지 않아 규정 사이트 첫 화면을 연결했습니다. 사이트에서 규정명으로 찾으세요.' };
}
function publicIndexRow(row, index) {
  const { original, ...rest } = row;
  if (row.status !== 'quoted') return rest;
  const quotes = (row.quotes || []).map(tidy).filter(Boolean);
  return { ...rest, quote: tidy(row.quote), quotes: [...new Set(quotes)], ...openableUrl(row, index),
    ...(row.delegationRows ? { delegationRows: row.delegationRows.map(item => ({ ...item, matter: tidy(item.matter) })) } : {}) };
}

function recall(cache, key) {
  if (!cache || cacheDisabled()) return null;
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.at > CACHE_TTL_MS) return null;
  return hit.row;
}

function remember(cache, key, row) {
  if (!cache || cacheDisabled()) return;
  if (row.status === 'quoted' || row.status === '자료 없음') cache.set(key, { at: Date.now(), row });
}

async function mapPool(items, limit, fn) {
  const out = new Array(items.length);
  let cursor = 0;
  async function worker() {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      out[index] = await fn(items[index], index);
    }
  }
  const width = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: width }, worker));
  return out;
}

function withTimeout(run, ms, parent) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const signal = parent ? AbortSignal.any([parent, controller.signal]) : controller.signal;
  return Promise.resolve()
    .then(() => run(signal))
    .finally(() => clearTimeout(timer));
}

async function compareUniversityTopic(a, {
  loadDongguk,
  loadExternalImpl = loadExternal,
  client = publicClient,
  now = () => new Date(),
  index = INDEX,
  cache = resultCache,
  concurrency = 4,
  schoolTimeoutMs = 12000,
  totalTimeoutMs = 28000,
  keepOriginal = false,
} = {}) {
  const invalid = validateTopicArguments(a);
  if (invalid) throw Object.assign(new Error(invalid), { code: 'INVALID_ARGUMENT' });
  const topic = a.topic.trim();
  const profile = resolveProfile(topic);
  const expanded = expandTopic(topic);
  const spec = { ...expanded, retainAppendixText: true,
    ...(profile?.titleQueries ? { titleQueries: profile.titleQueries, titleHints: [...new Set([...(expanded.titleHints || []), ...profile.titleQueries])] } : {}) };
  const requested = a.universities ? normalizeUniversities(a.universities) : [...SCHOOLS];
  const keys = ['dongguk', ...requested];
  const indexed = a.refresh ? null : resolveIndexedTopic(index, topic);
  const rows = new Array(keys.length);
  const pending = [];
  keys.forEach((key, position) => {
    const source = SOURCE_BY_KEY.get(key);
    if (!source) { rows[position] = emptyRow(key, null, 'unsupported'); return; }
    const stored = storedRow(index, indexed, key);
    // 조회 실패는 색인을 만든 환경·시각의 사정(키 없음, 일시 장애)일 수 있으므로 저장된 실패를 답으로 쓰지 않고 다시 조회한다.
    if (stored && indexRowIsGrounded(stored) && (stored.status === 'quoted' || stored.status === '자료 없음')) {
      rows[position] = { ...emptyRow(key, stored.name || source.name, stored.status), ...stored, university: key, name: stored.name || source.name };
      return;
    }
    const cached = a.refresh ? null : recall(cache, `${compact(topic)}|${key}`);
    if (cached) { rows[position] = { ...cached, university: key }; return; }
    pending.push({ key, position, source });
  });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), totalTimeoutMs);
  let liveLookups = 0;
  try {
    await mapPool(pending, concurrency, async item => {
      liveLookups += 1;
      const finish = row => {
        rows[item.position] = row;
        remember(cache, `${compact(topic)}|${item.key}`, row);
      };
      try {
        if (controller.signal.aborted) throw Object.assign(new Error('TOTAL_TIMEOUT'), { code: 'TOTAL_TIMEOUT' });
        const result = await withTimeout(signal => {
          if (item.key === 'dongguk') {
            if (!loadDongguk) throw Object.assign(new Error('UPSTREAM_UNAVAILABLE'), { code: 'UPSTREAM_UNAVAILABLE' });
            return loadDongguk(topic, spec.terms, { signal, searchTerms: spec.searchTerms, titleHints: spec.titleHints, retainAppendixText: true });
          }
          return loadExternalImpl(item.source, topic, spec.terms, client, signal, spec);
        }, schoolTimeoutMs, controller.signal);
        finish(pickLiveRow(item.source, result, profile, topic, spec.terms, spec));
      } catch (e) {
        finish(emptyRow(item.key, item.source.name, 'unavailable', { code: safeCode(e) }));
      }
    });
  } finally { clearTimeout(timer); }
  const published = rows.map(row => keepOriginal ? row : publicIndexRow(row, index));
  const quoted = published.filter(row => row.status === 'quoted').length;
  return {
    topic,
    profile: profile ? { id: profile.id, label: profile.label } : null,
    checkedAt: now().toISOString(),
    source: liveLookups === 0 ? 'precomputed_index' : pending.length === keys.length ? 'live' : 'mixed',
    status: published.every(row => row.status === 'quoted' || row.status === '자료 없음') ? (quoted ? 'retrieved' : 'no_results') : 'partial',
    notice: NOTICE,
    rows: published,
    limits: {
      schools: keys.length,
      fromIndex: keys.length - liveLookups,
      liveLookups,
      concurrency,
      schoolTimeoutMs,
      totalTimeoutMs,
    },
  };
}

function formatTopicComparison(data) {
  const esc = value => String(value ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>');
  const lines = [`# 대학 주제 비교: ${data.topic}`, data.notice, `조회: ${data.checkedAt} / 경로: ${data.source} / 상태: ${data.status}`, '',
    '| 대학 | 상태 | 규정 | 조문 | 금액 원문 | 개정일 | 시행일 | 원문 |',
    '|---|---|---|---|---|---|---|---|'];
  // Row details follow the table: a list between two rows ends the table in Markdown.
  const details = [];
  for (const row of data.rows) {
    const amounts = row.quotes?.length && row.amountQuote ? row.quotes : (row.amountQuotes?.length ? row.amountQuotes : (row.amountQuote ? [row.amountQuote] : []));
    const amountCell = row.status === '자료 없음' ? '자료 없음'
      : row.status === 'unavailable' ? '조회 실패'
      : row.status === 'unsupported' ? '미지원'
      : amounts.length ? amounts.join('<br>')
      : row.appendixAmounts?.length ? `읽은 조문에는 없음. ${row.appendixAmounts.join(', ')}에 있음`
      : data.source === 'live' ? '읽은 조문에 금액 없음(별표는 원문 확인)' : '저장 원문에 금액 문장 없음';
    const link = row.url ? `[원문](${row.url})` : '—';
    const status = row.status === 'quoted' ? (row.teamLeader ? '인용(팀장 문장)' : '인용') : row.status === 'unavailable' ? `조회 실패${row.code ? ` (${row.code})` : ''}` : row.status;
    lines.push(`| ${esc(row.name || row.university)} | ${esc(status)} | ${esc(row.ruleName)} | ${esc(row.article)} | ${esc(amountCell)} | ${esc(row.revisedAt)} | ${esc(row.effectiveAt)} | ${link} |`);
    for (const item of (row.delegationRows || []).slice(0, 12)) {
      const where = item.headerGroup ? `${esc(item.headerGroup)} > ${esc(item.roleHeader)}` : esc(item.roleHeader);
      const legend = item.confirmBasis === 'headerGroup' ? `${esc(item.legend)} (머리칸 기준: ${esc(item.headerGroup)})`
        : item.legendQuote ? `${esc(item.legend)} (범례 확인: ${esc(item.legendQuote)})` : esc(item.legend);
      details.push(`- ${esc(row.name || row.university)}${item.ruleName ? ` 「${esc(item.ruleName)}」` : ''} | 사항: ${esc(item.matter)}${item.context ? ` (같은 행: ${esc(item.context)})` : ''} | 금액 조건: ${esc(item.amountCondition)} | 표시: ${esc(item.mark)} (${where}) ${legend} | 별표: ${esc(item.citation)}${item.pages?.length ? ` (PDF ${item.pages.join('·')}쪽)` : ''}${item.occurrences > 1 ? ` · 같은 문장 ${item.occurrences}곳` : ''}`);
    }
    if ((row.delegationRows || []).length > 12) details.push(`- ${esc(row.name || row.university)} | 외 ${row.delegationRows.length - 12}건`);
  }
  if (details.length) lines.push('', '전결 표시와 같은 행의 원문:', '', ...details);
  if (data.rows.some(row => row.status === 'quoted' && row.amountQuote && !row.teamLeader && !row.delegationRows?.length && data.profile?.id === 'delegation_amount')) {
    lines.push('', '팀장 문장이 없는 금액 원문은 원문에 적힌 다른 전결 금액입니다. 팀장 기준으로 바꿔 적지 않았습니다.');
  }
  for (const row of data.rows) {
    const note = [row.note, row.urlNote].filter(Boolean).join(' ');
    if (note) lines.push('', `- ${row.name || row.university}: ${note}`);
  }
  return lines.join('\n');
}

module.exports = {
  PROFILES, SCHOOLS, NOTICE, validateTopicArguments, resolveProfile, compareUniversityTopic, formatTopicComparison, cellTextOnly,
  groundedQuotes, indexRowIsGrounded, resultCache,
};

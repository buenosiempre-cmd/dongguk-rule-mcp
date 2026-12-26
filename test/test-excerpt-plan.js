'use strict';
// 후보 규정마다 조문을 몇 개 보여 줄지, 후보를 몇 개 읽을지, 그리고 다른 규정으로 넘기는 조문을 따라가는지.
// 합성 규정만 쓴다. 의미검색은 정해진 벡터를 내는 가짜 모델로 대신한다.
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { planArticles, planCandidates, annexPlan, wholeBodyChars, ARTICLE_SHARE, CANDIDATE_SHARE, RANGE, FIXED } = require('../src/excerpt-plan.js');
const { linkedRules } = require('../src/rule-links.js');
const { blocksOf } = require('../src/corpus.js');
const { extractRelevantBlocks } = require('../src/lookup.js');
let passed = 0;
function check(name, value) { assert.ok(value, name); passed++; console.log(`  ✅ ${name}`); }

const numbers = n => Array.from({ length: n }, (_, i) => `제${i + 1}조`);
const hit = shares => ({ priorityArticles: numbers(shares.length), articleShares: Object.fromEntries(shares.map((share, i) => [`제${i + 1}조`, share])) });
const count = (shares, position, options) => planArticles(hit(shares), position, options).length;
check('두 근거가 한 조문에 모이면 최소 개수만', [0, 1, 2].every(i => count([1, 0.3, 0.2, 0.1, 0.1, 0.1], i) === RANGE[i][0]));
check('근거가 갈리면 최대 개수까지', [0, 1, 2].every(i => count([1, 0.99, 0.95, 0.9, 0.85, 0.8, 0.8], i) === RANGE[i][1]));
check('문턱 이상인 조문만 더함', count([1, ARTICLE_SHARE, ARTICLE_SHARE - 0.01, 0.1], 1) === 2);
check('의미 근거가 없으면 정해진 개수', [0, 1, 2].every(i => planArticles({ priorityArticles: numbers(8) }, i).length === FIXED[i]));
check('요청한 개수는 근거와 상관없이 그대로이고, 늘리면 앞의 조문을 모두 포함', [1, 2, 3, 4, 5, 6].every(n => {
  const plan = planArticles(hit([1, 0.2, 0.2, 0.1, 0.1, 0.1, 0]), 0, { limit: n }), wider = planArticles(hit([1, 0.2, 0.2, 0.1, 0.1, 0.1, 0]), 0, { limit: n + 1 });
  return plan.length === n && plan.every(article => wider.includes(article));
}));
const read = (orders, options = {}) => planCandidates(orders.map((order, lawId) => ({ order, lawId })), { most: 3, ...options });
check('1위에 크게 못 미치는 후보는 읽지 않음', read([10, 3.9, 3]) === 1 && read([10, 4, 3]) === 2 && read([10, 6, 5]) === 3 && CANDIDATE_SHARE[1] < CANDIDATE_SHARE[2]);
check('남겨야 하는 후보는 점수가 낮아도 읽음', read([10, 1, 1], { keep: item => item.lawId === 2 }) === 3);
check('짧은 본문 전체 표시는 뒤 후보일수록 더 짧은 규정에만', wholeBodyChars(0, true) > wholeBodyChars(1, true) && wholeBodyChars(1, true) > wholeBodyChars(2, true) && wholeBodyChars(2, false) === wholeBodyChars(0, true));

check('별표는 첫 후보에만 싣되, 전결권자를 물으면 전결규정의 별표는 뒤 후보여도 실음',
  annexPlan(0, '온실 휴무 기준', '온실 근무 내규') === 'extra' && annexPlan(1, '온실 휴무 기준', '온실 위임전결규정') === 'none'
  && annexPlan(1, '온실 휴무 전결권자는?', '온실 위임전결규정') === 'extra' && annexPlan(2, '온실 휴무는 누가 결재해요?', '온실 위임전결규정') === 'extra'
  && annexPlan(2, '온실 휴무 전결권자는?', '온실 근무 내규') === 'none');

// ── 발췌: 고른 조문은 온전히, 별표는 따로 ──
const article = (n, heading, content) => `### 제${n}조(${heading})\n${content}`;
const chosen = (text, articles, annex = 'extra') => extractRelevantBlocks(text, '공통', { maxBlocks: articles.length, maxChars: 6000, order: 'relevance', priorityArticles: articles, annex });
const long = [1, 2, 3, 4, 5].map(i => article(i, '허가', `공통 ${'가'.repeat(660)}`) + (i === 5 ? '\n\n다만, 교외는 제외한다.' : '')).join('\n\n');
const picked = chosen(long, ['제2조', '제1조', '제3조', '제5조']).text;
check('고른 조문을 예외 문단까지 고른 순서대로 담고 다른 조문은 넣지 않음', picked.indexOf('제2조') < picked.indexOf('제1조') && picked.includes('다만, 교외') && !picked.includes('제4조'));
const appended = [1, 2, 3].map(i => article(i, '보조', '공통')).join('\n\n') + '\n\n## 부칙\n\n### 제4조(경과) 공통\n\n[별표 1] 표\n\n### 제4조(특례) 공통';
check('고른 번호를 부칙이나 별표 속 조문으로 대신하지 않음', !chosen(appended, ['제1조', '제4조'], 'none').text.includes('제4조'));
const annexed = [1, 2, 3].map(i => article(i, '기준', '공통')).join('\n\n') + '\n\n[별표 1] 공통 금액표\n\n| 공통 | 금액 |\n|---|---|\n| 공통 | 100원 |';
check('맞는 별표는 조문 자리를 빼앗지 않고 따로 붙음', ['제1조', '제2조', '제3조', '[별표 1]'].every(part => chosen(annexed, ['제1조', '제2조', '제3조']).text.includes(part)));
check('뒤 후보에는 별표를 붙이지 않음', !chosen(annexed, ['제1조', '제2조'], 'none').text.includes('100원'));
const defined = `${article(1, '목적', '공통')}\n\n${article(2, '정의', '공통이란 함께 쓰는 것을 말한다.')}\n\n${article(3, '절차', '공통')}`;
check('정의 조문도 근거를 견주어 골랐으면 그 조문을 담음', chosen(defined, ['제2조']).text.startsWith('### 제2조(정의)'));

// ── 다른 규정으로 넘기는 조문 ──
const rule = (lawId, title, ...articles) => ({ lawId, historyId: lawId, title, code: '3-1-1', blocks: blocksOf(articles.join('\n\n')) });
const corpus = { rules: [
  rule(1, '온실 근무 내규', article(1, '목적', '온실 근무를 정한다.'), article(4, '지급일', '「온실 보수규정」 제27조에 따른다.'), article(5, '휴무', '「온실 보수규정」 제3조 및 제4조를 준용한다.'), article(6, '위원회', '「온실 보수규정」 제3조에 따라 위원회를 둔다.'), article(7, '장학', '장학에 관한 사항은 따로 정한다.')),
  rule(2, '온실 보수규정', article(1, '목적', '보수를 정한다.'), article(3, '휴무일', '휴무일을 정한다.'), article(4, '대체 휴무', '대체 휴무를 정한다.'), article(27, '연봉', '연봉을 정한다.'), article(28, '지급일', '매월 정한 날에 지급한다.')),
  rule(3, '온실 장학 지침', article(1, '목적', '이 지침은 「온실 근무 내규」 제7조에 따라 장학에 관한 사항을 정한다.'), article(2, '금액', '금액을 정한다.')),
] };
const links = article => linkedRules(corpus, 1, article);
check('번호가 옛 번호여도 같은 제목의 조문을 가리킴', links('제4조').length === 1 && links('제4조')[0].lawId === 2 && links('제4조')[0].articles.join() === '제28조');
check('함께 인용한 조문은 모두 가져옴', links('제5조')[0].articles.join() === '제3조,제4조');
check('근거로만 든 인용은 넘긴 것으로 보지 않음', links('제6조').length === 0);
check('따로 정한다고 한 조문은 그 조문을 근거로 만든 규정으로 이어짐', links('제7조').length === 1 && links('제7조')[0].lawId === 3 && links('제7조')[0].relation === 'delegated');
check('아무것도 넘기지 않는 조문은 이어진 규정이 없음', linkedRules(corpus, 2, '제3조').length === 0 && linkedRules(corpus, 9, '제1조').length === 0);

// ── 조회 응답 ──
async function lookups() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-plan-'));
  Object.assign(process.env, { XDG_CACHE_HOME: root, DONGGUK_RULE_COOKIE: '', DONGGUK_MCP_NO_CACHE: '0', DONGGUK_MCP_PROFILE: 'rules', DONGGUK_LEGAL_MCP_ENABLED: '0', DONGGUK_MCP_SEMANTIC_RUNTIME: path.join(root, 'no-runtime') });
  delete process.env.DONGGUK_MCP_SEMANTIC; delete process.env.DONGGUK_MCP_SEMANTIC_MODEL; delete process.env.DONGGUK_MCP_RANKING;
  const fetchPath = require.resolve('node-fetch'); require(fetchPath);
  require.cache[fetchPath].exports = async () => ({ ok: true, status: 200, text: async () => '<p class="infoLeft"><span>0</span>건</p><table><tbody class="tbody"></tbody></table>' });
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js'), { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
  const { createServer } = require('../src/index.js'), { buildCorpus, saveCorpus, loadCorpus } = require('../src/corpus.js'), semantic = require('../src/semantic.js');
  const TEXT = [
    ['온실 근무 내규', [article(1, '목적', '온실 근무를 정한다.'), article(2, '근무', '온실 근무자는 온실을 돌본다.'), article(4, '온실 당번 순서', '「시설 교대규정」 제28조에 따른다.'), article(5, '교대', '온실 근무 교대를 정한다.'), article(6, '복장', '온실 근무 복장을 정한다.'), article(8, '점검', '온실 근무 중 점검을 한다. '.repeat(90))]],
    ['시설 교대규정', [article(1, '목적', '교대를 정한다.'), article(2, '구분', '교대를 구분한다. '.repeat(120)), article(3, '계산', '교대 시간을 계산한다.'), article(28, '교대표', '매월 17일에 교대표를 만든다.')]],
    ['도서 정리 지침', [article(1, '목적', '도서를 정리한다.'), article(2, '도서', '도서 정리를 한다.')]],
  ];
  const CATALOG = TEXT.map(([title], i) => ({ lawId: i + 1, historyId: 10 * (i + 1), title, code: `3-1-${i + 1}`, revisedAt: '2026.01.01' }));
  const dir = path.join(root, 'dongguk-rule-mcp', 'v2', 'public'), seed = (kind, key, value) => { fs.mkdirSync(path.join(dir, kind), { recursive: true }); fs.writeFileSync(path.join(dir, kind, `${key}.json`), JSON.stringify(value)); };
  seed('catalog', 'all', CATALOG);
  for (const item of CATALOG) {
    const markdown = TEXT[item.lawId - 1][1].join('\n\n');
    seed('history', item.lawId, [{ historyId: item.historyId, revisedAt: item.revisedAt }]);
    seed('content-v4', `${item.lawId}_${item.historyId}`, { title: item.title, markdown });
    seed('original-structure-v2', `${item.lawId}_${item.historyId}`, { markdown, structure: { coverage: { articles: 'complete' } } });
  }
  saveCorpus(dir, await buildCorpus({ catalog: CATALOG, loadContent: async lawId => ({ title: TEXT[lawId - 1][0], markdown: TEXT[lawId - 1][1].join('\n\n') }) }));
  const vector = text => text.includes('당번') ? new Float32Array([1, 0]) : text.includes('온실') ? new Float32Array([0.8, 0.6]) : new Float32Array([0, 1]);
  const embedder = { model: semantic.DEFAULT_MODEL, embedQuery: async text => vector(text), embedPassages: async texts => texts.map(vector) };
  await semantic.buildSemanticIndex({ corpus: loadCorpus(dir), directory: dir, embedder });
  semantic.setEmbedderForTests(embedder);
  const client = new Client({ name: 'plan-test', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
  await createServer({ profile: 'rules' }).connect(a); await client.connect(b);
  const call = async args => { const response = await client.callTool({ name: 'lookup_dongguk_rule', arguments: args }); return { data: response.structuredContent.data, text: response.content.map(part => part.text || '').join('') }; };
  const heads = excerpt => (excerpt.text.match(/^### 제\d+조/gm) || []).map(head => head.slice(4));
  try {
    const linked = await call({ query: '온실 당번 순서는 누가 정하나요' });
    const target = linked.data.rules.find(item => item.lawId === 2);
    check('첫 조문이 다른 규정으로 넘기면 그 규정도 후보로 보여 주고 이유를 밝힘', linked.data.rules[0].lawId === 1 && target?.linkedFrom?.lawId === 1 && target.linkedFrom.article === '제4조'
      && heads(target.excerpt).includes('제28조') && linked.text.includes('선택 근거: 「온실 근무 내규」 제4조가 이 사항을 이 규정에 따르도록 하고 있습니다'));
    check('이어진 규정도 적용이 확정된 것으로 표시하지 않음', target.evidenceStatus === 'partial' && target.incompleteReasons.includes('RULE_IDENTITY_UNCONFIRMED') && linked.data.search.selection === 'multiple_candidates');
    const sizes = [];
    for (const max_sections of [1, 2, 3, 4, 5]) sizes.push(heads((await call({ query: '온실 근무 교대', max_sections })).data.rules[0].excerpt));
    check('max_sections를 직접 주면 첫 후보에 그 수만큼 담고, 늘려도 앞의 조문이 빠지지 않음', sizes.every((list, i) => list.length === i + 1 && (!i || sizes[i - 1].every(head => list.includes(head)))));
    const astray = await call({ query: '온실 당번 순서는 누가 정하나요', keywords: '도서, 정리' });
    check('핵심어가 빗나가도 질문만으로 고른 규정의 점수를 함께 세어 앞에 둠', astray.data.rules[0].lawId === 1 && astray.data.search.keywords.applied === true
      && [...astray.data.rules, ...astray.data.search.otherCandidates].some(item => item.lawId === 3));
    const named = await call({ rule_keyword: '온실 근무 내규', query: '온실 당번 순서는 누가 정하나요' });
    check('규정 이름을 rule_keyword로 준 조회는 그 규정만', named.data.rules.length === 1 && named.data.rules[0].lawId === 1);
  } finally { semantic.setEmbedderForTests(null); await client.close(); fs.rmSync(root, { recursive: true, force: true }); }
}
module.exports = lookups().then(() => console.log(`📊 발췌 계획·규정 연결 검증: ${passed}개 통과`)).catch(error => { console.error(error); process.exitCode = 1; });

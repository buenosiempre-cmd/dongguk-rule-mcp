'use strict';
// A lookup shows one rule alone only when nothing says another rule may be meant.
// Synthetic rules: a rule written for one campus leads by words. A question that names no campus
// gets the candidates; a question (or campus argument) that names that campus gets the one rule.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-single-guard-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '0';
process.env.DONGGUK_MCP_PROFILE = 'rules';
process.env.DONGGUK_LEGAL_MCP_ENABLED = '0';
process.env.DONGGUK_MCP_SEMANTIC = '0';
process.env.DONGGUK_MCP_SEMANTIC_RUNTIME = path.join(root, 'no-runtime');
delete process.env.DONGGUK_MCP_SEMANTIC_MODEL;
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
require.cache[fetchPath].exports = async () => ({ ok: true, status: 200, text: async () => '<p class="infoLeft"><span>0</span>건</p><table><tbody class="tbody"></tbody></table>' });
const { createServer } = require('../src/index.js');
const { buildCorpus, saveCorpus, loadCorpus, searchCorpus } = require('../src/corpus.js');
const semantic = require('../src/semantic.js');

const RULES = [
  { title: 'WISE캠퍼스 온실 운영규정', text: '### 제2조(온실 사용)\n온실 사용 신청은 온실 관리부서에 한다. 온실 사용 기간은 한 학기로 한다.' },
  { title: '실험시설 관리규정', text: '### 제2조(시설)\n온실은 실험시설에 포함한다.' },
  { title: '원예실습 운영내규', text: '### 제2조(실습)\n실습은 온실에서 할 수 있다.' },
  { title: '서고 운영규정', text: '### 제2조(서고 사용)\n서고 사용 신청은 서고 관리부서에 한다. 서고 사용 기간은 한 학기로 한다.' },
  { title: '자료실 관리규정', text: '### 제2조(시설)\n서고는 자료실에 포함한다.' },
  { title: '표본실 운영규정', text: '### 제1조(목적)\n이 규정은 동국대학교 서울캠퍼스(이하 "본교"라 한다) 표본실의 운영에 필요한 사항을 정한다.\n\n### 제2조(표본실 열람)\n표본실 열람 예약은 표본실 담당자에게 한다. 표본실 열람 예약은 하루 전까지 한다.' },
  { title: '박물관 관리규정', text: '### 제2조(시설)\n표본실은 박물관에 포함한다.' },
  // Meaning condition: 8 leads by words, 9 is the closest in meaning to a question about a broken one.
  { title: '계측기 점검규정', text: '### 제2조(점검 주기)\n계측기 점검 주기는 분기로 한다. 계측기 점검 주기는 따로 정할 수 있다.' },
  { title: '계측기 수리내규', text: '### 제2조(수리)\n계측기가 망가지면 수리를 신청한다. 계측기 점검 결과에 따른다.' },
  { title: '변경 기록 지침', text: '### 제2조(변경)\n반출증 사본을 함께 보관한다.' },
  { title: '자료 보관 안내', text: '### 제2조(보관)\n반출증 사본을 함께 보관한다.' },
  { title: 'WISE캠퍼스 계측창고 지침', text: '### 제2조(열쇠 대여)\n계측창고 열쇠 대여는 담당자가 승인한다.' },
  { title: '공용 보관실 안내', text: '### 제2조(확인)\n계측창고 출입을 확인한다.' },
  ...['항로 심사 지침', '항로 심사 세칙'].map(title => ({
    title, text: [1, 2, 3, 4].map(i => '### 제' + i + '조(항로 심사)\n항로 심사 ' + '가'.repeat(620)).join('\n\n'),
  })),
];
const CATALOG = RULES.map((rule, i) => ({ lawId: i + 1, historyId: 10 * (i + 1), title: rule.title, code: `3-1-${i + 1}`, revisedAt: '2026.01.01' }));
const dir = path.join(root, 'dongguk-rule-mcp', 'v2', 'public');
const seed = (kind, key, value) => { fs.mkdirSync(path.join(dir, kind), { recursive: true }); fs.writeFileSync(path.join(dir, kind, `${key}.json`), JSON.stringify(value)); };
seed('catalog', 'all', CATALOG);
for (const rule of CATALOG) {
  const markdown = RULES[rule.lawId - 1].text;
  seed('history', rule.lawId, [{ historyId: rule.historyId, revisedAt: rule.revisedAt }]);
  seed('content-v4', `${rule.lawId}_${rule.historyId}`, { title: rule.title, markdown });
  seed('original-structure-v2', `${rule.lawId}_${rule.historyId}`, { markdown, structure: { coverage: { articles: 'complete' } } });
}

// Stand-in for the model: a text about something broken or repaired lies in one direction,
// every other text in another.
const BROKEN = ['망가', '수리', '고장'];
const fakeVector = text => BROKEN.some(word => text.includes(word)) ? new Float32Array([1, 0]) : new Float32Array([0, 1]);
const fakeEmbedder = () => ({ model: semantic.DEFAULT_MODEL, embedQuery: async text => fakeVector(text), embedPassages: async texts => texts.map(fakeVector) });

let passed = 0;
function check(name, value) { assert.ok(value, name); passed++; console.log(`  ✅ ${name}`); }

async function main() {
  saveCorpus(dir, await buildCorpus({ catalog: CATALOG, loadContent: async lawId => ({ title: CATALOG[lawId - 1].title, markdown: RULES[lawId - 1].text }) }));
  const server = createServer({ profile: 'rules' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'single-guard-test', version: '1' });
  await client.connect(b);
  const call = async args => (await client.callTool({ name: 'lookup_dongguk_rule', arguments: args })).structuredContent.data;
  try {
    const full = async args => { const result = await client.callTool({ name: 'lookup_dongguk_rule', arguments: args }); return { data: result.structuredContent.data, text: result.content.map(part => part.text || '').join('') }; };
    for (const ranking of ['legacy', 'hybrid']) {
      process.env.DONGGUK_MCP_RANKING = ranking;
      const general = await call({ query: '서고 사용 신청 기간' });
      check(`${ranking}: 전제 — 캠퍼스 전용이 아닌 규정이 낱말로 뚜렷이 앞서면 한 규정만 반환`, general.search.selection === 'single_candidate' && general.rules.map(rule => rule.lawId).join() === '4');
      const unasked = await call({ query: '온실 사용 신청 기간' });
      check(`${ranking}: 캠퍼스를 말하지 않은 질문에는 캠퍼스 전용 규정을 한 규정으로 확정하지 않음`, unasked.search.selection === 'multiple_candidates' && unasked.rules[0].lawId === 1 && unasked.rules.length > 1);
      const asked = await call({ query: 'WISE캠퍼스 온실 사용 신청 기간' });
      check(`${ranking}: 질문이 그 캠퍼스를 말하면 한 규정으로 확정`, asked.search.selection === 'single_candidate' && asked.rules.map(rule => rule.lawId).join() === '1');
      const argued = await call({ query: '온실 사용 신청 기간', campus: 'wise' });
      check(`${ranking}: campus 인자로 그 캠퍼스를 주어도 확정`, argued.search.selection === 'single_candidate' && argued.rules.map(rule => rule.lawId).join() === '1');
    }
    // A rule whose title names no campus but whose first article names only another campus.
    process.env.DONGGUK_MCP_RANKING = 'hybrid';
    const plain = await full({ query: '표본실 열람 예약' });
    check('제1조: 캠퍼스를 말하지 않은 질문에는 안내 없이 한 규정으로 확정', plain.data.search.selection === 'single_candidate' && plain.data.rules[0].lawId === 6 && !('scopeFirstArticle' in plain.data.rules[0]) && !plain.text.includes('적용 범위 확인'));
    const other = await full({ query: 'WISE캠퍼스 표본실 열람 예약' });
    check('제1조: 다른 캠퍼스를 물으면 그 규정을 남기되 한 규정으로 확정하지 않음', other.data.rules[0].lawId === 6 && other.data.search.selection === 'multiple_candidates');
    check('제1조: 응답에 제1조가 적은 캠퍼스를 알림', other.data.rules[0].scopeFirstArticle.join() === 'seoul' && other.text.includes('적용 범위 확인: 이 규정 제1조는 서울캠퍼스를 적고 있습니다'));
    const same = await full({ query: '서울캠퍼스 표본실 열람 예약' });
    check('제1조: 같은 캠퍼스를 물으면 안내 없이 확정', same.data.search.selection === 'single_candidate' && same.data.rules[0].lawId === 6 && !('scopeFirstArticle' in same.data.rules[0]));
    const argued = await full({ query: '표본실 열람 예약', campus: 'wise' });
    check('제1조: campus 인자로 다른 캠퍼스를 주어도 같은 안내', argued.data.rules[0].lawId === 6 && argued.data.search.selection === 'multiple_candidates' && argued.data.rules[0].scopeFirstArticle.join() === 'seoul');
    // The campus notice describes the retrieved text, not the index that found the rule: the
    // index holds revision 60 (서울캠퍼스), the current revision 61 names WISE캠퍼스.
    seed('history', 6, [{ historyId: 61, revisedAt: '2026.06.01' }, { historyId: 60, revisedAt: '2026.01.01' }]);
    const revised = RULES[5].text.replace('서울캠퍼스', 'WISE캠퍼스');
    seed('content-v4', '6_61', { title: RULES[5].title, markdown: revised });
    seed('original-structure-v2', '6_61', { markdown: revised, structure: { coverage: { articles: 'complete' } } });
    const stale = await full({ query: 'WISE캠퍼스 표본실 열람 예약' });
    const staleRule = stale.data.rules.find(rule => rule.lawId === 6);
    check('옛 색인: 조회한 최신 개정본의 제1조가 물은 캠퍼스를 적으면 안내를 붙이지 않음', staleRule.historyId === 61 && !('scopeFirstArticle' in staleRule) && !stale.text.includes('적용 범위 확인') && stale.text.includes('WISE캠퍼스(이하'));
    const staleOther = await full({ query: '서울캠퍼스 표본실 열람 예약' });
    check('옛 색인: 색인에는 없던 불일치도 조회한 원문에 있을 때만 알림(색인이 고르지 않은 안내는 만들지 않음)', staleOther.data.rules.find(rule => rule.lawId === 6).historyId === 61 && !staleOther.text.includes('적용 범위 확인: 이 규정 제1조는 서울캠퍼스'));

    const request = { query: '항로 심사', keywords: '항로, 심사' };
    const automatic = await call(request);
    const limited = await call({ ...request, max_sections: 3 });
    const counts = data => data.rules.map(r => (r.excerpt.text.match(/### 제\d+조/g) || []).length).join();
    check('같은 근거의 두 후보 중 첫 후보에만 네 번째 조문을 복구', counts(automatic) === '4,3');
    check('직접 명시한 발췌 상한을 유지', counts(limited) === '3,3');

    const alternate = await call({ query: '반출증 사본을 바꾸면 어떻게 하나요' });
    check('확장어는 후보 순위에 쓰되 같은 직접 근거를 가진 후보를 제외하지 않음',
      alternate.search.selection === 'multiple_candidates' && alternate.search.searchTerms.includes('변경') &&
      alternate.rules.map(rule => rule.lawId).join() === '10,11');
    const direct = await call({ query: '반출증 사본 변경' });
    check('질문에 직접 적은 변경은 단독 미리보기 근거가 될 수 있음',
      direct.search.selection === 'single_candidate' && direct.rules[0].lawId === 10);
    const includedPlace = await call({ query: '계측창고 열쇠 대여 (WISE캠퍼스)' });
    const excludedPlace = await call({ query: '계측창고 열쇠 대여 (WISE캠퍼스 제외)' });
    check('명시한 캠퍼스의 규정은 해당 캠퍼스를 제외한 질문에서 단독 미리보기 하지 않음',
      includedPlace.search.selection === 'single_candidate' && includedPlace.rules[0].lawId === 12 &&
      excludedPlace.search.selection === 'multiple_candidates' && excludedPlace.rules.slice(0, 2).map(rule => rule.lawId).join() === '12,13');

    // Meaning condition, with a stand-in embedder. Rule 8 leads by words in every question below.
    const corpus = loadCorpus(dir);
    await semantic.buildSemanticIndex({ corpus, directory: dir, embedder: fakeEmbedder() });
    semantic.setEmbedderForTests(fakeEmbedder());
    const view = async query => {
      const found = searchCorpus(corpus, query, { top: 9, perDoc: 3, semantic: await semantic.semanticScores({ corpus, directory: dir, text: query }) });
      return { leader: found.hits.find(hit => hit.lawId === 8), other: found.hits.find(hit => hit.lawId === 9), data: await call({ query }) };
    };
    process.env.DONGGUK_MCP_SEMANTIC = '0';
    const off = await call({ query: '계측기 점검 주기 망가지면' });
    check('의미검색 끔: 낱말로 뚜렷이 앞선 규정을 한 규정으로 확정', off.search.semantic === false && off.search.selection === 'single_candidate' && off.rules[0].lawId === 8);
    delete process.env.DONGGUK_MCP_SEMANTIC;
    const reached = await view('계측기 점검 주기 망가지면');
    check('의미 조건 전제: 낱말 1위는 의미 1위가 아니고, 다른 후보의 가산 뒤 점수가 그 낱말 점수에 닿음', reached.leader.semanticRuleRank !== 1 && reached.other.semanticRuleRank === 1
      && reached.leader.wordScore >= reached.other.wordScore * 1.3 && reached.other.score >= reached.leader.wordScore);
    check('의미 조건: 그때는 한 규정으로 확정하지 않고 두 규정을 함께 보여 줌', reached.data.search.semantic === true && reached.data.search.selection === 'multiple_candidates' && reached.data.rules.map(rule => rule.lawId).sort().join() === '8,9');
    check('의미 조건: 후보로 바뀌어도 낱말 1위 규정의 맞는 조문은 발췌에 남음', reached.data.rules.find(rule => rule.lawId === 8).excerpt.text.includes('제2조(점검 주기)'));
    const above = await view('계측기 점검 주기 분기 망가지면');
    check('의미 조건 전제: 낱말 점수가 다른 후보의 가산 뒤 점수보다 높음', above.leader.semanticRuleRank !== 1 && above.other.semanticRuleRank === 1 && above.leader.wordScore > above.other.score);
    check('의미 조건: 낱말로 앞서도 다른 후보의 결합 점수가 1위의 40% 이상이면 둘 다 보여 줌', above.other.score >= above.leader.score * 0.4
      && above.data.search.selection === 'multiple_candidates' && above.data.rules.map(rule => rule.lawId).join() === '8,9');
    const closest = await call({ query: '계측기 수리 신청 망가지면' });
    check('의미 조건: 낱말 1위가 의미 1위이기도 하면 확정', closest.search.semantic === true && closest.search.selection === 'single_candidate' && closest.rules[0].lawId === 9);
  } finally {
    delete process.env.DONGGUK_MCP_RANKING;
    await client.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`📊 단독 확정 조건 검증: ${passed}개 통과`);
}
main().catch(error => { console.error(error); process.exit(1); });

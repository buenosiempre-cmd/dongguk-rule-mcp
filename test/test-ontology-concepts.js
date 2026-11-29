'use strict';
const assert = require('node:assert/strict');
const { questionConcepts, createConceptSignal } = require('../src/ontology-concepts');
const { rankRules } = require('../src/fusion');
const { requestedRuleScope, ruleFamily } = require('../src/lookup');
let passed = 0;
const check = (name, fn) => { fn(); passed++; console.log('  ✅ ' + name); };
const block = (content, extra = {}) => ({ article: '제2조', supplementary: false, content, ...extra });
const rule = (lawId, blocks, title = '일반 규정') => ({ lawId, title, blocks });
const query = '월급 지급일';
const corpus = { rules: [
  rule(1, [block('보수는 지급기일에 지급한다.')]),
  rule(2, [block('보수 기준'), block('지급기일 기준')]),
  rule(3, [block('보수 지급기일', { supplementary: true })]),
  rule(4, [block('다른 업무')], '보수 지급기일 규정'),
  rule(5, [block('하자보수는 지급일에 확인한다.')]),
  rule(6, [block('보수 지급기일', { article: null })]),
] };
check('기존 양방향 개념 묶음 재사용, 같은 뜻을 중복 가산하지 않음', () => {
  assert.equal(questionConcepts(query).length, 2);
  assert.equal(questionConcepts('여비 출장').length, 1);
  assert.equal(createConceptSignal({ corpus, query: '여비 출장' }), null);
});
check('prototype 낱말·빈 corpus·개념 없는 질문은 중립', () => {
  assert.equal(createConceptSignal({ query }), null);
  assert.equal(createConceptSignal({ corpus, query: 'constructor 규정 알려줘' }), null);
});
check('두 개념이 같은 본칙 조문에 있을 때만 최대 15% 가산', () => {
  const signal = createConceptSignal({ corpus, query });
  assert.equal(signal.shareOf(1), 1.15);
  for (const id of [2, 3, 4, 5, 6, 999]) assert.equal(signal.shareOf(id), 1);
});
check('corpus 객체가 바뀌면 옛 조문 증거를 재사용하지 않음', () => {
  assert.equal(createConceptSignal({ corpus, query }).shareOf(1), 1.15);
  assert.equal(createConceptSignal({ corpus: { rules: [rule(1, [block('보수 기준')])] }, query }).shareOf(1), 1);
});
check('hybrid 순위만 변경: 점수·조문·후보 수·범위 메타를 수정하지 않음', () => {
  const candidates = [1, 2].map((lawId, i) => ({ lawId, title: '규정' + lawId, ...ruleFamily('규정' + lawId), score: 10 + i, priorityArticles: ['제2조'] }));
  const args = { candidates, query, scope: requestedRuleScope(query, 'all'), method: 'hybrid' };
  const before = JSON.stringify(candidates), plain = rankRules(args), on = rankRules({ ...args, concepts: createConceptSignal({ corpus, query }) });
  assert.deepEqual(plain.ranked.map(x => x.lawId), [2, 1]);
  assert.deepEqual(on.ranked.map(x => x.lawId), [1, 2]);
  assert.equal(JSON.stringify(candidates), before);
  for (const item of on.ranked) assert.deepEqual(item.priorityArticles, ['제2조']);
  assert.deepEqual(rankRules({ ...args, method: 'legacy', concepts: createConceptSignal({ corpus, query }) }), rankRules({ ...args, method: 'legacy' }));
});


const { scopeAlternative } = require('../src/ontology-experiment');
check('괄호의 명시적 범위 제외만 보조 검색으로 분리', () => {
  const plan = scopeAlternative('직원(산학협력단 제외)의 휴가');
  assert.equal(plan.applied, true); assert.equal(plan.query, '직원 의 휴가');
  assert.equal(plan.accept({ title: '산학협력단 취업규칙' }), false);
  assert.equal(plan.accept({ title: '취업규칙' }), true);
});
check('PR111 유형: 하위 대상·추론 단서·이중 부정·명칭 충돌로 범주를 제외하지 않음', () => {
  for (const q of ['의과대학이 아닌 한의과대학 교원 겸직', '일반대학원 석사 말고 박사 논문', 'WISE에서 학생회 말고 동아리 설립', '산학협력단이 아닌 것은 아니고 직원 병가', '산학협력단을 제외한 것은 아니고 직원 병가', '산학협력단(산학협력단 제외) 직원 병가', '직원(산학협력단 제외)이 아닌 경우', '산학협력단 제외 대상', '의과대학(의과대학 제외) 겸직']) assert.equal(scopeAlternative(q).applied, false, q);
});

// Exercise the real MCP lookup, including its guards and original excerpt path.
(async () => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ontology-concepts-'));
  Object.assign(process.env, { XDG_CACHE_HOME: root, DONGGUK_RULE_COOKIE: '', DONGGUK_MCP_NO_CACHE: '0', DONGGUK_MCP_SEMANTIC: 'off', DONGGUK_MCP_RANKING: 'hybrid', DONGGUK_MCP_PROFILE: 'rules', DONGGUK_LEGAL_MCP_ENABLED: '0' });
  const fetchPath = require.resolve('node-fetch'); require(fetchPath);
  require.cache[fetchPath].exports = async () => ({ ok: true, status: 200, text: async () => '<p class="infoLeft"><span>0</span>건</p><table><tbody class="tbody"></tbody></table>' });
  const { buildCorpus, saveCorpus } = require('../src/corpus');
  const { createServer } = require('../src/index');
  const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
  const dir = path.join(root, 'dongguk-rule-mcp/v2/public');
  const catalog = [1,2,3,4].map(id => ({ lawId: id, historyId: 100+id, title: '급여 업무 '+['가','나','다','라'][id-1]+'규정', code: '3-1-'+id, revisedAt: '2026.01.01' }));
  const markdown = '### 제1조(지급기일)\n직원의 보수는 지급기일에 지급한다.\n\n### 제2조(변경)\n보수의 지급일 변경은 담당자가 안내한다.';
  const seed = (kind, key, value) => { fs.mkdirSync(path.join(dir, kind), { recursive: true }); fs.writeFileSync(path.join(dir, kind, key + '.json'), JSON.stringify(value)); };
  seed('catalog', 'all', catalog); for (const item of catalog) { seed('history', String(item.lawId), [{ historyId: item.historyId, revisedAt: item.revisedAt }]);
  seed('content-v4', `${item.lawId}_${item.historyId}`, { title: item.title, markdown });
  seed('original-structure-v2', `${item.lawId}_${item.historyId}`, { markdown, structure: { coverage: { articles: 'complete' } } }); }
  saveCorpus(dir, await buildCorpus({ catalog, loadContent: async id => ({ title: catalog[id-1].title, markdown }) }));
  const server = createServer({ profile: 'rules' }), [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a); const client = new Client({ name: 'ontology-experiment-test', version: '1' }); await client.connect(b);
  try {
    const call = async (args, enabled) => { process.env.DONGGUK_MCP_ONTOLOGY_EXPERIMENT = enabled; return client.callTool({ name: 'lookup_dongguk_rule', arguments: args }); };
    const off = await call({ query }, '0'), on = await call({ query }, 'concepts');
    check('실제 MCP 응답까지 연결되며 가산만으로 발췌를 바꾸지 않음', () => {
      assert.equal(off.structuredContent.ok, true); assert.equal(on.structuredContent.ok, true);
      assert.equal(off.structuredContent.data.search.ontologyExperiment, undefined);
      assert.equal(on.structuredContent.data.search.ontologyExperiment.applied, true);
      assert.deepEqual(off.structuredContent.data.rules, on.structuredContent.data.rules);
      assert.equal(on.structuredContent.data.search.ontologyExperiment.reason, 'added');
      const extra=on.structuredContent.data.ontologyEvidence.additionalRules;
      assert.equal(extra.length,1); assert.equal(extra[0].lawId,4);
      assert.equal(extra[0].evidenceStatus,'partial');
      assert(extra[0].incompleteReasons.includes('ONTOLOGY_CANDIDATE_UNCONFIRMED'));
      assert(on.content[0].text.startsWith(off.content[0].text));
    });
    for (const args of [{ query, terms: '제1조' }, { query: '월급 지급일 제1조' }, { query, law_id: 1 }]) {
      const base = await call(args, '0'), trial = await call(args, 'concepts');
      check('명시 요청의 응답 보호 ' + JSON.stringify(args), () => {
        for (const r of [base, trial]) { delete r.structuredContent?.data?.source?.returnedAt; delete r.structuredContent?.data?.search?.ontologyExperiment; }
        assert.deepEqual(trial, base);
      });
    }
  } finally { await client.close(); await server.close(); fs.rmSync(root, { recursive: true, force: true }); }
  console.log(`\n${passed} passed, 0 failed`);
})().catch(error => { console.error(error); process.exitCode = 1; });


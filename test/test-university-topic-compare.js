'use strict';
const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index');
const { validateArguments } = require('../src/university-rules');
const {
  compareUniversityTopic, formatTopicComparison, groundedQuotes, indexRowIsGrounded, PROFILES,
} = require('../src/university-topic-compare');
const storedIndex = require('../src/data/university-topic-index.json');

const ORIGINAL = '제3조(위임전결) 팀장은 500만원 이하를 전결한다. 처장은 2,000만원 이하를 전결한다. 별표와 같다.';
const NO_AMOUNT = '제2조(위임 및 전결사항) 위임전결 사항은 별표와 같다.';
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`  ✅ ${name}`); }
const empty = async () => ({ rules: [], failures: [], coverage: { complete: true } });
const rule = (title, markdown, extra = {}) => ({ title, lawId: 1, historyId: 2, markdown, url: 'https://example.test/rule', revisedAt: '2026.05.01', effectiveAt: '2026-06-01', ...extra });

(async () => {
  await check('금액 원문은 저장 문장의 부분 문자열이고 환산하지 않음', async () => {
    const quotes = groundedQuotes(ORIGINAL, PROFILES[0]);
    assert.ok(quotes.length >= 1);
    assert.equal(quotes[0].amountQuote, '500만원');
    assert.ok(ORIGINAL.includes(quotes[0].quote));
    assert.ok(quotes[0].quote.includes('500만원'));
    assert.equal(quotes[0].teamLeader, true);
    assert.ok(!JSON.stringify(quotes).includes('5000000'));
    assert.ok(!JSON.stringify(quotes).includes('5,000,000'));
  });

  await check('금액 문장이 없으면 금액을 만들지 않음', async () => {
    const data = await compareUniversityTopic({ topic: '위임전결 금액', universities: ['korea'] }, {
      index: { topics: [] }, cache: new Map(),
      loadDongguk: async () => ({ rules: [rule('위임전결규정', NO_AMOUNT)], failures: [], coverage: { complete: true } }),
      loadExternalImpl: async () => ({ rules: [rule('고려대학교 위임전결규정', NO_AMOUNT)], failures: [], coverage: { complete: true } }),
    });
    for (const row of data.rows) {
      assert.equal(row.amountQuote, null);
      assert.equal(row.status, 'quoted');
      assert.ok(!JSON.stringify(row).match(/[0-9][0-9,]*\s*(?:만\s*)?원/));
    }
    assert.match(formatTopicComparison(data), /저장 원문에 금액 문장 없음/);
  });

  await check('규정이 없으면 자료 없음', async () => {
    const data = await compareUniversityTopic({ topic: '결재권한', universities: ['uos'] }, {
      index: { topics: [] }, cache: new Map(), loadDongguk: empty, loadExternalImpl: empty,
    });
    assert.deepEqual(data.rows.map(row => row.status), ['자료 없음', '자료 없음']);
  });

  await check('조회 실패는 자료 없음이 아님', async () => {
    const data = await compareUniversityTopic({ topic: '계약 금액', universities: ['kookmin'] }, {
      index: { topics: [] }, cache: new Map(),
      loadDongguk: async () => { throw Object.assign(new Error('UPSTREAM_UNAVAILABLE'), { code: 'UPSTREAM_UNAVAILABLE' }); },
      loadExternalImpl: async () => ({ rules: [], failures: [{ code: 'ACCESS_DENIED' }], coverage: {} }),
    });
    assert.equal(data.rows[0].status, 'unavailable');
    assert.equal(data.rows[1].status, 'unavailable');
    assert.ok(data.rows.every(row => row.status !== '자료 없음'));
  });

  await check('색인에 있는 대학은 다시 조회하지 않음', async () => {
    let calls = 0;
    const index = { topics: [{ id: 'delegation_amount', queries: ['위임전결'], schools: {
      dongguk: { status: 'quoted', name: '동국대학교', ruleName: '위임전결규정', article: '제3조', quote: '팀장은 500만원 이하를 전결한다', amountQuote: '500만원', amountQuotes: ['500만원'], teamLeader: true, revisedAt: '2026.05.01', effectiveAt: '2026-06-01', url: 'https://rule.dongguk.edu/r', original: '팀장은 500만원 이하를 전결한다' },
      korea: { status: '자료 없음', name: '고려대학교' },
    } }] };
    const data = await compareUniversityTopic({ topic: '팀장 위임전결금액', universities: ['korea'] }, {
      index, cache: new Map(),
      loadDongguk: async () => { calls++; return empty(); },
      loadExternalImpl: async () => { calls++; return empty(); },
    });
    assert.equal(calls, 0);
    assert.equal(data.source, 'precomputed_index');
    assert.equal(data.limits.liveLookups, 0);
    assert.equal(data.rows[0].amountQuote, '500만원');
    assert.equal(data.rows[1].status, '자료 없음');
    assert.equal(data.rows[0].original, undefined);
  });

  await check('색인에 없는 대학만 병렬로 조회하고 두 번째는 캐시', async () => {
    const starts = [];
    const cache = new Map();
    const loadExternalImpl = async source => {
      starts.push(Date.now());
      await new Promise(resolve => setTimeout(resolve, 60));
      return { rules: [rule(source.name + ' 위임전결규정', `팀장 전결 100만원 (${source.key})`)], failures: [], coverage: { complete: true } };
    };
    const opts = { index: { topics: [] }, cache, loadDongguk: empty, loadExternalImpl };
    const first = Date.now();
    const data = await compareUniversityTopic({ topic: '위임전결', universities: ['korea', 'uos', 'konkuk', 'kookmin'] }, opts);
    const elapsed = Date.now() - first;
    assert.ok(elapsed < 200, `parallel elapsed ${elapsed}`);
    assert.equal(data.rows.filter(row => row.university !== 'dongguk' && row.amountQuote === '100만원').length, 4);
    assert.ok(data.rows.every(row => row.amountQuote === null || row.quote.includes(row.amountQuote)));
    const calls = starts.length;
    await compareUniversityTopic({ topic: '위임전결', universities: ['korea', 'uos', 'konkuk', 'kookmin'] }, opts);
    assert.equal(starts.length, calls);
  });

  await check('다른 사안의 계약·결재 문장을 금액 기준으로 바꾸지 않음', async () => {
    const payroll = rule('계약직원 인사규정', '보수 계산에 있어 10원 미만의 단수는 이를 계산하지 아니한다.');
    const institute = rule('신라문화연구소 규정', '연구소의 결재권은 소장에게 있다.');
    const contract = await compareUniversityTopic({ topic: '계약 금액', universities: ['yonsei'] }, {
      index: { topics: [] }, cache: new Map(),
      loadDongguk: async () => ({ rules: [payroll], failures: [], coverage: { complete: true } }),
      loadExternalImpl: async () => ({ rules: [payroll], failures: [], coverage: { complete: true } }),
    });
    assert.ok(contract.rows.every(row => row.status === '자료 없음'));
    assert.ok(!JSON.stringify(contract.rows).includes('10원'));
    const approval = await compareUniversityTopic({ topic: '결재권한', universities: ['ewha'] }, {
      index: { topics: [] }, cache: new Map(),
      loadDongguk: async () => ({ rules: [institute], failures: [], coverage: { complete: true } }),
      loadExternalImpl: async () => ({ rules: [institute], failures: [], coverage: { complete: true } }),
    });
    assert.ok(approval.rows.every(row => row.status === '자료 없음'));
  });

  await check('근거가 깨진 색인 행은 쓰지 않음', async () => {
    const row = { status: 'quoted', quote: '팀장 500만원', amountQuote: '900만원', original: '팀장 500만원' };
    assert.equal(indexRowIsGrounded(row), false);
    assert.equal(indexRowIsGrounded({ status: '자료 없음' }), true);
  });

  await check('기존 비교 도구의 대학 수 제한은 그대로', async () => {
    assert.match(validateArguments({ topic: '여비', universities: ['korea', 'uos', 'konkuk', 'kookmin', 'ssu', 'khu'] }), /1~5/);
  });

  await check('저장 색인의 인용은 모두 원문 부분 문자열', async () => {
    for (const topic of storedIndex.topics || []) {
      for (const [key, row] of Object.entries(topic.schools || {})) {
        assert.equal(indexRowIsGrounded(row), true, `${topic.id}:${key}`);
        if (row.amountQuote) assert.ok(row.quote.includes(row.amountQuote));
        if (row.status === 'quoted') assert.equal(row.status === '자료 없음', false);
      }
    }
  });

  await check('도구 등록과 잘못된 입력', async () => {
    const server = createServer({ profile: 'rules' });
    const client = new Client({ name: 'topic-compare', version: '1' });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(a); await client.connect(b);
    try {
      const tools = (await client.listTools()).tools;
      assert.ok(tools.some(tool => tool.name === 'compare_university_topic'));
      assert.equal(tools.length, 16);
      const invalid = (await client.callTool({ name: 'compare_university_topic', arguments: { topic: '위임전결', universities: [] } })).structuredContent;
      assert.equal(invalid.error.code, 'INVALID_ARGUMENT');
      const tooMany = (await client.callTool({ name: 'compare_university_rules', arguments: { topic: '여비', universities: ['korea', 'uos', 'konkuk', 'kookmin', 'ssu', 'khu'] } })).structuredContent;
      assert.equal(tooMany.error.code, 'INVALID_ARGUMENT');
    } finally { await client.close(); await server.close(); }
  });

  console.log(`University topic compare: ${passed} cases passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });

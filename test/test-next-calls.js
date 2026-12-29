'use strict';
// 도구 사이의 연결: 후속 호출은 그대로 넣을 수 있는 인수여야 하고, 필요할 때만 붙어야 한다.
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.XDG_CACHE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'next-calls-'));
process.env.DONGGUK_RULE_COOKIE = ''; process.env.DONGGUK_LEGAL_MCP_ENABLED = '0';
const { Client } = require('@modelcontextprotocol/sdk/client/index.js'), { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const AjvModule = require('ajv'), Ajv = AjvModule.default || AjvModule;
const { nextCalls, formatNextCalls, approvalArguments, ROUTING_GUIDE } = require('../src/next-calls.js');
const { createServer } = require('../src/index.js');
let count = 0;
const check = (name, run) => { run(); count++; };
const ok = data => ({ ok: true, data }), missing = { ok: false, error: { code: 'NOT_FOUND' } };
const produced = [];
const next = (tool, args, content) => { const calls = nextCalls(tool, args, content); produced.push(...calls); return calls; };
const pairs = calls => calls.map(call => [call.tool, call.arguments]);
const rule = { lawId: 184, historyId: 3856, latestHistoryId: 3856, title: '여비규정' };

(async () => {
  check('전결 질문에서 업무·금액·기관을 뽑음', () => {
    assert.deepEqual(approvalArguments('3천만원 물품 구매는 누구 전결이야?'), { task: '물품 구매', amount: '3천만원', organization: undefined });
    assert.deepEqual(approvalArguments('WISE캠퍼스 5천만원 공사 계약은 누가 승인해?'), { task: '공사 계약', amount: '5천만원', organization: 'wise' });
    assert.equal(approvalArguments('1천만원과 3천만원 물품 구매 전결').amount, undefined, '금액이 둘이면 고르지 않는다');
    assert.equal(approvalArguments('2천만원을 초과하는 물품 구매는 누가 전결하나요?').amount, undefined, '초과를 그 금액으로 바꾸지 않는다');
    assert.equal(approvalArguments('행사에 30만 명 모이면 누가 승인하나요').amount, undefined);
    assert.equal(approvalArguments('전결권자 부재 시 대결은 어떻게 하나요?'), null);
    assert.equal(approvalArguments('누구 전결이야?'), null);
  });
  check('본문 조회 뒤: 전결·지난 판·상위법령', () => {
    assert.deepEqual(pairs(next('lookup_dongguk_rule', { query: '3천만원 물품 구매는 누구 전결이야?' }, ok({ rules: [rule] }))), [['find_approval_authority', { task: '물품 구매', amount: '3천만원' }]]);
    assert.deepEqual(pairs(next('lookup_dongguk_rule', { query: '2024년 3월 기준 숙박비' }, ok({ rules: [{ ...rule, historyId: 2934 }] }))), [['compare_rule_versions', { law_id: 184, from_history_id: 2934 }]]);
    assert.deepEqual(pairs(next('lookup_dongguk_rule', { query: '구매규정 근거 법령' }, ok({ rules: [rule] }))), [['get_rule_upper_laws', { law_id: 184 }]]);
    assert.deepEqual(next('lookup_dongguk_rule', { query: '식비 얼마야?' }, ok({ rules: [rule] })), [], '이어 볼 것이 없으면 붙이지 않는다');
  });
  check('전결 조회 뒤: 찾은 곳에 따라 이유가 다름', () => {
    const args = { task: '지출결의' };
    assert.match(next('find_approval_authority', args, ok({ matches: [], commonMatched: 1 }))[0].reason, /전결표에는 절차/);
    assert.match(next('find_approval_authority', args, ok({ matches: [], commonMatched: 0 }))[0].reason, /전결표에 이 업무가 없습니다/);
  });
  check('개정 확인: 목록 → 비교 → 인용 점검', () => {
    assert.deepEqual(pairs(next('check_rule_updates', {}, ok({ results: [], recent: { rules: [{ lawId: 184, title: '여비규정' }] } }))), [['compare_rule_versions', { law_id: 184 }]]);
    assert.deepEqual(pairs(next('list_rule_history', {}, ok({ lawId: 184, history: [{ historyId: 3856 }, { historyId: 3350 }] }))), [['compare_rule_versions', { law_id: 184, from_history_id: 3350, to_history_id: 3856 }]]);
    const compare = changes => next('compare_rule_versions', {}, ok({ lawId: 184, changes }));
    assert.deepEqual(pairs(compare([{ key: '제5조', status: 'added' }])), [['check_citation_drift', { law_id: 184, direction: 'incoming' }]]);
    assert.deepEqual(compare([{ key: '제5조', status: 'changed', headingChanged: false }, { key: '부칙 제1조', status: 'added' }]), [], '번호가 그대로면 인용은 어긋나지 않는다');
  });
  check('기안문 점검: 없는 조문과 본문의 금액', () => {
    const calls = next('verify_rule_citations', { text: '「여비규정」 제99조에 따름.\n숙박비는 1박 150,000원을 지급함.' }, ok({ citations: [{ status: 'NOT_FOUND', rule: { lawId: 184 } }] }));
    assert.deepEqual(pairs(calls), [['get_rule_toc', { law_id: 184 }], ['lookup_dongguk_rule', { query: '숙박비는 1박 150,000원을 지급함.' }]]);
  });
  check('막힌 조회에서 이어 갈 길', () => {
    assert.deepEqual(pairs(next('search_rule', { keyword: '출장비' }, missing)), [['lookup_dongguk_rule', { query: '출장비 기준은?' }]]);
    assert.deepEqual(pairs(next('get_rule_content', { law_id: 184, article: '제99조' }, missing)), [['get_rule_toc', { law_id: 184 }]]);
    assert.deepEqual(nextCalls('search_rule', { keyword: '출장비' }, { ok: false, error: { code: 'UPSTREAM_UNAVAILABLE' } }), []);
  });
  check('모양이 다른 결과에도 답을 막지 않음', () => {
    for (const data of [null, {}, { rules: 'x', results: 3, changes: {}, history: 1, citations: 5, findings: [{}] }])
      for (const tool of ['lookup_dongguk_rule', 'check_rule_updates', 'compare_rule_versions', 'check_citation_drift', 'verify_rule_citations', 'unknown']) assert.ok(Array.isArray(nextCalls(tool, {}, ok(data))));
    assert.equal(formatNextCalls([]), '');
  });

  const server = createServer(), client = new Client({ name: 'next-calls', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(right), client.connect(left)]);
  try {
    const { tools } = await client.listTools(), byName = new Map(tools.map(tool => [tool.name, tool]));
    check('제안한 호출은 모두 공개 도구의 입력 형식에 맞음', () => {
      const ajv = new Ajv({ strict: false });
      assert.ok(produced.length > 10);
      for (const call of produced) {
        assert.ok(byName.has(call.tool), call.tool);
        const validate = ajv.compile(byName.get(call.tool).inputSchema);
        assert.ok(validate(call.arguments), `${call.tool} ${JSON.stringify(call.arguments)} ${JSON.stringify(validate.errors)}`);
        for (const key of Object.keys(call.arguments)) assert.ok(byName.get(call.tool).inputSchema.properties[key], `${call.tool}.${key}`);
      }
    });
    check('서버 안내는 실제로 있는 도구만 말함', () => {
      assert.ok(client.getInstructions().startsWith(ROUTING_GUIDE)); assert.match(client.getInstructions(), /공식 서비스가 아닌/);
      for (const name of ROUTING_GUIDE.match(/\b[a-z]+(?:_[a-z]+)+\b/g)) if (!['law_id', 'as_of'].includes(name)) assert.ok(byName.has(name), name);
    });
  } finally { await client.close(); await server.close(); }
  console.log(`Next calls: ${count} cases passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });

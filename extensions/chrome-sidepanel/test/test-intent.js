'use strict';

const assert = require('node:assert/strict');
const intent = require('../lib/intent');
const compare = require('../lib/compare');
const api = require('../lib/api');
const parse = require('../lib/parse');
const faq = require('../faq.json');
const listed = require('./fixtures/tools-list-20261202.json');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log(`  ok ${label}`);
}

const SERVER_TOOLS = listed.tools.map(tool => tool.name).sort();
const schemaOf = name => listed.tools.find(tool => tool.name === name).inputSchema;

// The arguments fit the tool's input schema as the server lists it: every
// required one is there, none is unknown, and each has the listed type.
function assertFits(name, args) {
  const schema = schemaOf(name);
  for (const key of schema.required) assert.ok(key in args, `${name}: ${key} 필수`);
  for (const [key, value] of Object.entries(args)) {
    const rule = schema.properties[key];
    assert.ok(rule, `${name}: 서버에 없는 인자 ${key}`);
    const types = rule.oneOf ? rule.oneOf.map(option => option.type) : [rule.type];
    const actual = Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value;
    assert.ok(types.includes(actual) || (actual === 'integer' && types.includes('number')), `${name}.${key}: ${actual} (${types})`);
    if (rule.enum) assert.ok(rule.enum.includes(value), `${name}.${key}: ${value}`);
    if (rule.maximum != null) assert.ok(value <= rule.maximum, `${name}.${key} 최대 ${rule.maximum}`);
    if (rule.minimum != null) assert.ok(value >= rule.minimum, `${name}.${key} 최소 ${rule.minimum}`);
  }
}

check('서버 도구 16개가 모두 의도→도구 표에 있고, 표에 없는 도구는 부르지 않는다', () => {
  assert.equal(SERVER_TOOLS.length, 16);
  assert.deepEqual([...new Set(intent.TOOL_MAP.map(entry => entry.tool))].sort(), SERVER_TOOLS);
  assert.deepEqual([...api.TOOLS].sort(), SERVER_TOOLS);
  assert.deepEqual([...parse.PUBLIC_TOOLS].sort(), SERVER_TOOLS);
  for (const entry of intent.TOOL_MAP) assert.ok(entry.label && entry.example, entry.tool);
});

check('표의 예시 질문은 저마다 그 도구로 간다', () => {
  for (const item of intent.INTENTS) {
    const found = intent.detect(item.example);
    assert.ok(found, item.example);
    assert.equal(found.tool, item.tool, item.example);
  }
  // 비교 두 도구는 lib/compare.js가, 기본 검색은 아무 의도도 없을 때.
  const byTool = Object.fromEntries(intent.TOOL_MAP.map(entry => [entry.tool, entry.example]));
  assert.equal(compare.plan(compare.detect(byTool.compare_university_rules)).tool, 'compare_university_rules');
  assert.equal(compare.plan(compare.detect(byTool.compare_university_topic)).tool, 'compare_university_topic');
  assert.equal(intent.detect(byTool.lookup_dongguk_rule), null);
  assert.equal(compare.detect(byTool.lookup_dongguk_rule).compare, false);
});

check('대표 질문: 재무회계규정의 상위법령은 뭐야 → 상위 법령 도구, 규정 이름은 재무회계규정', () => {
  const found = intent.detect('재무회계규정의 상위법령은 뭐야');
  assert.equal(found.tool, 'get_rule_upper_laws');
  assert.equal(found.needsRule, true);
  assert.equal(found.ruleQuery, '재무회계규정');
});

check('상위 법령을 뜻하는 여러 말', () => {
  for (const question of ['여비규정 근거 법령 알려줘', '여비규정 근거법령', '여비규정의 근거 법은?', '여비규정 위임 법령', '여비규정 모법', '여비규정 관련 법령', '여비규정 관계 법령 확인해줘', '여비규정 근거가 되는 법률']) {
    const found = intent.detect(question);
    assert.equal(found?.id, 'upper', question);
    assert.equal(found.ruleQuery, '여비규정', question);
  }
  assert.equal(intent.detect('재무회계규정 제45조의 근거 법령').article, '제45조');
});

check('도구마다 질문에서 규정 이름·조문·날짜를 가려낸다', () => {
  const cases = [
    ['재무회계규정을 인용하는 규정', 'references', '재무회계규정'],
    ['여비규정 인용 관계', 'references', '여비규정'],
    ['여비규정 개정 전후 비교', 'versions', '여비규정'],
    ['여비규정 뭐가 바뀌었어', 'versions', '여비규정'],
    ['여비규정 최근 개정 내용', 'versions', '여비규정'],
    ['여비규정 개정 연혁', 'history', '여비규정'],
    ['여비규정 언제 개정됐어', 'history', '여비규정'],
    ['여비규정 목차', 'toc', '여비규정'],
    ['여비규정 전문 보여줘', 'fulltext', '여비규정'],
    ['여비규정 별표 1', 'fulltext', '여비규정'],
    ['여비규정 제7조', 'article', '여비규정'],
    ['여비규정 최근에 개정됐어?', 'updates', '여비규정'],
    ['법인카드 관리 및 사용에 관한 규정 인용 관계', 'references', '법인카드 관리 및 사용에 관한 규정'],
    ['교무회의 규정 상위 법령', 'upper', '교무회의 규정'],
    ['직제규정을 인용하는 규정은 어디야', 'references', '직제규정'],
    // 규정·세칙·지침 말고 회칙·수칙·강령으로 끝나는 규정 이름도 있다.
    ['기숙사생수칙 제3조', 'article', '기숙사생수칙'],
    ['총학생회회칙 목차', 'toc', '총학생회회칙'],
    ['학교법인 동국대학교 임원 및 교직원 행동강령 개정 연혁', 'history', '학교법인 동국대학교 임원 및 교직원 행동강령'],
  ];
  for (const [question, id, rule] of cases) {
    const found = intent.detect(question);
    assert.equal(found?.id, id, question);
    assert.equal(found.needsRule, true, question);
    assert.equal(found.ruleQuery, rule, question);
  }
  const dated = intent.detect('2025년 3월 1일 당시 여비규정');
  assert.deepEqual([dated.id, dated.date, dated.ruleQuery], ['applicable', '2025-03-01', '여비규정']);
  const datedArticle = intent.detect('2025.3.1. 기준 여비규정 제7조');
  assert.deepEqual([datedArticle.id, datedArticle.date, datedArticle.article, datedArticle.ruleQuery], ['applicable', '2025-03-01', '제7조', '여비규정']);
  const since = intent.detect('2026-11-01 이후 개정된 규정');
  assert.deepEqual([since.id, since.date, since.needsRule], ['updates', '2026-11-01', false]);
  assert.deepEqual([intent.detect('최근 개정된 규정').id, intent.detect('최근 개정된 규정').needsRule], ['updates', false]);
  assert.deepEqual([intent.detect('법인카드 사용 제한 어느 규정에 있어').id, intent.detect('법인카드 사용 제한 어느 규정에 있어').rest], ['deep', '법인카드 사용 제한']);
  assert.deepEqual([intent.detect('여비 들어간 규정 이름 찾아줘').id, intent.detect('여비 들어간 규정 이름 찾아줘').rest], ['titles', '여비']);
  assert.equal(intent.detect('서버 버전 알려줘').id, 'service');
});

check('인용 점검은 말로 청하거나, 글에 인용이 여럿이면 간다', () => {
  assert.equal(intent.detect('인용 점검: 「여비규정」 제7조에 따라 지급한다').id, 'verify');
  assert.equal(intent.detect('「여비규정」 제7조에 따라 지급하고 「재무회계규정」 제45조를 준용한다').id, 'verify');
  const long = `${'출장비 지급에 관한 사항을 아래와 같이 보고합니다. '.repeat(4)}「여비규정」 제7조에 따른다.`;
  assert.ok(long.length > intent.MAX_QUESTION);
  assert.equal(intent.detect(long).id, 'verify');
  assert.equal(intent.detect(long).rest, long);
  // 조문 번호 없이 '기안문'이라는 말만으로는 가지 않는다.
  assert.equal(intent.detect('기안문 작성 방법'), null);
  assert.equal(intent.detect('「여비규정」 제7조').id, 'article');
});

check('보통 질문은 도구 의도로 읽지 않는다', () => {
  const plain = ['국내 출장 숙박비', '위임전결규정 팀장 전결 금액', '출장 관련 법인카드 사용', '제7조 숙박비', '출장비 지급 기준', '강사료 지급 기준은 어디서 정해', '휴직 기간 급여',
    '여비규정 별표 1 숙박비', '전문연구요원 관리 규정', '연구비 정산 서식 제출', '법인카드', '개정', '기준', '행동강령 위반 시 징계', '안전수칙 알려줘'];
  for (const question of plain) assert.equal(intent.detect(question), null, question);
  for (const entry of faq.entries) assert.equal(intent.detect(entry.question), null, entry.question);
  // 규정에서 긁어 온 긴 문장(개정 표시가 든)은 그대로 보통 검색으로 간다.
  const pasted = '① 여비는 일반적인 경로 및 방법에 의하여 이를 계산한다. 다만, 공무형편상 또는 천재지변이나 그 밖의 부득이한 사유로 인해 일반적인 경로 및 방법에 의한 여행을 하기 곤란한 경우에는 실제로 여행한 경로 및 방법에 의하여 계산한다.(2016.8.22., 2020.2.12. 개정)';
  assert.equal(intent.detect(pasted), null);
  assert.equal(intent.detect(''), null);
});

check('규정 이름이 없으면 이름을 비워 돌려주고, 낱말 끝을 함부로 자르지 않는다', () => {
  const bare = intent.detect('상위법령 알려줘');
  assert.deepEqual([bare.id, bare.needsRule, bare.ruleQuery], ['upper', true, '']);
  assert.equal(intent.remainder('교원업적평가 규정의 상위법령', intent.byId('upper').words), '교원업적평가 규정');
  assert.equal(intent.remainder('학과 운영 지침은 근거 법령이 뭐야', intent.byId('upper').words), '학과 운영 지침');
  assert.equal(intent.dateOf('2025년 13월 1일'), '');
  assert.equal(intent.articleOf('제 10 조의 2'), '제10조의2');
});

check('도구마다 만든 호출 인자가 서버의 입력 형식에 맞는다', () => {
  const rule = { lawId: 184, historyId: 3856, title: '여비규정' };
  const made = {};
  const run = (question, context) => {
    const ask = intent.detect(question);
    const step = api.toolArguments(ask, context);
    assert.equal(step.tool, ask.tool, question);
    assertFits(step.tool, step.args);
    made[step.tool] = step.args;
    return step.args;
  };
  assert.deepEqual(run('재무회계규정의 상위법령은 뭐야', { rule: { lawId: 180 } }), { law_id: 180 });
  assert.deepEqual(run('재무회계규정 제45조의 근거 법령', { rule: { lawId: 180 }, offset: 8 }), { law_id: 180, article: '제45조', law_offset: 8 });
  assert.deepEqual(run('재무회계규정을 인용하는 규정', { rule: { lawId: 180 } }), { law_id: 180, direction: 'both', limit: 50 });
  assert.deepEqual(run('여비규정 개정 연혁', { rule }), { law_id: 184 });
  assert.deepEqual(run('여비규정 개정 전후 비교', { rule, fromHistoryId: 3350, toHistoryId: 3856 }), { law_id: 184, from_history_id: 3350, to_history_id: 3856, max_changes: 20 });
  assert.deepEqual(run('2025.3.1. 기준 여비규정 제7조', { rule }), { date: '2025-03-01', law_id: 184, article: '제7조' });
  assert.deepEqual(run('여비규정 최근에 개정됐어?', { rule, seenHistoryId: 3350 }), { law_ids: [184], previous: { 184: 3350 } });
  assert.deepEqual(run('여비규정 최근에 개정됐어?', { rule }), { law_ids: [184] });
  assert.deepEqual(run('2026-11-01 이후 개정된 규정', {}), { since: '2026-11-01', limit: 50 });
  assert.deepEqual(run('최근 개정된 규정', { since: '2026-09-03' }), { since: '2026-09-03', limit: 50 });
  assert.deepEqual(run('여비규정 목차', { rule }), { law_id: 184 });
  assert.deepEqual(run('여비규정 전문 보여줘', { rule }), { law_id: 184, history_id: 3856, max_chars: 60000 });
  assert.deepEqual(run('여비규정 제7조', { rule }), { law_id: 184, history_id: 3856, article: '제7조' });
  assert.deepEqual(run('법인카드 사용 제한 어느 규정에 있어', {}), { query: '법인카드 사용 제한', top: 3 });
  assert.deepEqual(run('여비 들어간 규정 이름 찾아줘', {}), { keyword: '여비', limit: 20 });
  assert.deepEqual(run('서버 버전 알려줘', {}), {});
  assert.deepEqual(run('인용 점검: 「여비규정」 제7조에 따라 지급한다', {}), { text: '인용 점검: 「여비규정」 제7조에 따라 지급한다' });
  // 비교 두 도구와 기본 검색까지, 16개 모두의 인자를 서버 형식에 대 본다.
  for (const question of ['서울대 연세대와 여비 기준 비교', '타대학 위임전결 비교']) {
    const step = compare.plan(compare.detect(question));
    assertFits(step.tool, step.args);
    made[step.tool] = step.args;
  }
  assertFits('lookup_dongguk_rule', api.lookupArguments('국내 출장 숙박비'));
  made.lookup_dongguk_rule = true;
  assert.deepEqual(Object.keys(made).sort(), SERVER_TOOLS);
});

check('인자가 모자라면 서버를 부르지 않고 멈춘다', () => {
  const rule = { lawId: 184 };
  assert.throws(() => api.toolArguments(intent.forRule('versions'), { rule }), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => api.toolArguments(intent.forRule('upper'), {}), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => api.toolArguments(intent.forRule('applicable'), { rule }), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => api.toolArguments(intent.forRule('article'), { rule }), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => api.toolArguments(intent.forRule('deep'), {}), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => api.toolArguments(intent.forRule('updates'), {}), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => api.toolArguments({ id: 'nothing' }, {}), { code: 'INVALID_ARGUMENT' });
  assert.throws(() => api.buildRequest('review_finance_case', {}), { code: 'TOOL_NOT_ALLOWED' });
  // 점검할 글은 4,000자까지, 검색어는 800자까지 보낸다.
  const long = `「여비규정」 제7조 ${'가'.repeat(5000)}`;
  assert.equal(api.toolArguments(intent.detect(long), {}).args.text.length, api.DRAFT_MAX);
  assert.equal(api.normalizeQuery('가'.repeat(900)).text.length, api.QUERY_MAX);
});

check('결과 아래 단추가 쓰는 도구는 모두 표에 있다', () => {
  for (const id of [...intent.RULE_TOOLS, ...intent.QUERY_TOOLS]) assert.ok(intent.byId(id), id);
  for (const id of intent.RULE_TOOLS) assert.equal(intent.forRule(id).needsRule, true, id);
  assert.equal(intent.forRule('없는것'), null);
  assert.deepEqual(intent.forRule('versions', { fromHistoryId: 3350 }).fromHistoryId, 3350);
});

console.log(`sidepanel intent tests passed (${passed})`);

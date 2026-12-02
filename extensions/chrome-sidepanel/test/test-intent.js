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

// ── 레드팀 검수(2026-12-02) P1-3·P2-4: 업무 글의 흔한 말을 도구 요청으로 읽지 않는다 ──
check('규정 하나를 보는 도구는 남은 말이 규정 이름일 때만 고른다', () => {
  // 증거 q2.txt 가운데 보고서 P1-3 표의 문항과 같은 유형.
  const ordinary = [
    '관계 법령에 따라 지급한다', '이 규정은 관련 법령이 정하는 바에 따른다',
    '연구비 변경 사항 신청 절차', '교육과정 변경 내용 승인', '계약 변경 사항 통지',
    '2026년 3월 1일 기준 재직 교원 수당 지급', '2025.3.1 현재 재직 중인 교원 연구년 자격',
    '인사위원회 위원장 구성', '위원회 위원장 구성과 임기', '학장 구성원 회의',
    '동국대학교 연혁', '모든 규정은 총장이 정한다', '품의 없이 집행 가능한 금액',
  ];
  for (const question of ordinary) assert.equal(intent.detect(question), null, question);
  // '기안문'·'품의'라는 말만으로는 인용 점검이 아니다. 조문을 보여 달라는 말이다.
  const expected = [
    ['지출품의 관련 재무회계규정 제20조 보여줘', 'article', '지출품의 관련 재무회계규정', '제20조'],
    ['기안문 작성 방법 사무관리규정 제10조', 'article', '기안문 작성 방법 사무관리규정', '제10조'],
    ['이 기안문 인용 점검해줘 「여비규정」 제7조', 'verify', '', '제7조'],
    ['품의서 점검 여비규정 제7조', 'verify', '', '제7조'],
  ];
  for (const [question, id, ruleQuery] of expected) {
    const ask = intent.detect(question);
    assert.equal(ask?.id, id, question);
    assert.equal(ask.ruleQuery, ruleQuery, question);
  }
  // 규정 이름이 있으면 전과 같이 그 도구로 간다.
  const named = [
    ['여비규정 관련 법령', 'upper', '여비규정'], ['여비규정 변경 사항', 'versions', '여비규정'],
    ['학칙 연혁', 'history', '학칙'], ['여비규정 장 구성', 'toc', '여비규정'],
    ['2025년 3월 1일 기준 여비규정', 'applicable', '여비규정'],
  ];
  for (const [question, id, ruleQuery] of named) {
    const ask = intent.detect(question);
    assert.deepEqual([ask?.id, ask?.needsRule, ask?.ruleQuery], [id, true, ruleQuery], question);
  }
  // 이름이 없는 요청은 전과 같이 이름을 묻는다.
  assert.deepEqual([intent.detect('상위법령 알려줘').id, intent.detect('상위법령 알려줘').ruleQuery], ['upper', '']);
});

check('개정을 묻는 말에 규정 이름이 있으면 그 규정을 버리지 않는다', () => {
  // 보고서 P2-4 재현 1의 세 문항. 전에는 규정을 버리고 전체 규정의 최근 개정 목록을 불렀다.
  const cases = [
    ['여비규정 개정된 내용', 'versions'],
    ['여비규정 최근에 뭐가 개정됐어', 'versions'],
    ['2026-11-01 이후 개정된 여비규정', 'history'],
  ];
  for (const [question, id] of cases) {
    const ask = intent.detect(question);
    assert.deepEqual([ask?.id, ask?.needsRule, ask?.ruleQuery], [id, true, '여비규정'], question);
    assert.notEqual(api.toolArguments(ask, { rule: { lawId: 184, title: '여비규정' }, fromHistoryId: 1, toHistoryId: 2 }).tool, 'check_rule_updates', question);
  }
  // 규정 이름이 없으면 전과 같이 전체 규정의 최근 개정을 본다.
  assert.deepEqual([intent.detect('최근 개정된 규정').id, intent.detect('최근 개정된 규정').needsRule], ['updates', false]);
});

// ── 레드팀 검수 P1-1·P2-3: 인용 점검 글 ───────────────────────────────────
const { extractRuleCitations } = require('../../../src/citations');
const DRAFT = '1. 국내 여비는 「여비규정」 제7조에 따라 지급한다.\n\n2. 지급 절차\n제999조에 따라 정산한다.\n\n3. 「재무회계규정」 제45조를 준용한다.\n\n붙임 계획서 제3조 참조.';
// 서버가 글에서 읽어 내는 인용: 규정 이름이 붙은 것과 규정명 미상인 것.
const verdictOf = text => {
  const read = extractRuleCitations(text);
  return { cited: read.citations.map(item => item.raw), floating: read.floating.map(item => `${item.raw}: ${item.reason}`) };
};

check('인용 점검 글은 줄바꿈을 남겨 보내고, 서버 판정이 원문과 같다', () => {
  const original = verdictOf(DRAFT);
  assert.deepEqual(original.cited, ['여비규정 제7조', '재무회계규정 제45조']);
  assert.deepEqual(original.floating, ['제999조: 같은 문단에 규정명 없음', '제3조: 같은 문단에 규정명 없음']);
  // 붙여 넣은 그대로: 줄 끝 CRLF, 줄 안의 겹친 공백, 앞뒤 빈 줄.
  const pasted = `\n\n  ${DRAFT.replace(/\n/g, '\r\n').replace(/ /g, '  ')}  \n\n\n`;
  const ask = intent.detect(pasted);
  assert.equal(ask.id, 'verify');
  const sent = api.toolArguments(ask, {}).args.text;
  assert.equal(sent, DRAFT);
  assert.equal(sent.split('\n\n').length, 4);
  assert.deepEqual(verdictOf(sent), original);
  assertFits('verify_rule_citations', { text: sent });
  // 전에는 한 줄로 접어 보냈다: 글에 없는 인용 2건이 생기고 규정명 미상이 사라진다.
  const folded = verdictOf(DRAFT.replace(/\s+/g, ' '));
  assert.deepEqual(folded.cited, ['여비규정 제7조', '여비규정 제999조', '재무회계규정 제45조', '재무회계규정 제3조']);
  assert.deepEqual(folded.floating, []);
});

check('빈 줄 없이 줄만 바꾼 글은 그대로 보내고 문단이 없다고 알린다', () => {
  // 재검수 신규 1의 재현 글. 서버는 빈 줄만 문단으로 보므로 '제3조'가 앞의 규정에 물린다.
  const lines = '인용 점검: 국내 여비는 「여비규정」에 따라 지급한다.\n붙임 사업계획서 제3조 참조.';
  const ask = intent.detect(lines);
  assert.equal(ask.id, 'verify');
  assert.equal(api.toolArguments(ask, {}).args.text, lines);
  assert.equal(api.normalizeDraft(lines).paragraphs, false);
  assert.deepEqual(verdictOf(lines), { cited: ['여비규정 제3조'], floating: [] });
  // 빈 줄로 나누면 '제3조'가 규정명 미상으로 나온다. 패널은 글을 바꾸지 않으므로 카드에 안내를 적는다(test-cards.js).
  const parted = lines.replace('\n', '\n\n');
  assert.equal(api.normalizeDraft(parted).paragraphs, true);
  assert.deepEqual(verdictOf(parted), { cited: ['「여비규정」'], floating: ['제3조: 같은 문단에 규정명 없음'] });
});

check('인용 점검 글 다듬기: 줄 안의 공백만 접고, 문단과 잘림을 알려 준다', () => {
  const draft = api.normalizeDraft(' 가  나\t다 \r\n\r\n\r\n\r\n 라\u2028마 ');
  assert.deepEqual(draft, { text: '가 나 다\n\n라\n마', truncated: false, total: 10, paragraphs: true, oneSentence: false });
  assert.equal(api.normalizeDraft('한 줄\n두 줄').paragraphs, false);
  assert.equal(api.normalizeDraft('우클릭으로 고른 글은 한 줄이다').paragraphs, false);
  assert.deepEqual(api.normalizeDraft(''), { text: '', truncated: false, total: 0, paragraphs: false, oneSentence: true });
  // 한 줄에 한 문장인지. 숫자 뒤의 점(날짜·번호)은 문장의 끝이 아니다.
  for (const text of ['인용 점검: 「여비규정」 제7조에 따라 지급한다', '「여비규정」 제7조에 따라 지급한다.', '「여비규정」 제7조에 따라 지급한다.)', '"「여비규정」 제7조에 따라 지급한다."', '「여비규정」(2026. 3. 1. 개정) 제7조에 따라 지급한다.']) {
    assert.equal(api.normalizeDraft(text).oneSentence, true, text);
  }
  for (const text of ['「여비규정」에 따라 지급한다. 붙임 사업계획서 제3조 참조.', '「여비규정」에 따라 지급한다.붙임 계획서 제3조', '「여비규정」에 따라 지급함(국내). 「재무회계규정」 제3조', '「여비규정」에 따라 지급한다\n붙임 계획서 제3조',
    '「여비규정」에 따라 지급한다. [붙임] 사업계획서 제3조 참조.', '「여비규정」에 따라 지급한다. ※ 사업계획서 제3조 참조.', '「여비규정」에 따라 지급한다. - 사업계획서 제3조 참조.',
    '「여비규정」에 따라 지급한다. ○ 사업계획서 제3조 참조.', '「여비규정」에 따라 지급한다. □ 사업계획서 제3조', '「여비규정」에 따라 지급한다. <붙임> 사업계획서 제3조']) {
    assert.equal(api.normalizeDraft(text).oneSentence, false, text);
  }
  // 4,000자를 넘으면 자르되 낱말을 쪼개지 않는다: '제45조의2'가 '제45조'로 가지 않는다.
  const head = `${'가'.repeat(3990)} 「여비규정」`;
  const long = `${head} 제45조의2에 따른다. ${'나'.repeat(700)}`;
  const cut = api.normalizeDraft(long);
  assert.equal(cut.truncated, true);
  assert.equal(cut.total, long.length);
  assert.ok(cut.text.length <= api.DRAFT_MAX);
  assert.equal(cut.text, head);
  assert.equal(api.toolArguments(intent.detect(`「여비규정」 제7조\n\n${long}`), {}).args.text.length <= api.DRAFT_MAX, true);
  // 빈칸이 없는 긴 글은 한도에서 자른다.
  assert.equal(api.normalizeDraft('가'.repeat(5000)).text.length, api.DRAFT_MAX);
  // 보통 검색어는 전처럼 한 줄로 접는다.
  assert.deepEqual(api.normalizeQuery('국내  출장\n숙박비'), { text: '국내 출장 숙박비', truncated: false });
});

// ── 레드팀 검수 P1-3: 규정 이름을 못 찾으면 추정하지 않는다 ───────────────────
function searching(table) {
  const calls = [];
  const search = async keyword => { calls.push(keyword); return table[keyword] || []; };
  return { calls, search };
}

async function ruleChecks() {
  const travel = { lawId: 184, title: '여비규정' };
  const abroad = { lawId: 185, title: '국외여비규정' };
  const finance = { lawId: 31, title: '재무회계규정' };

  let { calls, search } = searching({ 여비규정: [abroad, travel] });
  let found = await api.resolveRule('여비규정', search);
  assert.deepEqual([found.kind, found.rule, found.others, calls], ['exact', travel, [abroad], ['여비규정']]);
  // 띄어 쓴 이름도 같은 이름이다.
  ({ calls, search } = searching({ '여비 규정': [travel] }));
  assert.equal((await api.resolveRule('여비 규정', search)).kind, 'exact');

  // 이름 검색 0건: 어느 규정도 고르지 않는다. 낱말을 앞에서 하나씩 덜어 이름만 다시 찾아 본다.
  ({ calls, search } = searching({}));
  found = await api.resolveRule('연구비 변경 신청 절차 규정', search);
  assert.deepEqual([found.kind, found.rule, found.candidates], ['none', null, []]);
  assert.deepEqual(calls, ['연구비 변경 신청 절차 규정', '변경 신청 절차 규정', '신청 절차 규정', '절차 규정']);
  assert.ok(calls.length <= api.RULE_TRIES);
  ({ calls, search } = searching({}));
  assert.equal((await api.resolveRule('개인정보 보호 규정', search)).kind, 'none');
  assert.deepEqual(calls, ['개인정보 보호 규정', '보호 규정'], '"규정" 한 낱말로는 찾지 않는다');

  // 같은 이름이 없고 하나만 나오면 그 규정으로 보되 추정이라고 알린다.
  ({ calls, search } = searching({ 여비규정: [{ lawId: 9, title: '교직원 여비규정' }] }));
  found = await api.resolveRule('여비규정', search);
  assert.deepEqual([found.kind, found.rule.title], ['guess', '교직원 여비규정']);
  // 같은 이름이 없고 여럿이면 고르게 한다. 첫 규정을 채택하지 않는다.
  const personnel = [{ lawId: 1, title: '교원인사규정' }, { lawId: 2, title: '직원인사규정' }];
  ({ calls, search } = searching({ 인사규정: personnel }));
  found = await api.resolveRule('인사규정', search);
  assert.deepEqual([found.kind, found.rule, found.candidates], ['candidates', null, personnel]);
  // 앞말이 붙은 이름: 뒤쪽 낱말이 규정 이름과 꼭 같을 때만 그 규정으로 보고, 추정이라고 알린다.
  ({ calls, search } = searching({ 재무회계규정: [finance, { lawId: 32, title: '재무회계규정 시행세칙' }] }));
  found = await api.resolveRule('지출품의 관련 재무회계규정', search);
  assert.deepEqual([found.kind, found.rule], ['guess', finance]);
  assert.deepEqual(calls, ['지출품의 관련 재무회계규정', '관련 재무회계규정', '재무회계규정']);
  // 뒤쪽 낱말로는 비슷한 이름을 채택하지 않는다.
  ({ calls, search } = searching({ 회계규정: [finance] }));
  assert.equal((await api.resolveRule('지출 회계규정', search)).kind, 'none');
  // 새 검색이 시작돼 응답을 버린 경우.
  assert.equal(await api.resolveRule('여비규정', async () => null), null);
  passed++;
  console.log('  ok 규정 이름 찾기: 이름 검색 0건이면 추정하지 않고, 추정으로 고르면 그렇다고 알린다');
}

check('패널 화면: 줄바꿈을 남긴 글로 점검하고, 규정을 추정으로 고르지 않는다', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const panel = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
  // 인용 점검은 줄바꿈을 남긴 글로 판단하고 보낸다. 우클릭 경로는 따로 표시한다.
  assert.ok(panel.includes('const kept = api.normalizeDraft(rawQuery);'));
  assert.ok(panel.includes("const normalized = draft?.id === 'verify' ? kept : api.normalizeQuery(rawQuery, api.QUERY_MAX);"));
  assert.ok(panel.includes('runSearch(pending.text, null, { selection: true })'));
  assert.ok(panel.includes('draft: ask.draft'));
  assert.ok(panel.includes('oneSentence: kept.oneSentence'));
  // 서버가 오류로 답해 카드가 없을 때도 잘린 글은 잘렸다고 적는다.
  assert.ok(panel.includes("const cut = ask.id === 'verify' ? cards.failureNote(ask.draft, result.parsed?.code) : '';"));
  assert.ok(panel.includes("setStatus([cut, describeError(result.status, result.parsed)].filter(Boolean).join(' '), true);"));
  // 개인정보 관문은 줄을 이은 글로도 본다.
  assert.ok(panel.includes("sensitive.hasSensitiveInput(normalized.text.replace(/\\s+/g, ' '))"));
  // 규정 이름은 이름 검색으로만 정한다. 보통 검색의 첫 규정을 채택하지 않는다.
  assert.ok(panel.includes('api.resolveRule(name, async keyword =>'));
  assert.doesNotMatch(panel, /\|\| found\[0\]/);
  assert.ok(panel.includes('renderCandidates(found.candidates, candidate => runTool({ ...ask, text: \'\' }, candidate),'));
  assert.ok(panel.includes('이름이 정확히 맞지 않아 ${towards(rule.title)} 찾았습니다.'));
  // 규정을 정하지 못하면 도구를 부르기 전에 끝낸다.
  const tool = panel.slice(panel.indexOf('async function runTool('), panel.indexOf('function renderCandidates('));
  assert.ok(tool.indexOf('if (!found.rule) {') > 0 && tool.indexOf('if (!found.rule) {') < tool.indexOf('await showTool(ask, rule, seq)'));
  const none = tool.slice(tool.indexOf('if (!found.rule) {'), tool.indexOf('rule = found.rule;'));
  assert.equal((none.match(/return;/g) || []).length, 2);
  assert.doesNotMatch(none, /showTool|api\.toolArguments/);
});

ruleChecks().then(() => {
  console.log(`sidepanel intent tests passed (${passed})`);
}).catch(error => {
  console.error(error);
  process.exit(1);
});

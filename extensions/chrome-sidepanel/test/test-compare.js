'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const compare = require('../lib/compare');
const parse = require('../lib/parse');
const api = require('../lib/api');
const server = require('../../../src/university-rules');
const topicServer = require('../../../src/university-topic-compare');
const rulesAnswer = require('./fixtures/compare-rules-travel-20261202.json');
const topicAnswer = require('./fixtures/compare-topic-delegation-20261202.json');
const snapshot = require('../../../test/fixtures/dongguk-hwp-appendix-20261201.json');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log(`  ok ${label}`);
}

const ASKED = '서울대 건국대 연세대와 비교해줘. 일반직원이 출장갔을때 여비 기준을';
const answer = structuredContent => ({ result: { structuredContent } });

check('패널의 대학 목록이 서버에 등록된 타대학 19곳과 같다', () => {
  const registered = server.SOURCES.filter(source => source.key !== 'dongguk');
  assert.deepEqual(compare.UNIVERSITIES.map(item => item.key).sort(), registered.map(source => source.key).sort());
  assert.deepEqual(compare.UNIVERSITIES.map(item => item.key).sort(), topicServer.SCHOOLS.slice().sort());
  for (const source of registered) {
    const mine = compare.UNIVERSITIES.find(item => item.key === source.key);
    assert.equal(mine.name, source.name, source.key);
    assert.ok(mine.aliases.includes(source.name), source.key);
  }
});

check('대표 질문에서 대학 셋과 주제 여비를 읽는다', () => {
  const found = compare.detect(ASKED);
  assert.equal(found.compare, true);
  assert.deepEqual(found.universities, ['snu', 'konkuk', 'yonsei']);
  assert.deepEqual(found.names, ['서울대학교', '건국대학교', '연세대학교']);
  assert.equal(found.topic, '여비');
  assert.equal(found.rest, '일반직원이 출장갔을때 여비 기준을');
  assert.equal(found.others, false);
});

check('이름을 든 대학이 다섯 곳 이하이면 조문을 나란히 놓는 도구를 고른다', () => {
  const step = compare.plan(compare.detect(ASKED));
  assert.deepEqual(step, { tool: 'compare_university_rules', args: { topic: '여비', universities: ['snu', 'konkuk', 'yonsei'], max_articles: 3 } });
  assert.equal(server.validateArguments(step.args), null);
  assert.ok(api.buildRequest(step.tool, step.args).url.endsWith('/mcp/rules'));
});

check('보통 검색어는 비교로 읽지 않는다', () => {
  for (const query of ['국내 출장 숙박비', '개정 전후 비교', '이대로 진행하면 연대책임인가요', '성대한 행사의 회의비', '고대 유물 구매 절차', '동국대 여비규정']) {
    const found = compare.detect(query);
    assert.equal(found.compare, false, query);
    assert.equal(compare.plan(found), null, query);
  }
});

// 레드팀 검수(2026-12-02) P1-2: 동국대 규정을 묻는 말이 타대학 비교로 가던 문항.
// 증거 q1.txt의 앞 17문항이다.
const NOT_COMPARISON = [
  '타대학 학점 인정 기준', '타교 수강 학점 인정', '다른 대학에서 취득한 학점 인정', '타대학 출강 허가',
  '타 대학 강의 겸직 허가', '교원의 타대학 출강 겸직', '단과대학별 교원 정원', '대학별 학생회비',
  '학교별 교류학생 선발', '타대학 교류학생 등록금', '여러 대학 공동연구 연구비 관리', '타대학 졸업자 편입학 자격',
  '승진 고려대상 범위', '세종대왕 관련 행사 예산', '중앙대책본부 구성', '서울대학교병원 파견 교원', '전국민대상 공개강좌',
];

check('동국대 규정을 묻는 말은 타대학·대학 이름 글자가 들어 있어도 비교로 보내지 않는다', () => {
  assert.equal(NOT_COMPARISON.length, 17);
  for (const query of NOT_COMPARISON) {
    const found = compare.detect(query);
    assert.equal(found.compare, false, query);
    assert.equal(compare.plan(found), null, query);
    assert.deepEqual(found.universities, [], query);
  }
  // 대학 이름이 다른 낱말의 일부이면 이름으로 읽지 않고, 질문도 그대로 둔다.
  for (const query of ['승진 고려대상 범위', '세종대왕 관련 행사 예산', '중앙대책본부 구성', '서울대학교병원 파견 교원', '전국민대상 공개강좌', '단과대학별 교원 정원', '동서울대학교 학점 교류', '동국대학교병원 파견']) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered, found.others, found.rest], [false, false, false, query], query);
  }
});

check('이름 없는 표현만 있으면 비교를 청하는 말이 있을 때만 비교로 보내고, 없으면 단추로 권한다', () => {
  for (const query of ['타대학 학점 인정 기준', '타교 수강 학점 인정', '대학별 학생회비', '대학별 겸직 허가 기준', '여러 대학 공동연구 연구비 관리']) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered, found.others], [false, true, true], query);
    // '타대학과 비교' 단추를 누르면 같은 주제로 등록 대학 전체를 본다.
    const step = compare.plan({ ...found, compare: true });
    assert.equal(step.tool, 'compare_university_topic', query);
    assert.equal(topicServer.validateTopicArguments(step.args), null, query);
  }
  assert.equal(compare.detect('타대학 학점 인정 기준').rest, '학점 인정 기준');
  for (const query of ['타대학 위임전결 비교', '타대학과 여비 기준 차이', '다른 대학은 회의비를 어떻게 정하나', '타대학도 겸직 허가가 필요한가', '대학별 겸직 허가 기준 비교']) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered], [true, false], query);
    assert.equal(compare.plan(found).tool, 'compare_university_topic', query);
  }
  // 대학 이름을 적으면 청하는 말이 없어도 비교다.
  assert.deepEqual([compare.detect('중앙대 도서관 이용').compare, compare.detect('중앙대 도서관 이용').offered], [true, false]);
});

check('대학 이름은 낱말로 서 있을 때만 읽는다: 조사나 다른 대학 이름이 붙는 것은 된다', () => {
  for (const particle of ['와', '과', '랑', '의', '은', '는', '도', '에서']) {
    const found = compare.detect(`서울대${particle} 여비 기준`);
    assert.deepEqual(found.universities, ['snu'], particle);
    assert.equal(found.rest, '여비 기준', particle);
  }
  assert.deepEqual(compare.detect('서울대연세대 여비 비교').universities, ['snu', 'yonsei']);
  assert.deepEqual(compare.detect('서울대, 연세대와 여비 비교').universities, ['snu', 'yonsei']);
  assert.deepEqual(compare.detect('여비 기준을 비교해줘 서울대').universities, ['snu']);
  assert.deepEqual(compare.detect('동국대서울대 여비 비교').universities, ['snu']);
  assert.deepEqual(compare.detect('고려대상 서울대 여비').universities, ['snu']);
});

check('"…과 비교"에서 앞말의 끝 글자를 조사로 지우지 않는다', () => {
  const cases = [
    ['서울대 연세대 전과 비교', '전과'],
    ['서울대와 연구성과 비교', '연구성과'],
    ['연세대와 학과 비교', '학과'],
    ['고려대 교원 평가 결과 비교', '교원 평가 결과'],
    ['서울대와 여비 기준 비교', '여비'],
    ['타대학과 여비 비교', '여비'],
  ];
  for (const [query, topic] of cases) {
    const found = compare.detect(query);
    assert.equal(found.compare, true, query);
    assert.equal(found.topic, topic, query);
    assert.equal(compare.plan(found).args.topic, topic, query);
  }
  assert.equal(compare.detect('서울대 연세대 전과 비교').rest, '전과');
  assert.equal(compare.detect('여비 기준을 비교해줘 서울대').rest, '여비 기준');
});

check('주제가 두 글자에 못 미치면 서버를 부르지 않는다', () => {
  assert.equal(compare.TOPIC_MIN, 2);
  for (const query of ['타대학은 어때?', '서울대', '서울대 비교', '서울대와 비교해줘', '타대학 비교', '다른 대학은 어떻게 해']) {
    const found = compare.detect(query);
    assert.equal(found.compare, true, query);
    assert.equal(found.topic, '', query);
    assert.equal(compare.plan(found), null, query);
  }
  assert.equal(compare.plan({ compare: true, topic: '전', universities: ['snu'], indexed: false }), null);
  assert.equal(compare.plan({ compare: true, topic: ' 학 ', universities: [], indexed: false }), null);
  assert.equal(compare.plan({ compare: true, topic: '전과', universities: ['snu'], indexed: false }).args.topic, '전과');
  // 묻는 말은 주제가 아니다.
  assert.equal(compare.detect('서울대 도서관 이용 알려줘').topic, '도서관 이용');
});

// 레드팀 재검수(2026-12-02, 0.1.5) 신규 2: 낱말 속의 비교·차이·대조와 서술문.
check('비교·차이·대조는 혼자 선 낱말일 때만 비교를 청하는 말이다', () => {
  const inside = ['대학별 비교과 프로그램 운영', '타대학 비교과 이수 인정', '타대학 비교법 연구 지원', '대학별 차이나는 등록금 책정', '타대학 대조군 연구 참여'];
  for (const query of inside) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered], [false, true], query);
    assert.equal(compare.plan(found), null, query);
  }
  // 낱말 속의 비교는 주제에서도 지우지 않는다.
  assert.equal(compare.detect('대학별 비교과 프로그램 운영').rest, '비교과 프로그램 운영');
  assert.equal(compare.detect('타대학 비교법 연구 지원').rest, '비교법 연구 지원');
  assert.equal(compare.detect('서울대 비교과 프로그램 운영 비교').topic, '비교과 프로그램 운영');
  // 혼자 선 낱말이면 전처럼 비교다. 뒤에 해·하면·를·가·점·표가 붙어도 된다.
  const asked = [
    ['타대학 위임전결 비교', '위임전결'], ['타대학 위임전결 비교표', '위임전결'], ['타대학 여비 비교해줘', '여비'], ['타대학과 여비 비교하면', '여비'],
    ['타대학과 여비 기준 차이', '여비'], ['타대학과 여비 기준 차이가 뭐야', '여비'], ['타대학 학생 도서관 이용 차이', '학생 도서관 이용'],
    ['대학별 등록금 반환 대조', '등록금 반환'], ['대학별 등록금 반환 차이점', '등록금 반환'],
  ];
  for (const [query, topic] of asked) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered, found.topic], [true, false, topic], query);
    assert.equal(compare.plan(found).tool, 'compare_university_topic', query);
  }
});

// 재검수 후속의 P2: 비교에 말을 붙여 쓴 요청.
check('비교·차이·대조에 청하는 말을 붙여 써도 비교다', () => {
  const joined = [
    ['타대학 여비 비교분석', '여비'], ['타대학 등록금 비교검토', '등록금'], ['타대학 장학금 비교자료', '장학금'], ['타대학 등록금 비교현황', '등록금'],
    ['타대학 위임전결 비교분석', '위임전결'], ['타대학 겸직 허가 비교조사', '겸직'], ['타대학 여비 비교바랍니다', '여비'], ['타대학 여비 비교바람', '여비'],
    ['타대학 여비 비교요청', '여비'], ['타대학 여비 비교부탁', '여비'], ['타대학 여비 비교좀', '여비'], ['타대학 여비 비교좀 해줘', '여비'],
    ['타대학 여비 비교요', '여비'], ['타대학 여비 비교까지 해줘', '여비'], ['타대학 여비 비교로 보여줘', '여비'], ['타대학 여비 비교가능해?', '여비'],
    ['타대학 여비와 비교되나', '여비'], ['타대학 여비 차이분석', '여비'], ['타대학 여비 차이점알려줘', '여비'], ['타대학 여비 대조검토', '여비'],
    ['대학별 등록금 비교분석', '등록금'], ['대학별 수당 비교분석 자료', '수당 자료'], ['다른 대학 여비 비교분석', '여비'],
    ['대학별 도서관 이용 시간 비교분석', '도서관 이용 시간'], ['대학별 도서관 이용 시간 비교검토해 주세요', '도서관 이용 시간'],
  ];
  for (const [query, topic] of joined) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered], [true, false], query);
    assert.equal(compare.plan(found).tool, 'compare_university_topic', query);
    if (topic !== null) assert.equal(found.topic, topic, query);
    assert.doesNotMatch(found.topic, /비교|차이|대조/, query);
  }
  assert.deepEqual(compare.detect('서울대 여비 비교분석').universities, ['snu']);
  // 청하는 말만 붙여 쓰고 주제가 없으면 서버를 부르지 않는다.
  assert.equal(compare.plan(compare.detect('타대학 비교바랍니다')), null);
});

check('낱말의 일부인 비교견적과 원인을 말하는 차이로는 비교를 청하지 않는다', () => {
  // 비교견적은 견적을 여럿 받는 구매 절차의 이름이다. 낱말을 남긴 채 동국대 규정을 찾고 단추를 둔다.
  for (const [query, rest] of [['타대학 비교견적 절차', '비교견적 절차'], ['대학별 비교대상 선정', '비교대상 선정'], ['타대학 학점 차이로 인한 불이익', '학점 차이로 인한 불이익']]) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered], [false, true], query);
    assert.equal(found.rest, rest, query);
  }
  // 비교를 따로 청하면 낱말을 남긴 주제로 비교한다.
  const asked = compare.detect('타대학 비교견적 기준 비교');
  assert.deepEqual([asked.compare, asked.topic], [true, '비교견적 기준']);
});

check('"타대학은 …한다"처럼 서술하는 문장은 조사만으로 비교로 보지 않는다', () => {
  for (const query of ['타대학은 학점교류 협정에 따라 인정한다', '타대학도 포함하여 학점을 인정한다', '다른 대학은 별도의 규정으로 정하고 있다.', '타대학에서는 학점을 인정하지 않습니다']) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered], [false, true], query);
    assert.equal(compare.plan(found), null, query);
  }
  // 묻는 문장은 전처럼 조사만으로도 비교다.
  for (const query of ['다른 대학은 회의비를 어떻게 정하나', '다른 대학은 여비를 얼마 주나', '타대학도 겸직 허가가 필요한가', '타대학은 장학금 지급 기준이 어떻게 되나']) {
    const found = compare.detect(query);
    assert.deepEqual([found.compare, found.offered], [true, false], query);
    assert.equal(compare.plan(found).tool, 'compare_university_topic', query);
  }
  // 서술문이라도 비교를 청하는 낱말이 있으면 비교다.
  assert.equal(compare.detect('타대학과 여비 기준을 비교한다').compare, true);
});

// 재검수 신규 3: 주제 없는 되묻기.
check('묻는 말만 남으면 주제가 없다: 서버를 부르지 않는다', () => {
  for (const query of ['타대학은 얼마야?', '타대학도 그래?', '다른 대학은 몇 학점이야', '대학별 차이', '타대학은 있어?', '타대학은 없어?', '타대학은 얼마 줘?', '타대학도 되나요?', '타대학은 몇 개야', '타대학 대조']) {
    const found = compare.detect(query);
    assert.equal(found.compare, true, query);
    assert.equal(found.topic, '', query);
    assert.equal(compare.plan(found), null, query);
  }
  // 한 글자짜리 말이나 어떻게 하는지만 이르는 말만 남아도 주제가 아니다.
  for (const query of ['타대학은 더 줘?', '타대학은 다르게 해?', '타대학도 마찬가지야?', '다른 대학도 가능해?', '타대학도 똑같아?']) {
    assert.equal(compare.plan(compare.detect(query)), null, query);
  }
  // 그런 말도 주제 곁에서는 주제에 남는다.
  assert.equal(compare.detect('타대학도 겸직 가능 여부를 심사하나').rest, '겸직 가능 여부를 심사하나');
  assert.equal(compare.detect('서울대는 휴학 가능 기간이 얼마야').topic, '휴학 가능 기간이');
  assert.equal(compare.detect('타대학과 비교와 대조').topic, '');
  // 차이·대조도 비교처럼 주제에서 뺀다.
  assert.equal(compare.detect('타대학과 여비 기준 차이').rest, '여비 기준');
  assert.equal(compare.detect('서울대와 등록금 차이점').topic, '등록금');
  assert.equal(compare.detect('서울대와 학칙 대조표').topic, '학칙');
  // 주제가 있으면 묻는 말을 덜어 내고 그 주제로 본다.
  assert.equal(compare.detect('타대학과 졸업학점이 몇 학점인지 비교').topic, '졸업학점이');
  assert.equal(compare.detect('서울대는 도서관을 어떻게 운영해').topic, '도서관을 운영해');
  assert.equal(compare.detect('다른 대학은 여비를 얼마 주나').topic, '여비');
  // "타대학은요?"에는 단추로 권할 주제도 없다.
  const bare = compare.detect('타대학은요?');
  assert.deepEqual([bare.compare, bare.offered, bare.rest, bare.topic], [false, true, '', '']);
  assert.equal(compare.plan({ ...bare, compare: true }), null);
});

// 재검수 신규 4: 타대학 낱말을 남긴 동국대 검색이 0건일 때 다시 찾을 말.
check('동국대 검색이 0건이면 타대학 낱말을 뺀 말로 한 번 더 찾는다', () => {
  const cases = [
    ['타대학 교류학생 등록금 납부', '교류학생 등록금 납부', '타대학'],
    ['타교생 수강신청 허용 범위', '수강신청 허용 범위', '타교생'],
    ['국내 타대학 학점교류 신청 자격', '국내 학점교류 신청 자격', '타대학'],
    ['여러 대학 연합 동아리 지원', '연합 동아리 지원', '여러 대학'],
    ['타 대학 강의 겸직 허가', '강의 겸직 허가', '타 대학'],
    ['타대학은 학점교류 협정에 따라 인정한다', '학점교류 협정에 따라 인정한다', '타대학'],
  ];
  for (const [query, again, word] of cases) {
    const found = compare.detect(query);
    assert.deepEqual(compare.withoutOthers(found, query), { query: again, word }, query);
    // 실패 화면에 둘 단추도 같은 주제로 등록 대학 전체를 본다.
    assert.equal(compare.plan({ ...found, compare: true }).tool, 'compare_university_topic', query);
  }
  // 비교로 간 질문, 타대학 낱말이 없는 질문, 뺄 것이 없는 질문은 다시 찾지 않는다.
  assert.equal(compare.withoutOthers(compare.detect('타대학 위임전결 비교'), '타대학 위임전결 비교'), null);
  assert.equal(compare.withoutOthers(compare.detect('국내 출장 숙박비'), '국내 출장 숙박비'), null);
  assert.equal(compare.withoutOthers(compare.detect('단과대학별 교원 정원'), '단과대학별 교원 정원'), null);
  assert.equal(compare.withoutOthers(compare.detect('타대학은요?'), '타대학은요?'), null);
  // 주제가 남지 않는 말도 다시 찾지 않는다. 단추를 두는 조건과 같다.
  const vague = compare.detect('다른 대학은 어떻게 하는지 궁금합니다');
  assert.deepEqual([vague.compare, vague.offered, vague.topic], [false, true, '']);
  assert.equal(compare.withoutOthers(vague, '다른 대학은 어떻게 하는지 궁금합니다'), null);
  assert.equal(compare.plan(compare.detect('다른 대학은 어떻게 하는지?')), null);
  assert.equal(compare.withoutOthers(compare.detect('타대학 법'), '타대학 법'), null);
  assert.equal(compare.withoutOthers(null, '타대학'), null);
  // "타교생"의 생은 낱말 끝일 때만 함께 뺀다.
  assert.equal(compare.detect('타교생은 수강신청을 할 수 있나').word, '타교생');
  assert.equal(compare.detect('타교생활 안내').word, '타교');
});

check('"타대학"처럼 이름 없이 물으면 등록된 대학 전체를 한 번에 본다', () => {
  for (const query of ['타대학 위임전결 금액 비교', '다른 대학은 회의비를 어떻게 정하나', '대학별 겸직 허가 기준 비교']) {
    const found = compare.detect(query);
    assert.equal(found.compare, true, query);
    assert.equal(found.others, true, query);
    const step = compare.plan(found);
    assert.equal(step.tool, 'compare_university_topic', query);
    assert.equal(step.args.universities, undefined, query);
    assert.equal(topicServer.validateTopicArguments(step.args), null, query);
  }
  assert.equal(compare.detect('타대학 위임전결 금액 비교').topic, '위임전결');
  assert.equal(compare.detect('다른 대학은 회의비를 어떻게 정하나').topic, '회의비');
});

check('전결·계약 금액은 대학 이름이 있어도 금액과 별표를 주는 도구로 보낸다', () => {
  const found = compare.detect('연세대학교와 고려대학교의 팀장 전결 금액');
  assert.deepEqual(found.universities, ['yonsei', 'korea']);
  assert.equal(found.rest, '팀장 전결 금액');
  const step = compare.plan(found);
  assert.deepEqual(step, { tool: 'compare_university_topic', args: { topic: '위임전결', universities: ['yonsei', 'korea'] } });
  assert.equal(topicServer.validateTopicArguments(step.args), null);
  assert.equal(compare.plan(compare.detect('성균관대 수의계약 기준')).args.topic, '계약 금액');
  assert.equal(compare.detect('서강대 전결권 범위').topic, '결재권한');
});

check('패널이 짧은 이름으로 보내는 주제는 서버가 아는 주제다', () => {
  for (const entry of compare.TOPICS.filter(item => item.indexed)) assert.ok(topicServer.resolveProfile(entry.topic), entry.topic);
  const framed = Object.keys(server.TOPICS);
  for (const topic of ['여비', '겸직', '연구비', '등록금 반환', '퇴직급여', '근로장학', '장학금']) {
    assert.ok(framed.includes(topic), topic);
    assert.ok(compare.TOPICS.some(entry => entry.topic === topic && !entry.indexed), topic);
  }
});

check('여섯 곳 이상을 들면 한 번에 여러 대학을 보는 도구로 보낸다', () => {
  const found = compare.detect('서울대 건국대 연세대 고려대 한양대 중앙대 여비');
  assert.equal(found.universities.length, 6);
  const step = compare.plan(found);
  assert.equal(step.tool, 'compare_university_topic');
  assert.deepEqual(step.args.universities, ['snu', 'konkuk', 'yonsei', 'korea', 'hanyang', 'cau']);
  assert.equal(topicServer.validateTopicArguments(step.args), null);
});

check('서울시립대는 서울대나 시립대 둘로 세지 않고, 동국대는 주제에서 뺀다', () => {
  const found = compare.detect('동국대랑 서울시립대 겸직 규정 비교해 주세요');
  assert.deepEqual(found.universities, ['uos']);
  assert.equal(found.rest, '겸직 규정');
  assert.equal(found.topic, '겸직');
  assert.deepEqual(compare.detect('서울대학교와 서울시립대학교 장학금').universities, ['snu', 'uos']);
  assert.deepEqual(compare.detect('이화여대 숙명여대 근로장학').universities, ['ewha', 'sookmyung']);
});

check('주제 없이 대학만 적으면 서버를 부르지 않는다', () => {
  const found = compare.detect('서울대와 비교해줘');
  assert.equal(found.compare, true);
  assert.equal(found.topic, '');
  assert.equal(compare.plan(found), null);
});

check('사전에 없는 주제는 남은 말을 100자까지 그대로 보낸다', () => {
  const found = compare.detect(`한양대 ${'가'.repeat(150)}`);
  assert.equal(found.topic.length, 100);
  const step = compare.plan(found);
  assert.equal(server.validateArguments(step.args), null);
  assert.equal(compare.detect('세종대 교원 안식년 기준').topic, '교원 안식년 기준');
});

check('조문 비교 응답: 대학마다 규정 이름, 조문 여러 개, 원문 링크', () => {
  const parsed = parse.parseToolResult(rulesAnswer);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.kind, 'comparison');
  const { comparison } = parsed;
  assert.equal(comparison.topic, '여비');
  assert.equal(comparison.frame, '교직원 출장 여비 지급');
  assert.deepEqual(comparison.schools.map(school => school.name), ['동국대학교', '서울대학교', '건국대학교', '연세대학교']);
  for (const school of comparison.schools) {
    assert.equal(school.state, 'found', school.name);
    assert.equal(school.items.length, 3, school.name);
    assert.ok(school.ruleName, school.name);
    for (const item of school.items) {
      assert.match(item.label, /^제\d+조(?:의\d+)?$/, school.name);
      assert.ok(item.title, school.name);
      assert.equal(item.text.startsWith('###'), false);
      assert.match(item.url, /^https:\/\//);
    }
  }
  const snu = comparison.schools[1];
  assert.equal(snu.ruleName, '서울대학교 여비 규정');
  assert.deepEqual(snu.items.map(item => item.label), ['제6조', '제2조', '제13조']);
  assert.equal(snu.items[2].title, '일비·숙박비·식비의 지급');
  // 제목 줄에 이어 적힌 첫 항(①)도 본문에 들어 있다.
  assert.match(snu.items[2].text, /^① 국내외 여행자의/);
  assert.equal(snu.partial, true);
  // 조문 번호를 띄어 쓴 대학도 같은 꼴로 읽는다("제 7 조의3").
  assert.ok(comparison.schools[2].items.some(item => item.label === '제7조의3'));
});

check('주제 일괄 비교 응답: 금액 원문과 별표에서 읽은 행', () => {
  const parsed = parse.parseToolResult(topicAnswer);
  assert.equal(parsed.kind, 'comparison');
  const { comparison } = parsed;
  assert.equal(comparison.tool, 'compare_university_topic');
  assert.equal(comparison.stored, true);
  const [dongguk, snu, konkuk] = comparison.schools;
  assert.equal(dongguk.ruleName, '위임전결규정');
  assert.equal(dongguk.appendixRows.length, 3);
  assert.deepEqual(dongguk.appendixRows[0], { matter: '책정예산내 사업시행 > ① 1천만원 이하', mark: '표시 ● (전결권자 > 실․팀장)', meaning: '전결 · 머리칸 기준', citation: '별표' });
  assert.ok(dongguk.amounts.includes('1천만원 이하'));
  assert.match(dongguk.note, /머리칸 기준/);
  assert.equal(snu.appendixRows.length, 3);
  assert.match(snu.appendixRows[0].mark, /과·팀·센터장/);
  assert.equal(konkuk.appendixRows.length, 0);
  assert.equal(konkuk.items[0].label, '제12조');
});

check('찾지 못한 대학, 조회에 실패한 대학, 등록되지 않은 대학을 구분한다', () => {
  const rows = [
    { university: 'korea', name: '고려대학교', status: '자료 없음', note: '공개 목록에서 찾지 못했습니다.' },
    { university: 'ewha', name: '이화여자대학교', status: 'unavailable', code: 'UPSTREAM_UNAVAILABLE' },
    { university: 'abc', name: null, status: 'unsupported' },
    { university: 'mju', name: '명지대학교', status: '처음 보는 상태' },
  ];
  const { schools } = parse.parseToolResult(answer({ ok: true, tool: 'compare_university_topic', data: { topic: '위임전결', rows } })).comparison;
  assert.deepEqual(schools.map(school => school.state), ['none', 'failed', 'unsupported', 'failed']);
  assert.equal(schools[0].note, '공개 목록에서 찾지 못했습니다.');
  assert.equal(schools[1].code, 'UPSTREAM_UNAVAILABLE');
  assert.equal(schools[2].name, 'abc');
  assert.ok(schools.every(school => school.items.length === 0));
  const columns = [
    { university: 'snu', name: '서울대학교', status: 'no_match_in_scope', articles: [] },
    { university: 'cau', name: '중앙대학교', status: 'unavailable', code: 'TOTAL_TIMEOUT', notice: '시간 안에 읽지 못했습니다.', articles: [] },
  ];
  const second = parse.parseToolResult(answer({ ok: true, tool: 'compare_university_rules', data: { topic: '여비', columns } })).comparison.schools;
  assert.deepEqual(second.map(school => [school.state, school.code, school.note]), [['none', '', ''], ['failed', 'TOTAL_TIMEOUT', '시간 안에 읽지 못했습니다.']]);
});

check('비교 도구가 꺼져 있거나 인자가 틀리면 서버의 안내를 그대로 전한다', () => {
  const parsed = parse.parseToolResult(answer({ ok: false, tool: 'compare_university_topic', error: { code: 'NOT_CONFIGURED', message: '서버 운영자가 타대학 비교를 꺼 두었습니다.', hint: '동국대 규정 조회 도구는 그대로 쓸 수 있습니다.' } }));
  assert.equal(parsed.ok, false);
  assert.equal(parsed.code, 'NOT_CONFIGURED');
  assert.match(parsed.hint, /그대로 쓸 수/);
});

check('타대학 원문 링크는 웹 주소일 때만 링크로 만든다', () => {
  assert.equal(parse.externalLink('https://rules.yonsei.ac.kr/regulations/abc'), 'https://rules.yonsei.ac.kr/regulations/abc');
  assert.match(parse.externalLink('https://www.law.go.kr/행정규칙/서울대학교여비규정/(2559,20250109)'), /^https:\/\/www\.law\.go\.kr\/%ED/);
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'https://user:pw@evil.example/', '//evil.example', '', null]) {
    assert.equal(parse.externalLink(bad), '', String(bad));
  }
  const rows = [{ university: 'snu', name: '서울대학교', status: 'quoted', ruleName: '규정', article: '제1조', quote: '### 제1조(목적) 예시', url: 'javascript:alert(1)' }];
  const { schools } = parse.parseToolResult(answer({ ok: true, tool: 'compare_university_topic', data: { topic: '여비', rows } })).comparison;
  assert.equal(schools[0].items[0].url, '');
  // 동국대 규정 링크의 기준은 그대로다.
  assert.equal(parse.ruleLink('https://rules.yonsei.ac.kr/regulations/abc'), '');
});

check('조문이 가리키는 별표를 전문에서 골라낸다', () => {
  const travel = snapshot.rules.find(rule => rule.lawId === 184 && rule.appendixMarkdown);
  const fullText = [
    '### 제7조(운임의 지급)',
    '① 국내출장에 대하여는 [별표 1]의 국내 여비지급 구분표에 따라 지급한다.',
    '② 국외출장에 대하여는 [별표 2] 및 [별표 3]의 국외 여비지급 구분표에 따른다.',
    '',
    travel.appendixMarkdown,
    '',
    '[별표 2] 국외 여비지급 구분표',
    '',
    '(단위 : US$)',
    '',
    '<별표 3> 국가 및 도시별 등급 구분표',
    '',
    '가 등급: 예시',
  ].join('\n');
  const sections = parse.splitExcerpt(fullText);
  const article = sections.find(section => section.label === '제7조');
  assert.deepEqual(parse.annexRefs(article.text), ['1', '2', '3']);
  const found = parse.annexSections(sections, parse.annexRefs(article.text));
  assert.deepEqual(found.map(section => parse.annexKey(section.label)), ['1', '2', '3']);
  assert.match(found[0].text, /\| 행 \| 열 \| 행 병합 \| 열 병합 \| 내용 \|/);
  assert.deepEqual(parse.annexSections(sections, ['2']).map(section => section.title), ['국외 여비지급 구분표']);
  assert.deepEqual(parse.annexSections(sections, ['9']), []);
  // 조문은 별표가 아니다. 본문에 "별표"라는 말이 있어도 별표 블록으로 세지 않는다.
  assert.equal(parse.annexSections(sections, ['1', '2', '3']).some(section => section.label === '제7조'), false);
});

check('별표 번호 읽기: 붙여 쓴 번호, "의" 번호, 번호 없는 별표', () => {
  assert.equal(parse.annexKey('[별표 1]'), '1');
  assert.equal(parse.annexKey('<별표1의2>'), '1의2');
  assert.equal(parse.annexKey('〔별표 3의 2〕'), '3의2');
  assert.equal(parse.annexKey('[별표]'), '');
  assert.equal(parse.annexKey('제7조'), null);
  assert.deepEqual(parse.annexRefs('별표와 같다. 별표 1의2, [별표1의2], 별 표 4'), ['', '1의2', '4']);
  const one = parse.splitExcerpt('### 제2조(전결)\n별표와 같다.\n\n[별표] 전결사항\n\n| 구분 | 금액 |');
  assert.deepEqual(parse.annexSections(one, parse.annexRefs(one[0].text)).map(section => section.label), ['[별표]']);
  const two = parse.splitExcerpt('[별표 1] 가\n\n내용\n\n[별표 2] 나\n\n내용');
  assert.deepEqual(parse.annexSections(two, ['']), []);
});

check('규정 전문 응답: 이어 받을 쪽이 있을 때만 다음 인자를 준다', () => {
  const page = (coverage) => parse.parseToolResult(answer({ ok: true, tool: 'get_rule_full_text', data: { lawId: 184, historyId: 3856, sourceUrl: 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=184&SEQ_HISTORY=3856', contentMarkdown: '### 제1조(목적) 예시', textCoverage: coverage } }));
  const last = page({ hasMore: false, nextCursor: null, nextArguments: null });
  assert.equal(last.kind, 'fulltext');
  assert.equal(last.fullText.next, null);
  assert.equal(last.fullText.lawId, 184);
  assert.equal(last.fullText.markdown, '### 제1조(목적) 예시');
  const more = page({ hasMore: true, nextArguments: { law_id: 184, history_id: 3856, max_chars: 60000, cursor: 'abc', other: 'x' } });
  assert.deepEqual(more.fullText.next, { law_id: 184, history_id: 3856, max_chars: 60000, cursor: 'abc' });
  assert.equal(page({ hasMore: true, nextArguments: { law_id: 184 } }).fullText.next, null);
  assert.equal(page({ hasMore: true, nextArguments: { law_id: 'x', cursor: 'abc' } }).fullText.next, null);
});

check('패널이 부를 수 있는 도구는 공개 규정 프로필의 도구뿐이다', () => {
  // 16개 전체 목록은 test-intent.js가 서버의 tools/list와 맞춰 본다.
  for (const name of ['lookup_dongguk_rule', 'search_rule', 'get_rule_content', 'get_rule_full_text', 'compare_university_topic', 'compare_university_rules']) assert.ok(api.TOOLS.has(name), name);
  for (const name of ['review_finance_case', 'get_finance_context', 'get_finance_evidence', 'search_finance_handbook']) assert.equal(api.TOOLS.has(name), false, name);
  assert.deepEqual([...parse.PUBLIC_TOOLS].sort(), [...api.TOOLS].sort());
  assert.deepEqual(api.fullTextArguments({ lawId: 184, historyId: 3856 }), { law_id: 184, history_id: 3856, max_chars: 60000 });
  assert.deepEqual(api.fullTextArguments({ lawId: 184 }), { law_id: 184, max_chars: 60000 });
  assert.throws(() => api.fullTextArguments({ lawId: 0 }), /규정 번호/);
  for (const tool of ['get_finance_context', 'review_finance_case', 'search_finance_handbook', 'get_finance_evidence']) {
    assert.throws(() => api.buildRequest(tool, {}), /공개 규정 조회만/, tool);
  }
  const request = api.buildRequest('compare_university_topic', { topic: '위임전결' });
  assert.equal(request.init.headers.Authorization, undefined);
  assert.equal(request.init.credentials, 'omit');
});

check('패널 화면: 비교 흐름이 연결돼 있고, 조문 전체 보기는 같은 카드 안에서 펼치고 접는다', () => {
  const dir = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(dir, 'sidepanel.html'), 'utf8');
  assert.ok(html.indexOf('lib/compare.js') > 0 && html.indexOf('lib/compare.js') < html.indexOf('"sidepanel.js"'));
  const panel = fs.readFileSync(path.join(dir, 'sidepanel.js'), 'utf8');
  assert.match(panel, /compare\.detect\(/);
  assert.match(panel, /compare\.plan\(/);
  // 비교를 청하지 않은 질문은 보통 검색 뒤 단추로 권한다. 단추를 눌러야 타대학을 읽는다.
  assert.match(panel, /if \(wanted\?\.offered\) offerComparison\(normalized\.text, wanted\)/);
  assert.match(panel, /'타대학과 비교'/);
  // 동국대 검색이 0건이면 타대학 낱말을 빼고 한 번 더 찾고, 그렇게 찾았다고 적는다. 못 찾은 화면에도 단추를 둔다.
  assert.ok(panel.includes('foundNothing(result.parsed) ? compare.withoutOthers(wanted, normalized.text) : null'));
  assert.ok(panel.includes("const second = await callTool('lookup_dongguk_rule', api.lookupArguments(retry.query), seq);"));
  assert.ok(panel.includes('`${quotedObject(again.word)} 빼고 찾았습니다.`'));
  assert.ok(panel.includes('again = { ...retry, used: !foundNothing(second.parsed) };'));
  assert.ok(panel.includes('`${quotedObject(again.word)} 빼고 다시 찾아도 없었습니다.`'));
  assert.ok(panel.includes('if (wanted?.offered && foundNothing(result.parsed)) offerComparison(normalized.text, wanted, true);'));
  // 못 찾은 화면의 단추는 "찾지 못했습니다"라고 적는다.
  assert.ok(panel.includes('동국대 규정을 묻는 말로 보고 찾았으나 찾지 못했습니다.'));
  // 다시 찾는 것은 한 번뿐이다.
  assert.equal(panel.split('compare.withoutOthers(').length - 1, 1);
  assert.match(panel, /button\.addEventListener\('click', \(\) => runComparison\(queryText, asked\)\)/);
  // 비교할 때 동국대 조문 검색도 함께 부른다.
  assert.match(panel, /callTool\(step\.tool, step\.args, seq\)/);
  assert.match(panel, /callTool\('lookup_dongguk_rule', api\.lookupArguments\(wanted\.rest/);
  // 펼치기: 단추 하나가 펼침과 접힘을 오가고, 별도 조문 화면과 '검색 결과로' 단추는 없다.
  assert.match(panel, /aria-expanded/);
  assert.match(panel, /'접기'/);
  assert.doesNotMatch(panel, /renderArticleView|openArticle|검색 결과로/);
  assert.match(panel, /get_rule_full_text/);
  assert.doesNotMatch(panel, /innerHTML|insertAdjacentHTML|document\.write/);
  assert.doesNotMatch(panel, /get_finance|review_finance/);
});

console.log(`Extension comparison: ${passed} passed`);

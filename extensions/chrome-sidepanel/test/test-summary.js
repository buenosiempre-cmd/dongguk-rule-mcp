'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const summary = require('../lib/summary');
const compare = require('../lib/compare');
const parse = require('../lib/parse');
const rulesAnswer = require('./fixtures/compare-rules-travel-20261202.json');
const topicAnswer = require('./fixtures/compare-topic-delegation-20261202.json');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log(`  ok ${label}`);
}

const ASKED = '서울대 건국대 연세대와 비교해줘. 일반직원이 출장갔을때 여비 기준을';
const travel = parse.parseToolResult(rulesAnswer).comparison.schools;
const delegation = parse.parseToolResult(topicAnswer).comparison.schools;
const groupsOf = schools => schools.map(school => ({ key: school.key, name: school.name, items: school.items }));
const wordsOf = topic => compare.TOPICS.find(entry => entry.topic === topic).words;

function digestOf(schools, query, topic) {
  return summary.summarize(groupsOf(schools), query, wordsOf(topic));
}

check('요약의 모든 줄은 그 대학 조문 원문의 한 부분 그대로다', () => {
  for (const [schools, query, topic] of [[travel, compare.detect(ASKED).rest, '여비'], [delegation, '위임전결 금액', '위임전결']]) {
    const digest = digestOf(schools, query, topic);
    assert.equal(digest.groups.length, schools.length);
    digest.groups.forEach((group, index) => {
      const school = schools[index];
      assert.equal(group.name, school.name);
      for (const line of group.lines) {
        // 줄의 글자가 출처로 적힌 조문 본문 안에 글자 하나 다르지 않게 들어 있다.
        const from = school.items.filter(item => [item.ruleName, item.label].filter(Boolean).join(' ') === line.source);
        assert.ok(from.length > 0, `${school.name}: ${line.source}`);
        assert.ok(from.some(item => item.text.includes(line.text)), `${school.name}: ${line.text}`);
      }
    });
  }
});

check('대학마다 한 줄에서 세 줄이고, 규정에 적힌 순서대로 놓인다', () => {
  const digest = digestOf(travel, compare.detect(ASKED).rest, '여비');
  for (const group of digest.groups) {
    assert.ok(group.lines.length >= 1 && group.lines.length <= 3, `${group.name} ${group.lines.length}`);
    assert.equal(new Set(group.lines.map(line => line.text)).size, group.lines.length);
  }
  const snu = digest.groups[1];
  assert.deepEqual(snu.lines.map(line => line.source), ['서울대학교 여비 규정 제6조', '서울대학교 여비 규정 제13조', '서울대학교 여비 규정 제13조']);
  // 금액이 있는 별표를 가리키는 문장이 뽑힌다.
  assert.equal(snu.lines[1].text, '① 국내외 여행자의 일비·숙박비 및 식비는 별표 3과 별표 4에 따라 지급한다.');
});

check('질문의 낱말은 조문에 실제로 나오는 꼴로만 쓴다', () => {
  const corpus = travel.flatMap(school => school.items.map(item => item.text)).join('\n');
  assert.deepEqual(summary.keywordsOf('일반직원이 출장갔을때 여비 기준을', corpus), ['출장', '여비', '기준']);
  assert.deepEqual(summary.keywordsOf('', corpus), []);
  assert.deepEqual(summary.keywordsOf('가 나', corpus), []);
  // 조문에 없는 낱말은 버린다.
  assert.deepEqual(summary.keywordsOf('블록체인 가상자산', corpus), []);
});

check('금액이 적힌 문장을 먼저 고른다', () => {
  const items = [{ ruleName: '여비규정', label: '제9조', text: '① 여비는 교직원에게 지급한다.\n② 숙박비는 1박에 120,000원을 한도로 한다.\n③ 일비는 출장 일수에 따라 지급한다.\n④ 식비는 하루 36,000원으로 한다.\n⑤ 운임은 실비로 한다.' }];
  const lines = summary.pick(items, { keywords: ['숙박비'], topicWords: ['여비', '출장'], max: 2 });
  assert.deepEqual(lines.map(line => line.text), ['② 숙박비는 1박에 120,000원을 한도로 한다.', '④ 식비는 하루 36,000원으로 한다.']);
  assert.ok(lines.every(line => line.source === '여비규정 제9조'));
});

check('삭제 표시, 개정 연혁, 표의 칸, 제목 줄은 요약에 넣지 않는다', () => {
  const body = [
    '여비규정',
    '① 숙박비의 지급 기준은 별표 1과 같다.(2005.6.27., 2024.8.27. 개정)',
    '② <2020.2.12. 삭제>',
    '③ 삭제 <2012.8.31.>',
    '[2026.3.13. 전문 개정]',
    '| 3 | 7 | 2 | 1 | 120,000원 |',
    '| 구분 | 숙박비 지급 기준 |',
  ].join('\n');
  assert.deepEqual(summary.sentencesOf(body), ['여비규정', '① 숙박비의 지급 기준은 별표 1과 같다.']);
  const lines = summary.pick([{ ruleName: '여비규정', label: '제7조', text: body }], { keywords: ['숙박비', '기준'], topicWords: ['여비'] });
  assert.deepEqual(lines.map(line => line.text), ['① 숙박비의 지급 기준은 별표 1과 같다.']);
  // 뽑힌 줄에는 개정 연혁 괄호가 따라오지 않지만, 여전히 원문의 한 부분이다.
  assert.ok(body.includes(lines[0].text));
});

check('맞는 문장이 없으면 줄이 없고, 화면과 복사에는 "해당 내용 없음"이 들어간다', () => {
  const groups = [{ key: 'x', name: '예시대학교', items: [{ ruleName: '학칙', label: '제1조', text: '이 학칙은 교육 목적을 정한다.' }] }, { key: 'y', name: '빈 대학교', items: [] }];
  const digest = summary.summarize(groups, '여비 기준', ['여비', '출장']);
  assert.deepEqual(digest.groups.map(group => group.lines), [[], []]);
  const bundle = summary.bundle('요약 — 여비 기준', digest.groups);
  assert.equal(bundle.text, '요약 — 여비 기준\n\n예시대학교\n- 해당 내용 없음\n\n빈 대학교\n- 해당 내용 없음');
  assert.equal(summary.NONE, '해당 내용 없음');
});

check('위임전결 비교: 별표에서 읽은 금액 칸이 그대로 요약에 온다', () => {
  const digest = digestOf(delegation, '위임전결 금액', '위임전결');
  assert.deepEqual(digest.groups[0].lines.map(line => [line.text, line.source]), [['① 1천만원 이하', '위임전결규정 별표']]);
  assert.equal(digest.groups[1].lines[0].text, '◦2천만원 이하');
  assert.match(digest.groups[2].lines[0].text, /500만원 이하의 예산집행/);
});

check('요약 복사: 대학 이름, 줄마다 출처, HTML에서는 글자로만', () => {
  const digest = digestOf(travel, compare.detect(ASKED).rest, '여비');
  const bundle = summary.bundle(`요약 — ${ASKED}`, digest.groups);
  const lines = bundle.text.split('\n');
  assert.equal(lines[0], `요약 — ${ASKED}`);
  assert.deepEqual(lines.filter(line => /대학교$/.test(line)), ['동국대학교', '서울대학교', '건국대학교', '연세대학교']);
  assert.ok(lines.includes('- ① 국내외 여행자의 일비·숙박비 및 식비는 별표 3과 별표 4에 따라 지급한다. (서울대학교 여비 규정 제13조)'));
  assert.equal((bundle.html.match(/<ul>/g) || []).length, 4);
  const odd = summary.bundle('<b>제목</b>', [{ name: 'A&B', lines: [{ text: '<script>x</script> 100원', source: '규정 "1"' }] }]);
  assert.doesNotMatch(odd.html, /<script|<b>제목/);
  assert.match(odd.html, /&lt;script&gt;x&lt;\/script&gt; 100원 \(규정 &quot;1&quot;\)/);
  // 대학 한 곳의 요약에는 이름 줄이 없다.
  assert.equal(summary.bundle('서울대학교 요약', [{ name: '', lines: digest.groups[1].lines }]).text.split('\n')[2].startsWith('- '), true);
});

check('대학 탭: 전체 목록이 먼저, 그다음 대학. 탭마다 보이는 부분이 정해져 있다', () => {
  const tabs = compare.tabsFor(travel);
  assert.deepEqual(tabs.map(tab => tab.label), ['전체 목록', '동국대', '서울대', '건국대', '연세대']);
  assert.deepEqual(tabs.map(tab => tab.key), ['all', 'dongguk', 'snu', 'konkuk', 'yonsei']);
  const parts = [
    { kind: 'summary-all', key: '' },
    ...travel.flatMap(school => [{ kind: 'back', key: school.key }, { kind: 'summary-school', key: school.key }, { kind: 'school', key: school.key }]),
    { kind: 'own', key: 'dongguk' },
  ];
  const shown = tab => parts.filter(part => compare.visibleIn(tab, part)).map(part => `${part.kind}:${part.key}`);
  // 전체 목록: 전체 요약, 모든 대학 카드, 동국대 조문 검색. 대학별 요약과 돌아가기는 없다.
  assert.deepEqual(shown('all'), ['summary-all:', 'school:dongguk', 'school:snu', 'school:konkuk', 'school:yonsei', 'own:dongguk']);
  // 대학 하나: 돌아가기, 그 대학 요약, 그 대학 카드만.
  assert.deepEqual(shown('snu'), ['back:snu', 'summary-school:snu', 'school:snu']);
  assert.deepEqual(shown('yonsei'), ['back:yonsei', 'summary-school:yonsei', 'school:yonsei']);
  // 동국대 탭에는 동국대 조문 검색 결과도 함께 보인다.
  assert.deepEqual(shown('dongguk'), ['back:dongguk', 'summary-school:dongguk', 'school:dongguk', 'own:dongguk']);
  assert.deepEqual(compare.tabsFor([{ key: 'korea', name: '고려대학교', state: 'none' }])[1], { key: 'korea', label: '고려대', state: 'none' });
});

check('패널 화면: 요약과 탭이 연결돼 있고, 탭을 바꿔도 다시 검색하지 않는다', () => {
  const dir = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(dir, 'sidepanel.html'), 'utf8');
  assert.ok(html.indexOf('lib/summary.js') > 0 && html.indexOf('lib/summary.js') < html.indexOf('"sidepanel.js"'));
  const panel = fs.readFileSync(path.join(dir, 'sidepanel.js'), 'utf8');
  assert.match(panel, /summary\.summarize\(/);
  assert.match(panel, /summary\.bundle\(/);
  assert.match(panel, /'요약 복사'/);
  assert.match(panel, /summary\.NONE/);
  assert.match(panel, /compare\.tabsFor\(/);
  assert.match(panel, /compare\.visibleIn\(key, part\)/);
  assert.match(panel, /'← 전체 목록으로'/);
  // 탭 전환은 보이기·숨기기뿐이다: select 안에서 서버를 부르거나 화면을 다시 그리지 않는다.
  const select = panel.slice(panel.indexOf('function select(key) {'), panel.indexOf('for (const tab of compare.tabsFor'));
  assert.ok(select.length > 0);
  assert.doesNotMatch(select, /callTool|fetchTool|replaceChildren|runSearch/);
  // 목록으로 돌아오면 보던 자리로 돌아간다.
  assert.match(select, /listScroll = window\.scrollY/);
  assert.match(select, /window\.scrollTo\(0, listScroll\)/);
  const css = fs.readFileSync(path.join(dir, 'sidepanel.css'), 'utf8');
  assert.match(css, /#view > \[hidden\] \{ display: none; \}/);
  assert.match(css, /\.tabs \{[^}]*flex-wrap: wrap/);
});

console.log(`Extension summary: ${passed} passed`);

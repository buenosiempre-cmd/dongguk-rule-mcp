'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const copy = require('../lib/copy');
const parse = require('../lib/parse');
const pack = require('../faq.json');
const rulesAnswer = require('./fixtures/compare-rules-travel-20261202.json');
const topicAnswer = require('./fixtures/compare-topic-delegation-20261202.json');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log(`  ok ${label}`);
}

const HEAD = ['| 행 | 열 | 행 병합 | 열 병합 | 내용 |', '| --- | --- | --- | --- | --- |'];
const travel = pack.entries.find(entry => entry.id === 'domestic-lodging').source;
// 저장된 발췌는 "[별표 1] 제목" 한 줄 뒤에 칸 목록이 온다.
const travelTable = travel.excerpt.split('\n').slice(2).join('\n');

check('동국대 조문 하나: 규정명, 조문 번호·제목, 개정일, 본문 순서로 한 묶음', () => {
  const bundle = copy.articleBundle(
    { label: '제9조', title: '일비 등의 지급', text: '① 일비는 따로 정할 수 있다.\n② 일비는 교통비를 포함한다.' },
    { ruleName: '여비규정', revisedAt: '2026.03.13' },
  );
  assert.equal(bundle.text, '「여비규정」 제9조(일비 등의 지급)\n개정 2026.03.13\n\n① 일비는 따로 정할 수 있다.\n② 일비는 교통비를 포함한다.');
  assert.equal(bundle.html, '<p><b>「여비규정」 제9조(일비 등의 지급)</b></p><p>개정 2026.03.13</p><p>① 일비는 따로 정할 수 있다.<br>② 일비는 교통비를 포함한다.</p>');
  // 동국대 카드에는 학교명과 원문 주소를 붙이지 않는다.
  assert.doesNotMatch(bundle.text, /원문:|동국대학교/);
});

check('펼친 전문: 조문 아래에 별표가 제목과 함께 이어지고, 표는 탭으로 나눈 줄이 된다', () => {
  const bundle = copy.articleBundle(
    { label: '제7조', title: '운임의 지급', text: '① 국내출장에 대하여는 [별표 1]의 국내 여비지급 구분표에 따라 지급한다.', annexes: [{ label: '[별표 1]', title: '국내 여비지급 구분표', text: travelTable }] },
    { ruleName: '여비규정', revisedAt: '2026.03.13' },
  );
  const lines = bundle.text.split('\n');
  assert.equal(lines[0], '「여비규정」 제7조(운임의 지급)');
  const at = lines.indexOf('[별표 1] 국내 여비지급 구분표');
  assert.ok(at > 0);
  const table = lines.slice(at + 2, at + 8);
  // 6행 8열. 병합된 칸의 글자는 첫 자리에 있고 덮인 자리는 비어 있어 모든 줄의 칸 수가 같다.
  assert.equal(table.length, 6);
  assert.ok(table.every(row => row.split('\t').length === 8), table.map(row => row.split('\t').length).join(','));
  assert.equal(table[0], '구분\t운 임\t\t\t\t일비\t숙박비\t식비');
  assert.equal(table[1], '\t철도\t선박\t버스\t항공\t\t\t');
  assert.equal(table[2], '총장, 부총장\t1등급\t1등급\t1등급\tBusi.C\t20,000원\t실비\t36,000원 (1일) 12,000원 (1식)');
  assert.equal(table[4].split('\t')[6], '120,000원');
  // 화면에 없는 자리 숫자 머리칸은 복사되지 않는다.
  assert.doesNotMatch(bundle.text, /행 병합|열 병합/);
});

check('같은 내용의 HTML에는 병합이 살아 있는 표가 들어간다', () => {
  const { html } = copy.articleBundle(
    { label: '제7조', title: '운임의 지급', text: '본문', annexes: [{ label: '[별표 1]', title: '국내 여비지급 구분표', text: travelTable }] },
    { ruleName: '여비규정', revisedAt: '2026.03.13' },
  );
  assert.equal((html.match(/<table/g) || []).length, 1);
  assert.equal((html.match(/<tr>/g) || []).length, 6);
  assert.match(html, /<th rowspan="2">구분<\/th><th colspan="4">운 임<\/th>/);
  assert.match(html, /<td rowspan="4">20,000원<\/td>/);
  assert.match(html, /<td rowspan="4">36,000원<br>\(1일\)<br>12,000원<br>\(1식\)<\/td>/);
  assert.match(html, /<p><b>\[별표 1\] 국내 여비지급 구분표<\/b><\/p>/);
});

check('본문과 칸의 글자는 HTML에서 글자로만 들어간다', () => {
  const { html, text } = copy.articleBundle(
    { label: '제1조', title: '<b>제목</b>', text: `<script>alert(1)</script> & "따옴표"\n\n${HEAD.join('\n')}\n| 1 | 1 | 1 | 1 | <img src=x onerror=alert(1)> |` },
    { ruleName: 'A&B 규정', url: 'https://example.ac.kr/?a=1&b="2"' },
  );
  assert.doesNotMatch(html, /<script|<img|<b>제목/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt; &amp; &quot;따옴표&quot;/);
  assert.match(html, /<td>&lt;img src=x onerror=alert\(1\)&gt;<\/td>/);
  assert.match(html, /href="https:\/\/example\.ac\.kr\/\?a=1&amp;b=&quot;2&quot;"/);
  assert.match(text, /<script>alert\(1\)<\/script> & "따옴표"/);
});

check('칸 안의 탭과 줄바꿈은 한 칸으로 남는다', () => {
  const forms = copy.tableForms([...HEAD, '| 1 | 1 | 1 | 1 | 가<br>나 |', '| 1 | 2 | 1 | 1 | 다\t라 |']);
  assert.equal(forms.text, '가 나\t다 라');
  // 한 줄짜리 표에는 머리칸이 없다.
  assert.match(forms.html, /<tr><td>가<br>나<\/td>/);
});

check('보통 표와 자리를 못 읽은 표도 복사된다', () => {
  const plain = copy.tableForms(['| 구분 | 숙박비 |', '| --- | --- |', '| 팀원 | 120,000원 |']);
  assert.equal(plain.text, '구분\t숙박비\n팀원\t120,000원');
  assert.match(plain.html, /<tr><th>구분<\/th><th>숙박비<\/th><\/tr><tr><td>팀원<\/td><td>120,000원<\/td><\/tr>/);
  const rows = copy.tableForms([...HEAD, '| 1 | 1 | 1 | 1 | 구분 |', '| ? | ? | ? | ? | 자리 없는 칸 |']);
  assert.equal(rows.text, '1행: 구분\n자리 미상: 자리 없는 칸');
  assert.match(rows.html, /^<ul><li><b>1행<\/b> 구분<\/li>/);
  assert.deepEqual(copy.tableForms(HEAD), { text: '', html: '' });
});

check('타대학 조문 하나: 학교명과 원문 링크가 붙는다', () => {
  const snu = parse.parseToolResult(rulesAnswer).comparison.schools[1];
  const bundle = copy.articleBundle(snu.items[0], { school: snu.name, ruleName: snu.ruleName });
  const lines = bundle.text.split('\n');
  assert.equal(lines[0], '서울대학교 「서울대학교 여비 규정」 제6조(여비의 결제와 정산 등)');
  assert.equal(lines[1], '개정 2025.01.09 · 시행 2025-03-01');
  assert.match(lines[3], /^① 여행자는 출발 전에/);
  assert.match(lines[lines.length - 1], /^원문: https:\/\/www\.law\.go\.kr\//);
  assert.match(bundle.html, /<a href="https:\/\/www\.law\.go\.kr\/[^"]+">/);
});

check('타대학 카드 전체: 학교·규정·날짜는 한 번, 조문은 차례로, 끝에 원문 링크', () => {
  const snu = parse.parseToolResult(rulesAnswer).comparison.schools[1];
  const first = snu.items[0];
  const bundle = copy.cardBundle({ school: snu.name, ruleName: snu.ruleName, revisedAt: first.revisedAt, effectiveAt: first.effectiveAt, url: first.url, sameSource: true, parts: snu.items });
  const lines = bundle.text.split('\n');
  assert.equal(lines[0], '서울대학교 「서울대학교 여비 규정」');
  assert.equal(lines[1], '개정 2025.01.09 · 시행 2025-03-01');
  assert.deepEqual(lines.filter(line => /^제\d+조/.test(line)), ['제6조(여비의 결제와 정산 등)', '제2조(여비의 종류 및 용도)', '제13조(일비·숙박비·식비의 지급)']);
  assert.equal(bundle.text.split('서울대학교 여비 규정').length - 1, 1);
  assert.equal(bundle.text.split('원문: ').length - 1, 1);
  assert.match(lines[lines.length - 1], /^원문: https:\/\//);
  assert.equal((bundle.html.match(/<a href=/g) || []).length, 1);
});

check('한 카드에 규정이 여럿이면 조문마다 규정명·날짜·링크를 따로 붙인다', () => {
  const bundle = copy.cardBundle({
    school: '예시대학교', ruleName: '여비규정', sameSource: false,
    parts: [
      { ruleName: '여비규정', label: '제3조', title: '종류', text: '가', revisedAt: '2026.01.01', url: 'https://a.example/1' },
      { ruleName: '출장세칙', label: '제5조', title: '정산', text: '나', revisedAt: '2025.05.05', effectiveAt: '2025-06-01', url: 'https://a.example/2' },
    ],
  });
  assert.equal(bundle.text, '예시대학교 「여비규정」\n\n제3조(종류)\n개정 2026.01.01\n\n가\n\n원문: https://a.example/1\n\n「출장세칙」 제5조(정산)\n개정 2025.05.05 · 시행 2025-06-01\n\n나\n\n원문: https://a.example/2');
});

check('전결 비교 카드: 별표에서 읽은 행도 함께 복사된다', () => {
  const dongguk = parse.parseToolResult(topicAnswer).comparison.schools[0];
  const first = dongguk.items[0];
  const bundle = copy.cardBundle({ school: dongguk.name, ruleName: dongguk.ruleName, revisedAt: first.revisedAt, effectiveAt: first.effectiveAt, url: first.url, sameSource: true, parts: dongguk.items, appendixRows: dongguk.appendixRows, amounts: dongguk.amounts });
  assert.match(bundle.text, /^동국대학교 「위임전결규정」\n/);
  assert.match(bundle.text, /\n별표에서 읽은 행\n- 책정예산내 사업시행 > ① 1천만원 이하 · 표시 ● \(전결권자 > 실․팀장\) · 전결 · 머리칸 기준\n/);
  assert.equal((bundle.text.match(/^- /gm) || []).length, 3);
  assert.match(bundle.html, /<p><b>별표에서 읽은 행<\/b><\/p><ul><li>/);
  // 별표 행이 없고 금액 문장만 있으면 금액을 적는다.
  const amounts = copy.cardBundle({ school: '예시대학교', ruleName: '규정', sameSource: true, parts: [], amounts: ['1천만원 이하', '2,000만원 이하'] });
  assert.match(amounts.text, /원문에 적힌 금액\n- 1천만원 이하\n- 2,000만원 이하$/);
});

check('별표만 있는 칸을 복사하면 별표 이름이 머리에 온다', () => {
  const bundle = copy.articleBundle({ label: '[별표 1]', title: '국내 여비지급 구분표', text: travelTable }, { ruleName: '여비규정', revisedAt: '2026.03.13' });
  assert.equal(bundle.text.split('\n')[0], '「여비규정」 [별표 1] 국내 여비지급 구분표');
  assert.equal(bundle.text.split('\n').filter(line => line.includes('\t')).length, 6);
});

check('제목 줄에 이어 적힌 첫 항을 잃지 않는다', () => {
  const schools = parse.parseToolResult(rulesAnswer).comparison.schools;
  const article = (school, label) => schools.find(item => item.name === school).items.find(item => item.label === label);
  assert.match(article('서울대학교', '제6조').text, /^① 여행자는 출발 전에 사전승인을 받아/);
  assert.match(article('서울대학교', '제13조').text, /^① 국내외 여행자의 일비·숙박비 및 식비는/);
  assert.match(article('건국대학교', '제13조').text, /^① 공용차량 이용/);
  // 제목이 따로 한 줄인 조문은 전과 같다.
  assert.match(article('동국대학교', '제3조').text, /^여비는 운임, 일비/);
});

check('패널 화면: 조문·카드 복사 단추가 글자와 HTML을 함께 쓰고, 복사 뒤 표시가 바뀐다', () => {
  const dir = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(dir, 'sidepanel.html'), 'utf8');
  assert.ok(html.indexOf('lib/copy.js') > html.indexOf('lib/table.js') && html.indexOf('lib/copy.js') < html.indexOf('"sidepanel.js"'));
  const panel = fs.readFileSync(path.join(dir, 'sidepanel.js'), 'utf8');
  assert.match(panel, /copy\.articleBundle\(/);
  assert.match(panel, /copy\.cardBundle\(/);
  assert.match(panel, /'조문 복사'/);
  assert.match(panel, /'카드 전체 복사'/);
  assert.match(panel, /'text\/plain': new Blob\(\[bundle\.text\]/);
  assert.match(panel, /'text\/html': new Blob\(\[bundle\.html\]/);
  assert.match(panel, /navigator\.clipboard\.writeText\(bundle\.text\)/);
  assert.match(panel, /'복사됨'/);
  // 펼친 조문이면 전문과 그 별표를 복사한다.
  assert.match(panel, /state\.open && state\.full|!state\.open \|\| !state\.full/);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.deepEqual(manifest.permissions, ['sidePanel', 'contextMenus', 'storage']);
});

check('단추 줄: 링크와 단추가 같은 모양·같은 높이로 가운데 맞춰지고, 조문 복사는 제목 오른쪽 작은 단추다', () => {
  const dir = path.join(__dirname, '..');
  const css = fs.readFileSync(path.join(dir, 'sidepanel.css'), 'utf8');
  const rule = selector => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at >= 0, selector);
    return css.slice(at, css.indexOf('}', at));
  };
  const row = rule('.actions');
  assert.match(row, /display: flex/);
  assert.match(row, /flex-wrap: wrap/);
  assert.match(row, /align-items: center/);
  assert.match(row, /gap: 8px/);
  // 링크(a)와 단추(.ghost)가 한 규칙을 함께 쓴다: 테두리, 안쪽 여백, 최소 높이, 줄 높이.
  const shared = rule('.actions a, .ghost');
  for (const part of ['display: inline-flex', 'align-items: center', 'min-height: 32px', 'padding: 6px 10px', 'border: 1px solid var(--line)', 'line-height: 1.2', 'box-sizing: border-box']) {
    assert.ok(shared.includes(part), part);
  }
  assert.match(rule('.article-head'), /justify-content: space-between/);
  assert.match(rule('.ghost.small'), /min-height: 26px/);
  const panel = fs.readFileSync(path.join(dir, 'sidepanel.js'), 'utf8');
  // 조문 복사는 조문 머리(.article-head)에 작은 단추로 들어가고, 조문 아래 단추 줄에는 넣지 않는다.
  assert.match(panel, /head\.appendChild\(copyButton\('조문 복사', build, true\)\)/);
  assert.equal((panel.match(/actions\.appendChild\(copyButton\('조문 복사'/g) || []).length, 1); // 자주 묻는 질문 카드의 아래 줄 하나뿐
  assert.equal((panel.match(/copyButton\('카드 전체 복사'/g) || []).length, 3); // 규정 카드, 타대학 카드, 도구 결과 카드
});

console.log(`Extension copy: ${passed} passed`);

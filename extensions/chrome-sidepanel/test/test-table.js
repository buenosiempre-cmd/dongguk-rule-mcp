'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const tables = require('../lib/table');
const pack = require('../faq.json');
const snapshot = require('../../../test/fixtures/dongguk-hwp-appendix-20261201.json');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log(`  ok ${label}`);
}

const HEAD = ['| 행 | 열 | 행 병합 | 열 병합 | 내용 |', '| --- | --- | --- | --- | --- |'];
const tableLines = text => text.split('\n').filter(tables.isTableLine);
const texts = row => row.map(cell => cell.text);

// 공용 서버가 여비규정 [별표 1]에 돌려준 칸 목록(2026-12-01 스냅샷).
const travel = snapshot.rules.find(rule => rule.lawId === 184 && rule.appendixMarkdown);

check('서버가 준 칸 목록에서 읽은 칸이 스냅샷의 칸과 같다', () => {
  const parsed = tables.parseCellList(tableLines(travel.appendixMarkdown));
  assert.equal(parsed.truncated, false);
  assert.deepEqual(parsed.unplaced, []);
  assert.equal(parsed.cells.length, travel.cells.length);
  for (const cell of travel.cells) {
    const got = parsed.cells.find(item => item.row === cell.row && item.col === cell.col);
    assert.ok(got, `${cell.row},${cell.col}`);
    assert.equal(got.rowSpan, cell.rowSpan);
    assert.equal(got.colSpan, cell.colSpan);
    assert.equal(got.text.replace(/\s+/g, ''), String(cell.text).replace(/<br\s*\/?>/gi, '').replace(/\s+/g, ''));
  }
});

check('여비규정 별표 1은 6행 8열 표로 복원되고 병합이 그대로다', () => {
  const model = tables.readTable(tableLines(travel.appendixMarkdown));
  assert.equal(model.kind, 'grid');
  assert.equal(model.rowCount, 6);
  assert.equal(model.colCount, 8);
  assert.equal(model.headerRows, 2);
  assert.equal(model.gaps, 0);
  assert.equal(model.truncated, false);
  // 머리 두 줄: 구분(2행) | 운 임(4열) | 일비 | 숙박비 | 식비, 그 아래 철도·선박·버스·항공.
  assert.deepEqual(texts(model.rows[0]), ['구분', '운 임', '일비', '숙박비', '식비']);
  assert.deepEqual(model.rows[0].map(cell => [cell.rowSpan, cell.colSpan]), [[2, 1], [1, 4], [2, 1], [2, 1], [2, 1]]);
  assert.deepEqual(texts(model.rows[1]), ['철도', '선박', '버스', '항공']);
  assert.ok(model.rows[0].concat(model.rows[1]).every(cell => cell.header));
  assert.ok(model.rows[2].every(cell => !cell.header));
  // 모든 칸이 한 번씩만 덮인다.
  const covered = model.rows.flat().reduce((sum, cell) => sum + cell.rowSpan * cell.colSpan, 0);
  assert.equal(covered, 6 * 8);
  // 일비 20,000원은 네 줄에 걸친 한 칸, 숙박비 120,000원은 5~6행 두 줄.
  const daily = model.rows[2].find(cell => cell.text === '20,000원');
  assert.equal(daily.rowSpan, 4);
  const lodging = model.rows[4].find(cell => cell.text === '120,000원');
  assert.equal(lodging.rowSpan, 2);
});

check('칸 안의 줄바꿈은 그 칸에 남는다', () => {
  const model = tables.readTable(tableLines(travel.appendixMarkdown));
  const meal = model.rows[2][model.rows[2].length - 1];
  assert.equal(meal.text, '36,000원\n(1일)\n12,000원\n(1식)');
  assert.equal(meal.rowSpan, 4);
  assert.match(model.rows[3][0].text, /^교무위원,\n부서장$/);
});

check('자주 묻는 질문에 저장한 발췌도 같은 표가 된다', () => {
  const entry = pack.entries.find(item => item.id === 'domestic-lodging');
  const parts = tables.blocks(entry.source.excerpt);
  assert.deepEqual(parts.map(part => part.type), ['text', 'table']);
  assert.equal(parts[0].text, '[별표 1] 국내 여비지급 구분표');
  const model = tables.readTable(parts[1].lines);
  assert.equal(model.kind, 'grid');
  assert.equal(`${model.rowCount}x${model.colCount}`, '6x8');
  assert.equal(model.gaps, 0);
  // 화면에 자리 숫자 머리칸이 남지 않는다.
  assert.ok(!model.rows.flat().some(cell => ['행', '열', '행 병합', '열 병합', '내용'].includes(cell.text)));
});

check('글과 표를 나누고, 글의 <br>만 줄바꿈으로 바꾼다', () => {
  const parts = tables.blocks(['첫 줄<br>둘째 줄', '', ...HEAD, '| 1 | 1 | 1 | 1 | 가<br>나 |', '', '표 뒤 문장'].join('\n'));
  assert.deepEqual(parts.map(part => part.type), ['text', 'table', 'text']);
  assert.equal(parts[0].text, '첫 줄\n둘째 줄');
  assert.equal(parts[1].lines.length, 3);
  assert.equal(tables.readTable(parts[1].lines).rows[0][0].text, '가\n나');
  assert.equal(parts[2].text, '표 뒤 문장');
});

check('"\\|"로 적힌 세로줄은 칸 안의 글자다', () => {
  const model = tables.readTable([...HEAD, '| 1 | 1 | 1 | 1 | A\\|B |', '| 1 | 2 | 1 | 1 | C |']);
  assert.deepEqual(texts(model.rows[0]), ['A|B', 'C']);
});

check('발췌가 줄 중간에서 끝나도 읽은 데까지 표로 만든다', () => {
  const cut = [...HEAD, '| 1 | 1 | 1 | 1 | 구분 |', '| 1 | 2 | 1 | 1 | 금액 |', '| 2 | 1 | 1 | 1 | 팀원 |', '| 2 | 2 | 1 | 1 | 120,00'];
  const model = tables.readTable(cut);
  assert.equal(model.kind, 'grid');
  assert.equal(model.truncated, true);
  assert.deepEqual(texts(model.rows[1]), ['팀원', '120,00']);
  // 자리 숫자 도중에 끊긴 줄은 버리고, 끊겼다는 표시만 남긴다.
  const numbers = tables.readTable([...HEAD, '| 1 | 1 | 1 | 1 | 구분 |', '| 2 | 1 | 1']);
  assert.equal(numbers.truncated, true);
  assert.equal(numbers.rowCount, 1);
});

check('발췌에 없는 칸은 빈칸으로 채워 열을 맞춘다', () => {
  // 2행 2열 칸이 발췌에 없다. 3열짜리 표의 2행은 팀원 | (빈칸) | 12,000원.
  const model = tables.readTable([...HEAD, '| 1 | 1 | 1 | 1 | 구분 |', '| 1 | 2 | 1 | 1 | 숙박비 |', '| 1 | 3 | 1 | 1 | 식비 |', '| 2 | 1 | 1 | 1 | 팀원 |', '| 2 | 3 | 1 | 1 | 12,000원 |']);
  assert.equal(model.kind, 'grid');
  assert.equal(model.gaps, 1);
  assert.deepEqual(model.rows[1].map(cell => [cell.text, cell.filler]), [['팀원', false], ['', true], ['12,000원', false]]);
});

check('발췌 밖으로 나가는 행 병합은 있는 행까지만 그린다', () => {
  const model = tables.readTable([...HEAD, '| 1 | 1 | 1 | 1 | 구분 |', '| 1 | 2 | 1 | 1 | 일비 |', '| 2 | 1 | 1 | 1 | 총장 |', '| 2 | 2 | 4 | 1 | 20,000원 |']);
  assert.equal(model.rowCount, 2);
  assert.equal(model.rows[1][1].rowSpan, 1);
});

check('자리를 읽지 못한 칸("?")이 있으면 행 단위 글로 적는다', () => {
  const model = tables.readTable([...HEAD, '| 1 | 1 | 1 | 1 | 구분 |', '| 1 | 2 | 1 | 1 | 금액 |', '| ? | ? | ? | ? | 자리 없는 칸 |']);
  assert.equal(model.kind, 'rows');
  assert.deepEqual(model.lines, [{ label: '1행', text: '구분 / 금액' }, { label: '자리 미상', text: '자리 없는 칸' }]);
});

check('두 칸이 같은 자리를 차지하면 표로 그리지 않는다', () => {
  const model = tables.readTable([...HEAD, '| 1 | 1 | 2 | 2 | 넓은 칸 |', '| 2 | 2 | 1 | 1 | 겹치는 칸 |']);
  assert.equal(model.kind, 'rows');
  assert.deepEqual(model.lines.map(line => line.label), ['1행', '2행']);
});

check('터무니없는 병합 숫자는 자리로 쓰지 않는다', () => {
  const model = tables.readTable([...HEAD, '| 1 | 1 | 99999 | 1 | 가 |', '| 1 | 2 | 1 | 0 | 나 |']);
  assert.equal(model.kind, 'rows');
  assert.deepEqual(model.lines, [{ label: '자리 미상', text: '가 / 나' }]);
  assert.equal(tables.layout([{ row: 400, col: 1, rowSpan: 1, colSpan: 1, text: 'x' }, { row: 1, col: 400, rowSpan: 1, colSpan: 1, text: 'y' }]), null);
});

check('칸 목록 머리만 있고 칸이 없으면 빈 표로 알린다', () => {
  assert.equal(tables.readTable(HEAD).kind, 'empty');
});

check('보통 Markdown 표는 전처럼 첫 줄을 머리칸으로 읽는다', () => {
  const model = tables.readTable(['| 구분 | 숙박비 |', '| --- | --- |', '| 팀원 | 120,000원<br>(상한) |']);
  assert.equal(model.kind, 'plain');
  assert.deepEqual(model.rows, [['구분', '숙박비'], ['팀원', '120,000원\n(상한)']]);
  // 머리칸 글자가 비슷해도 다섯 칸이 정확히 같아야 칸 목록이다.
  assert.equal(tables.readTable(['| 행 | 열 | 내용 |', '| --- | --- | --- |', '| 1 | 1 | 가 |']).kind, 'plain');
});

check('패널은 표 모듈을 화면 코드보다 먼저 불러오고 HTML 문자열로 그리지 않는다', () => {
  const dir = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(dir, 'sidepanel.html'), 'utf8');
  assert.ok(html.indexOf('lib/table.js') > 0 && html.indexOf('lib/table.js') < html.indexOf('"sidepanel.js"'));
  const panel = fs.readFileSync(path.join(dir, 'sidepanel.js'), 'utf8');
  assert.match(panel, /tables\.readTable\(/);
  assert.match(panel, /tables\.blocks\(/);
  assert.doesNotMatch(panel, /innerHTML|insertAdjacentHTML|document\.write/);
});

console.log(`Extension table: ${passed} passed`);

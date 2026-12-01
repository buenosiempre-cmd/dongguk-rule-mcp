'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const pack = require('../faq.json');
const { validate, matchFaq } = require('../lib/faq');
const { extractAppendices } = require('../../../src/appendices');
const sources = require('../../../test/fixtures/law-tool-scoring/sources.json');
const snapshot = require('../../../test/fixtures/dongguk-hwp-appendix-20261201.json');
const AMOUNT = /\d{1,3}(?:,\d{3})+\s*원|\d+\s*만원|\d+\s*원|\d+(?:\.\d+)?%/g;

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log('  ok ' + label);
}

function snapshotRule(lawId, historyId) {
  return snapshot.rules.find(item => item.lawId === lawId && item.historyId === historyId);
}

function snapshotText(rule) {
  return [rule?.appendixMarkdown, rule?.contentMarkdown].filter(Boolean).join('\n');
}

function storedText(entry) {
  const live = snapshotText(snapshotRule(entry.source.lawId, entry.source.historyId));
  const earlier = sources
    .filter(item => item.lawId === entry.source.lawId && item.historyId === entry.source.historyId)
    .map(item => item.markdown || '')
    .join('\n');
  return `${live}\n${earlier}`;
}

check('faq file is a versioned pack the panel can read', () => {
  const parsed = validate(pack);
  assert.equal(parsed.version, 1);
  assert.ok(parsed.entries.length >= 8 && parsed.entries.length <= 12);
  assert.equal(new Set(parsed.entries.map(entry => entry.id)).size, parsed.entries.length);
});

check('every excerpt is in the stored rule text and no won amount is invented', () => {
  for (const entry of pack.entries) {
    const text = storedText(entry);
    assert.ok(text.includes(entry.source.excerpt), entry.id);
    assert.ok(text.includes(entry.source.article), entry.id);
    if (entry.status === 'needs_check') assert.match(entry.answer, /확인 필요/, entry.id);
    if (entry.status === 'quoted') assert.doesNotMatch(entry.answer, /확인 필요/, entry.id);
    for (const amount of `${entry.answer}\n${entry.source.excerpt}`.match(AMOUNT) || []) {
      assert.ok(text.includes(amount.replace(/\s+/g, '')), entry.id + ' ' + amount);
    }
  }
});

check('국내 출장 금액은 HWP 별표 1 칸과 병합이 스냅샷과 같다', () => {
  const entry = pack.entries.find(item => item.id === 'domestic-lodging');
  const rule = snapshotRule(184, 3856);
  const cell = (row, col) => rule.cells.find(item => item.row === row && item.col === col);
  assert.equal(entry.status, 'quoted');
  assert.equal(rule.appendixHeading, '[별표 1] 국내 여비지급 구분표');
  for (const amount of ['20,000원', '120,000원', '36,000원', '12,000원', '실비']) {
    assert.ok(entry.answer.includes(amount), amount);
    assert.ok(rule.appendixMarkdown.includes(amount), amount);
  }
  assert.equal(cell(3, 6).text, '20,000원');
  assert.equal(cell(3, 6).rowSpan, 4);
  assert.equal(cell(3, 7).text, '실비');
  assert.equal(cell(3, 7).rowSpan, 2);
  assert.equal(cell(3, 1).text, '총장, 부총장');
  assert.match(cell(4, 1).text, /교무위원/);
  assert.match(cell(4, 1).text, /부서장/);
  assert.equal(cell(5, 7).text, '120,000원');
  assert.equal(cell(5, 7).rowSpan, 2);
  assert.match(cell(5, 1).text, /교원\(교수,부교수\)/);
  assert.match(cell(5, 1).text, /팀장\(센터,실,부 등의 장을 포함\)/);
  assert.match(cell(6, 1).text, /교원\(조교수 이하\)/);
  assert.match(cell(6, 1).text, /팀원\(일반직, 기술직, 학사운영직\)/);
  assert.equal(cell(3, 8).rowSpan, 4);
  assert.match(cell(3, 8).text, /36,000원/);
  assert.match(cell(3, 8).text, /12,000원\(1식\)|12,000원<br><br>\(1식\)/);
  assert.match(extractAppendices(rule.appendixMarkdown).map(item => item.key).join(','), /별표 1/);
});

check('회의비와 계약 기준 금액은 전문에도 없으면 확인 필요', () => {
  const meeting = snapshotRule(543, 3760);
  const contract = snapshotRule(180, 3758);
  assert.equal(meeting.contentMarkdown.includes('회의비 지급 기준은 예산편성지침으로 따로 정한다.'), true);
  assert.deepEqual(meeting.contentMarkdown.match(AMOUNT), null);
  assert.equal(pack.entries.find(item => item.id === 'meeting-fee').status, 'needs_check');
  const article = contract.contentMarkdown.split('### 제45조')[1].split('### 제46조')[0];
  assert.deepEqual(article.match(AMOUNT), null);
  assert.match(contract.contentMarkdown, /200만원 이하의 지불준비금/);
  const contractEntry = pack.entries.find(item => item.id === 'contract-principle');
  assert.equal(contractEntry.status, 'needs_check');
  assert.match(contractEntry.answer, /200만원 이하의 지불준비금/);
  assert.match(contractEntry.answer, /계약 기준 금액이 아닙니다/);
});

check('typed questions hit FAQ before a live search would be needed', () => {
  assert.equal(matchFaq(pack, '국내 출장 숙박비')[0].id, 'domestic-lodging');
  assert.equal(matchFaq(pack, '회의비 한도')[0].id, 'meeting-fee');
  assert.equal(matchFaq(pack, '수의계약 할 수 있는 기준')[0].id, 'contract-principle');
  assert.equal(matchFaq(pack, '업무용 차량으로 출장')[0].id, 'official-vehicle');
  assert.equal(matchFaq(pack, '출장목적경비')[0].id, 'trip-purpose');
  assert.deepEqual(matchFaq(pack, '위임전결 금액'), []);
  assert.deepEqual(matchFaq(pack, '안녕하세요'), []);
});

check('a broken server payload is ignored', () => {
  assert.equal(validate({ version: 1, entries: [{ id: 'x' }] }), null);
  assert.equal(validate({ version: '1', entries: [] }), null);
});

check('the released package carries the file that /faq serves', () => {
  // The server reads extensions/chrome-sidepanel/faq.json from its own package.
  // A release built without this folder would answer /faq with 404.
  const pkg = require('../../../package.json');
  assert.ok(pkg.files.includes('extensions/chrome-sidepanel/'), 'package.json files must list extensions/chrome-sidepanel/');
  const served = path.join(__dirname, '..', 'faq.json');
  assert.equal(fs.existsSync(served), true);
});

console.log(`Extension FAQ: ${passed} passed`);

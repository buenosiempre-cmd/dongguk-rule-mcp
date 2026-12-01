'use strict';

const assert = require('node:assert/strict');
const pack = require('../faq.json');
const { validate, matchFaq } = require('../lib/faq');
const sources = require('../../../test/fixtures/law-tool-scoring/sources.json');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log('  ok ' + label);
}

function storedText(entry) {
  return sources
    .filter(item => item.lawId === entry.source.lawId && item.historyId === entry.source.historyId)
    .map(item => item.markdown || '')
    .join('\n');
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
    const amounts = entry.answer.match(/\d{1,3}(?:,\d{3})+\s*원|\d+\s*원/g) || [];
    for (const amount of amounts) assert.ok(text.includes(amount.replace(/\s+/g, '')), entry.id + ' ' + amount);
    assert.equal(entry.answer.includes('120,000'), false, entry.id);
  }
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

console.log(`Extension FAQ: ${passed} passed`);

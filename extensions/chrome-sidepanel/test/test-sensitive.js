'use strict';

const assert = require('node:assert/strict');
const server = require('../../../src/sensitive-input');
const extension = require('../lib/sensitive');
const { blocked, normal, amountCases } = require('../../../test/fixtures/sensitive-input-cases');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  if (passed % 500 === 0) process.stdout.write('');
}

for (const sample of [...blocked, ...normal, ...amountCases]) {
  check('parity ' + JSON.stringify(sample).slice(0, 60), () => {
    assert.equal(extension.hasSensitiveInput(sample), server.hasSensitiveInput(sample), JSON.stringify(sample).slice(0, 80));
  });
}

check('message matches the server', () => assert.equal(extension.MESSAGE, server.MESSAGE));
check('long mixed token is not a public block', () => {
  const token = 'a1' + 'b'.repeat(40);
  assert.equal(server.hasSensitiveInput(token), false);
  assert.equal(extension.hasSensitiveInput(token), false);
});
check('business number is not a public block', () => {
  assert.equal(extension.hasSensitiveInput('사업자등록번호 000-00-00000'), false);
});
check('nested phone matches the server', () => {
  const value = { query: '출장', keywords: ['010-0000-0000'] };
  assert.equal(extension.hasSensitiveInput(value), server.hasSensitiveInput(value));
  assert.equal(extension.hasSensitiveInput(value), true);
});
check('explicit secret key matches the server', () => {
  const value = { facts: { password: 'synthetic-only' } };
  assert.equal(extension.hasSensitiveInput(value), server.hasSensitiveInput(value));
});
check('account key matches the server', () => {
  const value = { 계좌번호: '000000000000' };
  assert.equal(extension.hasSensitiveInput(value), server.hasSensitiveInput(value));
});
check('numeric law ids stay allowed', () => {
  const value = { law_id: 184, history_id: 3856, article: 3 };
  assert.equal(extension.hasSensitiveInput(value), server.hasSensitiveInput(value));
  assert.equal(extension.hasSensitiveInput(value), false);
});
check('ordinary rule question stays allowed', () => {
  assert.equal(extension.hasSensitiveInput('국내 출장 숙박비 기준을 여비규정에서 찾아 주세요'), false);
});

console.log(`Extension sensitive gate: ${passed} passed`);

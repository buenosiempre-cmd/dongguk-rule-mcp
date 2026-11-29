'use strict';
const assert = require('node:assert/strict');
const { applyJev, jevScores, jevStatus, stop } = require('../src/jev-runtime');

(async () => {
  const rule = { lawId: 1, historyId: 2, title: '장학규정', blocks: [
    { article: '제1조', content: '제1조(목적) 목적', supplementary: false },
    { article: '제2조', content: '제2조(대상) 장학생', supplementary: false },
  ] };
  const corpus = { rules: [rule] };
  const found = { tokens: ['장학생'], hits: [{ ...rule, score: 12, wordScore: 9, articles: [rule.blocks[0]],
    matchedConcepts: ['장학생'], matchedTerms: ['장학생'] }] };
  const snapshot = JSON.stringify(found);
  assert.equal(applyJev(found, corpus, null), found);
  const ranked = [{ lawId: 1, score: .8, articles: [{ article: '제2조', position: 1, score: .8 }] }];
  const result = applyJev(found, corpus, ranked);
  assert.equal(result.hits[0].articles[0], rule.blocks[1]);
  assert.equal(result.hits[0].score, .8);
  assert.equal(result.hits[0].historyId, 2);
  assert.equal(result.hits[0].wordScore, 9);
  assert.equal(result.jev, true);
  assert.equal(JSON.stringify(found), snapshot);
  assert.equal(applyJev(found, corpus, [{ ...ranked[0], lawId: 2 }]), found);
  assert.equal(applyJev(found, corpus, [{ ...ranked[0], articles: [{ article: '제9조', position: 1 }] }]), found);
  const empty = { tokens: [], hits: [] };
  assert.equal(applyJev(empty, corpus, ranked).hits[0].lawId, 1);
  delete process.env.DONGGUK_MCP_JEV;
  assert.equal(await jevScores({ directory: '/missing', query: '장학생' }), null);
  assert.equal(jevStatus().fallback, 0);
  process.env.DONGGUK_MCP_JEV = '1';
  assert.equal(await jevScores({ directory: '/missing', query: '장학생' }), null);
  assert.equal(jevStatus().fallback, 1);
  delete process.env.DONGGUK_MCP_JEV;
  stop();
  console.log('✅ JEV MCP adapter: article handoff, source immutability, dense-only candidate, generation mismatch, disabled and failure fallback');
})().catch(error => { console.error(error); process.exitCode = 1; });

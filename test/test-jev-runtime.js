'use strict';
const assert = require('node:assert/strict');
const { applyJev, jevScores, jevStatus, stop } = require('../src/jev-runtime');

(async () => {
  const rule = { lawId: 1, historyId: 2, title: '장학규정', blocks: [
    { article: '제1조', content: '### 제1조(목적) 목적', supplementary: false },
    { article: '제2조', content: '### 제2조(대상) 장학생', supplementary: false },
  ] };
  const corpus = { rules: [rule] };
  const found = { tokens: ['장학생'], hits: [{ ...rule, score: 12, wordScore: 9, articles: [rule.blocks[0]],
    matchedConcepts: ['장학생'], matchedTerms: ['장학생'] }] };
  const snapshot = JSON.stringify(found);
  assert.equal(applyJev(found, corpus, null), found);
  const ranked = [{ lawId: 1, score: .8, articles: [{ article: '제2조', position: 1, score: .8 }] }];
  const result = applyJev(found, corpus, ranked);
  assert.equal(result.hits[0].articles[0], rule.blocks[0]);
  assert.equal(result.hits[0].score, .8);
  assert.equal(result.hits[0].historyId, 2);
  assert.equal(result.hits[0].wordScore, 9);
  assert.equal(result.jev, true);
  assert.equal(JSON.stringify(found), snapshot);
  assert.equal(applyJev(found, corpus, [{ ...ranked[0], lawId: 2 }]).hits[0].score, 0);
  const empty = { tokens: [], hits: [] };
  assert.equal(applyJev(empty, corpus, ranked), empty);
  delete process.env.DONGGUK_MCP_JEV;
  assert.equal(await jevScores({ directory: '/missing', query: '장학생' }), null);
  assert.equal(jevStatus().fallback, 0);
  process.env.DONGGUK_MCP_JEV = 'articles';
  assert.equal(await jevScores({ directory: '/missing', query: '장학생' }), null);
  assert.equal(jevStatus().fallback, 1);
  const {appendEvidence}=require('../src/jev-evidence');
  const source=new Map([[1,{historyId:2,markdown:rule.blocks.map(b=>b.content).join('\n\n') }]]);
  const response={text:'base',data:{rules:[{...found.hits[0],excerpt:{text:rule.blocks[0].content}}]}};
  const before=JSON.stringify(response.data.rules);
  const extra=appendEvidence(response,ranked,source,{query:'장학생',canAdd:()=>true});
  assert.equal(extra.addedArticles,1);assert.equal(response.data.jevEvidence.additionalRules[0].article,'제2조');
  assert.equal(JSON.stringify(response.data.rules),before);assert(response.text.startsWith('base'));
  const stale={text:'base',data:{rules:[{...response.data.rules[0],historyId:3}]}};
  assert.equal(appendEvidence(stale,ranked,source,{query:'장학생',canAdd:()=>true}).addedArticles,0);
  assert.equal(stale.text,'base');
  const already={text:'base',data:{rules:[{...response.data.rules[0],excerpt:{text:rule.blocks[1].content}}]}};
  assert.equal(appendEvidence(already,ranked,source,{query:'장학생',canAdd:()=>true}).addedArticles,0);
  delete process.env.DONGGUK_MCP_JEV;
  stop();
  console.log('✅ JEV MCP adapter: base excerpt preserved, source immutability, dense-only omission, generation mismatch, disabled and failure fallback');
})().catch(error => { console.error(error); process.exitCode = 1; });

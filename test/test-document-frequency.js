'use strict';
// 문서빈도(낱말이 든 규정 수)를 두 글자 색인으로 세어도 전체를 훑어 센 값과 같아야 한다.
const assert = require('assert');
const { countRulesContaining, searchCorpus } = require('../src/corpus.js');

const rule = (lawId, title, contents) => ({
  lawId, historyId: lawId, title, code: '', revisedAt: '2026.01.01',
  blocks: contents.map((content, i) => ({ article: `제${i + 1}조`, heading: '', content, supplementary: false })),
});
const corpus = {
  version: 1, rules: [
    rule(1, '여비규정', ['제1조(목적) 출장 여비를 정한다.', '제2조(일비) 근무지역 출장의 일비는 2분의 1을 지급한다.']),
    rule(2, '교원인사규정', ['제1조(목적) 교원의 임용을 정한다.', '제2조(휴직) 교원은 연구년 중 휴직할 수 있다.']),
    // '출장비'의 두 글자 조각은 모두 있지만 한 블록 안에 이어져 있지 않다.
    rule(3, '회계규정', ['제1조(출장) 출장 경비', '제2조(장비) 비품과 장비']),
    rule(4, '장학규정', ['제1조 장학금 지급', '제2조 출장비 정산']),
  ],
};
const scan = term => corpus.rules.filter(r => r.title.includes(term) || r.blocks.some(b => b.content.includes(term))).length;

for (const term of ['여비', '출장', '출장비', '장비', '일비', '2분의 1', '교원 임용', '교원의 임용', '연구년', '규정', '없는말', '출', '제', ' ', '조(', '여비규정', '휴직할 수']) {
  assert.strictEqual(countRulesContaining(corpus, term), scan(term), `문서빈도 불일치: '${term}'`);
}
assert.strictEqual(countRulesContaining(corpus, '출장비'), 1, '조각이 흩어진 규정은 세지 않는다');

// 같은 색인을 여러 질문이 같이 써도 결과가 그대로다.
const first = JSON.stringify(searchCorpus(corpus, '출장 여비 일비'));
for (let i = 0; i < 3; i++) assert.strictEqual(JSON.stringify(searchCorpus(corpus, '출장 여비 일비')), first);
assert.ok(searchCorpus(corpus, '출장 여비 일비').hits.length > 0);

console.log('test-document-frequency: ok');

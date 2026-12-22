'use strict';
// 질문 낱말에서 명사를 읽는 규칙. 모두 합성 문장이며 평가 문항·규정 번호를 쓰지 않는다.
const assert = require('node:assert/strict');
const { nounLexicon, readWord } = require('../src/question-words.js');
const { searchCorpus, blocksOf } = require('../src/corpus.js');
const { withoutExcludedPlaces, placeRequest, placeAgreement } = require('../src/ontology.js');
const { generalRuleWeight } = require('../src/aliases.js');
const { queryConcepts } = require('../src/lookup.js');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log(`  ✅ ${name}`); }

const NOUNS = new Set(['허가', '접수', '승인', '참여', '확인', '심의', '회의', '제도', '학과', '동의', '신고', '기록', '평가', '근무', '학점', '방학', '담당자', '연구실', '직원', '학생', '온실', '대여', '수선', '대표']);
const evidence = { isNoun: word => NOUNS.has(word), seen: word => ['기간제', '보관함'].includes(word) };
const read = word => { const verdict = readWord(word, evidence); return verdict ? verdict.noun || verdict.predicate : null; };

check('하다·되다·받다·시키다 앞의 명사만 남김', () => {
  for (const [word, noun] of [['허가받고', '허가'], ['접수하지', '접수'], ['승인받은', '승인'], ['참여시켜야', '참여'], ['확인했고', '확인'], ['신고했다가', '신고'], ['등록해주나요', '등록'], ['준비하도록', '준비']]) assert.equal(read(word), noun, word);
});
check('지난 일을 나타내는 어미가 든 말과 온전한 서술어는 검색어가 아님', () => {
  for (const word of ['돌아왔는데', '빌렸는데', '바로잡으려면', '됐는데', '한다고', '정하지', '빠뜨리거나', '듭니다', '넣어야']) assert.equal(read(word), 'certain', word);
});
check('조사는 규정집이 명사로 쓰는 말이 나올 때까지 뗌', () => {
  for (const [word, noun] of [['연구실이나', '연구실'], ['학점까지도', '학점'], ['방학에도', '방학'], ['담당자님께', '담당자'], ['직원보다', '직원'], ['공모전에서', '공모전']]) assert.equal(read(word), noun, word);
});
check('입니다·이고·이면 앞의 명사', () => {
  for (const [word, noun] of [['학생이면', '학생'], ['직원입니다', '직원'], ['담당자라서', '담당자'], ['기간제였다가', '기간제']]) assert.equal(read(word), noun, word);
});
check('주어의 이와 서술격 이를 가림: 묻는 대상인 학생과, 묻는 사람을 밝히는 학생', () => {
  const ending = word => readWord(word, evidence).ending;
  for (const word of ['학생이', '학생은', '학점이나', '직원에게는']) assert.equal(ending(word), undefined, word);
  for (const word of ['학생이에요', '학생인데요', '직원입니다', '학생이면']) assert.equal(ending(word), 'copula', word);
  for (const word of ['신고하려면', '허가받고', '확인했고']) assert.equal(ending(word), 'verb', word);
  const concepts = query => queryConcepts(query, 16, evidence).concepts;
  assert(!concepts('학생이 신고할 때').find(item => item.term === '학생').contextRole);
  assert(concepts('학생인데요 신고할 때').find(item => item.term === '학생').contextRole);
  // The rule book decides later whether it writes the two as one word.
  assert(concepts('접수하려면 학점').some(item => item.term === '접수학점' && item.joinedFrom));
  assert(!concepts('학생인데요 학점').some(item => item.joinedFrom));
});
check('조사·어미처럼 끝나도 규정집이 명사로 쓰는 말은 그대로', () => {
  for (const word of ['회의', '제도', '학과', '동의', '심의', '신고', '근무평가']) assert.equal(read(word), null, word);
});
check('규정집으로 가릴 수 없는 짧은 말은 약하게만 씀', () => {
  for (const word of ['쓰고', '같은', '위에', '방을', '쪽과']) assert.equal(read(word), 'likely', word);
  assert.equal(read('하도급'), null);
});

// 규정집에서 명사를 모으는 기준. 실제 규정집은 명사가 1만 개 안팎이라 합성 규정집도 그만큼 채운다.
const syllables = '가나다라마바사아자차카타파하거너더러머버서어저처커터퍼허고노도로모보소오조초코토포호구누두루무부수우주추쿠투푸후'.split('');
const filler = []; for (const a of syllables) for (const b of syllables) if (filler.length < 1300) filler.push(`${a}${b}${a}`);
const article = (n, heading, body) => `### 제${n}조(${heading})\n${body}`;
const rule = (lawId, title, ...articles) => ({ lawId, historyId: lawId, title, code: '3-1-1', blocks: blocksOf(articles.join('\n\n')) });
const padding = rule(900, '채움 자료', article(1, '자료', filler.map(word => `${word}를`).join(' ')));
check('조사가 붙은 적이 있거나 서로 다른 명사 앞에 쓰인 말을 명사로 봄', () => {
  const nouns = nounLexicon({ rules: [padding, rule(1, '점검 지침', article(1, '점검', '시설의 점검을 하고 점검의 결과와 점검에 관한 보고를 받는다. 보고의 내용과 보고가 늦은 이유를 기록에 남긴다. 정기점검 정기보고 받고 쓰고 정한다. 학점까지의 기준')) ] });
  for (const noun of ['점검', '시설', '기록', '정기']) assert(nouns.has(noun), noun);
  for (const word of ['받고', '쓰고', '정한다', '학점까지']) assert(!nouns.has(word), word);
});
check('명사 근거가 적은 색인에서는 판단하지 않음', () => assert.equal(nounLexicon({ rules: [rule(1, '짧은 지침', article(1, '절차', '점검을 한다.'))] }), null));

const others = [901, 902, 903, 904].map(id => rule(id, `다른 자료 ${id}`, article(1, '자료', '자료를 둔다.')));
const search = (query, ...rules) => searchCorpus({ rules: [padding, ...others, ...rules] }, query, { top: 5 });
check('긴 서술어가 많아도 짧은 핵심 명사를 잃지 않음', () => {
  const result = search('온실에서 어두워지면 두리번거리다가 넘어지는 사람이 생기던데 출석은 어떻게 처리하나요',
    rule(1, '온실 이용 지침', article(1, '출석', '출석을 확인한다. 온실의 출석을 기록한다.')), rule(2, '온실 관리 지침', article(1, '관리', '온실을 관리한다.')));
  assert(result.searchTerms.includes('출석'));
  assert.equal(result.hits[0].lawId, 1);
  assert(!result.searchTerms.some(term => /는데|던데|다가|지면/.test(term)));
});
check('두 명사로 된 붙임말은 뒷말로 바꾸되 앞말도 함께 찾음', () => {
  const result = search('온실수선 비용', rule(1, '시설 지침', article(1, '수선', '온실을 수선할 때 수선의 비용을 정한다.')), rule(2, '장비 지침', article(1, '수선', '장비의 수선을 한다.')));
  assert.equal(result.rewrittenTerms['온실수선'], '수선');
  assert(result.searchTerms.includes('온실'));
  assert.equal(result.hits[0].lawId, 1);
});
check('낱말 한 음절만 떼어 다른 말로 바꾸지 않음', () => {
  const result = search('검사비를 누가 내나요', rule(1, '검사 지침', article(1, '검사', '검사를 받는다.')), rule(2, '사비 지침', article(1, '사비', '심사비와 사비를 구분한다. 사비를 쓴다.')));
  assert(!result.searchTerms.includes('사비'));
});

check('제외한 기관은 물은 기관이 아님', () => {
  for (const [query, text] of [['본교 직원(산학협력단 제외)이 병가를 쓰면', '본교 직원 이 병가를 쓰면'], ['의학계열이 아닌 교원의 창업', '교원의 창업'], ['경주 말고 서울캠퍼스 기숙사', '서울캠퍼스 기숙사']]) {
    const result = withoutExcludedPlaces(query);
    assert.equal(result.text, text); assert.equal(result.excluded.length, 1);
  }
  for (const query of ['산학협력단 직원 병가', '국외 출장 말고 국내 출장']) assert.deepEqual(withoutExcludedPlaces(query), { text: query, excluded: [] });
  const request = placeRequest('본교 직원(산학협력단 제외) 병가');
  assert.deepEqual(request.institutions, []);
  assert.equal(placeAgreement('산학협력단 취업규칙', request), -1);
  assert.equal(placeAgreement('취업규칙', request), 0);
  assert(generalRuleWeight('산학협력단 취업규칙', '본교 직원(산학협력단 제외) 병가', true) < 1);
});
check('제외한 기관의 규정보다 학교 규정이 앞', () => {
  const body = article(1, '병가', '직원의 병가를 승인한다. 병가는 진단서를 붙인다.');
  const result = search('본교 직원(산학협력단 제외) 병가 진단서', rule(1, '산학협력단 취업규칙', body), rule(2, '취업규칙', body));
  assert.equal(result.hits[0].lawId, 2);
  assert(!result.searchTerms.includes('산학협력단'));
});
console.log(`📊 질문 낱말 검증: ${passed}개 통과`);

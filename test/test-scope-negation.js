'use strict';
// Synthetic questions/rules only: excluded places must not become positive evidence.
const assert = require('node:assert/strict');
const { scopeQuery, scopeKeywords, placeRequest, placeAgreement, questionFacets, ruleFacets, bodyCampus } = require('../src/ontology');
const { questionScope } = require('../src/aliases');
const { requestedRuleScope, ruleFamily, queryContentTokens, queryConcepts } = require('../src/lookup');
const { searchCorpus } = require('../src/corpus');
const { rankRules } = require('../src/fusion');
let count = 0;
function check(name, fn) { fn(); count++; console.log('  ✓ '+name); }
const excluded = [
  ['산학협력단 제외','industry','institution'], ['산학 협력단 제외','industry','institution'],
  ['산학협력단을 제외한','industry','institution'], ['산단이 아닌','industry','institution'],
  ['산단 말고','industry','institution'],
  ['바이오메디캠퍼스 아닌','biomedical','campus'], ['바이오 메디 캠퍼스 제외','biomedical','campus'],
  ['WISE 제외','wise','campus'], ['WISE캠퍼스를 제외하고','wise','campus'],
  ['와이즈 캠퍼스 아닌','wise','campus'], ['경주캠퍼스는 말고','wise','campus'],
  ['서울캠퍼스 아닌','seoul','campus'], ['서울본교가 아닌','seoul','campus'],
];
for (const [words,id,axis] of excluded) check(words, () => {
  const q = `(${words}) 장비 대여 기간`;
  const read = scopeQuery(q);
  assert(read.ignored.length > 0);
  assert(!questionFacets(q).scopes[axis].includes(id));
  assert(!questionScope(q)[id]);
  assert(!placeRequest(q)[axis==='campus'?'campuses':'institutions'].includes(id));
  assert(!queryContentTokens(q).some(t => /산단|WISE|산학|캠퍼스|병원|의과대학|대학원/.test(t)));
  assert(!queryConcepts(q).tokens.some(t => /산단|WISE|산학|캠퍼스|병원|의과대학|대학원/.test(t)));
});
for (const q of [
  'WISE캠퍼스 제외 대상 학생', 'WISE캠퍼스 제외대상 학생', 'WISE캠퍼스 제외 사유',
  'WISE캠퍼스 제외한다는 조항', 'WISE캠퍼스 제외하지 않는다', 'WISE캠퍼스가 아닌가요?',
  'WISE캠퍼스 말고도 다른 곳', 'WISE캠퍼스 학생을 제외한다는 규정', '산학협력단 직원 제외 기준',
  '산학협력단 지급대상에서 제외한다', '산학협력단 제외 여부',
]) check('다른 뜻 보존: '+q, () => { assert.equal(scopeQuery(q).text,q); });
for (const name of ['학생회','동아리','의과대학','한의과대학','단과대학','총무팀','부서','병원','의료원','대학원','석사','논문','전산단','otherwise']) {
  for (const ending of [' 말고','가 아닌','를 제외한']) check('닫힌 목록 밖: '+name+ending, () => {
    const q=`WISE에서 ${name}${ending} 동아리를 새로 만들려는데 한 단과대 친구 20명만 모이면 되나요?`;
    assert.deepEqual(scopeQuery(q),{text:q,ignored:[]});
    const words=[[name],['동아리','설립']]; assert.equal(scopeKeywords(words,q),words);
  });
}
check('부정은 반대 캠퍼스를 지정하지 않음', () => {
  const r = placeRequest('WISE 제외 장비 대여');
  assert.deepEqual(r.campuses,[]);
  assert.equal(placeAgreement('서울캠퍼스 장비규정',r),0);
  assert.equal(placeAgreement('WISE캠퍼스 장비규정',r),0);
  assert.equal(placeAgreement('장비규정',r),0);
});
check('한 범위만 부정; 긍정 범위는 유지', () => {
  const r = placeRequest('서울캠퍼스 직원(산학협력단 제외) 장비 대여');
  assert.deepEqual(r.campuses,['seoul']); assert.deepEqual(r.institutions,[]);
  assert.equal(placeAgreement('산학협력단 장비규정',r),-1);
});
check('명시 campus 인자는 부정 낱말을 가린 뒤에도 평소대로 읽음', () => {
  assert.equal(placeRequest('WISE 제외 장비 대여','wise').ambiguous,false);
  assert.equal(requestedRuleScope('WISE 제외 장비 대여','wise').ambiguous,false);
});
check('같은 범위 묶음의 긍정 언급은 유지', () => {
  assert.equal(placeRequest('산단 말고 산학협력단 장비 대여').ambiguous,false);
});
check('본문 적용범위·제1조에는 질문 부정 문법을 적용하지 않음', () => {
  const r = {title:'장비규정',blocks:[{article:'제1조',content:'### 제1조(적용범위)\nWISE캠퍼스 제외 대상 학생은 따로 정한다.'}]};
  assert.deepEqual(bodyCampus(r),['wise']);
  assert(ruleFacets(r).ambiguities.includes('QUALIFIED_APPLICATION'));
});
check('실제 부정 이름만 핵심어에서 가림; 별칭·같은 계열의 다른 이름은 보존', () => {
  assert.deepEqual(scopeKeywords([['산학협력단','직원'],['산단','대여'],['반납']], '산학협력단 말고 장비 대여'),[['직원'],['산단','대여'],['반납']]);
  assert.deepEqual(scopeKeywords([['WISE','대여'],['경주캠퍼스']], 'WISE 제외 장비 대여'),[['대여'],['경주캠퍼스']]);
  assert.deepEqual(scopeKeywords([['산학','협력단','대여']], '산학협력단 말고 장비 대여'),[['대여']]);
  const words = [['산학협력단','대여']]; assert.equal(scopeKeywords(words,'장비 대여'),words);
  assert.deepEqual(scopeKeywords(words,'산학협력단 말고 산학협력단 장비 대여'),words);
  assert.deepEqual(scopeKeywords([['대학원','석사','박사','논문']], '일반대학원에서 석사 말고 박사 논문 제출 기한'),[['대학원','석사','박사','논문']]);
});
for (const [negative,positive] of [['의과대학','한의과대학'],['한의과대학','의과대학']]) {
  for (const ending of ['이 아닌',' 말고','을 제외한']) {
    const q = `${negative}${ending} ${positive} 교원의 겸직 허가 절차는 어떻게 되나요?`;
    for (const words of [[], [[positive],['교원'],['겸직'],['허가'],['절차']]]) check('의료 대조 '+q+' '+(words.length?'keywords':'질문만'), () => {
      assert.deepEqual(placeRequest(q),placeRequest(`${positive} 교원의 겸직 허가 절차는 어떻게 되나요?`));
      assert.deepEqual(questionFacets(q).scopes,questionFacets(`${positive} 교원의 겸직 허가 절차는 어떻게 되나요?`).scopes);
      assert.deepEqual(scopeKeywords(words,q),words);
      assert.equal(placeAgreement('의학계열 겸직규정',placeRequest(q)),1);
      assert.equal(scopeQuery(q).text,q);
      assert.deepEqual(scopeQuery(q).ignored,[]);
    });
  }
}
const corpus = {rules:[
  {lawId:1,title:'장비관리규정',code:'3-1-1'},
  {lawId:2,title:'산학협력단 장비관리규정',code:'8-1-1'},
  {lawId:3,title:'WISE캠퍼스 장비관리규정',code:'3-1-2'},
  {lawId:4,title:'서울캠퍼스 자료실규정',code:'3-1-3'},
].map(r=>({...r,historyId:1,blocks:[{article:'제2조',supplementary:false,content:'### 제2조(장비 대여)\n장비 대여 기간은 일주일이다. 장비 반납은 담당자에게 한다.'}]}))};
check('낱말 점수에서 부정 범위 핵심어를 다시 가산하지 않음', () => {
  const plain=searchCorpus(corpus,'장비 대여 기간',{top:4,keywords:[['장비','대여']]});
  const neg=searchCorpus(corpus,'산학협력단이 아닌 장비 대여 기간',{top:4,keywords:[['산학협력단'],['장비','대여']]});
  assert.deepEqual(neg.hits,plain.hits);
});
for (const method of ['legacy','hybrid']) check(method+' 부정 범위에는 일치 가산·단독 근거 없음', () => {
  const query='산학협력단 제외 장비 대여 기간';
  const candidates=searchCorpus(corpus,query,{top:4}).hits.map(h=>({...h,...ruleFamily(h.title)}));
  const ranked=rankRules({candidates,scope:requestedRuleScope(query),query,method}).ranked;
  assert.equal(ranked[0].lawId,1);
  const affiliate=ranked.find(r=>r.lawId===2);
  assert(affiliate && affiliate.scopeMatch===null);
  const neutral=rankRules({candidates,scope:requestedRuleScope('장비 대여 기간'),query:'장비 대여 기간',method}).ranked;
  assert.deepEqual(ranked,neutral);
  const positive=rankRules({candidates,scope:requestedRuleScope('산학협력단 장비 대여'),query:'산학협력단 장비 대여',method}).ranked;
  assert.equal(positive[0].lawId,2);
});
console.log(`범위 부정 ${count}개 통과`);

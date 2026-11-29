'use strict';
const assert = require('node:assert/strict');
const { extractRelevantBlocks } = require('../src/lookup');
let passed = 0;
function check(name, fn) { fn(); passed++; console.log(`  ✅ ${name}`); }
const extract = (text, options = {}, terms = '수당') => extractRelevantBlocks(text, terms, { maxBlocks: 2, order: 'relevance', ...options });
const body = '### 제2조(지급대상)\n교직원에게 수당을 지급한다.\n\n추가 지급대상 본문.\n\n### 제4조(지급액)\n수당 지급액은 별표와 같다.\n\n[별표 1] 수당 산정표\n\n| 수당 | 금액 |\n|---|---|\n| 수당 | 300원 |';
for (const boundary of ['## 부칙', '**부 칙**', '부칙(2026. 1. 1.)']) {
  check(`대표 조문은 본칙에만 적용: ${boundary}`, () => {
    const text = body + `\n\n${boundary}\n\n### 제2조(시행일)\n2026년부터 시행한다.\n\n## 제1장 기타\n\n### 제2조(시행일)\n2027년부터 시행한다.`;
    const r = extract(text, { priorityArticles: ['제2조'] });
    assert(r.text.startsWith('### 제2조(지급대상)'));
    assert(r.text.includes('추가 지급대상 본문'));
    assert(r.text.includes('[별표 1]'));
    assert(!r.text.includes('시행일'));
    assert(!r.matchedTerms.includes('제2조'));
  });
}
check('같은 문단의 부칙 표제도 가산에서 제외', () => {
  const r = extract('## 부칙\n### 제2조(시행일)\n수당 시행일', {priorityArticles:['제2조']}, '없는검색어');
  assert.equal(r.text, '');
});
check('본문 없는 번호·본문 속 번호 언급으로 대체하지 않음', () => {
  const r = extract('### 제8조(참고)\n제2조에 따른다.\n\n## 부칙\n\n### 제2조(시행일)\n시행한다.', {priorityArticles:['제2조']});
  assert.equal(r.text, '');
});
for (const title of ['목적','정의','용어의 정의']) {
  check(`${title} 조문을 우선하지 않고 기존 별표 선택 유지`, () => {
    const text = `### 제1조(${title})\n수당을 정한다.\n\n` + body;
    assert.deepEqual(extract(text,{priorityArticles:['제1조']}), extract(text));
    assert(extract(text,{priorityArticles:['제1조']}).text.includes('[별표 1]'));
  });
}
check('대표 조문 문단이 여러 개여도 한 자리만 쓰고 나머지는 원래 순위', () => {
  const text = body.replace('추가 지급대상 본문.', '수당 수당 수당\n\n수당 수당 수당');
  const r = extract(text,{priorityArticles:['제2조']});
  assert(r.text.includes('제2조(지급대상)'));
  assert(r.text.includes('[별표 1]'));
  assert(!r.text.includes('제4조(지급액)'));
});
check('원문 어휘가 달라도 본칙 대표 조문을 한 자리로 포함', () => {
  const r = extract('### 제5조의2(특례)\n특수 비용을 보전한다.\n\n'+body, {maxBlocks:1,priorityArticles:['제5조의2']});
  assert(r.text.includes('제5조의2(특례)'));
  assert(!r.text.includes('[별표 1]'));
});
check('별표 속 같은 번호 조문에는 가산하지 않음', () => {
  const r = extract('[별표 1]\n\n### 제2조(지급대상)\n예시 조문', {priorityArticles:['제2조']});
  assert.equal(r.text, '');
});
check('대표 조문 삽입으로 마지막 별표가 밀리면 일반 블록 대신 보존', () => {
  const text = '### 제2조(특례)\n별도 비용을 보전한다.\n\n### 제4조(수당 지급 기준)\n수당 지급 기준 수당 지급 기준\n\n[별표 1]\n\n| 수당 | 100원 |\n\n[별표 2]\n\n| 수당 | 200원 |';
  const plain = extract(text, {maxBlocks:3}, '수당 지급 기준');
  const prioritized = extract(text, {maxBlocks:3,priorityArticles:['제2조']}, '수당 지급 기준');
  assert(plain.text.includes('[별표 1]') && plain.text.includes('[별표 2]'));
  assert(prioritized.text.includes('제2조(특례)') && prioritized.text.includes('[별표 1]') && prioritized.text.includes('[별표 2]'));
  assert(!prioritized.text.includes('제4조('));
});
// Definition recovery is tied to the question and to a uniquely defined label.
// It appends evidence without changing an already chosen article or annex.
const definitionText = '### 제1조(용어의 정의)\n이 규정의 용어는 다음과 같다.\n\n1. "운영적립금"이란 납부금과 약정액을 합한 금액을 말한다.\n\n2. "사용액"이란 실제 지급한 금액을 말한다.\n\n예외와 단서도 함께 보존한다.\n\n' + body;
const definitionOptions = { priorityArticles: ['제4조'], additionalSlots: 1, additionalTerms: ['없는낱말'], definitionQuestion: "'운영적립금'의 뜻은 무엇인가요?" };
check('명시한 용어의 뜻을 물으면 유일한 정의 조문 전체를 기존 발췌 뒤에 추가', () => {
  const before = extract(definitionText, {priorityArticles:['제4조']});
  const after = extract(definitionText, definitionOptions);
  assert(after.text.startsWith(before.text.split('\n\n...(블록 수 제한')[0]));
  assert(after.text.includes('제1조(용어의 정의)') && after.text.includes('예외와 단서'));
  assert(after.text.includes('[별표 1]'));
  assert.deepEqual(after.additionalArticles.included, ['제1조']);
});
for (const question of ['“운영적립금”의 의미는 무엇인가요?', '‘운영적립금’의 정의를 알려주세요.', '"운영적립금"은 무슨 뜻인가요?']) {
  check(`정의 요청의 따옴표: ${question}`, () => {
    assert.deepEqual(extract(definitionText, {...definitionOptions,definitionQuestion:question}).additionalArticles.included,['제1조']);
  });
}
for (const question of ["'적립금' 지급 절차를 알려주세요.", '운영적립금의 뜻은 무엇인가요?', "'적립금'과 '사용액'의 뜻은 무엇인가요?", "'금'의 뜻은 무엇인가요?", "'알수없는용어'의 뜻은 무엇인가요?"]) {
  check(`뜻을 특정하지 않은 질문은 기존 결과 유지: ${question}`, () => {
    assert.deepEqual(extract(definitionText,{...definitionOptions,definitionQuestion:question}), extract(definitionText,{...definitionOptions,definitionQuestion:undefined}));
  });
}
check('같은 접미어의 정의가 둘이면 추정하지 않음', () => {
  const ambiguous=definitionText.replace('2. "사용액"이란', '2. "특별적립금"이란');
  assert.deepEqual(extract(ambiguous,{...definitionOptions,definitionQuestion:"운영·특별 계정의 '적립금'은 무엇을 뜻하나요?"}),extract(ambiguous,{...definitionOptions,definitionQuestion:undefined}));
});
check('복합 명칭 대신 인용한 명칭의 완전 일치만 허용', () => {
  const text=definitionText.replace('2. "사용액"이란','2. "적립금"이란');
  assert.deepEqual(extract(text,{...definitionOptions,definitionQuestion:"운영 현황의 '적립금' 뜻은 무엇인가요?"}).additionalArticles.included,['제1조']);
});
check('복합어의 앞부분이 질문에 없으면 접미어만으로 정의를 붙이지 않음', () => {
  assert.deepEqual(extract(definitionText,{...definitionOptions,definitionQuestion:"'적립금'은 무슨 뜻인가요?"}),extract(definitionText,{...definitionOptions,definitionQuestion:undefined}));
});
check('본문에서 단순히 언급한 말은 정의된 명칭으로 읽지 않음', () => {
  const text=definitionText.replace('"운영적립금"이란','"운영적립금"을 참고해');
  assert.deepEqual(extract(text,definitionOptions),extract(text,{...definitionOptions,definitionQuestion:undefined}));
});
for (const boundary of ['## 부칙','[별표 2]']) {
  check(`부칙·별표 속 정의는 본칙의 뜻으로 추가하지 않음: ${boundary}`,()=>{
    const text=body+'\n\n'+boundary+'\n\n'+definitionText;
    assert.deepEqual(extract(text,definitionOptions),extract(text,{...definitionOptions,definitionQuestion:undefined}));
  });
}
check('먼저 보존한 추가 조문이 마지막 자리를 쓰면 정의가 밀어내지 않음', () => {
  const text=definitionText+'\n\n### 제8조(보전)\n추가 비용을 보전한다.';
  // Put the additional main-body article before the annex boundary.
  const main=text.replace('[별표 1]', '### 제8조(보전)\n추가 비용을 보전한다.\n\n[별표 1]');
  const result=extract(main,{...definitionOptions,additionalArticles:['제8조'],additionalTerms:undefined});
  assert.deepEqual(result.additionalArticles,{included:['제8조'],omitted:['제1조']});
});
check('글자 한도에 못 넣는 정의는 잘라 추가하지 않고 번호를 알림', () => {
  const text=definitionText.replace('예외와 단서도 함께 보존한다.', '예외 조항 '.repeat(1000));
  const before=extract(text,{...definitionOptions,definitionQuestion:undefined,maxChars:1000});
  const after=extract(text,{...definitionOptions,maxChars:1000});
  assert.equal(after.text,before.text);
  assert.deepEqual(after.additionalArticles,{included:[],omitted:['제1조']});
});
for (const question of [
  "운영위원회에 제출할 보고서의 '적립금' 뜻은 무엇인가요?",
  "운영 계정 말고 일반 계정의 '적립금' 뜻을 알려주세요.",
  "운영 현황의 '적립금'은 현금만 뜻하나요?",
  "'운영적립금'을 정의롭게 배분하려면 수당 절차는 무엇인가요?",
  "'운영적립금' 지급일은 언제인가요, 뜻은 묻지 않았습니다.",
  "'운영적립금'의 뜻은 묻지 않습니다, 지급일을 알려주세요.",
  "'운영적립금'의 정의는 필요 없고 지급일을 알려주세요.",
  "'운영적립금'의 의미를 설명하지 말아 주세요.",
  "'운영적립금'의 정의를 설명하지 마세요.",
  "'운영적립금'의 뜻은 안 묻고 지급일을 알려주세요.",
  "'운영적립금'의 뜻을 알려주지 마세요.",
]) {
  check(`다른 복합명사·부정·부분어는 정의를 보충하지 않음: ${question}`, () => {
    assert.deepEqual(extract(definitionText,{...definitionOptions,definitionQuestion:question}),extract(definitionText,{...definitionOptions,definitionQuestion:undefined}));
  });
}
for (const slots of [2,3]) for (const position of ['front','middle','back']) for (const maxChars of [1000,1100,1200,2000,6000]) {
  check(`기존 추가 조문 먼저 확정: ${slots}자리/${position}/${maxChars}자`, () => {
    const primary=Array.from({length:6-slots},(_,i)=>`제${4+i}조`);
    const extra=Array.from({length:slots},(_,i)=>`제${8+i}조`);
    const doc='### 제1조(정의)\n"운영적립금"이란 납부금과 약정액의 합이다. '+'정의 부연 설명. '.repeat(24)+'\n\n'+primary.map(a=>`### ${a}(수당)\n수당 수당 수당`).join('\n\n')+'\n\n'+extra.map(a=>`### ${a}(비용)\n비용을 보전한다. `+'비용 보전 설명. '.repeat(12)).join('\n\n');
    const candidates=[...extra];candidates.splice(position==='front'?0:position==='middle'?1:candidates.length,0,'제1조');
    const options={maxBlocks:6-slots,maxChars,priorityArticles:primary,additionalArticles:candidates,additionalTerms:['비용'],additionalSlots:slots};
    const before=extract(doc,options),after=extract(doc,{...options,definitionQuestion:"'운영적립금' 뜻과 비용은 무엇인가요?"});
    const baselineText=before.text.split('\n\n...(블록 수 제한')[0];assert(after.text.startsWith(baselineText));
    assert.deepEqual(after.additionalArticles.included.slice(0,before.additionalArticles.included.length),before.additionalArticles.included);
    assert(before.additionalArticles.omitted.every(a=>after.additionalArticles.omitted.includes(a)));
    assert(after.additionalArticles.included.length<=slots);
    if(before.additionalArticles.included.length===slots)assert(!after.additionalArticles.included.includes('제1조'));
  });
}
check('정의 추가 글자 예산 경계와 중복 후보는 기존 추가 처리 뒤 계산', () => {
  const text='### 제1조(정의)\n"운영적립금"이란 납부금 합계다. '+'긴 정의 설명. '.repeat(65)+'\n\n### 제4조(수당)\n수당 수당 수당\n\n### 제8조(비용)\n비용을 보전한다. '+'비용 설명. '.repeat(50);
  const opts={maxBlocks:1,priorityArticles:['제4조'],additionalArticles:['제1조','제8조','제1조'],additionalTerms:['비용'],additionalSlots:2,definitionQuestion:"'운영적립금'의 뜻은 무엇인가요?"};
  const full=extract(text,{...opts,maxChars:6000});
  const budget=full.text.split('\n\n...(블록 수 제한')[0].length;assert(budget>1000);
  for(const chars of [budget-1,budget,budget+1]){
    const r=extract(text,{...opts,maxChars:chars});assert.equal(r.additionalArticles.included[0],'제8조');
    assert.equal(r.additionalArticles.included.includes('제1조'),chars>=budget);
    assert.equal(r.additionalArticles.included.filter(x=>x==='제1조').length,chars>=budget?1:0);
  }
});
console.log(`📊 대표 조문·부칙 분리 검증: ${passed}개 통과`);

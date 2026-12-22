'use strict';
const assert = require('node:assert/strict');
const { extractRelevantBlocks, queryContentTokens, queryConcepts } = require('../src/lookup');
const { blocksOf, searchCorpus } = require('../src/corpus');
const { rankArticlesByTokens } = require('../src/parsers');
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
const article = (n, heading, content) => `### 제${n}조(${heading})\n${content}`;
const rule = (lawId, title, ...articles) => ({ lawId, title, blocks: blocksOf(articles.join('\n\n')) });
const search = (query, ...rules) => searchCorpus({ rules }, query, { top: rules.length });

check('명사 뒤 연결어미와 관형형을 떼고 한으로 끝나는 명사를 지킴', () => {
  assert.deepEqual(queryContentTokens('조교인데 직원인데 결정한 자문한 승인된', 12), ['조교', '직원', '결정', '자문', '승인']);
  assert.deepEqual(queryContentTokens('기한 권한 제한 상한 하한 시한 연한', 12), ['기한', '권한', '제한', '상한', '하한', '시한', '연한']);
});
check('복합명사를 유지하고 다른 복합어 중간의 문자열로 대체하지 않음', () => {
  const records = rule(1, '정비자료 취급 지침', article(1, '제출', '정비기록을 제출하고 별도로 정비기록을 보관한다.'));
  assert(search('정비기록을 보관하나요', records).tokens.includes('정비기록'));
  const appointments = rule(2, '대표 선출 지침', article(1, '구성', '교원인사위원장은 인사위원장 회의를 진행한다.'));
  const result = search('직원인사위원장은 어떻게 뽑나요', ...[records, appointments, rule(3, '자료구분 지침', article(1, '확인', '자료확인'))]);
  assert.equal(result.rewrittenTerms['직원인사위원장'], '인사위원장');
  assert(!result.searchTerms.includes('원인사위원장'));
});
check('복합어에 흔한 앞부분과 드문 뒷부분이 있으면 구체적인 뒷부분으로 찾음', () => {
  const result = search('시제품검사료는 어떻게 정하나요',
    rule(1, '검정 안내', article(1, '절차', '정기검사료를 낸다.')),
    rule(2, '장비 안내', article(1, '절차', '시제품을 받는다.')),
    rule(3, '대여 안내', article(1, '절차', '시제품을 대여한다.')),
    rule(4, '참가 안내', article(1, '절차', '접수 순서를 정한다.')));
  assert.equal(result.rewrittenTerms['시제품검사료'], '검사료');
  assert.equal(result.hits[0].lawId, 1);
});
check('기관명을 줄일 때 일반어보다 색인에 있는 구체적인 약칭을 유지', () => {
  const result = search('환경심의회에서 누가 검토하나요',
    rule(1, '검정 안내', article(1, '절차', '정기 환경심의에 부친다.')),
    rule(2, '장비 안내', article(1, '절차', '환경을 확인하고 심의회를 구성한다.')),
    rule(3, '대여 안내', article(1, '절차', '환경을 조사하고 심의회에 보고한다.')),
    rule(4, '참가 안내', article(1, '절차', '심의회는 접수한다.')));
  assert.equal(result.rewrittenTerms['환경심의회'], '환경심의');
  assert.deepEqual(result.hits.map(hit => hit.lawId), [1]);
});
check('위원회·센터·규정의 줄인 이름을 색인 제목에서 복원', () => {
  for (const [asked, title, stem] of [
    ['조명위원회에서', '야간조명검토위원회 규정', '조명'],
    ['환경센터에서', '환경관리센터 운영 지침', '환경'],
    ['시설규정에서', '시설이용규정', '시설'],
  ]) {
    const specificName = title.match(new RegExp(`${stem}[가-힣]+`))[0];
    const result = search(`${asked} 어떻게 하나요`,
      rule(1, title, article(1, '절차', '요청하면 접수한다.')),
      rule(2, `${stem} 안내`, article(1, '확인', `${stem} 내용을 확인한다.`)),
      rule(3, '문의 안내', article(1, '문의', '접수 이후 문의한다.')));
    assert.deepEqual(result.searchTerms, [specificName]);
    assert.deepEqual(result.hits.map(hit => hit.lawId), [1]);
  }
});
check('온전한 짧은 명사를 더 긴 동사 조각으로 바꾸지 않음', () => {
  const result = search('반출하지 않아도 되나요',
    rule(1, '보관 지침', article(1, '기준', '반출 승인을 받는다.')),
    rule(2, '운반 지침', article(1, '기준', '반출하고 내역을 남긴다.')),
    ...[3, 4, 5].map(id => rule(id, `설비 지침 ${id}`, article(1, '기준', '설비를 점검한다.'))));
  assert.equal(result.rewrittenTerms['반출하지'], '반출');
  assert(!result.searchTerms.includes('반출하'));
});
check('조사인지 확실하지 않은 끝 음절은 색인에 있으면 같은 개념의 검색어로 유지', () => {
  const result = search('안내도', rule(1, '시설 자료', article(1, '비치', '시설안내도 비치')),
    rule(2, '업무 지침', article(1, '업무', '방문을 안내')), rule(3, '교육 지침', article(1, '업무', '교육 일정을 안내')));
  assert.deepEqual(result.searchTerms, ['안내', '안내도']);
  assert.deepEqual(result.hits.find(hit => hit.lawId === 1).matchedConcepts, ['안내']);
});
check('관형형을 떼어도 기존 질문 낱말의 자리를 유지', () => {
  assert.deepEqual(queryConcepts('위치 도면을 검토한', 2).tokens, ['위치', '검토']);
});
check('연결어미를 뗀 경계에서는 새 결합을 만들지 않고 일반 구절의 결합은 둘 다 일치할 때만 보강', () => {
  const target = rule(1, '기록 안내', article(1, '절차', '제작한 뒤 확인을 마치면 신청서를 작성한다.'));
  const combined = rule(2, '처리 안내', article(1, '절차', '제작신청 담당자가 검토한다.'));
  const result = search('제작 신청인데', target, combined);
  assert(!result.searchTerms.includes('제작신청'));
  assert.equal(search('제작 신청', target, combined).hits[0].lawId, 2);
  const synonymOnly = rule(3, '업무 안내', article(1, '제한', '중복수혜를 제한한다.'));
  assert.deepEqual(search('이중 수혜', synonymOnly).hits.map(hit => hit.lawId), [3]);
  assert(!search('이중 수혜', synonymOnly).hits[0].matchedTerms.includes('중복수혜'));
});
check('세 음절 주격형은 색인에서 찾아 복원하고 가로 끝나는 명사는 유지', () => {
  const rules = [
    rule(1, '연구업무 안내', article(1, '업무', '학과가 담당하며 과제가 배정되면 학과에 과제를 전달한다.')),
    rule(2, '물품구매 안내', article(1, '심사', '외부 전문가가 낙찰가를 심사한다. 전문 영역과 낙찰 기준을 확인한다.')),
  ];
  const result = search('학과가 과제가 전문가 낙찰가', ...rules);
  assert.deepEqual(result.tokens, ['학과', '과제', '전문가', '낙찰가']);
  assert(!result.searchTerms.some(term => ['학과가', '과제가'].includes(term)));
  assert.deepEqual(search('학과가 학과', ...rules).tokens, ['학과']);
});
check('색인에 있는 명사와 조사 붙은 형태가 조문 점수에 중복 반영되지 않음', () => {
  for (const [stem, particle] of [
    ['수납시간', '은'], ['사용기준', '는'], ['점검기록', '을'], ['신청서류', '를'], ['대여기간', '이'], ['검토업무', '가'],
  ]) {
    const bare = article(1, stem, `${stem} 절차를 규정한다.`);
    const inflected = article(2, `${stem}${particle}`, `${stem}${particle} 필요한 경우를 정한다.`);
    const target = rule(1, '공용 장비 안내', [bare, inflected].join('\n\n'));
    const result = search(`${stem}${particle} 어떻게 하나요`, target);
    assert.deepEqual(result.searchTerms, [stem]);
    assert.equal(result.hits[0].articles[0].article, '제1조');
  }
  const vacation = rule(2, '복무 안내', article(1, '특별휴가', '집중휴가 사용 기간을 정한다.'));
  assert.deepEqual(search('집중휴가', vacation).searchTerms, ['집중휴가']);
});
for (const [question, expected, unrelated] of [
  ['이의를 내면 어떻게 되나요', '이의제기', '납부·납입'],
  ['대표 선거에 나가려면', '입후보', '퇴거·퇴관'],
  ['분과위원회가 없어지면', '해산', '폐강'],
  ['학과가 없어지면', '폐지', '폐강'],
  ['강좌가 없어지면', '폐강', '해산'],
  ['작업용 신발을 신고 들어가나요', '착용', '신고'],
  ['장갑을 끼고 모자를 쓰고 들어가나요', '착용', '신고'],
  ['이용료를 내야 하나요', '납입', '이의제기'],
  ['생활관에서 나가려면', '퇴관', '출마'],
  ['사고를 신고 하나요', '신고', '착용'],
]) {
  check(`문맥에 맞는 동사 확장: ${question}`, () => {
    const result = search(question,
      rule(1, '안내', article(1, '절차', expected)),
      rule(2, '처리', article(1, '방법', unrelated)));
    assert(result.searchTerms.includes(expected));
    assert(!result.searchTerms.some(term => unrelated.split('·').includes(term)));
  });
}
check('목적어 없는 동사 확장은 주제 명사보다 낮은 가중치', () => {
  const result = search('보관 장비 내야 하나요',
    rule(1, '업무 처리 지침', article(1, '보관', '장비를 정리한다.')),
    rule(2, '수납 업무 지침', article(1, '수납', '납부하고 납입한다.')));
  assert(result.searchTerms.includes('납부'));
  assert.equal(result.hits[0].lawId, 1);
});
for (const [question, wording] of [
  ['수당을 한꺼번에 주나요', '일시금'],
  ['한 번에 주나요', '일시불'],
  ['나눠서 주나요', '분할 지급'],
  ['이용료를 나눠 내면', '분납'],
  ['행사 운영을 업체에 맡기려면', '위탁'],
  ['지원금을 돌려내야 하나요', '회수'],
  ['담당자가 세상을 떠나면', '사망'],
  ['학기마다 하나요', '매학기'],
  ['담당자가 돌아가시면', '사망'],
  ['책임자 자리가 비면', '궐위'],
  ['밖에 알려도 되나요', '누설'],
  ['외부에 말해도 되나요', '비밀유지'],
  ['연구소 참여 방법', '연구기관'],
  ['외부에 맡기는 연구', '위탁 연구'],
  ['공동연구를 하나요', '협동연구'],
  ['결재권자는 누구인가요', '전결권자'],
  ['선착순으로 정하나요', '접수순'],
  ['돌려받을 수 있나요', '반환'],
  ['돌려 달라고 하면', '환수'],
]) {
  check(`일상 표현으로 색인 조문을 찾음: ${question}`, () => {
    const result = search(question, rule(1, '업무 안내', article(1, '절차', wording)));
    assert.equal(result.hits[0]?.articles[0]?.article, '제1조');
    assert(result.hits[0].articles[0].matchedTerms.some(term => wording.includes(term)));
    assert(result.searchTerms.every(term => wording.includes(term) || '업무 안내'.includes(term)));
  });
}
check('한글 날짜 수사와 숫자 표기를 연결하고 다른 숫자의 뒷자리와 구별', () => {
  const days = ['하루', '이틀', '사흘', '나흘', '닷새', '엿새', '이레', '여드레', '아흐레', '열흘', '보름'];
  for (const [index, day] of days.entries()) {
    const n = day === '보름' ? 15 : index + 1;
    const result = search(`${day}까지 가능할까요`,
      rule(1, '기간 기준', article(1, '제한', `접수일부터 ${n} 일 안에 제출한다.`)),
      rule(2, '기한 기준', article(2, '보관', `1${n}일 보관한다.`)));
    assert.deepEqual(result.hits.map(hit => hit.lawId), [1]);
  }
});
check('표제 일치와 서로 다른 질문 개념을 가진 조문이 반복 언급을 앞섬', () => {
  const text = [
    article(1, '절차', '상태 점검을 한다. '.repeat(100)),
    article(2, '반환 및 점검', '상태 점검 후 보증금을 지급한다.'),
    article(3, '확인', '상태 점검 후 보증금을 반환한다.'),
  ].join('\n\n');
  const result = search('보증금을 돌려받을 때 점검하나요', rule(1, '장비 대여 지침', text));
  assert.deepEqual(result.hits[0].articles.map(item => item.article), ['제2조', '제3조', '제1조']);
  assert.deepEqual(rankArticlesByTokens(text, ['점검', '반환', '반환']).map(block => block.canonical), ['제2조', '제3조']);
});
check('개념 포괄만으로 기존 점수가 더 높은 조문을 밀어내지 않음', () => {
  const target = rule(1, '장비 대여 지침',
    article(1, '예외', '반환 사유를 기록한다. '.repeat(100)),
    article(2, '절차', '보증금 수납을 확인하고 내역을 담당자가 확인한다. 다음날 점검한다.'));
  const others = [2, 3, 4, 5].map(id => rule(id, `물품 처리 ${id}`,
    article(1, '검토', '보증금 내역을 확인하고 다음날 점검한다.')));
  assert.equal(search('보증금 점검 반환', target, ...others).hits.find(hit => hit.lawId === 1).articles[0].article, '제1조');
});
check('기본 조문 점수가 동점이면 독립적인 질문 개념을 더 많이 다룬 조문이 우선', () => {
  const target = rule(1, '시공 지침', article(1, '도면', '도면을 검토한다.'),
    article(2, '절차', '도면을 검토한다. 다음날 공사를 시작한다.'));
  const hit = search('도면 공사', target).hits[0];
  assert.equal(hit.wordArticle, '제1조');
  assert.equal(hit.articles[0].article, '제2조');
});
check('글자 한도에서도 우선 조문 세 개의 표제와 본문 일부 보존', () => {
  const text = [1, 2, 3].map(n => article(n, `기준 ${n}`, `고유본문${n} `.repeat(450))).join('\n\n');
  for (const order of ['relevance', 'document']) {
    const result = extract(text, { maxBlocks: 3, maxChars: 1000, order, priorityArticles: ['제3조', '제2조', '제1조'] }, '고유본문');
    assert.equal(result.blockCount, 3);
    assert(result.charactersTruncated);
    assert(result.text.replace(/\n\n\.\.\.\(결과 길이 제한으로 일부 생략\)$/, '').length <= 1000);
    assert.deepEqual([...result.text.matchAll(/### 제(\d)조\(기준 \d\)\n고유본문\d/g)].map(match => match[1]),
      order === 'relevance' ? ['3', '2', '1'] : ['1', '2', '3']);
  }
});
check('후순위 조문은 남은 조문 수와 글자 한도에 들어갈 때만 뒤에 추가', () => {
  const text = [
    article(1, '지급 기준', '수당 기준을 정한다.'),
    article(2, '신청', '신청서를 제출한다.'),
    article(3, '접수', '신청할 때 제출할 증빙의 세부 항목이다. '.repeat(50)),
    article(4, '문의', '문의는 안내 창구에 한다.'),
  ].join('\n\n');
  const opts = { priorityArticles: ['제1조', '제2조'], optionalArticles: ['제3조', '제4조'], maxBlocks: 3 };
  const numbers = excerpt => [...excerpt.text.matchAll(/^### (제\d+조)/gm)].map(match => match[1]);
  assert.deepEqual(numbers(extract(text, { ...opts, maxChars: 1000 })), ['제1조', '제2조', '제4조']);
  assert.deepEqual(numbers(extract(text, { ...opts, maxChars: 3000 })), ['제1조', '제2조', '제3조']);
  assert.deepEqual(extract(text, { ...opts, maxBlocks: 2 }), extract(text, { maxBlocks: 2, priorityArticles: opts.priorityArticles }));
});
check('일반 위원회 질문은 일반 제목, 이름을 말한 질문은 개별 제목을 우선', () => {
  const common = rule(2, '위원회 운영 지침', article(1, '설치', '교내의 특정 업무를 맡기 위하여 위원회를 구성한다.'));
  const individual = rule(1, '나눔위원회 운영 지침', article(1, '구성', '교내 나눔위원회 구성 및 위원회 운영을 정한다.'));
  assert.equal(search('교내 위원회 구성', individual, common).hits[0].lawId, 2);
  assert.equal(search('교내 나눔위원회 구성', individual, common).hits[0].lawId, 1);
});
check('캠퍼스 일치보다 질문 주제어 일치를 앞세움', () => {
  const place = rule(1, 'WISE캠퍼스 행정 안내', article(1, 'WISE', 'WISE캠퍼스의 일반 사항을 정한다.'));
  const topic = rule(2, '자료 취급 안내', article(1, '반출', '반출은 승인을 받아야 한다.'));
  assert.equal(search('WISE캠퍼스 반출', place, topic).hits[0].lawId, 2);
  assert.deepEqual(search('WISE캠퍼스', place, topic).hits.map(hit => hit.lawId), [1]);
});
const { phraseConcepts, ruleSubject } = require('../src/aliases');
for (const [phrase, term, other] of [
  ['명예퇴직금은 한 번에 주나요', '한꺼번에', '교육은 한 번에 몇 명까지 듣나요'],
  ['심의한 내용을 다른 사람에게 말해도 되나요', '누설', '행사를 학생들에게 알려도 되나요'],
  ['위원장 자리가 비면', '유고', '열람실 좌석이 남으면'],
]) check(`구절의 뜻이 문맥에 맞을 때만 규정 용어를 더함: ${term}`, () => {
  assert(phraseConcepts(phrase).includes(term));
  assert(!phraseConcepts(other).includes(term));
});
check('공통 기구의 설치 운영 표기와 기구별 제목을 구분', () => {
  for (const join of ['', ' 및 ', '·']) assert.equal(ruleSubject('연구소 설치' + join + '운영규정'), '연구소');
  assert.equal(ruleSubject('인문연구소 설치운영규정'), '인문연구소');
});
check('위원장 명칭은 제목에서 확인한 기구명으로만 연결', () => {
  const result = search('학생복지위원장이 공석이면', rule(1, '학생복지위원회규정', article(2,'직무','위원장이 맡는다.')),
    rule(2, '다른 지침', article(3,'구성','생복지위원장이 참석한다.')));
  assert(result.searchTerms.includes('학생복지위원회'));
  assert(!result.searchTerms.includes('생복지위원장'));
});
console.log(`📊 대표 조문·질문 검색 검증: ${passed}개 통과`);
// 질문 낱말, 발췌 계획·규정 연결 시험은 따로 두고 여기서 함께 돌린다.
require('./test-question-words.js');
require('./test-excerpt-plan.js');

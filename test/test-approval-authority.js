'use strict';
const assert = require('node:assert/strict');
const { parseWon, amountRange, readApprovalRows, findApprovalAuthority, formatApprovalAuthority, taskWords } = require('../src/approval-authority.js');
let count = 0;
const check = (name, run) => { run(); count++; };

// 원문 표 형식은 hwp-evidence.js가 만드는 것과 같다. 줄 내용은 위임전결규정(2026.11.12.) 별표에서 옮겼다.
const table = (roles, rows, { president = '총 장' } = {}) => {
  const out = ['| 행 | 열 | 행 병합 | 열 병합 | 내용 |', '| --- | --- | --- | --- | --- |'];
  const cell = (r, c, text, rs = 1, cs = 1) => out.push(`| ${r} | ${c} | ${rs} | ${cs} | ${text} |`);
  cell(1, 1, '업무명', 2); cell(1, 2, '세  부  내  용', 2); cell(1, 3, '전 결 권 자', 1, roles.length); cell(1, 3 + roles.length, president, 2);
  roles.forEach((role, i) => cell(2, 3 + i, role));
  rows.forEach(([work, detail, mark, text = '●'], i) => {
    cell(i + 3, 1, work); cell(i + 3, 2, detail);
    for (let c = 0; c <= roles.length; c++) cell(i + 3, 3 + c, [].concat(mark).includes(c) ? text : '');
  });
  return out.join('\n');
};
const markdown = `### 제6조(전결사항) ② 각 직위의 전결사항은 [별표1]과 같다.

[별표1]

1. 각 부서 공통사항

${table(['실․팀장', '부서장', '부총장'], [
    ['복무관리', '③ 팀원의 근태관리(출장 및 휴가 포함)', 0], ['', '④ 팀원 해외출장, 실․팀장 근태관리(출장 및 휴가 포함)', 1], ['', '⑤ 부서장의 국내․외 출장 및 휴가', 2],
    ['책정예산내 사업시행', '① 1천만원 이하', 0], ['', '② 5천만원 이하', 1], ['', '③ 1억원 이하', 2], ['', '④ 1억원 초과', 3],
  ])}

2. 대학 및 전문·특수대학원

${table(['실·팀장', '부장', '학(원)장', '부총장'], [['기관 운영', '⑭ 소액구매 검수', 0], ['학적', '③ 휴학․복학 시행', 1]])}

※ BMC 산하 단과대학의 교무 및 학생 관련 업무는 유관부서의 협조 결재를 원칙으로 한다.

3. 총무처

<구매팀>

${table(['실·팀장', '처 장', '부총장'], [
    ['예산', '② 예산 협의․조정(2,000만원 이하) ※ 다만, 300만원 미만인 경우 기획예산실 예산 협의 생략(부서 자체 집행)', 0], ['', '③ 예산 협의․조정 (2,000만원 초과)', 1],
    ['구매, 입찰 및 계약체결', '① 추정금액 2,000만원 이하', 0], ['', '② 추정금액 1억원 이하', 1], ['장학', '⑤ 교내장학금 지급', []], ['', '- 1천만원 이하', 0], ['', '- 1천만원 초과', 1],
    ['기타', '① 두 곳에 표시', [0, 1]], ['', '② 글자로 적힌 줄', 1, '협의 후 전결'],
  ])}
`;

check('금액 읽기', () => {
  for (const [text, won] of [['3천만원', 3e7], ['1억 5,000만원', 1.5e8], [30000000, 3e7], ['30,000,000원', 3e7], ['2,000만 원', 2e7], ['천만원', 1e7], ['500만', 5e6], ['1.5억', 1.5e8]]) assert.equal(parseWon(text), won, String(text));
  for (const bad of ['5천', '많이', '', '-3', 0, -1, 1.5, null, {}]) assert.equal(parseWon(bad), null, String(bad));
});
check('금액 구간', () => {
  assert.deepEqual([amountRange('1천만원 초과 5천만원 이하').min, amountRange('1천만원 초과 5천만원 이하').max], [1e7, 5e7]);
  assert.equal(amountRange('5천만원 미만').maxInclusive, false);
  assert.equal(amountRange('제3조에 따른 5명 이하'), null);
  assert.equal(amountRange('예산 협의(2,000만원 이하) ※ 다만, 300만원 미만인 경우 생략').max, 2e7);
});
const { rows, decisionTables, unreadTables } = readApprovalRows(markdown);
check('표 읽기: 이어지는 업무명과 부서 제목', () => {
  assert.equal(decisionTables, 3); assert.equal(unreadTables, 0);
  const travel = rows.find(row => row.detail.startsWith('④ 팀원 해외출장'));
  assert.equal(travel.work, '복무관리'); assert.equal(travel.section, '1. 각 부서 공통사항'); assert.deepEqual(travel.approvers, [{ role: '부서장', delegated: true }]);
  assert.equal(rows.find(row => /추정금액/.test(row.detail)).section, '3. 총무처 > 구매팀');
  assert.deepEqual(rows.find(row => row.detail === '④ 1억원 초과').approvers, [{ role: '총장', delegated: false }]);
  assert.deepEqual(rows.find(row => row.detail === '- 1천만원 이하').path, ['⑤ 교내장학금 지급']);
});
check('표시가 하나가 아닌 줄은 확인 필요', () => {
  assert.equal(rows.find(row => row.detail === '① 두 곳에 표시').needsReview, true);
  const text = rows.find(row => row.detail === '② 글자로 적힌 줄');
  assert.equal(text.needsReview, true); assert.deepEqual(text.approvers, []); assert.equal(text.cells[0].text, '협의후전결');
});
const find = (task, amount, more) => findApprovalAuthority(markdown, { task, amount, ...more });
const who = result => result.matches.map(row => row.approvers[0].role);
check('금액이 드는 구간만', () => {
  for (const [won, role] of [[1e7, '실·팀장'], [2e7, '실·팀장'], [20000001, '처장'], [3e7, '처장']]) assert.equal(who(find('물품 구매 계약', won))[0], role, String(won));
  for (const [won, role] of [[1e7, '실․팀장'], [10000001, '부서장'], [5e7, '부서장'], [1e8, '부총장'], [100000001, '총장']]) {
    const common = find('물품 구매 계약', won).common; assert.equal(common.length, 1); assert.equal(common[0].approvers[0].role, role, String(won));
  }
  assert.deepEqual(who(find('교내장학금 지급', 5e6)), ['실·팀장']); assert.deepEqual(who(find('교내장학금 지급', 5e7)), ['처장']);
});
check('구간이 없는 금액은 다른 줄로 대신하지 않음', () => {
  const result = find('입찰', 5e8);
  assert.equal(result.matches.length, 0); assert.equal(result.uncovered.length, 1); assert.deepEqual(result.uncovered[0].tiers, ['2,000만원 이하', '1억원 이하']);
});
check('금액 없이 찾기와 부서로 좁히기', () => {
  assert.equal(find('해외출장').matches[0].approvers[0].role, '부서장');
  assert.equal(find('휴학').matches[0].approvers[0].role, '부장');
  assert.equal(find('구매', null, { department: '구매팀' }).matches.every(row => row.section.includes('구매팀')), true);
  assert.equal(find('구매', null, { department: '없는부서' }).departmentMatched, false);
  assert.equal(find('우주선 발사').matches.length, 0);
});
check('질문 낱말', () => { assert.deepEqual(taskWords('물품 3천만원 구매하려면 누가 전결이야?'), ['물품', '구매']); });
check('답 문장', () => {
  const text = formatApprovalAuthority(find('물품 구매 계약', 3e7), { ruleTitle: '위임전결규정', revisedAt: '2026.11.12', task: '물품 구매 계약' });
  assert.match(text, /30,000,000원/); assert.match(text, /\*\*처장 전결\*\*/); assert.match(text, /모든 부서 공통 금액 구간/); assert.match(text, /협조·합의/);
  assert.match(formatApprovalAuthority(find('우주선 발사'), { ruleTitle: '위임전결규정', task: '우주선 발사' }), /전결 기준이 없다는 뜻은 아닙니다/);
});
check('개정일이 길게 붙은 제목, 겹친 업무 칸, 삭제된 줄, 계약직', () => {
  const header = markdown.split('\n').find(line => /^\| 행 \|/.test(line)), rule = markdown.split('\n')[markdown.split('\n').indexOf(header) + 1];
  const table = cells => [header, rule, '| 1 | 1 | 2 | 1 | 업 무 명 |', '| 1 | 2 | 2 | 2 | 세부내용 |', '| 1 | 4 | 1 | 2 | 전결권자 |', '| 1 | 6 | 2 | 1 | 총장 |', '| 2 | 4 | 1 | 1 | 팀장 |', '| 2 | 5 | 1 | 1 | 처장 |', ...cells].join('\n');
  const text = `[별표1]\n\n8. 학생처(2024.04.30. 신설)\n\n${table(['| 3 | 1 | 1 | 1 | 장학 |', '| 3 | 2 | 1 | 2 | ④ 학자금 대출 |', '| 3 | 4 | 1 | 1 | ● |', '| 4 | 2 | 1 | 1 | ⑤ 교내장학금 지급 |', '| 4 | 3 | 1 | 1 | 1천만원 이하 |', '| 4 | 4 | 1 | 1 | ● |', '| 5 | 3 | 1 | 1 | 5천만원 이하 |', '| 5 | 5 | 1 | 1 | ● |'])}\n\n9. 총무처 (2013.08.27., 2014.08.07. 2019.06.03. 2022.03.01., 2024.04.30., 2025. 7. 2. 개정, 2026. 7. 15. 개정)\n\n<총괄지원팀> (2009.04.15, 2011.11.21 2013. 4. 4., 2025. 7. 2. 개정)\n\n${table(['| 3 | 1 | 1 | 1 | 구매 |', '| 3 | 2 | 1 | 2 | ① 계약 체결 |', '| 3 | 4 | 1 | 1 | ● |', '| 4 | 1 | 1 | 1 | 인사 |', '| 4 | 2 | 1 | 2 | ① 한시계약직원 임면 |', '| 4 | 5 | 1 | 1 | ● |', '| 5 | 2 | 1 | 2 | <삭 제>(2021.02.23. 개정) |', '| 5 | 6 | 1 | 1 | <삭제> |'])}\n\n* 연구기관은 따로 정한다.\n`;
  const read = readApprovalRows(text);
  assert.deepEqual([...new Set(read.rows.map(row => row.section))], ['8. 학생처', '9. 총무처 > 총괄지원팀']);
  assert.deepEqual(read.rows.filter(row => row.amount).map(row => row.path), [['⑤ 교내장학금 지급'], ['⑤ 교내장학금 지급']]);
  assert.equal(read.rows.some(row => /삭/.test(row.detail)), false);
  assert.deepEqual(read.rows.at(-1).notes, ['* 연구기관은 따로 정한다.']);
  assert.deepEqual(findApprovalAuthority(text, { task: '계약' }).matches.map(row => row.detail), ['① 계약 체결']);
});
check('금액 구간이 맞은 줄이 먼저', () => {
  const text = formatApprovalAuthority(find('물품 구매', 3e7), { ruleTitle: '위임전결규정', task: '물품 구매' });
  assert.match(text, /### 금액 구간이 맞는 줄/); assert.ok(find('물품 구매', 3e7).matches[0].amount);
});
check('조사처럼 끝나는 낱말과 기관 이름', () => {
  assert.deepEqual(taskWords('팀원 휴가 승인'), ['팀원', '휴가']); assert.deepEqual(taskWords('지출결의'), ['지출결의']);
  assert.deepEqual(taskWords('WISE캠퍼스 공사 계약은 누가 승인해?'), ['공사', '계약']);
});
check('어느 업무에나 붙는 말만 맞은 줄은 답이 아님', () => {
  assert.equal(find('법인카드 지급').matches.length, 0);
  const result = find('장학금 반환'); assert.deepEqual(result.unmatchedWords, ['반환']);
  assert.match(formatApprovalAuthority(result, { ruleTitle: '위임전결규정', task: '장학금 반환' }), /'반환'이\(가\) 든 줄은 찾지 못했습니다/);
});
check('부서로 좁혀도 공통사항을 함께 보임', () => {
  const result = find('휴가', null, { department: '구매팀' });
  assert.equal(result.matches.length, 0); assert.ok(result.commonMatched > 0); assert.ok(result.common.some(row => /팀원의 근태관리/.test(row.detail)));
  assert.match(formatApprovalAuthority(result, { ruleTitle: '위임전결규정', task: '휴가', department: '구매팀' }), /모든 부서에 적용되는 아래 공통 기준/);
});
check('조사와 묻는 말만 떼어 냄', () => {
  assert.deepEqual(taskWords('운영위원회의 운영'), ['운영위원회', '운영']); assert.deepEqual(taskWords('교무회의 개최'), ['교무회의', '개최']); assert.deepEqual(taskWords('홍보활동의 지원'), ['홍보활동', '지원']);
  assert.deepEqual(taskWords('해외출장 가려면 누구 결재를 받아야 하나요'), ['해외출장']);
});
check('다른 낱말이 맞은 줄이 비슷한 말로 맞은 줄을 밀어내지 않음', () => {
  const result = find('해외 비품 구매 입찰', 3e7); assert.equal(result.matches[0].approvers[0].role, '처장');
  const lecture = markdown.replace('소액구매 검수', '강의료 지급').replace('휴학․복학 시행', '외부 감사 시행');
  assert.ok(findApprovalAuthority(lecture, { task: '외부 강사료 지급' }).matches.some(row => /강의료 지급/.test(row.detail)));
});
console.log(`Approval authority: ${count} cases passed`);

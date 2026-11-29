'use strict';
// Invented formats only: zero telephone/account groups, reserved example.com,
// and deliberately invalid resident/card check digits. No real person or secret.
const phone='010-0000-0000',resident=['000101','1000000'].join('-');
const variants=s=>[s,s.replaceAll('-',' '),s.replaceAll('-','.'),s.replaceAll('-','\n'),s.replaceAll('-','–'),s.replaceAll('-','—'),s.replaceAll('-','‐'),s.replace(/[0-9]/g,d=>String.fromCharCode(d.charCodeAt(0)+0xfee0)),s.split('').join('\u200b'),s.replaceAll('-',''),s.replaceAll('-','').split('').join(' '),'문장'+s+'포함'];
const blocked=[...variants(phone),...variants(resident),...variants('02-000-0000'),...variants('070-0000-0000'),'+82 10 0000 0000','+82-2-000-0000','1588-0000','user@example.com','user @ example . com','계좌번호: 000-000-000000','카드: 0000-0000-0000-0000','비밀번호: synthetic-only','api_key=synthetic-only','인증토큰: synthetic-only','Bearer synthetic-only',...variants('4000-0000-0000-0000').filter(s=>s!=='4000000000000000')];
const normal=[];
for(let i=1;i<=20;i++)normal.push(
 `문서번호 총무팀-2026-${i} 관련 규정`,
 `규정 코드 3-4-${i} 제${i}조 제2항 제3호`,
 `금액 ${i},000,000원과 ${i}억원 예산`,
 `2026-11-${String(i).padStart(2,'0')} 시행일`,
 `2025.01.01부터 2026.11.${i}까지 기간`,
 `교육부 고시 제2026-${i}호와 공고 제${i}호`,
 `법률 제${10000+i}호 제${i}조의2`,
 `일반 식별 숫자 123456789012${i%10} 관련`,
 `대표번호는 홈페이지에서 확인하는 안내 ${i}`,
 `사업자등록번호 000-00-${String(i).padStart(5,'0')} 확인`
);
normal.push('비밀번호 변경 방법은 무엇인가요?','계좌번호 제출 절차','유선 전화번호 안내 규정','연락처와 이메일 수집 근거','2024.01.01 2025.01.01 시행일 비교','금액 15880000원','15880000원을 지급','15880000원이며','1000000000000000원 예산','법령번호 1234567890123456','문서번호 2026-1111-0000-0000','제123조의12 제999항 10호','URL https://example.com/rules','사업자등록번호 000-00-00000');
// Nonzero-leading amounts: no trailing word can change their classification.
const amountCases=[];
for(const prefix of ['12','15','16','18','23','34','45','67','99','8210','822','8231'])for(let digits=6;digits<=12;digits++)
 for(const suffix of ['', '원', '원씩', '원짜리', '원으로는', '원에', '원을', ' 원', ' 원씩', ' 원짜리', ' 원으로는', ' 원 집행'])
  amountCases.push(prefix.padEnd(digits,'0')+suffix);
module.exports={blocked,normal,phone,resident,amountCases};

'use strict';
const assert=require('node:assert/strict');
const {success,failure,serializeOutcome}=require('../src/protocol');
const {eligible,preserve,unavailable}=require('../src/question-evidence');
let passed=0;const check=(name,fn)=>{fn();passed++;console.log('  ✅ '+name);};
const art=(n,text)=>`### 제${n}조(검토)\n${text}`;
const text1=art(1,'기존 핵심어 근거'),text2=art(2,'질문의 구체적인 답\n\n다만, 예외를 반드시 확인한다.\n\n| 조건 | 결과 |\n|---|---|\n| 예외 | 허용 |');
function rule(id,text,overrides={}) {return {lawId:id,historyId:id*10,title:'검토규정 '+id,sourceUrl:`https://example.org/law/${id}/${id*10}`,sourceType:'원문 HWP(별표 포함)',revisedAt:'2026.01.01',evidenceStatus:'partial',incompleteReasons:['CANDIDATE_RULE'],excerpt:{text,blockCount:text.split(/\n\s*\n/).length,truncated:false},...overrides};}
const outcome=rules=>success('기존 표시문',{rules,search:{keywords:{applied:true}},evidenceStatus:'partial'});
const docs=rules=>new Map(rules.map(r=>[`${r.lawId}:${r.historyId}`,{markdown:r.excerpt.text,sourceType:r.sourceType}]));
const primary=outcome([rule(1,text1),rule(2,text1),rule(3,text1)]);
const qr=rule(1,text1+'\n\n'+text2);
check('실제 질문 발췌의 우선목록 밖 조문을 표·단서까지 추가',()=>{
 const before=JSON.stringify(primary);const q=outcome([qr]);const r=preserve(primary,q,docs(q.data.rules),'질문');
 assert.equal(JSON.stringify(primary),before);assert.deepEqual(r.data.rules.map(x=>x.lawId),[1,2,3]);
 assert(r.data.rules[0].excerpt.text.startsWith(text1));assert(r.data.rules[0].excerpt.text.includes(text2));
 assert.deepEqual(r.data.rules[0].excerpt.questionEvidence.articles,['제2조']);assert(r.text.startsWith(primary.text));
 assert(r.text.includes('LAW_ID / HISTORY_ID: 1 / 10')&&r.text.includes(qr.sourceUrl));
 assert.equal(r.data.questionEvidence.origin,'question_only');assert.equal(serializeOutcome('lookup',r).structuredContent.ok,true);
});
check('질문 3위 규정은 기존 상위 3과 별도 배열에서 출처를 보존',()=>{
 const q=outcome([rule(1,text1),rule(2,text1),rule(4,text2)]);const r=preserve(primary,q,docs(q.data.rules),'질문');
 assert.deepEqual(r.data.rules,primary.data.rules);const [added]=r.data.questionEvidence.additionalRules;
 assert.equal(added.lawId,4);assert.equal(added.historyId,40);assert.equal(added.evidenceOrigin,'question_only');assert.equal(added.excerpt.text,text2);
 assert(r.text.includes(added.title)&&r.text.includes(added.sourceUrl));
});
check('같은 제목 다른 규정 ID는 원래 규정의 발췌에 합치지 않음',()=>{
 const other=rule(7,text2,{title:primary.data.rules[0].title});const q=outcome([other]);const r=preserve(primary,q,docs([other]),'질문');
 assert.deepEqual(r.data.rules,primary.data.rules);assert.equal(r.data.questionEvidence.additionalRules[0].lawId,7);
});
for(const overrides of [{historyId:99},{sourceType:'HTML 본문'},{sourceUrl:'https://example.org/other'}])check('출처/연혁 차이 혼합 금지 '+JSON.stringify(overrides),()=>{
 const other=rule(1,text2,overrides);const q=outcome([other]);const r=preserve(primary,q,docs([other]),'질문');
 assert.deepEqual(r.data.rules,primary.data.rules);assert.equal(r.data.questionEvidence.omitted[0].reason,'SOURCE_MISMATCH');assert(!r.text.includes(text2));
});
for(const heading of ['## 부칙','부칙(2025.1.1.)','[별표 1]','[별지 제1호 서식]'])check('번호가 같은 부칙·별표·서식을 본칙으로 승격하지 않음 '+heading,()=>{
 const qrule=rule(1,text1+'\n\n'+heading+'\n\n'+text2);const q=outcome([qrule]);assert.equal(preserve(primary,q,docs([qrule]),'질문'),primary);
});
check('발췌에서 부속 경계가 빠져도 원문에서 본칙을 검증',()=>{
 const qrule=rule(1,text2);const q=outcome([qrule]);const documents=docs([rule(1,text1+'\n\n[별표 1]\n\n'+text2)]);const r=preserve(primary,q,documents,'질문');
 assert(!r.text.includes(text2));assert.equal(r.data.questionEvidence.omitted[0].reason,'QUESTION_ARTICLE_INCOMPLETE_OR_UNVERIFIED');
});
check('제목 번호만 같고 실제 원문 문장이 다르면 추가하지 않음',()=>{
 const qrule=rule(1,art(2,'다른 규정에서 가져온 말'));const q=outcome([qrule]);const r=preserve(primary,q,docs([qr]),'질문');assert(!r.text.includes('다른 규정에서 가져온 말'));
});
check('질문 발췌가 잘려 단서·표가 빠지면 완전한 조문처럼 보존하지 않음',()=>{
 const qrule=rule(1,text2.slice(0,30));const q=outcome([qrule]);const r=preserve(primary,q,docs([qr]),'질문');
 assert.deepEqual(r.data.rules,primary.data.rules);assert.equal(r.data.questionEvidence.status,'partial');
});
check('키워드 발췌가 같은 조문 일부만 담았으면 질문의 완전한 조문을 보완',()=>{
 const p=outcome([rule(1,text2.slice(0,30))]);const q=outcome([rule(1,text2)]);const r=preserve(p,q,docs(q.data.rules),'질문');assert(r.data.rules[0].excerpt.text.endsWith(text2));
});
check('기존 추가 조문 3개가 자리를 쓰면 새 후보가 밀어내지 못함',()=>{
 const original=rule(1,text1+'\n\n'+art(7,'기존 추가 7')+'\n\n'+art(8,'기존 추가 8')+'\n\n'+art(9,'기존 추가 9'));
 original.excerpt.additionalArticles={included:['제7조','제8조','제9조'],omitted:[]};const p=outcome([original]);const q=outcome([qr]);const r=preserve(p,q,docs([qr]),'질문');
 assert.deepEqual(r.data.rules,p.data.rules);assert.equal(r.data.questionEvidence.omitted[0].reason,'QUESTION_EVIDENCE_LIMIT');assert(r.text.startsWith(p.text));
});
check('기존 추가 뒤의 빈 자리만 사용하며 순서와 글을 유지',()=>{
 const original=rule(1,text1+'\n\n'+art(7,'기존 추가 7'));original.excerpt.additionalArticles={included:['제7조'],omitted:[]};
 const p=outcome([original]);const q=outcome([qr]);const r=preserve(p,q,docs([qr]),'질문');
 assert(r.data.rules[0].excerpt.text.startsWith(original.excerpt.text));assert.deepEqual(r.data.rules[0].excerpt.additionalArticles,original.excerpt.additionalArticles);
});
check('추가 글자 한도를 넘는 조문은 단서에서 자르지 않고 보류',()=>{
 const qrule=rule(1,art(2,'긴 단서 '.repeat(1500)));const q=outcome([qrule]);const r=preserve(primary,q,docs([qrule]),'질문');
 assert.deepEqual(r.data.rules,primary.data.rules);assert(r.data.questionEvidence.omitted.some(x=>x.reason==='QUESTION_EVIDENCE_LIMIT'));
});
check('새 규정·새 조문 수 상한을 지킴',()=>{
 const rs=[4,5,6,7].map(id=>rule(id,[2,3,4,5].map(n=>art(n,'본문')).join('\n\n')));const r=preserve(primary,outcome(rs),docs(rs),'질문');
 assert.equal(r.data.questionEvidence.additionalRules.length,3);assert(r.data.questionEvidence.additionalRules.every(x=>x.excerpt.completeArticles.length===3));
});
check('질문 조회 실패는 원래 성공 근거를 남기고 추가 실패로 표시',()=>{
 const r=preserve(primary,failure('UPSTREAM_UNAVAILABLE','실패'),new Map(),'질문');assert.deepEqual(r.data.rules,primary.data.rules);assert.equal(r.data.questionEvidence.status,'unavailable');assert.equal(r.data.questionEvidence.reason,'UPSTREAM_UNAVAILABLE');
 assert(r.text.startsWith(primary.text));assert(unavailable(primary,'TIMEOUT').ok);
});
check('질문 조회와 근거가 같으면 기존 응답 객체를 그대로 반환',()=>assert.equal(preserve(primary,primary,docs(primary.data.rules),'질문'),primary));
check('일반 자동 keywords 요청만 추가 조회 허용',()=>assert(eligible({query:'물품 관리',keywords:'관리, 사용'},primary)));
for(const key of ['max_rules','max_sections','max_chars','terms','rule_keyword','law_id','as_of','date','history_id'])check('명시 입력이면 추가 조회 없음 '+key,()=>assert(!eligible({query:'물품 관리',keywords:'관리, 사용',[key]:key==='terms'?'':1},primary)));
for(const args of [{query:'물품 관리'},{query:'제2조 물품',keywords:'관리'},{query:'물품 관리',keywords:'별표1'},{query:'물품 관리',keywords:''}])check('질문만·선택자·빈 핵심어 경로 불변 '+JSON.stringify(args),()=>assert(!eligible(args,primary)));
check('키워드가 실제 적용되지 않았으면 질문 재조회 없음',()=>assert(!eligible({query:'물품 관리',keywords:'없는용어'},success('',{search:{keywords:{applied:false}}}))));
check('추가 후보의 캠퍼스·원문 대체 경고도 본문에 보존',()=>{
 const other=rule(4,text2,{scopeFirstArticle:['wise'],scopeNameOnly:true,warning:{message:'합성 원문 대체 주의'}});
 const r=preserve(primary,outcome([other]),docs([other]),'질문');
 assert(r.text.includes('WISE캠퍼스')&&r.text.includes('기관·캠퍼스 이름만')&&r.text.includes('합성 원문 대체 주의'));
});
console.log(`Question evidence preservation: ${passed} passed / 0 failed`);

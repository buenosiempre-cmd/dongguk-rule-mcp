'use strict';
const assert=require('node:assert/strict');
const gate=require('../src/sensitive-input');
const {hasSensitiveInput:finance}=require('../src/finance');
const {maskQuery}=require('../src/query-log');
const {blocked,normal,phone,resident,amountCases}=require('./fixtures/sensitive-input-cases');
let passed=0;
function check(label,fn){try{fn();passed++;}catch{throw new Error('Sensitive-input test failed: '+label);}}
blocked.forEach((s,i)=>check('synthetic blocked '+i,()=>assert(gate.hasSensitiveInput(s))));
normal.forEach((s,i)=>check('normal control '+i,()=>assert(!gate.hasSensitiveInput(s))));
for(const args of [{facts:{nested:[{contact:phone}]}},{keywords:['출장',phone]},{['user@example.com']:'x'},{facts:{password:'synthetic-only'}},{facts:{password:['synthetic-only']}},{facts:{api_key:{value:'synthetic-only'}}},{facts:{api_key:'synthetic-only'}},{facts:{계좌번호:'000000000000'}}, {article:phone},{universities:['seoul',phone]}])check('recursive values and labels',()=>assert(gate.hasSensitiveInput(args)));
check('numeric identifiers are not strings',()=>assert(!gate.hasSensitiveInput({law_id:1234567890123456,history_id:1234567890123456,article:12})));
check('old finance long-number denial retained',()=>{const x='1234567890123456';assert(finance(x));assert(gate.blocksToolInput('review_finance_case',{query:x}));assert(!gate.blocksToolInput('search_rule',{keyword:x}));});
check('mask-only business number',()=>{assert(!gate.hasSensitiveInput('000-00-00000'));assert(maskQuery('000-00-00000').text.includes('[사업자번호]'));});
check('mask-only unspecified account shape',()=>{assert(!gate.hasSensitiveInput('000-000-000000'));assert(maskQuery('000-000-000000').text.includes('[계좌번호]'));});
check('query remains intact during check',()=>{const q={query:'2026-11-29 제1조의2',keywords:['규정','별표']};const before=JSON.stringify(q);gate.hasSensitiveInput(q);assert.equal(JSON.stringify(q),before);});
check('cycles in direct callers do not hang',()=>{const x={text:'정상'};x.self=x;assert(!gate.hasSensitiveInput(x));x.data=phone;assert(gate.hasSensitiveInput(x));});
check('overlapping email and credential masks cover the entire value',()=>assert.equal(maskQuery('password: user@example.com/synthetic-only').text,'[비밀값]'));
// Identifier format stays blocked regardless of the following word.
const ordinaryWords=['원본','원칙','조교','조문','억울합니다','원으로부터','조직','원이며나라'];
for(const suffix of ordinaryWords)for(const gap of ['', ' ', '\n'])for(const value of [phone,phone.replaceAll('-','')])
 check('amount boundary must not swallow prose',()=>assert(gate.hasSensitiveInput(value+gap+suffix)));
for(const suffix of ['원','원과','원을','원이며','조','억'])
 check('formatted phone cannot become money',()=>assert(gate.hasSensitiveInput(phone+suffix)));
for(const suffix of ['원','만원','억원','조원','억','조','원을','원과','원이며','원입니다','원까지'])for(const gap of ['', ' '])
 check('complete amount unit remains valid',()=>assert(!gate.hasSensitiveInput('15880000'+gap+suffix+' 지급')));
amountCases.forEach((text,i)=>check('amount format matrix '+i,()=>{
 assert(!gate.hasSensitiveInput(text));
 assert(!gate.blocksToolInput('lookup_dongguk_rule',{query:text+' 구매 규정'}));
 assert(!finance(text));
}));
for(const prefix of ['15','16','18']){
 const digits=prefix+'000000';
 check('bare representative number is mask-only',()=>assert.deepEqual(gate.maskSensitiveText(digits),{text:'[숫자]',masked:['digits']}));
 for(const sep of ['-','.',' ','  ','\n','–'])for(const tail of ['', ' 원본','원씩','원짜리',' 원으로는'])
  check('separated representative number remains blocked',()=>assert(gate.hasSensitiveInput(digits.slice(0,4)+sep+digits.slice(4)+tail)));
}
for(const digits of ['821000000000','8220000000','823100000000']){
 check('bare country code is an ambiguous number',()=>assert(!gate.hasSensitiveInput(digits+'원씩')));
 check('explicit international plus remains blocked',()=>assert(gate.hasSensitiveInput('+'+digits+' 원본')));
}
for(const input of [phone,phone.replaceAll('-',''),resident,'4000-0000-0000-0000'])for(const tail of ['원씩','원짜리','원으로는',' 원본'])
 check('other identifier formats never use a currency exception',()=>assert(gate.hasSensitiveInput(input+tail)));
for(const length of [24,128,255,256,257,300,512,1000,1999,2000,2001,4097]){
 const token='a1'+'b'.repeat(length-2);
 check('entire long mixed token masked',()=>assert.deepEqual(gate.maskSensitiveText(token),{text:'[비밀값]',masked:['secret']}));
 check('stored and re-masked token never exposes prefix',()=>{
  assert.equal(maskQuery(token).text,'[비밀값]');
  const {sanitizeEntry}=require('../scripts/sync-query-log-notion');
  const sanitize=r=>sanitizeEntry({schemaVersion:1,id:require('node:crypto').randomUUID(),ts:new Date().toISOString(),tool:'search_rule',...r});
  assert.equal(sanitize({query:token,topRule:token}).query,'[비밀값]');
  assert.equal(sanitize({query:token,topRule:token}).topRules[0].title,'[비밀값]');
 });
}
for(const token of ['a'.repeat(2000)+'1','1'+'a'.repeat(2000),'x7'.repeat(1200)])
 check('token classification precedes original 2000-unit cutoff',()=>{
  assert.equal(maskQuery(token).text,'[비밀값]');
  assert.equal(maskQuery(token).truncated,true);
  assert.equal(require('../scripts/sync-query-log-notion').sanitizeEntry({schemaVersion:1,id:require('node:crypto').randomUUID(),ts:new Date().toISOString(),tool:'search_rule',query:token}).query,'[비밀값]');
 });
check('nested wide masks and unicode retain no long token suffix',()=>assert.equal(gate.maskSensitiveText('Ⅰ password: user@example.com/'+ 'x7'.repeat(150)+' Ⅳ').text,'Ⅰ [비밀값] Ⅳ'));
check('short mixed identifier boundary retained',()=>assert.equal(gate.maskSensitiveText('a1'+'b'.repeat(21)).text,'a1'+'b'.repeat(21)));
for(const text of ['행정조교Ⅰ','Ⅰ Ⅱ Ⅳ Ⅻ 규정','ＡＢＣ １２３ 제１조','ﬁ ㍿ ① 😀','행정조교Ⅰ\u200b 규정','학칙 e\u0301'])
 check('unmasked original is byte-identical',()=>assert.deepEqual(gate.maskSensitiveText(text),{text,masked:[]}));
for(const value of [phone,phone.replace(/[0-9]/g,d=>String.fromCharCode(d.charCodeAt(0)+0xfee0)),phone.split('').join('\u200b')])
 check('mask positions map back to original surrounding text',()=>assert.equal(gate.maskSensitiveText('Ⅰ😀학 '+value+' Ⅳ ﬁ').text,'Ⅰ😀학 [전화번호] Ⅳ ﬁ'));
check('normalized account digits are masked with original label',()=>assert.equal(gate.maskSensitiveText('Ⅰ 계좌번호： ０００－０００－００００００ Ⅳ').text,'Ⅰ 계좌번호： [계좌번호] Ⅳ'));
check('expanded compatibility characters inside email are fully masked',()=>assert.equal(gate.maskSensitiveText('Ⅰ ｕｓｅｒ＠ｅｘａｍｐｌｅ．ｃｏｍ Ⅳ').text,'Ⅰ [이메일] Ⅳ'));
check('long explicit credential including punctuation is entirely masked',()=>assert.equal(gate.maskSensitiveText('password: '+'a/'.repeat(300)).text,'[비밀값]'));
console.log(`Sensitive input: ${passed} passed / 0 failed; ${normal.length} normal controls; ${amountCases.length} amount cases`);

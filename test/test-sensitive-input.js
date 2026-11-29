'use strict';
const assert=require('node:assert/strict');
const gate=require('../src/sensitive-input');
const {hasSensitiveInput:finance}=require('../src/finance');
const {maskQuery}=require('../src/query-log');
const {blocked,normal,phone}=require('./fixtures/sensitive-input-cases');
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
console.log(`Sensitive input: ${passed} passed / 0 failed; ${normal.length} normal controls`);

'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {futureEditionNotice,editionEnforcement,kstDate}=require('../src/future-edition');
let passed=0;const check=(name,fn)=>{fn();passed++;console.log('  ✅ '+name);};
const now=new Date('2030-11-29T03:00:00Z'),revision='2030-11-12';
const clause='이 개정 규정은 2030년 12월 1일부터 시행한다.';
const body='# 합성규정\n\n### 제1조(목적)\n합성 내용을 정한다.\n\n## 부칙 (2030.11.12. 개정)\n\n### 제1조(시행일)\n'+clause;
const inspect=(markdown,extra={})=>futureEditionNotice({markdown,lawId:900,historyId:9001,revisedAt:revision,now,textComplete:true,...extra});
check('판본 전체 시행일과 KST 기준일',()=>{const n=inspect(body);assert.equal(n.status,'not_yet_effective');assert.equal(n.effectiveAt,'2030-12-01');assert.equal(n.checkedAt,'2030-11-29');});
check('추출 완전성 미확인·partial은 미래 날짜만 남기고 확인 필요',()=>{for(const textComplete of [false,undefined]){const n=inspect(body,{textComplete});assert.equal(n.status,'requires_review');assert.equal(n.effectiveAt,null);assert.deepEqual(n.dates,['2030-12-01']);}});
check('KST 시행 당일 자정에는 안내 없음',()=>{assert.equal(inspect(body,{now:new Date('2030-11-30T15:00:00Z')}),null);assert(inspect(body,{now:new Date('2030-11-30T14:59:59Z')}));assert.equal(kstDate(new Date('2030-11-30T15:00:00Z')),'2030-12-01');});
for(const [label,changed] of [
 ['특정 조문만 시행',body.replace(clause,'제5조의 개정규정은 2030년 12월 1일부터 시행한다.')],
 ['다른 날 시행 단서',body+'\n다만, 제2조는 2031년 1월 1일부터 시행한다.'],
 ['경과조치·적용일',body+'\n### 제2조(경과조치)\n종전 계약에는 이 규정을 적용하지 않는다.'],
 ['최신 무일자 선언',body+'\n이 규정은 공포한 날부터 시행한다.'],
 ['낫표 인용',body.replace(clause,'「'+clause+'」는 폐지한다.')],
 ['부칙 개정일 불일치',body.replace('2030.11.12. 개정','2029.11.12. 개정')],
 ['부칙 날짜 없음',body.replace(' (2030.11.12. 개정)','')],
])check(label+'는 확정하지 않음',()=>assert.equal(inspect(changed).status,'requires_review'));
check('부칙 날짜와 연혁 날짜가 모두 없으면 확정하지 않음',()=>assert.equal(inspect(body.replace(' (2030.11.12. 개정)',''),{revisedAt:''}).status,'requires_review'));
check('오래된 부칙 미래일을 최신 판본에 승격하지 않음',()=>assert.equal(inspect(body+'\n\n## 부칙 (2030.11.13. 개정)\n이 규정은 공포한 날부터 시행한다.',{revisedAt:'2030-11-13'}),null));
check('본문·별표 계약의 시행일은 제외',()=>{assert.equal(inspect('### 제1조(목적)\n'+clause),null);assert.equal(inspect('# 규정\n[별표1]\n'+body),null);assert.equal(inspect(body+'\n[별표1]\n## 부칙 (2031.1.1. 개정)\n이 계약은 2031년 2월 1일부터 시행한다.').effectiveAt,'2030-12-01');});
check('과거 부칙의 별표 참조·부칙 삭제 문장은 경계가 아님',()=>{assert.equal(inspect('## 부칙 (2029.1.1. 개정)\n<별표>의 기준을 바꾼다.\n'+body).status,'not_yet_effective');assert.equal(inspect(body+'\n### 제2조(삭제)\n부칙(2029.1.1.) 제4조를 삭제한다.').status,'requires_review');});
check('과거·invalid 날짜는 알림 없음',()=>{assert.equal(inspect(body.replaceAll('12월 1일','2월 30일')),null);assert.equal(inspect(body.replaceAll('12월 1일','11월 1일')),null);});
check('날짜만 있고 일반 규정 주어 없으면 확인 필요',()=>assert.equal(inspect(body.replace('이 개정 규정은 ','')).status,'requires_review'));

// In-memory MCP: freeze civil time; only isolated cached synthetic rules.
const RealDate=Date;global.Date=class extends RealDate{constructor(...a){super(...(a.length?a:[now.getTime()]));}static now(){return now.getTime();}};
const root=fs.mkdtempSync(path.join(os.tmpdir(),'future-edition-'));
process.env.XDG_CACHE_HOME=root;process.env.DONGGUK_RULE_COOKIE='';process.env.DONGGUK_MCP_NO_CACHE='0';process.env.DONGGUK_MCP_SEMANTIC='0';
const fetchPath=require.resolve('node-fetch');require(fetchPath);let network=0;
require.cache[fetchPath].exports=async(url)=>{if(String(url).includes('/search/'))return {ok:true,text:async()=>`<p class="infoLeft"><span>1</span>건</p><table><tbody class="tbody"><tr><td class="tbody_txt"><a href="javascript:lawSearchFullViewSrv('900','9001');"><span onclick='showSearchText("test")'></span><span onclick='showSearchText("합성규정")'></span></a></td></tr></tbody></table>`};network++;await new Promise(r=>setTimeout(r,250));throw Error('delayed offline fixture');};
function seed(category,key,value){const dir=path.join(root,'dongguk-rule-mcp/v2/public',category);fs.mkdirSync(dir,{recursive:true});const file=path.join(dir,key+'.json');fs.writeFileSync(file,JSON.stringify(value));fs.utimesSync(file,now,now);}
const prior=body.replaceAll('2030.11.12.','2030.1.1.').replace('2030년 12월 1일','2030년 1월 1일');
const histories=[{historyId:9001,revisedAt:revision},{historyId:9000,revisedAt:'2030-01-01'}];
seed('history','900',histories);seed('catalog','all',[{lawId:900,historyId:9001,title:'합성규정',revisedAt:revision,code:'test'}]);
seed('content-v4','900_9001',{title:'합성규정',markdown:body});seed('content-v4','900_9000',{title:'합성규정',markdown:prior});
seed('original-structure-v2','900_9001',{markdown:body,structure:{coverage:{status:'covered',rawAudit:'checked',diagnostics:[]}}});
const {Client}=require('@modelcontextprotocol/sdk/client/index.js'),{InMemoryTransport}=require('@modelcontextprotocol/sdk/inMemory.js');
const {createServer}=require('../src/index');
(async()=>{const server=createServer({profile:'rules'}),client=new Client({name:'future-test',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
const call=async(name,args)=>{const r=await client.callTool({name,arguments:args});assert.equal(r.structuredContent.ok,true,JSON.stringify(r));return r;};
try{
 for(const tool of ['get_rule_content','get_rule_full_text','lookup_dongguk_rule']){
  const r=await call(tool,{law_id:900});const d=r.structuredContent.data,n=d.futureEditionNotice||d.futureEditionNotices?.[0];
  check(tool+' 앞 안내·조회 판본 유지·직전 판본 확인 필요',()=>{assert.deepEqual(n.dates,['2030-12-01']);assert.equal(n.previousEdition.historyId,9000);assert.equal(n.previousEdition.confirmedEffective,undefined);assert.equal(n.previousEdition.applicability,'requires_review');assert.match(r.content[0].text,/^> ⚠ \[/);assert(!r.content[0].text.includes('지금 시행 중인 것은 직전 판본'));assert.equal(d.historyId||d.rules[0].historyId,9001);assert.equal(n.status,tool==='get_rule_content'?'requires_review':'not_yet_effective');});
 }
 const verification=await call('verify_rule_citations',{text:'「합성규정」 제1조'});check('MCP 인용 검증 경로에도 표시',()=>{assert(verification.structuredContent.data.citations[0].futureEditionNotice);assert.match(verification.content[0].text,/✓ \[시행일 확인 필요\]/);});
 const c=await call('get_rule_content',{law_id:900,article:1});check('필터 본문에는 안내를 삽입하지 않음',()=>{assert.equal(c.structuredContent.data.articles.length,1);assert(!c.structuredContent.data.contentMarkdown.includes('시행 전 판본'));});
 const f=await call('get_rule_full_text',{law_id:900});check('전문 바이트와 cursor 해시 유지',()=>assert.equal(f.structuredContent.data.contentMarkdown,body));
 const dated=await call('applicable_rule',{law_id:900,date:'2030-11-29',compare_with_current:false});check('기준일 지정은 기존 동작 유지',()=>assert.equal(dated.structuredContent.data.futureEditionNotices,undefined));
 const old=await call('get_rule_content',{law_id:900,history_id:9000});check('시행 중인 과거 판본에는 안내 없음',()=>assert.equal(old.structuredContent.data.futureEditionNotice,undefined));
 // Current citation resolution uses a seeded title search through the public cache.
 const {verifyRuleCitations}=require('../src/citations');
 const v=await verifyRuleCitations('「합성규정」 제1조',{searchRule:async()=>({hits:[{lawId:900,historyId:9001,title:'합성규정'}]}),resolveLatest:async()=>histories[0],getRuleMarkdown:async()=>body,describeFutureEdition:async()=>inspect(body)});
 check('인용 ✓는 실존 판정 유지·옆에 시행 전 표시',()=>{assert.equal(v.citations[0].status,'EXISTS');assert.equal(v.summary.verified,1);assert.match(v.text,/✓ \[시행 전 판본\]/);assert(v.citations[0].futureEditionNotice);});
 seed('content-v4','900_9000',{title:'합성규정',markdown:body.replaceAll('2030.11.12.','2030.1.1.')});
 const pp=await call('get_rule_content',{law_id:900});check('직전 판본도 미래 시행이면 현행 단정 금지',()=>{assert.equal(pp.structuredContent.data.futureEditionNotice.previousEdition.confirmedEffective,undefined);assert(!pp.content[0].text.includes('지금 시행 중인 것은 직전 판본'));});
 seed('history','900',[{historyId:9002,revisedAt:'2030-11-15'},...histories]);
 const historicFuture=await call('get_rule_content',{law_id:900,history_id:9001});check('지정 과거 판본의 직전 판본을 현행으로 단정하지 않음',()=>assert.equal(historicFuture.structuredContent.data.futureEditionNotice.previousEdition.confirmedEffective,undefined));
 seed('history','900',[histories[0],{historyId:8999,revisedAt:'2029-01-01'}]);
 const missing=await call('get_rule_content',{law_id:900});check('직전 본문 캐시 미스에도 추가 요청 없이 원래 응답 유지',()=>{assert.equal(missing.structuredContent.data.futureEditionNotice.status,'requires_review');assert.equal(missing.structuredContent.data.futureEditionNotice.previousEdition.confirmedEffective,undefined);});
 // I1: a past commencement never proves current effect, including control.
 seed('history','900',histories);
 const tools=['get_rule_content','get_rule_full_text','lookup_dongguk_rule','verify_rule_citations'];
 for(const [label,oldBody] of [['만료',prior.replace('합성 내용을 정한다.','합성 내용을 정한다.\n\n### 제2조(유효기간)\n이 규정은 2030년 11월 20일까지 효력을 가진다.')],['폐지',prior.replace('합성 내용을 정한다.','합성 내용을 정한다.\n\n### 제2조(폐지)\n이 규정은 2030년 11월 20일에 폐지한다.')]]){
  seed('content-v4','900_9000',{title:'합성규정',markdown:oldBody});
  for(const tool of tools){const r=await call(tool,tool==='verify_rule_citations'?{text:'「합성규정」 제1조'}:{law_id:900}),d=r.structuredContent.data,n=d.futureEditionNotice||d.futureEditionNotices?.[0]||d.citations?.[0].futureEditionNotice;
   check(label+' 직전 판본: '+tool,()=>{assert.equal(n.previousEdition.historyId,9000);assert(!('confirmedEffective' in n.previousEdition));assert(!('effectiveAt' in n.previousEdition));assert.equal(n.previousEdition.applicability,'requires_review');assert(!r.content[0].text.includes('지금 시행 중인 것은 직전 판본'));});
  }
 }
 // R1: diagnostics and unknown completeness affect date confidence, not excerpts.
 for(const [label,coverage] of [['부칙 누락',{status:'partial',rawAudit:'checked',diagnostics:[{code:'EMPTY_AUXILIARY_CONTENT',message:'부칙 경과조치 일부 추출 누락(합성)'}]}],['완전성 미검증',null],['raw 미검증',{status:'covered',rawAudit:'not_supplied'}],['그림 있음',{status:'covered',rawAudit:'checked',counts:{images:1}}]]){
  seed('original-structure-v2','900_9001',{markdown:body,structure:{coverage}});
  for(const tool of ['get_rule_full_text','lookup_dongguk_rule']){const r=await call(tool,{law_id:900}),d=r.structuredContent.data,n=d.futureEditionNotice||d.futureEditionNotices[0];
   check(label+': '+tool,()=>{assert.equal(n.status,'requires_review');assert.equal(n.textComplete,false);assert.equal(n.effectiveAt,null);assert.deepEqual(n.dates,['2030-12-01']);});
  }
 }
 check('R2: 250ms 실패 upstream이 있어도 안내 추가 요청은 0',()=>assert.equal(network,0));
 console.log(`Future edition notices: ${passed} cases passed; optional network failures ${network}`);
}finally{global.Date=RealDate;await client.close();await server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

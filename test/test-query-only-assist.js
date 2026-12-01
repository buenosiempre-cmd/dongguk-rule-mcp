'use strict';
const assert = require('node:assert/strict');
const {assistMode,collectToc,buildAssist,LIMITS} = require('../src/query-only-assist');
let passed=0;
function check(name, fn){fn();passed++;console.log('  ✅ '+name);}
const doc='### 제1조(목적) 본문은 목차에 넣지 않는다.\n기준 내용\n\n### 제2조의12(절차(예외))\n두 번째 본문\n\n### 제3조 제목 불명확\n본문\n\n부칙(2020.1.1.)\n### 제1조(시행일)\n부칙 본문';
const source=collectToc(doc,'### 제1조(목적) 본문은 목차에 넣지 않는다.\n기준 내용',7,70);
check('제목만·가지조문·괄호·부칙 제외',()=>assert.deepEqual(source.rows,[{article:'제1조',heading:'제1조(목적)',excerpted:true},{article:'제2조의12',heading:'제2조의12(절차(예외))',excerpted:false},null]));
check('부속 문서의 조문 제외',()=>assert.equal(collectToc(doc.split('부칙')[0]+'\n<별표 1>\n### 제4조(별표 조문)','',7,70).rows.length,3));
check('부칙 발췌를 본칙 표시로 쓰지 않음',()=>assert.equal(collectToc(doc,'부칙\n### 제1조(목적)',7,70).rows[0].excerpted,false));
for(const mode of ['hint','toc','both']){
 check(mode+' 자동 질문 허용',()=>assert.equal(assistMode({query:'물품 관리 방법'},mode),mode));
 for(const [key,value] of Object.entries({keywords:'',terms:'',law_id:7,rule_keyword:'물품규정',history_id:70,article:'제1조',chapter:'제1장',grep:'목적',head:1,as_of:'2020-01-01',max_rules:1,max_sections:4,max_chars:12000,include_history:false})) check(mode+' explicit '+key,()=>assert.equal(assistMode({query:'물품 관리 방법',[key]:value},mode),'off'));
 for(const query of ['규정 제1조','규정 별표 1','규정 제1장']) check(mode+' 선택자 '+query,()=>assert.equal(assistMode({query},mode),'off'));
 const a=buildAssist(mode,'물품 관리 방법',[source],[{lawId:7,historyId:70}]);
 check(mode+' 본문 없음',()=>assert(!a.text.includes('본문은')&&!JSON.stringify(a.data).includes('두 번째 본문')));
 if(mode!=='toc')check(mode+' 호출 틀은 핵심어를 만들지 않음',()=>{assert.deepEqual(a.data.suggestedNextCalls[0].arguments,{query:'물품 관리 방법'});assert.deepEqual(a.data.suggestedNextCalls[1].arguments,{law_id:7,history_id:70});});
 if(mode!=='hint')check(mode+' 생략·발췌 표시',()=>{assert.equal(a.data.toc[0].omitted,1);assert.equal(a.data.toc[0].headings[0],'제1조(목적)*');});
}
for(const value of [undefined,'off','invalid','ON'])check('기본/잘못된 설정 '+value,()=>assert.equal(assistMode({query:'물품 관리'},value),'off'));
check('빈 결과에 가짜 후속 조문 없음',()=>assert.equal(buildAssist('both','질문',[],[]),null));
const many=collectToc(Array.from({length:100},(_,i)=>`### 제${i+1}조(긴 조문 제목 ${i+1})\n본문`).join('\n'),' ',7,70);
const bounded=buildAssist('toc','질문',[many,many,many],[{lawId:7,historyId:70}]);
check('목차 글자·조문·규정 상한',()=>{assert(bounded.text.slice(7).length<=LIMITS.characters);assert.equal(bounded.data.toc.length,LIMITS.rules);assert(bounded.data.toc[0].headings.length<=LIMITS.articles);assert.equal(bounded.data.toc[0].omitted+bounded.data.toc[0].headings.length,100);});


// Exercise the actual MCP handler with synthetic cached editions. Any attempted
// network access fails; the TOC has no separate fetch path.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'query-only-assist-'));
process.env.XDG_CACHE_HOME=root;process.env.DONGGUK_RULE_COOKIE='';
process.env.DONGGUK_MCP_SEMANTIC='off';process.env.DONGGUK_MCP_RANKING='legacy';process.env.DONGGUK_MCP_LABELS='0';
const fetchPath=require.resolve('node-fetch');require(fetchPath);
let fetches=0;
require.cache[fetchPath].exports=async(url)=>{fetches++;assert(String(url).includes('/lmxsrv/search/'));return {ok:true,status:200,text:async()=>'<p class="infoLeft"><span>0</span>건</p><table><tbody class="tbody"></tbody></table>'};};
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {InMemoryTransport}=require('@modelcontextprotocol/sdk/inMemory.js');
const {createServer}=require('../src/index.js');
const {buildCorpus,saveCorpus}=require('../src/corpus.js');
const catalog=[{lawId:7,historyId:70,title:'물품규정',code:'1',revisedAt:'2020.01.01'}];
const markdown='### 제1조(물품 관리)\n물품 관리 기준을 정한다.\n\n### 제2조(인계)\n물품을 인계한다.\n\n부칙\n### 제1조(시행일)\n이 규정은 공포한 날부터 시행한다.';
const dir=path.join(root,'dongguk-rule-mcp/v2/public');
function seed(kind,key,value){fs.mkdirSync(path.join(dir,kind),{recursive:true});fs.writeFileSync(path.join(dir,kind,key+'.json'),JSON.stringify(value));}
seed('catalog','all',catalog);seed('history','7',[{historyId:70,revisedAt:'2020.01.01'}]);
seed('content-v4','7_70',{title:'물품규정',markdown});seed('original-structure-v2','7_70',{markdown,structure:{coverage:{articles:'complete'}}});
const stable=x=>{const y=structuredClone(x);delete y.structuredContent?.data?.source?.returnedAt;return y;};
(async()=>{
 saveCorpus(dir,await buildCorpus({catalog,loadContent:async()=>({markdown})}));
 const server=createServer(),[a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);
 const client=new Client({name:'assist-test',version:'1'});await client.connect(b);
 const call=async(args,mode)=>{process.env.DONGGUK_MCP_QUERY_ONLY_ASSIST=mode;return client.callTool({name:'lookup_dongguk_rule',arguments:args});};
 const args={query:'물품 관리 방법'};
 const base=await call(args,'off');
 check('MCP 기본 규정 조회 성공',()=>assert.equal(base.structuredContent.data.rules[0].lawId,7));
 for(const mode of ['hint','toc','both']){
  const count=fetches,response=await call(args,mode),data=response.structuredContent.data;
  check(mode+' MCP 기존 rules 바이트 동일',()=>assert.equal(JSON.stringify(data.rules),JSON.stringify(base.structuredContent.data.rules)));
  check(mode+' MCP 추가 원격 호출 0',()=>assert.equal(fetches,count));
  check(mode+' MCP 기존 응답 보존',()=>{const old=stable(base),next=stable(response);assert(next.content[0].text.startsWith(old.content[0].text));next.content[0].text=old.content[0].text;delete next.structuredContent.data.search.queryOnlyAssist;assert.deepEqual(next,old);});
  for(const extra of [{keywords:'물품'},{keywords:''},{terms:'제1조'},{max_rules:1},{max_sections:4},{max_chars:12000},{law_id:7},{rule_keyword:'물품규정'},{query:'물품규정 제1조'}]){
   const selected={...args,...extra};const before=await call(selected,'off'),after=await call(selected,mode);
   check(mode+' 지정 조회 동일 '+JSON.stringify(extra),()=>assert.deepEqual(stable(after),stable(before)));
  }
 }
 const final=await call(args,'off');check('다시 off 전체 응답 동일',()=>assert.deepEqual(stable(final),stable(base)));
 await client.close();await server.close();console.log(`Query-only assist total: ${passed} passed / 0 failed`);
})().catch(error=>{console.error(error);process.exitCode=1;});

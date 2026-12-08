'use strict';
const assert = require('node:assert/strict');
const { SOURCES, parsePairs, parseTree, parseFolderListing, PUBLIC_ONLY_NOTICE, htmlToArticleMarkdown, parseUniversitySearch, parseExternalContent, createPublicClient, compareUniversityRules, formatComparison, validateArguments, loadExternal, expandTopic, cleanListTitle, latestAddendaEffective } = require('../src/university-rules');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'university-test-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_MCP_NO_CACHE = '0';
const fetchPath = require.resolve('node-fetch');
const searchModes=[];
require.cache[fetchPath].exports = async (url,options) => {
  const params=new URLSearchParams(options.body);searchModes.push(params.get('SEARCH_TYPE'));
  if(params.get('SEARCH_TEXT')==='빈제목'&&params.get('SEARCH_TYPE')==='LAWNAME') return response('<p class="infoLeft"><span>0</span>건</p>');
  assert(String(url).startsWith('https://rule.dongguk.edu/lmxsrv/search/'));
  return response(`<p class="infoLeft"><span>1</span>건</p><table><tbody class="tbody"><tr><td class="tbody_txt"><a href="javascript:lawSearchFullViewSrv('1','2');"><span onclick='showSearchText("1-1")'></span><span onclick='showSearchText("여비규정")'></span></a></td></tr></tbody></table>`);
};
const { createServer } = require('../src/index');
function seed(category,key,value) {
  const dir=path.join(root,'dongguk-rule-mcp','v2','public',category);
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,key+'.json'),JSON.stringify(value));
}

let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`  ✅ ${name}`); }
const body = title => `<div class="fullbody"><div class="lawname">${title}</div><div class="article">제3조(여비)</div><div class="hang">출장 숙박 여비는 실비 지급한다.</div><div class="article">제5조(기타)</div><div class="hang">기타 사항</div><div class="addenda">부칙</div><div class="article">제1조(여비)</div><div class="hang">여비 경과 규정</div></div>`;
const rule = { title: '합성 여비규정', lawId: 1, historyId: 2, markdown: '### 제9조(여비)\n출장 숙박 여비는 지급한다.\n### 제10조(기타)\n기타 사항', url: 'https://rule.dongguk.edu/test', revisedAt: '2026.01.01' };
const dongguk = async () => ({ rules: [rule], failures: [], coverage: { mode: 'fixture', truncated: false } });
const response = (html, status = 200) => ({ ok: status >= 200 && status < 300, status, text: async () => html });
async function main() {
  for (const topic of ['법인카드 사용 제한','법인 카드 사용 제한','카드 사용']) {
    await check(`제목의 주제명보다 질문의 사용 제한을 보존: ${topic} / 19개 대학 공통 경로`, async () => {
      const synthetic={...rule,title:'합성 법인카드 규정',markdown:'### 제1조(법인카드 정의)\n법인카드라 함은 기관 명의 신용카드이다.\n\n### 제2조(법인카드 발급)\n법인카드를 발급한다.\n\n### 제3조(법인카드 관리)\n법인카드 관리자를 둔다.\n\n### 제6조(사용의 제한)\n법인카드 사용은 사적인 용도로 제한하며 사용 금지 업종을 정한다.'};
      const load=async()=>({rules:[synthetic],failures:[],coverage:{complete:true}});
      const schools=SOURCES.filter(s=>s.key!=='dongguk').map(s=>s.key);
      assert.equal(schools.length,19);
      for(let i=0;i<schools.length;i+=5){
        const d=await compareUniversityRules({topic,universities:schools.slice(i,i+5),max_articles:3},{loadDongguk:load,loadExternalImpl:load});
        for(const col of d.columns) assert.deepEqual(col.articles.map(a=>a.article),['제6조','제1조','제2조']);
      }
    });
  }
  await check('제목 끝 폐지 표시는 제외하되 폐지 절차 규정은 보존', async () => {
    for(const topic of ['연구비','법인카드']) {
      const load=async()=>({rules:['교내연구비 관리규정 <폐지>','지원규정 (폐지)','카드규정 [폐지]','교내연구비 폐지 절차 규정'].map((title,i)=>({...rule,title,lawId:i+1,markdown:'### 제3조(집행)\n연구비 법인카드 집행 기준을 정한다.'})),failures:[],coverage:{complete:true}});
      const result=await compareUniversityRules({topic,universities:['kookmin']},{loadDongguk:load,loadExternalImpl:load});
      for(const col of result.columns){assert.deepEqual(col.articles.map(a=>a.lawId),[4]);assert.equal(col.excludedRules.length,3);assert(col.excludedRules.every(r=>r.reason==='REPEALED_TITLE'));assert.equal(col.status,'partial');}
      assert.match(formatComparison(result),/명시적 폐지 상태 표시가 있는 규정은 비교에서 제외/);
    }
  });
  await check('폐지 표시 후보만 읽었으면 미발견과 제외 근거를 함께 표시', async () => {
    const load=async()=>({rules:[{...rule,title:'여비규정 (폐지)'}],failures:[],coverage:{complete:true}});
    const result=await compareUniversityRules({topic:'여비',universities:['kookmin']},{loadDongguk:load,loadExternalImpl:load});
    assert.equal(result.columns[1].status,'no_match_in_scope');assert.equal(result.columns[1].articles.length,0);assert.equal(result.columns[1].excludedRules.length,1);
  });
  await check('레드팀 주제 제목은 조문·retrieved 상태를 유지하고 의심 표시만 추가', async () => {
    for (const title of ['여비 규정의 제정 및 폐지', '학과 설치 및 폐지', '학과의 설치 및 폐지', '폐지 절차 규정', '규정 폐지 절차', '폐지규정', '여비규정 폐지', '여비규정 (폐지 검토)', '여비규정 [폐지)', '여비 (폐지) 절차 규정']) {
      const load = async () => ({rules:[{...rule,title,markdown:'### 제1조(여비 기준)\n여비 규정의 제정 및 폐지 절차를 정한다. 여행 여비 지급기준을 변경할 때 위원회의 승인을 받아야 한다.'}],failures:[],coverage:{complete:true}});
      const result = await compareUniversityRules({topic:'여비',universities:['uos']},{loadDongguk:load,loadExternalImpl:load});
      const col=result.columns[1];assert.equal(col.status,'retrieved',title);assert.equal(col.articles.length,1,title);assert.equal(col.excludedRules,undefined,title);
      assert.equal(col.repealReview[0].reason,'REPEAL_MARKER_UNCONFIRMED',title);assert.match(formatComparison(result),/폐지 표시 의심/);
    }
  });
  await check('앞·끝의 괄호 및 날짜 상태 표시만 제외', async () => {
    const titles=['여비규정 (폐지)','여비규정 [폐지]','여비규정 <폐지>','여비규정（폐지）','(폐지) 여비규정','[폐지] 여비규정','<폐지> 여비규정','여비규정(폐지 2025.1.1.)','여비규정 폐지 2024.3.1.','폐지 2024.3.1. 여비규정','여비규정 폐지 2024년 3월 1일'];
    for (const title of titles) {
      const load=async()=>({rules:[{...rule,title}],failures:[],coverage:{complete:true}});
      const result=await compareUniversityRules({topic:'여비',universities:['uos']},{loadDongguk:load,loadExternalImpl:load});
      const col=result.columns[1];assert.equal(col.articles.length,0,title);assert.equal(col.excludedRules[0].reason,'REPEALED_TITLE',title);assert.equal(col.repealReview,undefined,title);
    }
  });
  await check('국민대 실제 제목은 명시 상태 꼬리표가 없어 자동 제외 대신 확인 표시', async () => {
    const fixtures=require('./fixtures/kookmin-repeal-titles.json');
    for(const sample of fixtures) {
      const load=async()=>({rules:[sample.rule],failures:[],coverage:{complete:true}});
      const result=await compareUniversityRules({topic:sample.topic,universities:['kookmin']},{loadDongguk:load,loadExternalImpl:load});
      const col=result.columns[1];assert(col.articles.length>0);assert(col.articles.every(a=>a.lawId===sample.rule.lawId));assert.equal(col.excludedRules,undefined);assert.equal(col.repealReview[0].reason,'REPEAL_MARKER_UNCONFIRMED');assert.match(formatComparison(result),/원문에서 상태와 경과조치를 확인/);
    }
  });
  await check('단독 증빙: 학사·업적 일치도 재무 근거라고 확정하지 않고 용도를 안내', async () => {
    const load=async()=>({rules:[{...rule,title:'학칙',markdown:'### 제12조(휴학)\n휴학 증빙서류와 증빙자료를 제출한다.'}],failures:[],coverage:{complete:true}});
    for(const topic of ['증빙','증빙서류','증빙자료']){
      const d=await compareUniversityRules({topic,universities:['skku']},{loadDongguk:load,loadExternalImpl:load});
      assert(d.columns[1].articles.length > 0);
      assert.match(d.columns[1].articles[0].topicMatch.contextNotice,/용도.*재무.*학사/);
      const text=formatComparison(d);assert.match(text,/용도가 재무 지출인지 학사·업적 제출인지 확인/);assert(!text.includes('재무 주제 핵심어의'));
    }
    const {comparisonTopic}=require('../src/comparison-topics');
    assert(!comparisonTopic('지출 증빙').contextNotice);
  });
  await check('재무 주제: 시설 사용 제한은 법인카드 근거가 아닌 약한 후보', async () => {
    const rules = [{...rule, title:'시설물 사용에 관한 규정', markdown:'### 제8조(사용제한)\n시설물 사용을 제한할 수 있다.'}];
    const calls=[];
    const d=await compareUniversityRules({topic:'법인카드 사용 제한',universities:['hanyang']},{
      loadDongguk:async(...a)=>{calls.push(a);return {rules,failures:[],coverage:{}};},
      loadExternalImpl:async(...a)=>{calls.push(a);return {rules,failures:[],coverage:{}};},
    });
    assert.equal(calls.length,2); // One load per university; no retry or supplemental request.
    assert.deepEqual(calls[1][5].searchTerms,expandTopic('법인카드 사용 제한').searchTerms);
    assert.equal(d.columns[1].articles[0].topicMatch.basis,'weak');
    assert.equal(d.columns[1].status,'partial');
    const text=formatComparison(d);assert.match(text,/주제 일치 약함/);assert.match(text,/같은 사안의 비교 근거로 확정할 수 없습니다/);
  });
  await check('수의계약: PDF 첫 줄 본문 언급보다 실제 조문 제목을 우선', () => {
    const {selectArticles}=require('../src/university-rules');
    const rules=[{...rule,title:'재무회계규정',markdown:'### 제71조(예정가격의 비치) ① 경쟁입찰 또는 수의계약 등에 부칠 사항의 예정가격을 정한다.\n수의계약 금액을 정한다.\n\n### 제81조(수의계약) ① 수의계약에 의할 수 있는 경우는 다음과 같다.'}];
    const d=selectArticles(rules,['수의계약'],3);
    assert.deepEqual(d.articles.map(a=>a.article),['제81조','제71조']);
    assert.equal(d.articles[0].topicMatch.basis,'heading');assert.equal(d.articles[1].topicMatch.basis,'body');
  });
  await check('법인카드: 사용 제한 제목을 발급 제목보다 앞에, 약한 후보는 뒤에', () => {
    const {selectArticles}=require('../src/university-rules');
    const rules=[{...rule,title:'법인카드 규정',markdown:'### 제4조(법인카드 발급)\n법인카드를 발급하고 사용을 제한한다.\n\n### 제6조(법인카드 사용의 제한)\n법인카드는 대여할 수 없다.'},{...rule,lawId:2,title:'시설물 사용 제한',markdown:'### 제8조(사용 제한)\n사용 제한'}];
    const d=selectArticles(rules,['법인카드','사용','제한'],3);
    assert.deepEqual(d.articles.map(a=>a.article),['제6조','제4조','제8조']);
    assert.equal(d.articles[2].topicMatch.basis,'weak');
  });
  await check('재무 주제별 제목·본문·부분 일치와 복합 주제 보류', () => {
    const {comparisonTopic,assessTopic}=require('../src/comparison-topics');
    for(const [topic,heading,weak] of [['법인카드','법인 카드 사용','시설 사용'],['수의계약','수의 계약','계약'],['구매','구매 절차','절차'],['회의비','회의비 집행','회의실'],['예산 전용','예산의 전용','전용 계좌'],['증빙','증빙 서류','서류']]) {
      const p=comparisonTopic(topic);assert(p);
      assert.equal(assessTopic({content:`### 제2조(${heading}) 본문`},p,[topic]).basis,'heading');
      assert.equal(assessTopic({content:`### 제2조(기타) ${heading}을 정한다.`},p,[topic]).basis,'body');
      assert.equal(assessTopic({content:`### 제2조(${weak}) 본문`},p,[topic]).basis,'weak');
    }
    assert.equal(comparisonTopic('회의비 법인카드'),null);assert.equal(comparisonTopic('교원 겸직'),null);
  });
  await check('기존 프레임·학사 주제는 보조 주제 평가를 적용하지 않음', () => {
    const {selectArticles}=require('../src/university-rules');
    const spec=expandTopic('여비');
    const d=selectArticles([rule],spec.terms,3,spec.titleHints,spec.frame,'여비');
    assert(d.articles.length);assert(d.articles.every(a=>!('topicMatch' in a)));
    const normal=selectArticles([{...rule,markdown:'### 제1조(휴학)\n휴학한다.'}],['휴학'],3);
    assert.equal(normal.articles[0].article,'제1조');assert(!('topicMatch' in normal.articles[0]));
  });
  await check('포팅 파서: 숫자·문자 ID, 중복, 링크, 제목', () => {
    const p = parsePairs(`<a onclick="fullPopupPost(73, 3551,'x')">여비규정</a><a onclick="fullPopupPost('73','3551','x')">중복</a><a href="/x?SEQ=80&amp;SEQ_HISTORY=900">학칙</a>`);
    assert.deepEqual(p, [{ lawId: 73, historyId: 3551, title: '여비규정' }, { lawId: 80, historyId: 900, title: '학칙' }]);
    assert.equal(parsePairs('fullPopupPost(0,1)').length, 0);
  });
  await check('서울시립 총계 span 유무와 일반 링크·공개 로그인 링크 회귀', async () => {
    const html='<p class="infoLeft">전체 23건</p><a href="javascript:lawSearchFullViewSrv(\'164\', \'2095\',\'\');">여비</a>';
    assert.equal(parseUniversitySearch(html).total,23);assert.equal(parseUniversitySearch(html).hits[0].lawId,164);
    assert.equal(parseUniversitySearch('<p class="infoLeft">0건</p>').hits.length,0);
    assert.throws(()=>parseUniversitySearch('<p class="infoLeft">2건</p>'),/UPSTREAM_FORMAT_CHANGED/);
    const c=createPublicClient({minIntervalMs:0,fetchImpl:async()=>response('<a href="/member/oauthLogin.do">로그인</a>'+html)});
    assert.match(await c.request(SOURCES[1],'/lmxsrv/law/lawNewList.do'),/23건/);
  });
  await check('입력 상한·형식 및 미지원 키 구분', () => {
    for (const a of [{}, { topic:' ',universities:['uos'] }, {topic:'여비',universities:['dongguk']}, {topic:'여비',universities:['https://localhost']}, {topic:'여비',universities:['uos'],max_articles:6}, {topic:'여비',universities:Array(6).fill('uos')}]) assert(validateArguments(a));
    assert.equal(validateArguments({ topic:'여비',universities:['kaist'] }), null);
  });
  await check('같은 원문 요청 합치기, 캐시 만료, 쿠키·리다이렉트 차단 설정', async () => {
    let count = 0, now = 0;
    const client = createPublicClient({minIntervalMs:0, now: () => now, ttlMs: 10, fetchImpl: async (url, opts) => {
      count++; assert.equal(opts.redirect, 'manual'); assert(!Object.keys(opts.headers).some(k => /cookie|authorization/i.test(k)));
      assert.equal(opts.size, 2097152); assert(opts.signal); return response(body('여비규정'));
    }});
    const s = SOURCES[1], path = '/lmxsrv/law/lawFullContent.do?SEQ=1&SEQ_HISTORY=2';
    await Promise.all([client.request(s,path),client.request(s,path)]); assert.equal(count,1);
    await client.request(s,path); assert.equal(count,1);
    now = 11; await client.request(s,path); assert.equal(count,2);
    process.env.DONGGUK_MCP_NO_CACHE='true'; await client.request(s,path);assert.equal(count,3);process.env.DONGGUK_MCP_NO_CACHE='0';
    await assert.rejects(client.request({...s,origin:'http://127.0.0.1'},path), /SOURCE_NOT_ALLOWED/);
  });
  await check('외부 리다이렉트·차단·로그인·HTTP 실패 분리, 실패 캐시 금지', async () => {
    for (const [html,status,code] of [['',302,'REDIRECT_NOT_FOLLOWED'],['',403,'ACCESS_DENIED'],['Access Denied',200,'ACCESS_DENIED'],['<input type="password">',200,'SESSION_REQUIRED'],['',503,'UPSTREAM_UNAVAILABLE'],['<html>maintenance</html>',200,'UPSTREAM_FORMAT_CHANGED']]) {
      let calls=0; const c=createPublicClient({minIntervalMs:0,fetchImpl:async()=>{calls++;return response(html,status);}});
      for(let i=0;i<2;i++) await assert.rejects(c.request(SOURCES[1],'/lmxsrv/law/lawNewList.do'), e=>e.code===code);
      assert.equal(calls,2);
    }
  });
  await check('시간 제한은 실제 fetch 신호를 취소', async () => {
    const c=createPublicClient({minIntervalMs:0,timeoutMs:5,fetchImpl:async(url,opts)=>new Promise((resolve,reject)=>opts.signal.addEventListener('abort',()=>reject(new Error('aborted'))))});
    await assert.rejects(c.request(SOURCES[1],'/lmxsrv/law/lawNewList.do'), /aborted/);
  });
  await check('비교: 다른 조 번호 유지, 본문·출처·시행일 미확인, 최근 목록 부분 결과', async () => {
    const c={request:async(s,path)=>path.includes('lawNewList')?'<a onclick="fullPopupPost(3,4)">여비규정</a>':body('여비규정')};
    const data=await compareUniversityRules({topic:'여비',universities:['korea','korea','kaist']},{loadDongguk:dongguk,client:c});
    assert.equal(data.columns.length,3); assert.equal(data.columns[0].articles[0].article,'제9조');
    assert.equal(data.columns[1].articles[0].article,'제3조'); assert.equal(data.columns[1].articles.length,1);
    assert.equal(data.columns[1].status,'partial'); assert.equal(data.columns[1].articles[0].effectiveAt,null);
    assert.equal(data.columns[2].status,'unsupported'); assert.match(data.columns[1].articles[0].url,/policies.korea.ac.kr/);
    assert.match(formatComparison(data),/시행일 미확인/); assert.match(formatComparison(data),/법적 대응/);
  });
  await check('대학 장애 격리·미발견과 형식 변경 구분', async () => {
    const c={request:async(s,path)=>s.key==='korea'?'<html>maintenance</html>':path.includes('lawNewList')?'<a onclick="fullPopupPost(3,4)">학칙</a>':body('학칙').replaceAll('여비','기타').replaceAll('출장','교원').replaceAll('숙박','연구')};
    const d=await compareUniversityRules({topic:'여비',universities:['korea','konkuk']},{loadDongguk:async()=>{throw new Error('cookie=DO_NOT_ECHO')},client:c});
    assert.deepEqual(d.columns.map(x=>x.status),['unavailable','unavailable','no_match_in_scope']);
    assert.equal(d.columns[1].code,'UPSTREAM_FORMAT_CHANGED'); assert(!JSON.stringify(d).includes('DO_NOT_ECHO'));
  });
  await check('최근 목록 대체 시 3개 제한·우선순위·조문 잘림을 표시', async () => {
    let contentCalls=0;
    const c={request:async(s,path)=>path.includes('lawTree')||path.includes('lawListManager')?'<html>stub</html>':path.includes('lawNewList')?Array.from({length:12},(_,i)=>`<a onclick="fullPopupPost(${i+1},${i+20})">${i===11?'여비':'기타'}규정</a>`).join(''):(contentCalls++,body('여비규정'))};
    const r=await loadExternal(SOURCES[1],'여비',['여비'],c); assert.equal(contentCalls,3);assert.equal(r.rules[0].lawId,12); assert(r.coverage.truncated);
    const d=await compareUniversityRules({topic:'여비',universities:['korea'],max_articles:1},{loadDongguk:async()=>({...await dongguk(),rules:[{...rule,markdown:'### 제1조(여비)\n'+'여비'.repeat(1500)+'\n### 제2조(여비)\n여비 지급'}]}),client:c});
    assert(d.columns[0].articlesTruncated);assert(d.columns[0].articles[0].textTruncated);assert.equal(d.columns[0].status,'partial');
  });
  await check('외부 조문 구조: span 조문·caption 제거·가지조문', () => {
    const html='<div class="lawname">여비규정</div><div class="JO"><span class="article"><span class="doc_btn">버튼</span>제1조(여비)</span><div class="hang">여비 지급</div></div><div class="article"><table><caption>조항</caption><tr><td>제2조의 2(출장)</td></tr></table></div><div class="hang">숙박비</div>';
    const p=parseExternalContent(html);assert.match(p.markdown,/### 제1조/);assert.match(p.markdown,/### 제2조의 2/);assert(!p.markdown.includes('조항'));assert(!p.markdown.includes('버튼'));
  });
  await check('.do 전문검색: 최근 목록 밖 조문과 thisReadLaw 링크', async () => {
    const c={request:async(s,path,data)=>{
      if(path.includes('searchEngineTotal')) {
        const type=new URLSearchParams(data).get('search_type');assert(['lawName','lawContents'].includes(type),type);
        if(type==='lawName') return '<p>전체:0건</p>';
        return '<p>전체:1건</p><a href="javascript:thisReadLaw(\'7\',\'8\',\'r\');">여비규정</a>';
      }
      assert(path.includes('SEQ=7&SEQ_HISTORY=8'));return body('여비규정');
    }};
    const d=await compareUniversityRules({topic:'여비',universities:['kookmin','ssu']},{loadDongguk:dongguk,client:c});
    assert.deepEqual(d.columns.map(x=>x.status),['retrieved','retrieved','retrieved']);
    assert.equal(d.columns[1].coverage.mode,'full_text_search_first_page');assert.deepEqual(d.columns[1].coverage.titleQueries,['여비']);assert.equal(d.columns[1].coverage.titleMatches,0);
    assert.equal(parseUniversitySearch('<p>전체:0건</p>',true).hits.length,0);
  });
  await check('전문검색 후보는 주제 규정 제목을 먼저 조회', async () => {
    const paths=[];
    const c={request:async(s,path)=>{
      if(path.includes('searchEngineTotal')) return '<p>전체:7건</p>'+[1,2,3,4,5,6,7].map(id=>`<a onclick="thisReadLaw(${id},10)">${id===4?'여비규정':'기타규정'} 제1조</a>`).join('');
      paths.push(path);return body('여비규정');
    }};
    const r=await loadExternal(SOURCES[4],'여비',['여비'],c);
    assert.match(paths[0],/SEQ=4&/);assert.equal(paths.length,5);assert(r.coverage.truncated);
  });
  await check('주제어 확장: 접두어·끝 금 제거, 동의어, 미등록 주제', () => {
    const k=expandTopic('교내근로장학금');
    assert.equal(k.terms[0],'근로장학');assert(k.terms.includes('근로보조금'));assert.deepEqual(k.searchTerms,['근로장학','근로보조금']);assert.deepEqual(k.titleHints,['장학']);
    assert.equal(expandTopic('근로장학금').terms[0],'근로장학');assert.equal(expandTopic('여비').terms[0],'여비');
    assert.deepEqual(expandTopic('학부졸업유예').terms,['학부졸업유예','졸업유예']);assert.deepEqual(expandTopic('학부졸업유예').searchTerms,['졸업유예','학부졸업유예']);
    assert.deepEqual(expandTopic('등록금 반환').terms,['등록금','반환','환불']);assert.deepEqual(expandTopic('교원 겸직').terms,['겸직','겸업']);assert.equal(expandTopic('교원 겸직').frame.id,'external_concurrent_office');assert.deepEqual(expandTopic('교원 복무').terms,['교원','복무']);
  });
  await check('강사료 비교는 동국 강의료 원문을 포함하고 넓은 주제는 확장하지 않음', async () => {
    const d=await compareUniversityRules({topic:'강사료',universities:['korea']},{loadExternal:async()=>({rules:[],coverage:{complete:true},failures:[]}),loadDongguk:async(topic,terms,options)=>{
      assert(terms.includes('강의료'));assert(options.searchTerms.includes('강의료'));
      return {rules:[{lawId:9001,title:'강의료지급규정',markdown:'### 제4조(지급기일)\n강의료 지급일은 매월 말일이다.'}],coverage:{complete:true},failures:[]};
    }});
    assert.equal(d.columns[0].status,'retrieved');assert(d.columns[0].articles.some(a=>a.text.includes('강의료')));
    assert.deepEqual(expandTopic('학점').terms,['학점']);
  });
  await check('목록 제목의 스크립트 제거와 시행일자 추출', () => {
    const t=cleanListTitle(`if(chekFutureDate('20261015')){document.write("<span style='color: red;'>[시행예정]</span>");} 3-1-47 포상규정 newIcon('20261015');`);
    assert.deepEqual(t,{title:'3-1-47 포상규정',effectiveAt:'2026-10-15'});
    const p=parsePairs(`<a href="/lmxsrv/law/lawFullView.do?SEQ=114&amp;SEQ_HISTORY=2793">if(chekFutureDate('20261015')){document.write("[시행예정]");} 3-1-47 포상규정 newIcon('20261015');</a>`);
    assert.deepEqual(p,[{lawId:114,historyId:2793,title:'3-1-47 포상규정',effectiveAt:'2026-10-15'}]);
  });
  await check('고려·건국 조문 span.article2 파싱', () => {
    const html='<div class="lawname">포상규정</div><div class="JO"><span class="article2"><span class="doc_btn">조항 연혁</span>제1조(목적)</span><div class="none level1">이 규정은 포상을 정한다.</div></div><div class="addenda">부   칙</div><div class="none">이 규정은 2026년 10월 15일부터 시행한다.</div>';
    const p=parseExternalContent(html);assert.match(p.markdown,/### 제1조\(목적\)/);assert(!p.markdown.includes('조항 연혁'));
    assert.equal(latestAddendaEffective(p.markdown),'2026-10-15');
  });
  await check('LawMaster 미번호 본문·계속 문단을 제목 뒤에 보존', () => {
    const classes=['article_none','hang_none','ho_none','mok_none','dann','dann_none'];
    const html='<div class="fullbody"><div class="lawname">합성 계약규정</div><div class="article">제29조(수의계약시 예정가격조서 작성)</div>'+
      classes.map((c,i)=>`<div class="${c}">본문고유내용${i}를 보존한다.</div>`).join('')+
      '<span class="article2">제30조(물품관리)</span><div class="none">물품을 관리한다.</div><div class="addenda2">부칙</div><div class="addendacontent_none">이 규정은 2026년 10월 1일부터 시행한다.</div></div>';
    const parsed=parseExternalContent(html);
    for(let i=0;i<classes.length;i++)assert(parsed.markdown.includes(`본문고유내용${i}를 보존한다.`));
    const articles=require('../src/parsers').listArticleBlocks(parsed.markdown);
    assert.equal(articles.length,2);assert(articles[0].content.includes('본문고유내용5'));assert(!articles[0].content.includes('물품을 관리한다.'));
    assert.equal(latestAddendaEffective(parsed.markdown),'2026-10-01');
  });
  await check('부칙 시행일: 마지막 부칙만, 날짜 없는 부칙은 미확인', () => {
    assert.equal(latestAddendaEffective('### 제1조(목적)\n목적\n## 부칙\n이 규정은 2020년 3월 1일부터 시행한다.\n## 부칙\n이 규정은 2026. 3. 13.부터 시행한다. 다만 제7조는 2026년 9월 1일부터 시행한다.'),'2026-03-13');
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2020년 3월 1일부터 시행한다.\n## 부칙\n이 규정은 공포한 날부터 시행한다.'),null);
    assert.equal(latestAddendaEffective('### 제1조(목적)\n2026년 1월 1일부터 시행'),null);
  });
  await check('한 부칙의 여러 일반 시행일: 서강 실제 구조는 최초·최대 날짜 대신 미확인', () => {
    const fixture = require('./fixtures/sogang-multiple-commencements.json');
    assert.equal(latestAddendaEffective(htmlToArticleMarkdown(fixture.content)), null);
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2020년 3월 1일부터 시행한다. 이 규정은 2099년 3월 1일부터 개정 시행한다.'), null);
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2025년 3월 1일부터 시행한다. 이 규정은 2020년 3월 1일부터 시행한다.'), null);
    assert.equal(latestAddendaEffective('## 부칙\n① (시행일) 2020. 3. 1.부터 시행한다. ② (시행일) 2023. 5. 26.부터 개정 시행한다.'), null);
  });
  await check('단일 개정 시행일·동일 날짜 중복은 보존, 적용례 날짜는 시행일로 선택하지 않음', () => {
    assert.equal(latestAddendaEffective('## 부칙\n이 지침은 2023년 5월 26일부터 개정 시행한다.'), '2023-05-26');
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2023.5.26.부터 시행한다. 이 규정은 2023.5.26.부터 개정 시행한다.'), '2023-05-26');
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2023.5.26.부터 시행한다. 2099년 3월 1일 이후 신청부터 적용한다.'), '2023-05-26');
  });
  await check('특정 조문 별도 시행일은 일반 시행일과 구분, 조문 날짜만 있으면 미확인', () => {
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2023.5.26.부터 개정 시행한다. 다만 제7조의 규정은 2099.3.1.부터 시행한다.'), '2023-05-26');
    assert.equal(latestAddendaEffective('## 부칙\n제7조제2항은 2023.5.26.부터 시행한다.'), null);
    assert.equal(latestAddendaEffective('## 부칙\n제1조(시행일) 이 규정은 2023.5.26.부터 시행한다.'), '2023-05-26');
  });
  await check('R1: 특정 조문·항의 개정 시행일만으로 규정 전체 시행일을 만들지 않음', () => {
    for (const subject of ['제7조의 개정규정은', '제7조제2항의 개정규정은', '제7조의2제2항의 개정규정은', '제7조(수당)는', '제7조부터 제9조까지는', '제7조에 따른 수당은']) {
      for (const verb of ['시행한다', '개정 시행한다']) {
        const exception = `${subject} 2024년 1월 1일부터 ${verb}.`;
        assert.equal(latestAddendaEffective(`## 부칙\n${exception}`), null, exception);
        assert.equal(latestAddendaEffective(htmlToArticleMarkdown(`부칙\n${exception}`)), null, exception);
      }
    }
  });
  await check('R2: 일반 시행일과 조문 개정규정·제목·범위·수당 예외를 구분', () => {
    const general = '이 규정은 2023.5.26.부터 시행한다.';
    for (const subject of ['제7조의 개정규정은', '제7조제2항의 규정은', '제7조(수당)는', '제7조부터 제9조까지는', '제7조에 따른 수당은']) {
      for (const verb of ['시행한다', '개정 시행한다']) {
        const exception = `${subject} 2024.1.1.부터 ${verb}.`;
        assert.equal(latestAddendaEffective(`## 부칙\n${general} 다만 ${exception}`), '2023-05-26', exception);
        assert.equal(latestAddendaEffective(`## 부칙\n${exception} ${general}`), '2023-05-26', exception);
        assert.equal(latestAddendaEffective(htmlToArticleMarkdown(`부칙\n${general} 다만 ${exception}`)), '2023-05-26', exception);
      }
    }
  });
  await check('지원하는 전체 시행문만 채택: 불명확한 주어·인용문·무기일은 미확인', () => {
    for (const clause of ['일부 개정사항은 2024.1.1.부터 개정 시행한다.', '제7조 및 제9조의 개정규정은 2024.1.1.부터 개정 시행한다.', '이 규정은 "2024.1.1.부터 시행한다"는 내용으로 개정한다.', '개정 규정은 공포한 날부터 시행한다.']) {
      assert.equal(latestAddendaEffective(`## 부칙\n${clause}`), null, clause);
      assert.equal(latestAddendaEffective(`## 부칙\n이 규정은 2023.5.26.부터 시행한다. ${clause}`), null, clause);
    }
    for (const heading of ['## 부칙', '## 부칙 (2023.5.25. 개정)', '## 부칙\n### 제1조(시행일)', '## 부칙\n① (시행일)']) {
      assert.equal(latestAddendaEffective(`${heading} 이 개정 규정은 2023.5.26.부터 개정 시행한다.`), '2023-05-26');
      assert.equal(latestAddendaEffective(`${heading} 2023.5.26.부터 시행한다.`), '2023-05-26');
    }
  });
  await check('R1·R2 서강 로더→다른 조문→표시: 특정 조문 날짜 승격 차단·전체 날짜 유지', async () => {
    for (const [general, expected] of [['', null], ['이 규정은 2023.5.26.부터 시행한다. 다만 ', '2023-05-26']]) {
      const content = `<p>개정 2023.05.25.</p><p>제6조(간접비 사용범위) 연구비 중앙관리에 필요한 경비에 간접비를 사용한다.</p><p>부칙</p><p>${general}제7조의 개정규정은 2024년 1월 1일부터 개정 시행한다.</p>`;
      const client = { request: async () => JSON.stringify({ data: { list: [{ pkid: 548, title: '연구 간접비 운영에 관한 지침', content }] } }) };
      const data = await compareUniversityRules({ topic: '연구비', universities: ['sogang'] }, { loadDongguk: dongguk, client });
      const col = data.columns.find(c => c.university === 'sogang');
      assert.equal(col.status, 'partial'); assert.equal(col.articles.length, 1);
      const article = col.articles[0];
      assert.equal(article.article, '제6조'); assert.match(article.text, /연구비 중앙관리/);
      assert.equal(article.revisedAt, '2023.05.25'); assert.equal(article.effectiveAt, expected);
      assert.equal(article.effectiveSource, expected ? 'addenda' : null);
      assert(!formatComparison(data).includes('시행일 2024-01-01'));
      assert.match(formatComparison(data), expected ? /시행일 2023-05-26/ : /시행일 미확인/);
    }
  });
  await check('뒤의 불명확한 일반 시행문·잘못된 날짜는 앞 날짜로 대체하지 않음', () => {
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2020.3.1.부터 시행한다. 이 규정은 공포한 날부터 시행한다.'), null);
    assert.equal(latestAddendaEffective('## 부칙\n이 규정은 2020.3.1.부터 시행한다. 이 규정은 2023.2.30.부터 개정 시행한다.'), null);
  });
  await check('서강 로더→비교→표시: 불명확 시행일 null·미확인, 조문과 개정일 보존', async () => {
    const fixture = require('./fixtures/sogang-multiple-commencements.json');
    const client = { request: async () => JSON.stringify({ data: { list: [{ pkid: fixture.sourceId, title: fixture.title, content: fixture.content }] } }) };
    const data = await compareUniversityRules({ topic: '연구비', universities: ['sogang'] }, { loadDongguk: dongguk, client });
    const col = data.columns.find(c => c.university === 'sogang');
    assert.equal(col.status, 'partial'); assert.equal(col.articles.length, 1);
    const article = col.articles[0];
    assert.equal(article.article, '제6조'); assert.match(article.text, /연구비 중앙관리/);
    assert.equal(article.revisedAt, '2023.05.25');
    assert.equal(article.effectiveAt, null); assert.equal(article.effectiveSource, null);
    assert.match(formatComparison(data), /시행일 미확인/);
    assert(!formatComparison(data).includes('시행일 2007-09-01'));
  });
  await check('B1 경과조치·위임사항의 명사 시행은 정상 일반 시행일을 무효화하지 않음', () => {
    const general = '제1조(시행일) 이 규정은 2023.5.26.부터 시행한다.';
    for (const note of ['제2조(경과조치) 이 규정 시행 전에 지급한 여비는 종전 규정에 따른다.', '이 규정 시행 후에 신청하는 경우부터 적용한다.', '이 규정 시행 이후 최초로 신청하는 경우부터 적용한다.', '이 규정의 시행에 필요한 사항은 따로 정한다.', '제2조(시행에 필요한 사항) 세부사항은 따로 정한다.', '종전 규정에 따라 지급한 여비는 반환하지 아니한다.']) {
      for (const body of [`${general}\n${note}`, `${note}\n${general}`]) {
        assert.equal(latestAddendaEffective(`## 부칙\n${body}`), '2023-05-26', body);
        assert.equal(latestAddendaEffective(htmlToArticleMarkdown(`<p>부칙</p><p>${body}</p>`)), '2023-05-26', body);
      }
    }
  });
  await check('B1 경과조치 뒤 실제 후속 시행문·미지원 선언·조문 날짜는 여전히 보수적 처리', () => {
    const general = '이 규정은 2023.5.26.부터 시행한다.';
    const note = '이 규정 시행 전에 신청한 사항은 종전 규정에 따른다.';
    for (const declaration of ['이 규정은 2024.1.1.부터 시행하도록 한다.', '이 규정은 공포한 날부터 시행한다.', '이 규정은 2024.1.1.부터 시행한다.']) {
      assert.equal(latestAddendaEffective(`## 부칙\n${general} ${note} ${declaration}`), null);
      assert.equal(latestAddendaEffective(`## 부칙\n${declaration} ${note} ${general}`), null);
    }
    assert.equal(latestAddendaEffective(`## 부칙\n제7조의 개정규정은 2024.1.1.부터 개정 시행한다. ${note}`), null);
    assert.equal(latestAddendaEffective(`## 부칙\n${general} 이 규정은 2024.1.1.부터 시행 후 적용한다.`), null);
  });
  await check('B1 서강 로더→비교→표시: 경과조치는 보존하고 일반 시행일 복구', async () => {
    const content = '<p>제6조(간접비) 연구비 중앙관리에 필요한 경비에 간접비를 사용한다.</p><p>부칙</p><p>제1조(시행일) 이 규정은 2023.5.26.부터 시행한다.</p><p>제2조(경과조치) 이 규정 시행 전에 지급한 연구비는 종전 규정에 따른다.</p>';
    const client = { request: async () => JSON.stringify({data:{list:[{pkid:548,title:'연구 간접비 운영에 관한 지침',content}]}}) };
    const data = await compareUniversityRules({topic:'연구비',universities:['sogang']}, {loadDongguk:dongguk,client});
    const article = data.columns.find(c => c.university === 'sogang').articles[0];
    assert.equal(article.article,'제6조'); assert.equal(article.effectiveAt,'2023-05-26');
    assert.equal(article.effectiveSource,'addenda'); assert.match(formatComparison(data),/시행일 2023-05-26/);
    assert.match(htmlToArticleMarkdown(content),/시행 전에 지급한 연구비/);
  });
  await check('트리 모드: 전체 규정 제목 대조, 트리 없으면 최근 목록', async () => {
    const nodes=[{folder:'1',id:1,hseq:0,name:'규정'},...Array.from({length:25},(_,i)=>({folder:'0',id:100+i,hseq:900+i,name:`3-5-${i} 기타규정`})),{folder:'0',id:382,hseq:3766,name:'3-5-1 장학규정'}];
    const tree=`<script>var zNodes = ${JSON.stringify(nodes)};</script>`;
    assert.equal(parseTree(tree).length,26);assert.equal(parseTree('<html></html>').length,0);
    const paths=[];
    const c={request:async(s,path)=>{paths.push(path);if(path.includes('lawTree'))return tree;return '<div class="lawname">장학규정</div><span class="article2">제7조(근로장학금)</span><div class="hang">근로장학생에게 지급한다.</div><div class="addenda">부칙</div><div class="none">이 규정은 2026년 3월 1일부터 시행한다.</div>';}};
    const spec=expandTopic('교내근로장학금');
    const r=await loadExternal(SOURCES.find(x=>x.key==='konkuk'),'교내근로장학금',spec.terms,c,undefined,spec);
    assert.equal(r.coverage.mode,'title_tree');assert.equal(r.coverage.titleMatches,1);assert.equal(r.rules[0].lawId,382);
    assert(!paths.some(x=>x.includes('lawNewList')));assert.equal(r.rules[0].effectiveAt,'2026-03-01');assert.equal(r.rules[0].effectiveSource,'addenda');
    const d=await compareUniversityRules({topic:'교내근로장학금',universities:['konkuk']},{loadDongguk:dongguk,client:c});
    assert.equal(d.columns[1].articles[0].article,'제7조');assert.match(formatComparison(d),/시행일 2026-03-01 \(마지막 부칙 명시 시행일\)/);
    const stub={request:async(s,path)=>path.includes('lawTree')?'<script>var zNodes = [{"folder":"0","id":15,"hseq":2502,"name":"2-1-1 학칙"}];</script>':path.includes('lawNewList')?`<a onclick="fullPopupPost(5,6)">if(chekFutureDate('20260901')){} 3-5-1 장학규정 newIcon('20260901');</a>`:'<div class="lawname">장학규정</div><span class="article2">제7조(근로장학금)</span><div class="hang">근로장학 지급</div>'};
    const k=await loadExternal(SOURCES.find(x=>x.key==='korea'),'근로장학',spec.terms,stub,undefined,spec);
    assert.equal(k.coverage.mode,'recent_list_only');assert.equal(k.rules[0].effectiveAt,'2026-09-01');assert.equal(k.rules[0].effectiveSource,'list');
  });
  await check('제목 검색 채널: 전담 규정을 먼저 읽고, 제목 검색 실패는 본문 검색으로 이어감', async () => {
    // 서울시립 2026-11-25 실측: 「전임교원 겸직허가에 관한 규정」은 제목 검색 1건, 본문 검색에서는 28건 중 상위 밖.
    const contents='<p class="infoLeft">28건</p>'+[['68','대학원 시행세칙'],['34','강의책임시간 규정'],['403','교직원 행동강령'],['77','인문학연구소 규정'],['88','발전기금재단정관'],['99','산학협력지원본부 운영 세칙']].map(([id,t])=>`<a onclick="fullPopupPost(${id},1)">${t}</a>`).join('');
    const dedicated='<div class="lawname">서울시립대학교 전임교원 겸직허가에 관한 규정</div><div class="article">제4조(겸직 허가)</div><div class="hang">교원은 외부 기관에 겸직하려면 총장의 허가를 받아야 한다.</div>';
    const make=(titleHtml)=>({request:async(s,path,data)=>{
      if(path.includes('lawSerach')){const p=new URLSearchParams(data);
        if(p.get('SEARCH_TYPE')==='LAWNAME'){if(titleHtml instanceof Error) throw titleHtml;return titleHtml;}
        return contents;}
      return path.includes('SEQ=9&')?dedicated:'<div class="lawname">기타규정</div><div class="article">제1조(겸직)</div><div class="hang">위원회 위원을 겸직할 수 있다.</div>';
    }});
    const uos=SOURCES.find(x=>x.key==='uos'), spec=expandTopic('겸직');
    const ok=await loadExternal(uos,'겸직',spec.terms,make('<p class="infoLeft">1건</p><a onclick="fullPopupPost(9,2)">서울시립대학교 전임교원 겸직허가에 관한 규정</a>'),undefined,spec);
    assert.equal(ok.rules[0].lawId,9);assert.equal(ok.rules[0].matchedBy,'title');assert.equal(ok.rules.length,5);
    assert.deepEqual(ok.coverage.titleQueries,['겸직']);assert.equal(ok.coverage.titleMatches,1);assert.equal(ok.coverage.totalCandidates,29);assert(ok.coverage.truncated);
    const d=await compareUniversityRules({topic:'겸직',universities:['uos']},{loadDongguk:dongguk,client:make('<p class="infoLeft">1건</p><a onclick="fullPopupPost(9,2)">서울시립대학교 전임교원 겸직허가에 관한 규정</a>')});
    assert.equal(d.columns[1].rules[0].role,'primary');assert.equal(d.columns[1].articles[0].universityRule,'서울시립대학교 전임교원 겸직허가에 관한 규정');
    const broken=await loadExternal(uos,'겸직',spec.terms,make('<html>maintenance</html>'),undefined,spec);
    assert.equal(broken.coverage.titleMatches,0);assert.equal(broken.rules.length,5);assert(!broken.rules.some(r=>r.lawId===9));
    await assert.rejects(loadExternal(uos,'겸직',spec.terms,make(Object.assign(new Error('x'),{code:'ACCESS_DENIED'})),undefined,spec),e=>e.code==='ACCESS_DENIED');
  });
  await check('동의어 검색은 후보가 부족할 때만 추가 조회, 조문 제목 일치 우선', async () => {
    const queries=[], titles=[];
    const c={request:async(s,path,data)=>{
      if(path.includes('lawSerach')){const p=new URLSearchParams(data), q=p.get('SEARCH_TEXT');(p.get('SEARCH_TYPE')==='LAWNAME'?titles:queries).push(q);
        return q==='근로장학'?'<p class="infoLeft">1건</p><a onclick="fullPopupPost(1,2)">사무분장규정</a>':'<p class="infoLeft">1건</p><a onclick="fullPopupPost(3,4)">장학규정</a>';}
      return path.includes('SEQ=3&')?'<div class="lawname">장학규정</div><div class="article">제3조(종류)</div><div class="hang">근로보조금은 근로 대가로 지급한다.</div>'
        :'<div class="lawname">사무분장규정</div><div class="article">제5조(학생팀)</div><div class="hang">근로장학생 관리</div>';
    }};
    const d=await compareUniversityRules({topic:'교내근로장학금',universities:['uos']},{loadDongguk:dongguk,client:c});
    assert.deepEqual(queries,['근로장학','근로보조금']);assert.deepEqual(titles,['근로장학','장학']);assert.equal(d.columns[1].coverage.titleMatches,2);
    assert.equal(d.columns[1].articles.length,2);assert.equal(d.columns[1].articles[0].universityRule,'장학규정');
    assert.equal(d.columns[1].coverage.truncated,false);assert.deepEqual(d.searchTerms,['근로장학','근로보조금']);
  });
  await check('연세대(국립 아님): Next.js RSC flight 파싱 — 목록 재조립·본문 바이트 슬라이스', async () => {
    const yon=SOURCES.find(x=>x.key==='yonsei');
    assert.equal(yon.adapter,'nextjs_rsc');assert.equal(yon.origin,'https://rules.yonsei.ac.kr');assert.deepEqual(yon.pathPrefixes,['/regulations']);
    const spec=expandTopic('여비');
    const UUID='20f223f6-8600-4e4c-b535-cb94d9670b09';
    // 목록: 규정 레코드(id,name,order,organization,status,revisionHistories)가 flight에 내장
    const listBlob='X:'+JSON.stringify({})+'\n'+
      '{"id":"'+UUID+'","name":"여비규정","order":1,"organization":{"id":"o1","name":"총무처"},"status":"current","initialEnactmentDate":"2000-01-01T00:00:00.000Z","content_excerpt":null,"revisionHistories":[{"id":"r1","revision_type":"revision","revision_date":"2026-09-01T00:00:00.000Z"},{"id":"r0","revision_type":"enactment","revision_date":"2000-01-01T00:00:00.000Z"}]},'+
      '{"id":"aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","name":"폐지된 여비 내규","order":2,"organization":{"id":"o1","name":"총무처"},"status":"repealed","revisionHistories":[{"revision_date":"1999-01-01T00:00:00.000Z"}]}';
    const listHtml='<script>self.__next_f.push([1,'+JSON.stringify(listBlob)+'])</script>';
    // 본문: "html":"$23" 참조 + 23:T<byteLen>,<html> row
    const body='<h1>여비규정</h1><h5>담당: 02-0000</h5><p><strong>제1조 (목적)</strong></p><p>이 규정은 여비를 정한다.</p><p><strong>제2조 (여비의 종류)</strong></p><p>운임·숙박비·일비로 구분한다.</p>';
    const ln=Buffer.byteLength(body,'utf8').toString(16);
    const detailBlob='22:I["x"]\n{"html":"$23","className":"regulation-html-body"}\n23:T'+ln+','+body+'\n24:["trailing-row-should-not-leak"]';
    const detailHtml='<script>self.__next_f.push([1,'+JSON.stringify(detailBlob)+'])</script>';
    const mock={request:async(src,path)=>path==='/regulations'?listHtml:detailHtml};
    const r=await loadExternal(yon,'여비',spec.terms,mock,undefined,spec);
    assert.equal(r.coverage.mode,'nextjs_rsc');
    // 폐지본(status!=current) 제외 → 현행 1건만
    assert.equal(r.coverage.totalCandidates,1);assert.equal(r.rules.length,1);
    const rule=r.rules[0];
    assert.equal(rule.title,'여비규정');assert.equal(rule.revisedAt,'2026.09.01');  // 최신 revision_date
    assert.equal(rule.lawId,UUID);assert.equal(rule.url,'https://rules.yonsei.ac.kr/regulations/'+UUID);
    assert.match(rule.markdown,/### 제1조 \(목적\)/);assert.match(rule.markdown,/### 제2조 \(여비의 종류\)/);
    // 바이트 길이로 정확히 잘라 다음 row(trailing)가 본문에 새지 않음
    assert(!rule.markdown.includes('trailing-row-should-not-leak'));
  });
  await check('서울대(국립): DRF 학칙 어댑터 — OC 미설정 처리·XML 파싱·소관부처/현행 필터·키 비노출', async () => {
    const snu=SOURCES.find(x=>x.key==='snu');
    assert.equal(snu.adapter,'lawgo_school');assert.equal(snu.origin,'https://www.law.go.kr');assert.deepEqual(snu.pathPrefixes,['/DRF/','/LSW/flDownload.do?flSeq=']);
    const spec=expandTopic('여비');
    // OC 미설정 → LAWGO_OC_NOT_CONFIGURED(열 상태 unavailable로 노출)
    delete process.env.DONGGUK_LAWGO_OC;
    await assert.rejects(loadExternal(snu,'여비',spec.terms,{request:async()=>''},undefined,spec), e=>e.code==='LAWGO_OC_NOT_CONFIGURED');
    const off=await compareUniversityRules({topic:'여비',universities:['snu']},{loadDongguk:dongguk,client:{request:async()=>''}});
    assert.equal(off.columns[1].status,'unavailable');assert.equal(off.columns[1].code,'LAWGO_OC_NOT_CONFIGURED');
    // 키가 없으면 서울대만 건너뛰고, 무엇을 어디서 받아 어디에 넣는지 안내한다(동국대 열은 그대로).
    assert.equal(off.columns[0].status,'retrieved');assert.deepEqual(off.columns[1].setup,{env:['DONGGUK_LAWGO_OC'],ocApplyUrl:'https://open.law.go.kr'});
    for(const expected of [/DONGGUK_LAWGO_OC/,/open\.law\.go\.kr/,/다른 대학 결과는 그대로/]){assert.match(off.columns[1].notice,expected);assert.match(formatComparison(off),expected);}
    // OC 설정 + 실제 DRF XML 형식 모의: admrul 목록(소관부처·현행·발령일·시행일) → 조문내용 본문
    process.env.DONGGUK_LAWGO_OC='TESTKEY';
    const listXml='<?xml version="1.0"?><AdmRulSearch><target>school</target><totalCnt>2</totalCnt>'+
      '<admrul id="1"><행정규칙일련번호>2200000139237</행정규칙일련번호><행정규칙명><![CDATA[<strong>서울대학교</strong> 여비 규정]]></행정규칙명><소관부처명>서울대학교</소관부처명><현행연혁구분>현행</현행연혁구분><발령일자>20250109</발령일자><발령번호>2559</발령번호><시행일자>20250301</시행일자></admrul>'+
      '<admrul id="2"><행정규칙일련번호>9900000000001</행정규칙일련번호><행정규칙명><![CDATA[인천대학교 여비 규정]]></행정규칙명><소관부처명>인천대학교</소관부처명><현행연혁구분>현행</현행연혁구분><발령일자>20240101</발령일자><시행일자>20240101</시행일자></admrul>'+
      '</AdmRulSearch>';
    const svcXml='<?xml version="1.0"?><AdmRulService><행정규칙기본정보><행정규칙명><![CDATA[서울대학교 여비 규정]]></행정규칙명><발령일자>20250109</발령일자><발령번호>2559</발령번호></행정규칙기본정보>'+
      '<조문내용><![CDATA[제1장 총칙]]></조문내용>'+
      '<조문내용><![CDATA[제1조(목적) 이 규정은 여비를 정한다.]]></조문내용>'+
      '<조문내용><![CDATA[제2조(여비의 종류) 운임·숙박비·일비로 구분한다.]]></조문내용></AdmRulService>';
    let listCall=0,svcId=null,ocSeen=false;
    const mock={request:async(src,path)=>{ if(/OC=TESTKEY/.test(path)) ocSeen=true; if(path.includes('lawSearch')){listCall++;return listXml;} svcId=(/ID=(\d+)/.exec(path)||[])[1]; return svcXml; }};
    const r=await loadExternal(snu,'여비',spec.terms,mock,undefined,spec);
    assert.equal(r.coverage.mode,'lawgo_school');
    // 인천대(타 소관부처)는 제외 → 서울대 1건만
    assert.equal(r.coverage.totalCandidates,1);assert.equal(r.rules.length,1);assert(ocSeen);
    assert.equal(svcId,'2200000139237');
    const rule=r.rules[0];
    assert.equal(rule.title,'서울대학교 여비 규정');
    assert.equal(rule.revisedAt,'2025.01.09');       // 발령일자
    assert.equal(rule.effectiveAt,'2025-03-01');      // 시행일자(공식 필드)
    assert.equal(rule.effectiveSource,'lawgo_list');
    assert.match(rule.markdown,/### 제1조\(목적\)/);assert.match(rule.markdown,/### 제2조\(여비의 종류\)/);
    assert.match(rule.markdown,/## 제1장 총칙/);
    // 인용 URL: 공개 permalink, OC 키 비노출
    assert(!/OC=/.test(rule.url));assert.match(rule.url,/\/행정규칙\//);assert.match(rule.url,/\(2559,20250109\)/);
    delete process.env.DONGGUK_LAWGO_OC;
  });
  await check('서울대: 본문 응답의 별표 파일 링크로 별표를 받아 같은 판독기로 읽고, 키는 그 주소에 붙이지 않음', async () => {
    const snu=SOURCES.find(x=>x.key==='snu');
    process.env.DONGGUK_LAWGO_OC='TESTKEY';
    const listXml='<?xml version="1.0"?><AdmRulSearch><admrul id="1"><행정규칙일련번호>2200000153005</행정규칙일련번호><행정규칙명><![CDATA[서울대학교 위임 전결사항 규정]]></행정규칙명><소관부처명>서울대학교</소관부처명><현행연혁구분>현행</현행연혁구분><발령일자>20260224</발령일자><발령번호>2682</발령번호><시행일자>20260224</시행일자></admrul></AdmRulSearch>';
    const unit=(no,title,link,tag='별표서식파일링크')=>`<별표단위 별표키="${no}00"><별표번호>${no}</별표번호><별표가지번호>00</별표가지번호><별표구분>별표</별표구분><별표제목><![CDATA[${title}]]></별표제목><${tag}>${link}</${tag}></별표단위>`;
    const svc=units=>'<?xml version="1.0"?><AdmRulService><행정규칙기본정보><발령일자>20260224</발령일자><발령번호>2682</발령번호></행정규칙기본정보><조문내용><![CDATA[제3조(위임) 총장은 과ㆍ팀ㆍ센터장에게 결재권을 위임한다.]]></조문내용><별표>'+units+'</별표></AdmRulService>';
    const HWP=Buffer.concat([Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]),Buffer.alloc(600)]);
    const cell=(row,col,text,rowSpan=1,colSpan=1)=>({row,col,rowSpan,colSpan,text});
    // 실제 별표 1의 머리 모양: 전결권자 아래 행정관 | 과·팀·센터장 | 실·부처·부본부장, 표시는 ◦, 사항 칸도 ◦로 시작한다.
    const tables=[{cells:[cell(0,0,'단위업무명',2,2),cell(0,2,'세부사업명',2,1),cell(0,3,'전결권자',1,3),cell(0,6,'총장결재',2,1),cell(1,3,'행정관'),cell(1,4,'과·팀·센터장'),cell(1,5,'실·부처·부본부장'),
      cell(2,0,'지출 품의',2,1),cell(2,1,'공사',2,1),cell(2,2,'◦1억원 이하'),cell(2,5,'◦'),cell(3,2,'◦2천만원 이하'),cell(3,4,'◦')]}];
    const calls=[];
    const client=(units,file=HWP)=>({request:async(source,path,body,budget,signal,opts={})=>{calls.push(path);
      if(path.includes('lawSearch'))return listXml; if(path.includes('lawService'))return svc(units);
      assert.match(path,/^\/LSW\/flDownload\.do\?flSeq=\d+$/);assert.equal(/OC=|TESTKEY/.test(path),false);assert.deepEqual([opts.binary,opts.formats],[true,['appendix']]);
      if(file instanceof Error)throw file; return file;}});
    const spec={...expandTopic('위임전결'),retainAppendixText:true};
    const parseHwp=async buffer=>{assert(buffer.equals(HWP));return {markdown:'[별표 1]\n공통 위임전결 구분표',structure:{tables}};};
    const units=unit('0001','공통 위임전결 구분표','/LSW/flDownload.do?flSeq=167087581')+unit('0002','부서별위임전결구분표','/LSW/flDownload.do?flSeq=167087585');
    const r=await loadExternal(snu,'위임전결',spec.terms,client(units),undefined,spec,{parseHwp});
    const rule=r.rules[0];
    assert.deepEqual(rule.appendixFiles.map(f=>[f.fileName,f.format,f.status,f.url]),[
      ['[별표 1] 공통 위임전결 구분표','hwp','parsed','https://www.law.go.kr/LSW/flDownload.do?flSeq=167087581'],
      ['[별표 2] 부서별위임전결구분표','hwp','parsed','https://www.law.go.kr/LSW/flDownload.do?flSeq=167087585']]);
    assert.deepEqual(rule.appendixFiles[0].amounts.map(x=>[x.matter,x.mark,x.roleHeader,x.headerGroup,x.legend,x.confirmBasis,x.context]),[['◦2천만원 이하','◦','과·팀·센터장','전결권자','전결','headerGroup','지출 품의 > 공사']]);
    assert.equal(/TESTKEY|OC=/.test(JSON.stringify(r)),false);
    // 정해진 꼴이 아닌 링크는 받지 않는다. 별표를 인용하지 않는 주제에서는 파일을 받지 않는다.
    calls.length=0;
    const odd=await loadExternal(snu,'위임전결',spec.terms,client(unit('0001','밖','https://evil.example/LSW/flDownload.do?flSeq=1')+unit('0002','다른 경로','/LSW/other.do?flSeq=2')+unit('0003','글자 섞임','/LSW/flDownload.do?flSeq=3&OC=x')),undefined,spec,{parseHwp});
    assert.equal(odd.rules[0].appendixFiles,undefined);assert.ok(calls.every(path=>path.startsWith('/DRF/')));
    calls.length=0;
    const plain=await loadExternal(snu,'위임전결',spec.terms,client(units),undefined,expandTopic('위임전결'),{parseHwp});
    assert.equal(plain.rules[0].appendixFiles,undefined);assert.ok(calls.every(path=>path.startsWith('/DRF/')));
    // 파일을 못 받으면 사유를 남기고 본문은 그대로 쓴다. 그림과 글자층 없는 PDF는 OCR needed로 남긴다(OCR은 하지 않는다).
    const failed=await loadExternal(snu,'위임전결',spec.terms,client(unit('0001','공통','/LSW/flDownload.do?flSeq=9'),Object.assign(new Error('x'),{code:'UPSTREAM_UNAVAILABLE'})),undefined,spec,{parseHwp});
    assert.deepEqual(failed.rules[0].appendixFiles.map(f=>[f.status,f.code,f.amounts.length]),[['조회 실패','UPSTREAM_UNAVAILABLE',0]]);assert.match(failed.rules[0].markdown,/### 제3조\(위임\)/);
    const image=await loadExternal(snu,'위임전결',spec.terms,client(unit('0001','그림 별표','/LSW/flDownload.do?flSeq=9'),Buffer.from([0xff,0xd8,0xff,0xe0,0,0,0,0,0,0])),undefined,spec,{parseHwp});
    assert.deepEqual(image.rules[0].appendixFiles.map(f=>[f.format,f.status]),[['jpeg','OCR needed']]);
    const scanned=await loadExternal(snu,'위임전결',spec.terms,client(unit('0001','스캔 별표','/LSW/flDownload.do?flSeq=9','별표서식PDF파일링크'),Buffer.from('%PDF-1.4 scanned')),undefined,spec,{extractPdf:async()=>{throw Object.assign(new Error('x'),{code:'PDF_NO_TEXT'});}});
    assert.deepEqual(scanned.rules[0].appendixFiles.map(f=>[f.format,f.status]),[['pdf','OCR needed']]);
    // 전송 계층: 정해진 별표 파일 경로만 내려받는다.
    const c=createPublicClient({minIntervalMs:0,fetchImpl:async()=>({ok:true,status:200,headers:{get:()=>null},buffer:async()=>HWP,text:async()=>''})});
    assert(Buffer.isBuffer(await c.request(snu,'/LSW/flDownload.do?flSeq=167087581',undefined,1000,undefined,{binary:true,formats:['appendix']})));
    for(const path of ['/LSW/flDownload.do?flSeq=1&x=2','/LSW/flDownload.do?flSeq=abc','/LSW/lsInfoP.do?flSeq=1'])
      await assert.rejects(c.request(snu,path,undefined,1000,undefined,{binary:true,formats:['appendix']}),e=>e.code==='SOURCE_NOT_ALLOWED',path);
    delete process.env.DONGGUK_LAWGO_OC;
  });
  await check('자체 시스템 대학(서강 JSON·이화 HTML): 어댑터 등록·경로 제한·조문 추출', async () => {
    const byKey=Object.fromEntries(SOURCES.map(x=>[x.key,x]));
    assert.equal(byKey.sogang?.adapter,'sogang_json');assert.deepEqual(byKey.sogang.pathPrefixes,['/api/api/v1/mainEn/rule/','/file-en/ruledata/']);
    assert.equal(byKey.ewha?.adapter,'ewha_html');assert.equal(byKey.ewha.origin,'https://www.ewha.ac.kr');
    // &nbsp;로 조문이 이어지는 서강류 content도 ### 제N조로 분리
    const md=htmlToArticleMarkdown('출장비 지급 규정&nbsp;제정 1984.3.1개정 2024.4.15.&nbsp;&nbsp;제1조(목적) 이 규정은 …&lt;개정 2012.12.13&gt;&nbsp;제2조(출장의 승인) 사전 승인.&nbsp;부칙 이 규정은 2024년 4월 15일부터 시행한다.');
    assert.match(md,/### 제1조\(목적\)/);assert.match(md,/### 제2조\(출장의 승인\)/);assert.match(md,/## 부칙/);
    // 서강 어댑터: 제목 질의 → content에서 조문/개정일 추출. 프레임 선별과 무관하게
    // loadExternal 원본 rules로 추출 자체를 검증한다(사안 프레임은 별도 테스트).
    const sgList=JSON.stringify({data:{list:[{pkid:279,title:'출장비 지급 규정',content:'출장비 지급 규정&nbsp;제정 1984.3.1개정 2024.4.15.&nbsp;&nbsp;제1조(목적) 공무 출장 여비.&nbsp;제2조(여비의 종류) 운임, 숙박비, 일비로 구분한다.&nbsp;부칙 이 규정은 2024년 4월 15일부터 시행한다.'},{pkid:999,title:'무관한 규정',content:'제1조(기타) 내용'}]}});
    const sgClient={request:async(s,path)=>{assert(path.startsWith('/api/api/v1/mainEn/rule/searchRuleData'),path);return sgList;}};
    const sgSpec=expandTopic('여비');
    const sgRes=await loadExternal(byKey.sogang,'여비',sgSpec.terms,sgClient,undefined,sgSpec);
    assert.equal(sgRes.coverage.mode,'rest_json');assert.equal(sgRes.rules.length,1);
    assert.equal(sgRes.rules[0].title,'출장비 지급 규정');assert.equal(sgRes.rules[0].revisedAt,'2024.04.15');assert.equal(sgRes.rules[0].effectiveAt,'2024-04-15');
    assert.match(sgRes.rules[0].markdown,/### 제1조\(목적\)/);assert.match(sgRes.rules[0].markdown,/### 제2조\(여비의 종류\)/);
    assert.match(sgRes.rules[0].url,/\/ko\/regulation\/home$/);
    // 같은 '출장' 단서라도 전교 출장비 지급 규정을 산학협력단·연구과제 내규보다 먼저 고른다.
    const mixed=JSON.stringify({data:{list:[
      {pkid:555,title:'산학협력단 직원 국내출장비 지급 내규',content:'제1조(목적) 산학협력단 출장비.&nbsp;부칙 이 내규는 2023년 2월 1일부터 시행한다.'},
      {pkid:554,title:'산학협력단 직원 국외 출장비 지급 내규',content:'제1조(목적) 국외 출장비.&nbsp;부칙 이 내규는 2023년 2월 1일부터 시행한다.'},
      {pkid:546,title:'연구과제 출장비 지급에 관한 세부지침',content:'제1조(목적) 연구과제 출장비.&nbsp;부칙 이 지침은 2024년 6월 7일부터 시행한다.'},
      {pkid:279,title:'출장비 지급 규정',content:'제1조(목적) 공무 출장 여비.&nbsp;부칙 이 규정은 2024년 4월 15일부터 시행한다.'}
    ]}});
    const mixedClient={request:async(s,path)=>{assert(path.includes('title='));return mixed;}};
    const mixedRes=await loadExternal(byKey.sogang,'여비',['여비'],mixedClient,undefined,{searchTerms:['여비','출장'],titleHints:['여비','출장','출장비'],maxRules:1});
    assert.equal(mixedRes.rules.length,1);assert.equal(mixedRes.rules[0].title,'출장비 지급 규정');
    // 이화 어댑터: 목록 HTML(view-rule 링크) → 규정별 view의 .fr-view 조문. 개정일은
    // 부칙 헤딩(…개정)에서, 시행일은 마지막 부칙 '…부터 시행'에서.
    const ewhaList='<a href="?mode=view-rule&amp;srRuleCd1=996&amp;srRuleCd2=1871">여비 규정</a><a href="?mode=view-rule&amp;srRuleCd1=993&amp;srRuleCd2=1000">정관</a>';
    const ewhaView='<div class="fr-view"><p>제 1 조 (목적) 국내외 여행 여비.</p><p>제 2 조 (여비의 종류) 운임, 숙박비, 일비로 구분한다.</p><p>부칙 (2020. 1. 14. 개정)</p><p>이 규정은 2019년 11월 26일부터 시행한다.</p></div>';
    const ewhaClient={request:async(s,path)=>path.includes('view-rule')?ewhaView:ewhaList};
    const ewSpec=expandTopic('여비');
    const ewRes=await loadExternal(byKey.ewha,'여비',ewSpec.terms,ewhaClient,undefined,ewSpec);
    assert.equal(ewRes.coverage.mode,'html_catalog');assert.equal(ewRes.rules.length,1);
    assert.equal(ewRes.rules[0].title,'여비 규정');assert.equal(ewRes.rules[0].revisedAt,'2020.01.14');assert.equal(ewRes.rules[0].effectiveAt,'2019-11-26');
    assert.match(ewRes.rules[0].markdown,/### 제 1 조 \(목적\)/);assert.match(ewRes.rules[0].markdown,/### 제 2 조 \(여비의 종류\)/);
    assert.match(ewRes.rules[0].url,/srRuleCd1=996&srRuleCd2=1871/);
    // 어댑터 소스는 선언한 경로 밖은 차단
    const c=createPublicClient({minIntervalMs:0,fetchImpl:async()=>response('x')});
    await assert.rejects(c.request(byKey.sogang,'/lmxsrv/law/x'), e=>e.code==='SOURCE_NOT_ALLOWED');
    await assert.rejects(c.request(byKey.ewha,'/other/path'), e=>e.code==='SOURCE_NOT_ALLOWED');
  });
  await check('서강: 본문으로 조문을 나눌 수 없으면 같은 응답의 규정 전문 파일을 읽고, 정해진 경로 밖 파일은 받지 않음', async () => {
    const sg=SOURCES.find(x=>x.key==='sogang');
    // 실제 응답 꼴: 문단 표시 없이 &nbsp;로 이어지고 조문 번호가 전각 숫자다.
    const flat='위임전결 규정&nbsp;&nbsp;제정 1995.3.1.개정 2026.5.26.&nbsp;&nbsp;제１조 (목적) 이 규정은 위임전결 사항을 정한다.&nbsp;제２조 (적용범위) 제１조에 따라 이 규정에 따른다.';
    const HWP=Buffer.concat([Buffer.from([0xd0,0xcf,0x11,0xe0,0xa1,0xb1,0x1a,0xe1]),Buffer.alloc(600)]);
    const body='위임전결 규정\n\n제１조 (목적) 이 규정은 위임전결 사항을 정한다.\n\n제２조 (적용범위) 제１조에 따라 이 규정에 따른다.\n\n        ② 문단 가운데의 제３조 (준용) 은 조문 제목이 아니다.\n\n## 부칙(2026.5.26.)\n\n이 개정규정은 2026년 5월 27일부터 시행한다.';
    const cell=(row,col,text,rowSpan=1,colSpan=1)=>({row,col,rowSpan,colSpan,text});
    const tables=[{cells:[cell(0,0,'업 무 내 용',2,1),cell(0,1,'전결권자',1,2),cell(1,1,'처 장'),cell(1,2,'팀 장'),cell(2,0,'② 100만원 미만의 물품'),cell(2,2,'○'),cell(3,0,'③ 100만원 이상의 물품'),cell(3,1,'○')]}];
    const calls=[];
    const client=(file,content=flat)=>({request:async(source,path,requestBody,budget,signal,opts={})=>{calls.push(path);
      if(path.startsWith('/api/'))return JSON.stringify({data:{list:[{pkid:496,title:'위임전결 규정',content,fileValue1:file,fileValue2:null}]}});
      assert.equal(path,'/file-en/ruledata/496_1.hwp');assert.deepEqual([opts.binary,opts.formats],[true,['pdf','hwp']]);return HWP;}});
    const parseHwp=async buffer=>{assert(buffer.equals(HWP));return {bodyMarkdown:body,markdown:body+'\n[별표] 위임전결사항',structure:{tables}};};
    const spec={...expandTopic('위임전결'),retainAppendixText:true};
    const file='https://www.sogang.ac.kr/file-en/ruledata/496_1.hwp?sg=위임전결 규정 전문_26.05.26.hwp';
    const good=await loadExternal(sg,'위임전결',spec.terms,client(file),undefined,spec,{parseHwp});
    assert.deepEqual(good.failures,[]);
    const rule=good.rules[0];
    assert.deepEqual([rule.title,rule.sourceType,rule.originalPdfUrl,rule.revisedAt,rule.effectiveAt],['위임전결 규정','한글 파일 본문','https://www.sogang.ac.kr/file-en/ruledata/496_1.hwp','2026.05.26',null]);
    // 문단 첫머리의 전각 조문 번호만 조문 제목이 되고, 숫자 말고는 글자를 바꾸지 않는다. 문장 속 참조는 그대로다.
    assert.match(rule.markdown,/### 제1조 \(목적\) 이 규정은 위임전결 사항을 정한다\./);assert.match(rule.markdown,/### 제2조 \(적용범위\) 제１조에 따라 이 규정에 따른다\./);
    assert.equal(rule.markdown.includes('### 제3조'),false);assert.match(rule.markdown,/문단 가운데의 제３조 \(준용\) 은/);
    assert.deepEqual([rule.appendixFiles[0].format,rule.appendixFiles[0].tables,rule.appendixFiles[0].url],['hwp',1,'https://www.sogang.ac.kr/file-en/ruledata/496_1.hwp']);
    assert.deepEqual(rule.appendixFiles[0].amounts.map(x=>[x.matter,x.mark,x.roleHeader,x.headerGroup,x.legend,x.confirmBasis]),[['② 100만원 미만의 물품','○','팀 장','전결권자','전결','headerGroup']]);
    // 파일 주소가 없거나 다른 사이트·다른 규정 번호·정해지지 않은 경로이면 받지 않고, 전과 같이 형식 변경으로 남긴다.
    for(const bad of [null,'','https://evil.example/file-en/ruledata/496_1.hwp','https://www.sogang.ac.kr/file-en/ruledata/497_1.hwp','https://www.sogang.ac.kr/file-en/other/496_1.hwp','https://www.sogang.ac.kr/file-en/ruledata/496_1.exe','https://www.sogang.ac.kr/file-en/ruledata/../496_1.hwp','https://www.sogang.ac.kr/file-en/ruledata/496_9.hwp']){
      calls.length=0;
      const res=await loadExternal(sg,'위임전결',spec.terms,client(bad),undefined,spec,{parseHwp});
      assert.deepEqual(res.failures,[{lawId:496,code:'UPSTREAM_FORMAT_CHANGED'}],String(bad));assert.ok(calls.every(path=>path.startsWith('/api/')),String(bad));
    }
    // 파일을 읽지 못하면 그 사유를 남긴다. 본문에서 조문을 읽을 수 있는 규정은 별표를 인용하는 주제가 아니면 파일을 받지 않는다.
    const broken=await loadExternal(sg,'위임전결',spec.terms,client(file),undefined,spec,{parseHwp:async()=>{throw new Error('parser detail must not leak');}});
    assert.deepEqual(broken.failures,[{lawId:496,code:'HWP_PARSE_FAILED'}]);
    const half='위임전결 규정&nbsp;제1조(목적) 위임전결 사항을 정한다.&nbsp;부칙 이 규정은 2026년 5월 27일부터 시행한다.';
    calls.length=0;
    const plain=await loadExternal(sg,'위임전결',spec.terms,client(file,half),undefined,expandTopic('위임전결'),{parseHwp});
    assert.deepEqual([plain.rules[0].sourceType,plain.rules[0].appendixFiles,plain.rules[0].effectiveAt],[undefined,undefined,'2026-05-27']);assert.ok(calls.every(path=>path.startsWith('/api/')));
    const both=await loadExternal(sg,'위임전결',spec.terms,client(file,half),undefined,spec,{parseHwp});
    assert.match(both.rules[0].markdown,/### 제1조\(목적\)/);assert.equal(both.rules[0].sourceType,undefined);assert.equal(both.rules[0].appendixFiles[0].amounts.length,1);
    // 전송 계층도 정해진 파일 경로만 내려받게 한다.
    const c=createPublicClient({minIntervalMs:0,fetchImpl:async()=>({ok:true,status:200,headers:{get:()=>null},buffer:async()=>HWP,text:async()=>''})});
    assert(Buffer.isBuffer(await c.request(sg,'/file-en/ruledata/496_1.hwp',undefined,1000,undefined,{binary:true,formats:['pdf','hwp']})));
    for(const path of ['/file-en/ruledata/496_9.hwp','/file-en/ruledata/496_1.exe','/file-en/ruledata/496_1.hwp?sg=x','/file-en/other/496_1.hwp'])
      await assert.rejects(c.request(sg,path,undefined,1000,undefined,{binary:true,formats:['pdf','hwp']}),e=>e.code==='SOURCE_NOT_ALLOWED',path);
  });
  await check('신규 4개 대학 등록(경희·숙명·광운·명지)과 명지 본문 파싱(lawname2/addenda2)', () => {
    const byKey=Object.fromEntries(SOURCES.map(x=>[x.key,x]));
    assert.equal(byKey.khu?.mode,'search_do');assert.equal(byKey.sookmyung?.mode,'search_do');
    assert.equal(byKey.kw?.mode,'tree');assert.equal(byKey.mju?.mode,'tree');
    assert.equal(byKey.mju.origin,'https://law.mju.ac.kr');assert.equal(byKey.khu.origin,'https://rule.khu.ac.kr');
    // 명지대는 제목·부칙을 lawname2·addenda2로, 조문을 article2로 표시한다.
    const html='<div class="lawname2">교직원 여비 규정</div><div class="JO"><span class="article2"><span class="doc_btn">버튼</span>제 2 조 (여비의 종류)</span><div class="hang">여비는 운임, 일비, 숙박비로 구분한다.</div></div><div class="addenda2">부   칙</div><div class="none">이 규정은 2026년 11월 1일부터 시행한다.</div>';
    const p=parseExternalContent(html);
    assert.equal(p.title,'교직원 여비 규정');assert.match(p.markdown,/### 제 2 조 \(여비의 종류\)/);
    assert(!p.markdown.includes('버튼'));assert.equal(latestAddendaEffective(p.markdown),'2026-11-01');
  });
  await check('B2 이화 휴학: 제목 불일치 학칙·시행세칙 두 본문을 제한 탐색', async () => {
    const list = [['1009','이화여자대학교 학칙'],['1010','이화여자대학교 학칙시행세칙'],['1011','대학원 학칙'],['1898','평생교육원 학칙']].map(([id,title]) => `<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=${id}">${title}</a>`).join('');
    const calls=[];
    const client={request:async(source,path)=>{ calls.push(path); return path.includes('view-rule') ? '<div class="fr-view"><p>제26조(휴학) 휴학하려는 학생은 승인을 받아야 한다.</p><p>제27조(복학) 복학 절차를 정한다.</p></div>' : list; }};
    const data=await compareUniversityRules({topic:'휴학',universities:['ewha']},{loadDongguk:dongguk,client});
    const col=data.columns.find(c=>c.university==='ewha');
    assert.equal(col.status,'partial'); assert.equal(col.articles.length,2);
    assert(col.articles.every(a=>a.article==='제26조'&&a.text.includes('승인')));
    assert.equal(calls.length,3); assert(calls.slice(1).every(p=>/srRuleCd2=10(?:09|10)$/.test(p)));
    assert.equal(col.coverage.titleMatches,0); assert.equal(col.coverage.academicFallbackRules,2);
    assert.equal(col.coverage.discoveryScope,'titles_and_bounded_academic_rules');
    assert.match(formatComparison(data),/학부 학칙·학칙시행세칙 최대 2개/);
  });
  await check('B2 제목 후보 우선·전체 5규정 상한·명시 titleOnly 유지', async () => {
    const source=SOURCES.find(x=>x.key==='ewha'), spec=expandTopic('휴학');
    const list=[...Array.from({length:6},(_,i)=>[String(2000+i),`휴학 처리 규정 ${i}`]),['1009','학칙'],['1010','학칙시행세칙']].map(([id,title])=>`<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=${id}">${title}</a>`).join('');
    const calls=[];const client={request:async(s,path)=>{calls.push(path);return path.includes('view-rule')?'<div class="fr-view">제1조(휴학) 휴학을 허가한다.</div>':list;}};
    const data=await loadExternal(source,'휴학',spec.terms,client,undefined,spec);
    assert.equal(data.rules.length,5); assert.equal(calls.length,6); assert.equal(data.coverage.titleMatches,5);
    assert.equal(data.coverage.academicFallbackRules,undefined); assert.equal(data.coverage.truncated,false);
    const only={request:async()=>'<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=1009">학칙</a>'};
    const watched=await loadExternal(source,'휴학',spec.terms,only,undefined,{...spec,titleOnly:true});
    assert.equal(watched.rules.length,0); assert.equal(watched.coverage.discoveryScope,'titles_only');
    const limited=await loadExternal(source,'휴학',spec.terms,client,undefined,{...spec,maxRules:1});
    assert.equal(limited.rules.length,1); assert.equal(limited.coverage.academicFallbackRules,undefined);
  });
  await check('B2 미지원 주제·대학원 지정은 학부 학칙으로 확대하지 않고 제목 한계를 표시', async () => {
    for(const topic of ['여비','겸직','대학원 휴학','없는주제']) {
      let count=0;const client={request:async()=>{count++;return '<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=1009">이화여자대학교 학칙</a>';}};
      const data=await compareUniversityRules({topic,universities:['ewha']},{loadDongguk:dongguk,client});
      const col=data.columns.find(c=>c.university==='ewha');
      assert.equal(count,1); assert.equal(col.status,'no_match_in_scope');
      assert.equal(col.coverage.discoveryScope,'titles_only'); assert.match(formatComparison(data),/제목에 주제어가 없는 규정의 본문은 빠질 수/);
    }
  });
  await check('B2 학칙 후보 실패와 본문 미일치는 조회 실패·범위 내 미발견으로 구분', async () => {
    const source=SOURCES.find(x=>x.key==='ewha'),spec=expandTopic('복학');
    const list='<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=1009">학칙</a>';
    const failed={request:async(s,path)=>{if(path.includes('view-rule'))throw Object.assign(new Error('timeout'),{code:'UPSTREAM_TIMEOUT'});return list;}};
    const data=await compareUniversityRules({topic:'복학',universities:['ewha']},{loadDongguk:dongguk,client:failed});
    const col=data.columns.find(c=>c.university==='ewha');assert.equal(col.status,'unavailable');assert.equal(col.failures.length,1);
    const other={request:async(s,path)=>path.includes('view-rule')?'<div class="fr-view">제1조(목적) 교육을 목적으로 한다.</div>':list};
    const noMatch=await compareUniversityRules({topic:'복학',universities:['ewha']},{loadDongguk:dongguk,client:other});
    assert.equal(noMatch.columns.find(c=>c.university==='ewha').status,'no_match_in_scope');
  });
  await check('PR80 P1 검수 원문: 전과정 조문은 정답 전과규정을 밀어내지 않음', async () => {
    const fixture=require('./fixtures/ewha-academic-ranking.json');
    for (const withTitle of [true,false]) {
      const client={request:async(s,p)=>!p.includes('view-rule')?(withTitle?fixture.catalog:'<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=1009">학칙</a>'):p.endsWith('=10')?fixture.correct:fixture.unrelated};
      const data=await compareUniversityRules({topic:'전과',universities:['ewha'],max_articles:3},{loadDongguk:dongguk,client});
      const col=data.columns.find(c=>c.university==='ewha');
      assert.deepEqual(col.articles.map(a=>a.lawId),withTitle?[10,10,10]:[]);
      assert.equal(col.matchingArticles,withTitle?3:0);assert.equal(col.articlesTruncated,false);
      assert.equal(col.status,withTitle?'partial':'no_match_in_scope');
    }
  });
  await check('PR80 재검수: 제목 규정 1~4개가 있으면 학칙은 조회·발췌하지 않음', async () => {
    for (let count=1;count<=4;count++) for(let limit=1;limit<=5;limit++) {
      const titles=Array.from({length:count},(_,i)=>`<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=${10+i}">전과규정 ${i}</a>`).join('');
      const client={request:async(s,p)=>!p.includes('view-rule')?titles+'<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=1009">학칙</a>':p.endsWith('=1009')?'<div class="fr-view"><p>제40조(전과신청)</p><p>전과신청서를 낸다.</p></div>':'<div class="fr-view"><p>제1조(신청)</p><p>전과를 신청한다.</p></div>'};
      const data=await compareUniversityRules({topic:'전과',universities:['ewha'],max_articles:limit},{loadDongguk:dongguk,client});
      const col=data.columns.find(c=>c.university==='ewha');
      assert.deepEqual(col.articles.slice(0,Math.min(count,limit)).map(a=>a.lawId),Array.from({length:Math.min(count,limit)},(_,i)=>10+i));
      assert.equal(col.articles.length,Math.min(count,limit));
      assert.equal(col.coverage.academicFallbackRules,undefined);
      assert(!JSON.stringify(col).includes('_academicFallback'));
    }
  });
  await check('PR80 학사 주제의 어절·지원 복합어와 다른 낱말 부분일치를 구분', async () => {
    for(const [topic,good,bad] of [['전과','전과신청서는 제출한다.','전과정의 이수를 인정한다.'],['학점','학점을 인정한다.','대학점검을 실시한다.'],['휴학','휴학하려는 학생은 신청한다.','휴학술회의를 개최한다.']]) {
      for(const [text,expected] of [[good,1],[bad,0]]) {
        const client={request:async(s,p)=>!p.includes('view-rule')?'<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=1009">학칙</a>':`<div class="fr-view"><p>제1조(기준)</p><p>${text}</p></div>`};
        const data=await compareUniversityRules({topic,universities:['ewha']},{loadDongguk:dongguk,client});
        assert.equal(data.columns.find(c=>c.university==='ewha').articles.length,expected,text);
      }
    }
  });
  await check('PR80 P2: 실패·미일치·일치 안내는 선정/시도/읽음만 진술', async () => {
    for(const mode of ['fail','none','match']) {
      const client={request:async(s,p)=>{if(!p.includes('view-rule'))return '<a href="?mode=view-rule&srRuleCd1=994&srRuleCd2=1009">학칙</a>';if(mode==='fail')throw Object.assign(new Error('offline'),{code:'UPSTREAM_UNAVAILABLE'});return `<div class="fr-view"><p>제26조(기준)</p><p>${mode==='match'?'휴학을 허가한다.':'교육의 목적을 정한다.'}</p></div>`;}};
      const data=await compareUniversityRules({topic:'휴학',universities:['ewha']},{loadDongguk:dongguk,client});const col=data.columns.find(c=>c.university==='ewha');
      assert.equal(col.status,mode==='fail'?'unavailable':mode==='none'?'no_match_in_scope':'partial');
      assert.equal(col.coverage.academicFallbackRules,1);assert.equal(col.coverage.academicFallbackAttemptedRules,1);assert.equal(col.coverage.academicFallbackReadRules,mode==='fail'?0:1);
      assert(!formatComparison(data).includes('주제어를 찾았습니다'));assert.match(formatComparison(data),/본문 조회 시도 1개/);
    }
  });
  await check('고려대 공개 분류 목록: 페이지 넘김·제목 대조·공개 범위 표시', async () => {
    const listing=(total,rows)=>`<p>전체: ${total} 건&nbsp; 페이지:</p>`+rows.map(([id,h,t])=>`<a href="/lmxsrv/law/lawFullView.do?SEQ=${id}&amp;SEQ_HISTORY=${h}">${t}</a>`).join('');
    const parsed=parseFolderListing(listing(2,[[1,2,'3-4-5 장학금 지급 규정'],[3,4,'3-1-1 직제규정']]));
    assert.equal(parsed.total,2);assert.equal(parsed.pairs[0].lawId,1);
    assert.throws(()=>parseFolderListing('<html>login</html>'),/UPSTREAM_FORMAT_CHANGED/);
    const requests=[];
    const c={request:async(s,path,body)=>{
      if(path.includes('lawListManager')){const q=new URLSearchParams(body);requests.push(`${q.get('SEQ')}/${q.get('PAGE')}`);
        const folder=q.get('SEQ'),page=q.get('PAGE');
        if(folder==='3') return page==='1'?listing(12,Array.from({length:10},(_,i)=>[100+i,900+i,`2-1-${i} 대학원학칙 세칙${i}`])):listing(12,[[110,910,'2-1-10 학칙'],[111,911,'2-1-11 학사운영 규정']]);
        if(folder==='11') return listing(1,[[55,555,'3-4-5 장학금 지급 규정']]);
        return listing(0,[]);
      }
      assert(path.includes('SEQ=55&SEQ_HISTORY=555'),path);
      return '<div class="lawname">장학금 지급 규정</div><span class="article2">제5조(근로장학금)</span><div class="hang">근로장학금은 근로 시간에 따라 지급한다.</div><div class="addenda">부칙</div><div class="none">이 규정은 2025년 3월 1일부터 시행한다.</div>';
    }};
    const spec=expandTopic('교내근로장학금');
    const r=await loadExternal(SOURCES.find(x=>x.key==='korea'),'교내근로장학금',spec.terms,c,undefined,spec);
    assert.equal(r.coverage.mode,'public_folder_list');assert.equal(r.coverage.totalCandidates,13);assert.equal(r.coverage.publicOnly,true);assert.equal(r.coverage.notice,PUBLIC_ONLY_NOTICE);
    assert.deepEqual(r.coverage.folders.find(f=>f.folder===3),{folder:3,total:12});assert(requests.includes('3/2')&&!requests.includes('3/3'));
    assert.equal(r.rules.length,1);assert.equal(r.rules[0].lawId,55);assert.equal(r.rules[0].effectiveAt,'2025-03-01');
    const d=await compareUniversityRules({topic:'교내근로장학금',universities:['korea']},{loadDongguk:dongguk,client:c});
    assert.equal(d.columns[1].articles[0].article,'제5조');assert.match(formatComparison(d),/partial — 공개 규정만/);
    assert(d.supportedUniversities.find(x=>x.key==='korea').publicOnly);
    const none=await loadExternal(SOURCES.find(x=>x.key==='korea'),'여비',['여비','출장','숙박'],c,undefined,expandTopic('여비'));
    assert.equal(none.rules.length,0);assert.equal(none.coverage.titleMatches,0);assert.equal(none.coverage.publicOnly,true);
  });
  await check('고려대 목록 형식이 바뀌면 최근 목록으로 대체', async () => {
    const c={request:async(s,path)=>path.includes('lawListManager')?'<html>maintenance</html>':path.includes('lawNewList')?'<a onclick="fullPopupPost(5,6)">장학규정</a>':'<div class="lawname">장학규정</div><span class="article2">제7조(근로장학금)</span><div class="hang">근로장학 지급</div>'};
    const spec=expandTopic('근로장학');
    const k=await loadExternal(SOURCES.find(x=>x.key==='korea'),'근로장학',spec.terms,c,undefined,spec);
    assert.equal(k.coverage.mode,'recent_list_only');assert.equal(k.rules[0].lawId,5);
  });
  await check('전체 시간 제한 후 후속 대학 요청 금지 및 취소 전달', async () => {
    // Schools are read three at a time: the first three start at once and hang, the others wait for a free slot.
    let calls=0,signal;
    const started=Date.now();
    const d=await compareUniversityRules({topic:'여비',universities:['korea','uos','konkuk','kookmin','ssu']},{
      totalTimeoutMs:20,loadDongguk:async(t,terms,options)=>{signal=options.signal;return new Promise(()=>{});},
      client:{request:async()=>{calls++;return new Promise(()=>{});}}
    });
    assert(Date.now()-started<500);assert(signal.aborted);
    assert.equal(calls,2,'only the schools that had a slot before the deadline sent a request');
    assert.deepEqual(d.columns.map(c=>c.university),['dongguk','korea','uos','konkuk','kookmin','ssu']);
    assert(d.columns.every(c=>c.code==='TOTAL_TIMEOUT'));
  });
  await check('공유 원문은 한 호출 취소로 다른 대기자가 실패하지 않음', async () => {
    let calls=0,release;
    const ready=new Promise(resolve=>{release=resolve;});
    const c=createPublicClient({minIntervalMs:0,fetchImpl:async(url,opts)=>{calls++;await ready;assert(!opts.signal.aborted);return response(body('여비규정'));}});
    const controller=new AbortController(),path='/lmxsrv/law/lawFullContent.do?SEQ=1&SEQ_HISTORY=2';
    const first=c.request(SOURCES[1],path,undefined,8000,controller.signal);
    const rejected=assert.rejects(first,e=>e.code==='TOTAL_TIMEOUT');
    const second=c.request(SOURCES[1],path);
    controller.abort();await rejected;release();
    assert.match(await second,/여비규정/);assert.equal(calls,1);
  });
  await check('같은 대학 요청은 간격을 두고 실행', async () => {
    const starts=[];
    const c=createPublicClient({minIntervalMs:30,fetchImpl:async()=>{starts.push(Date.now());return response(body('여비규정'));}});
    await Promise.all([1,2,3].map(id=>c.request(SOURCES[1],`/lmxsrv/law/lawFullContent.do?SEQ=${id}&SEQ_HISTORY=1`)));
    assert.equal(starts.length,3);assert(starts[1]-starts[0]>=20);assert(starts[2]-starts[1]>=20);
  });
  await check('MCP 등록·서비스 개수·입력 검증·민감 입력 거부', async () => {
    const server=createServer({profile:'rules'}),client=new Client({name:'comparison-test',version:'1'});
    const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
    try {
      const tools=(await client.listTools()).tools;assert(tools.some(t=>t.name==='compare_university_rules'));assert.match(tools.find(t=>t.name==='compare_university_rules').inputSchema.properties.universities.description,/cau/);
      const info=(await client.callTool({name:'get_service_info',arguments:{}})).structuredContent;assert.equal(info.data.toolCount,tools.length);
      // 기본은 켜짐: 환경변수가 없으면 동작하고, 운영자가 0을 넣었을 때만 꺼진다.
      delete process.env.DONGGUK_UNIVERSITY_COMPARISON_ENABLED;
      assert.equal(info.data.integrations.universityComparison.configured,true);assert.deepEqual(info.data.integrations.universityComparison.excludedRules,{response:'columns[].excludedRules',reason:'REPEALED_TITLE'});assert.deepEqual(info.data.integrations.universityComparison.repealReview,{response:'columns[].repealReview',reason:'REPEAL_MARKER_UNCONFIRMED',retained:true});
      process.env.DONGGUK_UNIVERSITY_COMPARISON_ENABLED='0';
      const disabled=(await client.callTool({name:'compare_university_rules',arguments:{topic:'여비',universities:['uos']}})).structuredContent;assert.equal(disabled.error.code,'NOT_CONFIGURED');
      assert.match(disabled.error.message,/DONGGUK_UNIVERSITY_COMPARISON_ENABLED=0/);assert.equal(disabled.error.details.reason,'DISABLED_BY_OPERATOR');
      assert.equal((await client.callTool({name:'get_service_info',arguments:{}})).structuredContent.data.integrations.universityComparison.configured,false);
      delete process.env.DONGGUK_UNIVERSITY_COMPARISON_ENABLED;
      seed('history','1',[{historyId:3,revisedAt:'2026.11.01'}]);
      seed('content-v4','1_3',{title:'여 비 규 정',markdown:'### 제2조(여비)\n여비 출장 숙박 지급'});
      const live=(await client.callTool({name:'compare_university_rules',arguments:{topic:'여비',universities:['kaist']}})).structuredContent;
      assert.equal(live.data.columns[0].status,'retrieved');assert.equal(live.data.columns[0].articles[0].historyId,3);assert.equal(live.data.columns[0].articles[0].universityRule,'여비규정');
      assert.equal(live.data.columns[0].articles[0].revisedAt,'2026.11.01');
      assert.equal(live.data.columns[1].status,'unsupported');
      const fallback=(await client.callTool({name:'compare_university_rules',arguments:{topic:'빈제목',universities:['kaist']}})).structuredContent;
      assert.equal(fallback.data.columns[0].coverage.mode,'full_text_search');assert.deepEqual(searchModes.slice(-2),['LAWNAME','CONTENTS']);
      const invalid=(await client.callTool({name:'compare_university_rules',arguments:{topic:'여비',universities:[]}})).structuredContent;assert.equal(invalid.error.code,'INVALID_ARGUMENT');
      const sensitive=(await client.callTool({name:'compare_university_rules',arguments:{topic:'password=example-secret',universities:['uos']}})).structuredContent;assert.equal(sensitive.error.code,'SENSITIVE_INPUT');
    } finally {delete process.env.DONGGUK_UNIVERSITY_COMPARISON_ENABLED;await client.close();await server.close();}
  });
  fs.rmSync(root,{recursive:true,force:true});
  console.log(`📊 타대학 비교 검증: ${passed}개 통과`);
}
main().catch(e=>{console.error(e);process.exitCode=1;});

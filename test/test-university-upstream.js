'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const U = require('../src/university-rules');
const { listArticleBlocks } = require('../src/parsers');
const F = path.join(__dirname, 'fixtures/university-upstream-20261130');
const source = key => U.SOURCES.find(s => s.key === key);
const response = html => ({ ok: true, status: 200, text: async () => html });
const body = (title, text = '휴학을 신청한다.') => `<div class="lawname">${title}</div><div class="article">제1조(휴학)</div><div class="none">${text}</div>`;
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`  ✅ ${name}`); }
const sogang = content => U.loadExternal(source('sogang'), '합성', ['합성'], { request: async () => JSON.stringify({ data: { list: [{ pkid: 1, title: '합성 규정', content }] } }) });
const loadKhu = (html, search = fs.readFileSync(path.join(F, 'khu-search.html'), 'utf8'), key = 'khu') => {
  const client = U.createPublicClient({ minIntervalMs: 0, fetchImpl: async url => response(url.includes('searchEngineTotal') ? search : html) });
  return U.loadExternal(source(key), '교원인사위원회', ['교원인사위원회'], client);
};
(async () => {
  // Scope reduction: Sogang uses the unchanged main parser and failure contract.
  for (const r of require('./fixtures/university-upstream-20261130/sogang.json')) {
    await check(`서강 공개 원문 ${r.pkid}: main 파싱·실패 계약 유지`, async () => {
      const result = await U.loadExternal(source('sogang'), r.title, [r.title], { request: async () => JSON.stringify({ data: { list: [r] } }) });
      const markdown = U.htmlToArticleMarkdown(r.content);
      if (!listArticleBlocks(markdown).length) {
        assert.equal(result.rules.length, 0);
        assert.deepEqual(result.failures, [{lawId:r.pkid,code:'UPSTREAM_FORMAT_CHANGED'}]);
      } else {
        assert.equal(result.failures.length, 0);
        assert.equal(result.rules[0].markdown, markdown);
      }
    });
  }
  const emptyTitle = fs.readFileSync(path.join(F, 'khu-empty-title.html'), 'utf8');
  await check('경희 빈 제목: 동일 규정·연혁 목록 제목만 보완, 발췌를 이름에 붙이지 않음', async () => {
    const result = await loadKhu(emptyTitle);
    assert.equal(result.failures.length, 0); assert.equal(result.rules[0].title, '학교법인경희학원정관');
    assert.equal(result.rules[0].titleSource, 'catalog_same_revision');
    assert.deepEqual(listArticleBlocks(result.rules[0].markdown).map(b=>b.canonical), ['제1조','제2조']);
  });
  for (const [name, html] of [
    ['다른 규정', emptyTitle.replaceAll('SEQ=48', 'SEQ=49')],
    ['다른 연혁', emptyTitle.replaceAll('SEQ_HISTORY=2063', 'SEQ_HISTORY=2064')],
    ['식별 링크 없음', '<div id="lawcontent"><div class="lawname"></div><div class="article">제1조(목적)</div></div>'],
    ['조문 없음', '<div id="lawcontent"><div class="lawname"></div></div>'],
  ]) await check(`경희 빈 제목 ${name}은 여전히 실패`, async () => {
    const result = await loadKhu(html); assert.equal(result.rules.length,0); assert.equal(result.failures[0].code,'UPSTREAM_FORMAT_CHANGED');
  });
  await check('경희 명확한 목록 이름 없이 본문 검색 발췌만 있으면 제목을 지어내지 않음', async () => {
    const search = '<div>전체: 1 건</div><a href="javascript:thisReadLaw(48,2063)">제46조(인사) 교원인사위원회 본문</a>';
    const result = await loadKhu(emptyTitle,search); assert.equal(result.rules.length,0); assert.equal(result.failures[0].code,'UPSTREAM_FORMAT_CHANGED');
  });
  await check('경희 항목형 본문은 형식 변경과 구분하고 원문 안내, 가짜 조문 없음', async () => {
    const result = await loadKhu('<div class="lawname">집행기준</div><div class="ho">1. 지급 기준</div><div class="mok">가. 여비는 지급한다.</div>');
    assert.equal(result.rules.length,0); assert.equal(result.failures[0].code,'ARTICLE_TEXT_UNAVAILABLE');
    assert.equal(result.failures[0].title,'집행기준');
    const data = await U.compareUniversityRules({topic:'여비',universities:['khu']},{loadDongguk:async()=>({rules:[],failures:[],coverage:{}}),loadExternalImpl:async()=>result});
    assert.match(U.formatComparison(data),/항목형 본문·별표를 조문으로 바꾸지 않았/); assert.equal(data.columns[1].articles.length,0);
  });
  // Review I1/I2: exercise the public comparison response, not just the parser.
  async function finalResponse(key, topic, html) {
    const search = fs.readFileSync(path.join(F, 'khu-search.html'), 'utf8');
    const client = U.createPublicClient({minIntervalMs:0, fetchImpl:async url=>response(key === 'sogang'
      ? JSON.stringify({data:{list:[{pkid:1,title:'합성 여비 규정',content:html}]}})
      : url.includes('searchEngineTotal') ? search : html)});
    const data = await U.compareUniversityRules({topic,universities:[key],max_articles:5},{client,
      loadDongguk:async()=>({rules:[],failures:[],coverage:{complete:false}})});
    return { column:data.columns[1], text:U.formatComparison(data) };
  }
  for (const c of require('./fixtures/university-upstream-20261130/sogang-deferred.json')) {
    await check(`서강 복원 철회: ${c.name}`, async () => {
      const r = await finalResponse('sogang','여비',c.html);
      assert.equal(r.column.articles.length, 0);
      assert.equal(r.column.status, 'unavailable');
      assert(!r.text.includes('### 제2조'));
      assert.equal((await sogang(c.html)).failures[0].code, 'UPSTREAM_FORMAT_CHANGED');
    });
  }
  const identity='<a href="/lmxsrv/law/joHistory.do?SEQ=48&SEQ_HISTORY=2063&SEQ_CONTENTS=1">연혁</a>';
  const alien='<div id="lawcontent"><div class="lawname"></div><div class="article">제1조(교원인사위원회)</div><div class="none">합성 다른 기관의 교원인사위원회는 999명으로 구성한다.</div></div>';
  for (const [name, html] of [
    ['외부 nav','<nav>'+identity+'</nav>'+alien],
    ['HTML 주석','<!-- '+identity+' -->'+alien],
    ['script 문자열','<script>const previous='+JSON.stringify(identity)+'</script>'+alien],
    ['본문 nav',alien.replace('<div class="lawname">','<nav>'+identity+'</nav><div class="lawname">')],
    ['본문 일반 링크',alien.replace('<div class="lawname">',identity+'<div class="lawname">')],
    ['조문 ID 불일치',emptyTitle.replaceAll('SEQ_CONTENTS=117336','SEQ_CONTENTS=999')],
    ['혼합 규정',emptyTitle.replace('SEQ=48&amp;SEQ_HISTORY=2063&amp;SEQ_CONTENTS=117337','SEQ=49&amp;SEQ_HISTORY=2063&amp;SEQ_CONTENTS=117337')],
    ['혼합 연혁',emptyTitle.replace('SEQ_HISTORY=2063&amp;SEQ_CONTENTS=117337','SEQ_HISTORY=2064&amp;SEQ_CONTENTS=117337')],
    ['중복 JO·SEQ_CONTENTS',emptyTitle.replaceAll('117337','117336')],
    ['선행 0 중복 조문 ID',emptyTitle.replaceAll('117337','0117336')],
    ['중복 식별 인수',emptyTitle.replaceAll('SEQ=48&amp;','SEQ=48&amp;SEQ=49&amp;')],
    ['식별 조문 밖 본문',emptyTitle.replace(/<\/div>\s*$/,'<div class="none">다른 기관 본문</div></div>')],
  ]) await check(`I2 최종 응답: ${name}을 정관 식별로 쓰지 않음`,async()=>{
    const r=await finalResponse('khu','교원인사위원회',html);
    assert.equal(r.column.status,'unavailable');assert.equal(r.column.articles.length,0);
    assert(!r.text.includes('999명'));assert(!r.text.includes('다른 기관 본문'));
  });
  await check('I2 정상 본문 링크만 신뢰하고 본문 밖 다른 규정·본문은 제외',async()=>{
    const html='<nav>'+identity.replace('SEQ=48','SEQ=49')+'</nav>'+emptyTitle+'<div class="article">제99조(교원인사위원회)</div><div class="none">다른 기관 본문</div>';
    const result=await loadKhu(html);assert.equal(result.rules.length,1);
    assert.equal(result.rules[0].title,'학교법인경희학원정관');
    assert(!result.rules[0].markdown.includes('다른 기관 본문'));assert(!result.rules[0].markdown.includes('제99조'));
  });
  const catalogs = [ [15,2502,'2-1-1 고려대학교 학칙'],[17,2731,'2-1-2 학사운영 규정'],[18,99,'대학원 학칙'] ];
  const koreaClient = (catalog, contents, calls) => ({ request: async (_source, url, bodyText) => {
    const id = /SEQ=(\d+)&SEQ_HISTORY=/.exec(url)?.[1];
    if(id){calls.push(Number(id));return contents[id] || body('합성 규정');}
    const folder = new URLSearchParams(bodyText).get('SEQ');
    return folder==='2' ? `전체: ${catalog.length} 건`+catalog.map(([id,h,t])=>`<a href="javascript:fullPopupPost(${id},${h})">${t}</a>`).join('') : '전체: 0 건';
  }});
  for (const topic of ['휴학','복학','재입학','전과','졸업','수료','학점','수강신청','제적','자퇴']) {
    await check(`고려 제목 0건만 학부 보충: ${topic}`, async()=>{
      const calls=[];
      const result=await U.loadExternal(source('korea'),topic,[topic],koreaClient(catalogs,{15:body('고려대학교 학칙',`${topic}을 신청한다.`),17:body('학사운영 규정',`전과정 이수. ${topic} 신청 기준.`)},calls));
      assert.deepEqual(calls,[15,17]);assert.equal(result.coverage.titleMatches,0);assert.equal(result.coverage.academicFallbackReadRules,2);
      const selected=U.selectArticles(result.rules,[topic],5,[topic],null,topic);assert(selected.articles.length>0);
      assert(selected.articles.every(a=>a.lawId!==18));
    });
  }
  await check('고려 보충 전과정 부분일치 제외, 제목 적중·감시·대학원 경로 보존',async()=>{
    let calls=[];
    const result=await U.loadExternal(source('korea'),'전과',['전과'],koreaClient(catalogs,{15:body('고려대학교 학칙','전과정 이수'),17:body('학사운영 규정','전과정 이수')},calls));
    assert.equal(U.selectArticles(result.rules,['전과'],5).articles.length,0);
    for(const topic of ['휴학','졸업','제적','학점']){
      calls=[]; const text=body(`${topic} 규정`,`${topic}한다. 졸업논문·졸업학점·제적된다.`);
      const r=await U.loadExternal(source('korea'),topic,[topic],koreaClient([...catalogs,[44,100,`${topic} 규정`]],{44:text},calls));
      assert.deepEqual(calls,[44]);assert.equal(r.rules[0].academicFallback,undefined);assert.equal(r.coverage.academicFallbackRules,undefined);
      assert.equal(r.rules[0].markdown,U.parseExternalContent(text).markdown);
    }
    for(const [topic,spec] of [['휴학',{titleOnly:true}],['대학원 휴학',{}],['여비',{}]]){
      calls=[];await U.loadExternal(source('korea'),topic,[topic],koreaClient(catalogs,{},calls),undefined,spec);assert.deepEqual(calls,[]);
    }
  });
  await check('19개 대학 기본 본문 경로: 제목·조문·상태 보존',async()=>{
    const keys=U.SOURCES.filter(s=>s.key!=='dongguk').map(s=>s.key);assert.equal(keys.length,19);
    const rule={title:'여비규정',lawId:1,historyId:2,markdown:'### 제1조(지급)\n출장 여비 숙박을 지급한다.',url:'https://example.invalid/rule'};
    const load=async()=>({rules:[rule],failures:[],coverage:{complete:true}});
    for(let i=0;i<keys.length;i+=5){const d=await U.compareUniversityRules({topic:'여비',universities:keys.slice(i,i+5)},{loadDongguk:load,loadExternalImpl:load});for(const c of d.columns){assert.equal(c.status,'retrieved');assert.equal(c.articles[0].article,'제1조');}}
    // Empty titles remain invalid on other LawMaster hosts, despite KHU's fallback.
    const r=await loadKhu(emptyTitle,undefined,'kookmin');assert.equal(r.rules.length,0);assert.equal(r.failures[0].code,'UPSTREAM_FORMAT_CHANGED');
  });
  console.log(`\n${passed} tests passed, 0 failed`);
})().catch(e=>{console.error(e);process.exitCode=1;});

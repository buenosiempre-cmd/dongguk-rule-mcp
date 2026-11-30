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
  for (const r of require('./fixtures/university-upstream-20261130/sogang.json')) {
    await check(`서강 공개 원문 ${r.pkid}: 전각·괄호·미번호 제목 / 기존 ASCII 보존`, async () => {
      const result = await U.loadExternal(source('sogang'), r.title, [r.title], { request: async () => JSON.stringify({ data: { list: [r] } }) });
      if ([20,121,204,214].includes(r.pkid)) { assert.equal(result.rules.length, 0); assert.equal(result.failures[0].code, 'ARTICLE_TEXT_UNAVAILABLE'); return; }
      assert.equal(result.failures.length, 0);
      const blocks = listArticleBlocks(result.rules[0].markdown).filter(x => !x.supplementary);
      assert.equal(blocks[0].canonical, '제1조');
      assert(blocks.length >= 2);
      if (r.pkid === 279) assert.equal(result.rules[0].markdown, U.htmlToArticleMarkdown(r.content));
      if (r.pkid === 496) assert.equal(blocks.length, 9);
      if (r.pkid === 524) assert.equal(blocks.length, 15);
    });
  }
  await check('전각 숫자는 조문 머리에서만 변환: 참조·원문 숫자·가지조문 보존', async () => {
    const result = await sogang('제１조 (목적) ① 금액 １２３원, 제９조(일비)에 따른다.&nbsp;제２조(기준) 본문이다.&nbsp;제２조의２ (가지) 본문이다.&nbsp;제３조【마무리】 본문이다.');
    const blocks = listArticleBlocks(result.rules[0].markdown);
    assert.deepEqual(blocks.map(b => b.canonical), ['제1조','제2조','제2조의2','제3조']);
    assert.match(blocks[0].content, /① 금액 １２３원, 제９조\(일비\)에 따른다/);
  });
  for (const reference of ['제２조에 따른다.', '제２조(참조)에서 정한다.']) {
    await check(`문단 시작 붙은 참조는 머리 아님: ${reference}`, async () => {
      const result = await sogang(`제１조(목적) 본문.&nbsp;${reference}&nbsp;제２조(실제) 본문.`);
      if (reference.includes('(참조)')) { assert.equal(result.rules.length, 0); assert.equal(result.failures[0].code, 'ARTICLE_TEXT_UNAVAILABLE'); }
      else { const blocks = listArticleBlocks(result.rules[0].markdown); assert.deepEqual(blocks.map(b=>b.canonical), ['제1조','제2조']); assert.match(blocks[1].content,/실제/); assert(blocks[0].content.includes(reference)); }
    });
  }
  await check('띄어 쓴 참조와 실제 조문 번호 중복은 자동 귀속하지 않음', async () => {
    const result = await sogang('제１조(목적) 본문.&nbsp;제２조(참조) 에서 정한다.&nbsp;제２조(실제) 본문.');
    assert.equal(result.rules.length, 0); assert.equal(result.failures[0].code, 'ARTICLE_TEXT_UNAVAILABLE');
  });
  for (const marker of ['〔별표〕','〔부록〕','[서식]','[별표 1]','부칙','부&nbsp;&nbsp;칙']) {
    await check(`서강 ${marker} 뒤 전각 조문은 본칙으로 승격하지 않음`, async () => {
      const result = await sogang(`제１조(목적) 본문.&nbsp;${marker}&nbsp;제２조(지급) 별표 금액.`);
      assert.deepEqual(listArticleBlocks(result.rules[0].markdown).map(b => b.canonical), ['제1조']);
    });
  }
  await check('서강 미번호 문서와 빈 응답 구분, 실제 후보 수와 잘림 표시', async () => {
    const unnumbered = await sogang('1. 적용 범위 2. 지급 기준');
    assert.equal(unnumbered.failures[0].code, 'ARTICLE_TEXT_UNAVAILABLE');
    assert.equal((await sogang('')).failures[0].code, 'UPSTREAM_FORMAT_CHANGED');
    const result = await U.loadExternal(source('sogang'), '합성', ['합성'], { request: async () => JSON.stringify({data:{list:Array.from({length:6},(_,i)=>({pkid:i+1,title:'합성 규정 '+i,content:'제1조(본문) 합성'}))}}) });
    assert.equal(result.coverage.titleMatches, 6); assert.equal(result.coverage.truncated, true); assert.equal(result.rules.length, 5);
  });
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
  for (const delimiter of ['&nbsp;', '. ', '<br>', '</p><p>']) {
    for (const tail of ['에 따라 지급한다.', '의 지급 기준이다.', '에서조차 정한 기준이다.', '마저 적용한다.']) {
      await check(`I1 최종 응답: ${delimiter} 뒤 참조 ${tail}`, async()=>{
        const r=await finalResponse('sogang','여비',`제１조(목적) 여비를 정한다.${delimiter}제２조 (여비) ${tail}`);
        assert(!r.column.articles.some(a=>a.article==='제2조'));
        assert(!r.text.includes('### 제2조'));
      });
    }
  }
  for (const label of ['[별지 1]','〔별지〕','[별지 제1호 서식]','[서식]','[별표 １]']) {
    await check(`I1 최종 응답: ${label}의 계약서 본문을 비교에서 제외`,async()=>{
      const r=await finalResponse('sogang','여비',`제１조(목적) 여비를 정한다.&nbsp;${label}&nbsp;제２조(여비) 합성 계약서 문구.`);
      assert(!r.column.articles.some(a=>a.article==='제2조'));
      assert(!r.column.articles.some(a=>a.text.includes('합성 계약서 문구')));
      assert(!r.text.includes('합성 계약서 문구'));
      assert.deepEqual(r.column.coverage.annexExcludedRules,[1]);
    });
  }
  await check('I1 정상 머리·지시어 본문과 별지 참조는 보존',async()=>{
    const r=await finalResponse('sogang','여비','제１조(목적) 이 규정은 여비를 정한다.&nbsp;별지 1에 따른 서류를 제출한다.&nbsp;제２조(여비) 이 학교의 여비를 지급한다.');
    assert.deepEqual(r.column.articles.map(a=>a.article).sort(),['제1조','제2조']);
    assert(r.column.articles.some(a=>a.text.includes('별지 1에 따른')));
    assert(r.column.articles.some(a=>a.text.includes('이 학교의')));
  });
  await check('I1 문장 중간의 정상 모양 제목도 문단으로 추정하지 않음',async()=>{
    const r=await finalResponse('sogang','여비','제１조(목적) 여비를 정한다.제２조(여비) 여비를 지급한다.');
    assert.equal(r.column.articles.length,0);
  });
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

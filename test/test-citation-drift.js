'use strict';
const assert = require('node:assert/strict'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
process.env.XDG_CACHE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'citation-drift-'));
process.env.DONGGUK_RULE_COOKIE = ''; process.env.DONGGUK_LEGAL_MCP_ENABLED = '0';
const { Client } = require('@modelcontextprotocol/sdk/client/index.js'), { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { speaksOf, scanCitationDrift, selectDrift, movesOf, isDeleted, latestDate } = require('../src/citation-drift.js');
const { blocksOf, saveCorpus } = require('../src/corpus.js');
const { CONTENT_PARSER_VERSION } = require('../src/parsers.js');
const { createServer } = require('../src/index.js');
let count = 0;
const check = (name, run) => { run(); count++; };

// 취업규칙·정보보안규정·직원인사규정의 문구는 2026-12-26 현행 원문에서 옮겼다. 나머지는 시험용이다.
const rule = (lawId, title, revisedAt, markdown) => ({ lawId, historyId: lawId * 10, title, code: '', revisedAt, blocks: blocksOf(markdown), outside: '' });
const corpus = {
  version: 1, contentVersion: CONTENT_PARSER_VERSION, builtAt: new Date().toISOString(), failed: [], rules: [
    rule(127, '취업규칙', '2026.04.29', `### 제63조(근속년수의 계산)
① 근속년수 1년 미만의 단수는 월수로 계산하여 산입한다.
② 순직한 사람은 1년으로 계산한다.
[2026.3.18. 제65조에서 제63조로 개정ㆍ이동]

### 제92조(표창수여자의 특전)
특전을 줄 수 있다.
[2026.3.18. 제92조에서 제91조로 개정ㆍ이동]

### 제93조(징계사유)
다음의 사유가 발생하였을 때에는 징계처분 해야 한다.
[2026.3.18. 제94조에서 제93조로 개정ㆍ이동]

### 제94조(징계의 종류)
징계는 파면, 해임, 정직, 감봉, 견책으로 구분한다.
[2026.3.18. 제95조에서 제94조로 개정ㆍ이동]

### 제95조 <삭제 2018.1.9.>`),
    rule(434, 'WISE캠퍼스 정보보안규정', '2022.04.26', `### 제15조(이용자 제재)
② 다음 각 호의 제재 조치를 취할 수 있다.
  3. 취업규칙 제94조에 따른 징계 조치

## 부칙
### 제1조(경과조치)
취업규칙 제94조에 따른다.`),
    rule(128, '직원인사규정', '2026.04.29', `### 제28조(장기근속수당)
③ 제1항의 근속년수 계산은 「취업규칙」 제63조에 따르고, 매년 3월 1일을 기준일로 한다.(2005.7.18., 2013.4.25 개정)
[2026.3.18. 제22조에서 제28조로 개정ㆍ이동]`),
    rule(900, '시험규정', '2026.11.01', `### 제1조(목적)
「취업규칙」 제200조에 따른다.
### 제2조(삭제된 조문)
「취업규칙」 제95조에 따른다.(2026.5.1. 개정)
### 제3조(항)
「취업규칙」 제63조제7항에 따른다.(2026.5.1. 개정)
### 제4조(제목)
「취업규칙」 제94조(당직근무)에 따른다.(2026.5.1. 개정)
### 제5조(옛 표시)
「취업규칙」 제94조에 따른다.(2020.1.1. 개정)
### 제6조(맞는 인용)
「취업규칙」 제93조(징계사유)와 「근로기준법」 제23조에 따른다.(2026.5.1. 개정)
### 제7조(이름만)
「취업규칙」을 준용한다.`),
  ],
};
corpus.catalogTotal = corpus.rules.length;

(async () => {
  check('이동 표시', () => {
    const blocks = corpus.rules[0].blocks, by = article => blocks.find(block => block.article === article);
    assert.deepEqual(movesOf(by('제93조')), [{ date: '2026-03-18', from: '제94조', to: '제93조' }]);
    assert.deepEqual(movesOf(by('제92조')), [], '도착지가 다른 원문 표시는 쓰지 않는다');
    assert.deepEqual(movesOf({ article: '제65조', content: '[본조신설 2018.1.9., 2026.3.18. 제66조의2에서 제65조로 개정ㆍ이동]' })[0].from, '제66조의2');
    assert.equal(movesOf({ article: '제44조', content: '(2020.4.13. 신설, 2026.3.18. 제4항에서 이동)' }).length, 0);
    assert.equal(isDeleted(by('제95조').content), true); assert.equal(isDeleted('### 제2조(수당)\n<2018.1.9. 삭제>\n② 지급한다.'), false);
    assert.equal(latestDate('(2005.7.18., 2013.4.25 개정)'), '2013-04-25');
  });
  const scan = await scanCitationDrift(corpus), all = selectDrift(scan);
  const at = (lawId, article) => all.findings.find(item => item.source.lawId === lawId && item.source.article === article);
  check('받을 수 없는 offset은 안내하지 않음', () => {
    const many = { ...scan, findings: Array.from({ length: 600 }, () => scan.findings[0]) };
    assert.equal(selectDrift(many, { limit: 50, offset: 450 }).nextOffset, 500);
    const last = selectDrift(many, { limit: 50, offset: 500 }); assert.equal(last.nextOffset, null); assert.equal(last.offsetLimitReached, true);
  });
  check('옮겨진 조문을 옛 번호로 인용', () => {
    const found = at(434, '제15조');
    assert.equal(found.status, 'ARTICLE_MOVED'); assert.equal(found.movedTo, '제93조'); assert.equal(found.movedToTitle, '징계사유'); assert.equal(found.currentTitle, '징계의 종류'); assert.equal(found.certainty, 'strong');
    assert.equal(at(900, '제5조').status, 'ARTICLE_MOVED'); assert.equal(at(900, '제5조').certainty, 'review', '규정은 이동 뒤에 개정됐으므로 확인 필요');
  });
  check('문장이 지금 조문의 내용을 말하는지', () => {
    assert.equal(speaksOf('「학칙」 제51조에 따라 휴학 또는 자퇴하려는 학생', '휴학'), true);
    assert.equal(speaksOf('원 소속학과 변경을 요청할 때에는 제38조를 준용', '소속변경'), true);
    assert.equal(speaksOf('취업규칙 제94조에 따른 징계 조치', '징계의 종류'), false);
    assert.equal(speaksOf('제46조', ''), false);
  });
  check('같은 날 함께 고친 인용은 알리지 않음', () => assert.equal(at(128, '제28조'), undefined));
  check('없는 조문·삭제·항·제목', () => {
    assert.equal(at(900, '제1조').status, 'ARTICLE_MISSING'); assert.equal(at(900, '제2조').status, 'ARTICLE_DELETED');
    assert.equal(at(900, '제3조').status, 'PARAGRAPH_MISSING'); assert.equal(at(900, '제4조').status, 'TITLE_DIFFERENT');
    assert.equal(at(900, '제6조'), undefined); assert.equal(at(900, '제7조'), undefined);
  });
  check('부칙 제외와 건수', () => { assert.equal(all.findings.filter(item => item.source.lawId === 434).length, 1); assert.equal(all.total, 6); assert.equal(all.checked, 8); });
  check('규정·방향·쪽 넘김', () => {
    assert.equal(selectDrift(scan, { lawId: 127, direction: 'incoming' }).total, 6); assert.equal(selectDrift(scan, { lawId: 127, direction: 'outgoing' }).total, 0);
    assert.equal(selectDrift(scan, { lawId: 434 }).checked, 1);
    const page = selectDrift(scan, { limit: 4 }); assert.equal(page.nextOffset, 4); assert.equal(selectDrift(scan, { limit: 4, offset: 4 }).nextOffset, null);
  });

  const server = createServer({ profile: 'rules' }), client = new Client({ name: 'drift', version: '1' }), [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a); await client.connect(b);
  const call = async (name, args) => (await client.callTool({ name, arguments: args }));
  try {
    const none = await call('check_citation_drift', {});
    check('색인이 없으면 안내', () => assert.equal(none.structuredContent.error.code, 'INDEX_UNAVAILABLE'));
    saveCorpus(path.join(process.env.XDG_CACHE_HOME, 'dongguk-rule-mcp', 'v2', 'public'), corpus);
    const whole = await call('check_citation_drift', {}), one = await call('check_citation_drift', { law_id: 434 });
    check('도구 응답', () => {
      assert.equal(whole.structuredContent.data.total, 6); assert.match(whole.content[0].text, /전체 규정/);
      assert.match(one.content[0].text, /제94조가 제93조\(징계사유\)로 옮겨짐/); assert.match(one.content[0].text, /판정한 것이 아니며/);
    });
    const missing = await call('check_citation_drift', { law_id: 99999 }), wrong = await call('check_citation_drift', { direction: 'up' });
    check('잘못된 입력', () => { assert.equal(missing.structuredContent.error.code, 'NOT_FOUND'); assert.equal(wrong.structuredContent.error.code, 'INVALID_ARGUMENT'); });
    for (const args of [{}, { task: '구매', amount: '많이' }, { task: '구매', organization: 'x' }]) {
      const bad = await call('find_approval_authority', args);
      check('전결권자 입력 검사', () => assert.equal(bad.structuredContent.error.code, 'INVALID_ARGUMENT'));
    }
  } finally { await client.close(); await server.close(); }
  console.log(`Citation drift: ${count} cases passed`);
})().catch(error => { console.error(error); process.exitCode = 1; });

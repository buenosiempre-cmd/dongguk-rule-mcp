'use strict';
// Quality-loop regressions: registry file, text booleans, stub rewrites, source links, input schemas.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-quality-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '0';
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
// Title and full-text searches answer "0건"; every other upstream request is refused.
require.cache[fetchPath].exports = async url => {
  if (String(url).includes('/search/')) return { ok: true, status: 200, headers: { get: () => 'text/html; charset=utf-8' }, text: async () => '<p class="infoLeft"><span>0</span>건</p>' };
  throw new Error(`Network disabled: ${url}`);
};
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');
const { rewriteMissingToken, buildCorpus, saveCorpus } = require('../src/corpus.js');
const { namesMissingTitle, nearTitles, titlesIgnoringSpaces, extractRelevantBlocks, isQuotedName, unheadedSubArticles } = require('../src/lookup.js');
const { parseSearch, tidyArticleInput } = require('../src/parsers.js');
const { sourceLines } = require('../src/source-line.js');
const { createDiskCache } = require('../src/cache.js');
const { extractRuleCitations } = require('../src/citations.js');

function seed(category, key, value) {
  const folder = path.join(root, 'dongguk-rule-mcp/v2/public', category);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `${key}.json`), JSON.stringify(value));
}
const key = (...parts) => crypto.createHash('md5').update(parts.join('|')).digest('hex');
const hit = { lawId: 1, historyId: 10, title: '여비규정', revisedAt: '2024.01.01', code: '1-1-1' };
seed('search', key('여비', false, 1, 10, '0'), { total: 1, hits: [hit] });
seed('search', key('여비', true, 1, 10, '0'), { total: 2, hits: [hit, { ...hit, lawId: 2, historyId: 20, title: '취업규칙' }] });
seed('history', '1', [{ historyId: 10, revisedAt: '2024.01.01' }]);
seed('content-v4', '1_10', { markdown: '# 여비규정\n\n### 제1조(목적)\n여비를 정한다.', title: '여비규정' });

let done = false, passed = 0;
process.on('exit', () => { if (!done) { console.error('quality-loop tests did not finish'); process.exitCode = 1; } });
const check = (name, condition) => { assert.ok(condition, name); passed++; console.log(`PASS ${name}`); };

(async () => {
  const server = createServer({ profile: 'rules' });
  const client = new Client({ name: 'quality-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { sc: r.structuredContent, text: r.content[0].text }; };

  const pkg = require('../package.json');
  const registry = require('../server.json');
  const readme = fs.readFileSync(path.join(__dirname, '../README.md'), 'utf8');
  check('registry: server.json 버전·이름이 package.json과 같음', registry.version === pkg.version && registry.name === pkg.mcpName);
  check('registry: 설명은 100자 이하', registry.description.length > 0 && registry.description.length <= 100);
  check('registry: 원격 주소가 README 설치 안내와 같음', registry.remotes.every(r => r.type === 'streamable-http' && readme.includes(r.url)));

  const title = await call('search_rule', { keyword: '여비' });
  for (const value of ['false', 'FALSE', ' false ']) {
    const r = await call('search_rule', { keyword: '여비', full_text: value });
    check(`문자열 ${JSON.stringify(value)}는 전문검색을 켜지 않음`, r.sc.ok && r.sc.data.query.fullText === false && r.sc.data.rules.length === title.sc.data.rules.length);
  }
  const yes = await call('search_rule', { keyword: '여비', full_text: 'true' });
  check('문자열 "true"는 전문검색', yes.sc.ok && yes.sc.data.query.fullText === true && yes.sc.data.rules.length === 2);
  for (const value of ['', '  ', 0, '0']) {
    const r = await call('search_rule', { keyword: '여비', full_text: value });
    check(`${JSON.stringify(value)}는 전문검색을 켜지 않음(빈 값은 생략)`, r.sc.ok && r.sc.data.query.fullText === false);
  }
  for (const value of [1, '1', 'TRUE']) {
    const r = await call('search_rule', { keyword: '여비', full_text: value });
    check(`${JSON.stringify(value)}는 전문검색`, r.sc.ok && r.sc.data.query.fullText === true);
  }
  for (const [tool, args] of [['search_rule', { keyword: '여비', full_text: 2 }], ['search_rule', { keyword: '여비', full_text: ['false'] }], ['get_rule_references', { law_id: 1, include_law_text: 'yes' }], ['search_rule', { keyword: '여비', full_text: 'yes' }], ['lookup_dongguk_rule', { query: '여비규정', include_history: 'no' }], ['applicable_rule', { law_id: 1, date: '2025-01-01', compare_with_current: 'maybe' }]]) {
    const r = await call(tool, args);
    check(`${tool}: true·false 밖의 값은 INVALID_ARGUMENT`, r.sc.ok === false && r.sc.error.code === 'INVALID_ARGUMENT');
  }

  const df = words => form => words[form] || 0;
  check('축약: 규정 종류 앞에 한 글자만 남기지 않음', rewriteMissingToken('우주선발사허가규정', df({ 가규정: 3 }), 500) === null);
  check('축약: 시행세칙·지침도 같음', rewriteMissingToken('화성기지파견지침', df({ 견지침: 0, 견지: 0 }), 500) === null && rewriteMissingToken('달착륙가시행세칙', df({ 가시행세칙: 2 }), 500) === null);
  check('축약: 두 글자 이상 남으면 유지', rewriteMissingToken('교내여비규정', df({ 여비규정: 3 }), 500) === '여비규정' && rewriteMissingToken('재학생증', df({ 학생증: 3 }), 500) === '학생증');

  const toc = await call('get_rule_toc', { law_id: 1 });
  check('목차 답 본문에 원문 링크', toc.sc.ok && toc.text.includes('원문: https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=1&SEQ_HISTORY=10'));
  check('원문 줄: 연혁 답은 규정 페이지 주소', sourceLines({ lawId: 1, source: { url: 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=1' } }, '## LAW_ID 1 연혁').length === 1);
  const content = await call('get_rule_content', { law_id: 1 });
  check('조문 답 본문에 원문 링크 한 번', content.sc.ok && content.text.split('lawFullView.srv?SEQ=1&SEQ_HISTORY=10').length === 2);
  const page = 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=1';
  check('원문 줄: 이미 있으면 반복하지 않음', sourceLines({ source: { url: page } }, `원문: ${page}`).length === 0);
  check('원문 줄: 더 긴 주소의 앞부분은 같은 것으로 보지 않음', sourceLines({ source: { url: page } }, `${page}0&SEQ_HISTORY=3`).length === 1);
  check('원문 줄: 규정 사이트 첫 화면 주소는 붙이지 않음', sourceLines({ source: { url: 'https://rule.dongguk.edu' } }, '').length === 0);
  check('원문 줄: 인용 점검은 확인된 규정만', sourceLines({ citations: [{}], rules: [{ status: 'ok', lawId: 1, historyId: 10, title: '여비규정' }, { status: 'not_found', title: '없는규정' }] }, '').join('\n') === `원문(여비규정): ${page}&SEQ_HISTORY=10`);

  const tools = (await client.listTools()).tools;
  const props = tools.flatMap(t => Object.entries(t.inputSchema.properties || {}).map(([k, v]) => ({ tool: t.name, k, v })));
  check('공개 도구의 모든 입력에 설명', props.filter(p => !p.v.description).length === 0);
  check('번호 입력은 1 이상의 정수로 선언', props.filter(p => /^(law_id|history_id|from_history_id|to_history_id)$/.test(p.k)).every(p => p.v.type === 'integer' && p.v.minimum === 1));
  const bounds = { limit: [1, 50], offset: [0, 500], top: [1, 10], per_doc: [1, 100], head: [1, 10000] };
  check('서버가 거절하는 범위를 스키마에 선언', props.filter(p => bounds[p.k]).every(p => p.v.type === 'integer' && p.v.minimum === bounds[p.k][0] && p.v.maximum === bounds[p.k][1]));

  // A title that does not exist: look-alike rules may be previewed, but the answer has to say so.
  const catalog = [{ lawId: 1, historyId: 10, title: '여비규정', code: '1-1-1', revisedAt: '2024.01.01' }, { lawId: 5, historyId: 50, title: '연구기관 설립 및 운영규정', code: '5-1-1', revisedAt: '2024.01.01' }, { lawId: 6, historyId: 60, title: '교원-자녀 간 수강 관리에 관한 규정', code: '6-1-1', revisedAt: '2024.01.01' }];
  const bodies = { '1_10': { title: '여비규정', markdown: '# 여비규정\n\n### 제1조(목적)\n여비를 정한다.' }, '5_50': { title: '연구기관 설립 및 운영규정', markdown: '# 연구기관 설립 및 운영규정\n\n### 제1조(목적)\n이 운영규정은 연구기관의 운영을 정한다.' }, '6_60': { title: '교원-자녀 간 수강 관리에 관한 규정', markdown: '# 교원-자녀 간 수강 관리에 관한 규정\n\n### 제1조(목적)\n교원의 자녀 수강을 관리한다.' } };
  seed('catalog', 'all', catalog);
  for (const rule of catalog) {
    seed('history', String(rule.lawId), [{ historyId: rule.historyId, revisedAt: rule.revisedAt }]);
    seed('content-v4', `${rule.lawId}_${rule.historyId}`, bodies[`${rule.lawId}_${rule.historyId}`]);
    seed('original-structure-v2', `${rule.lawId}_${rule.historyId}`, { markdown: bodies[`${rule.lawId}_${rule.historyId}`].markdown, structure: { coverage: { articles: 'complete' } } });
  }
  saveCorpus(path.join(root, 'dongguk-rule-mcp/v2/public'), await buildCorpus({ catalog, loadContent: async (lawId, historyId) => bodies[`${lawId}_${historyId}`] }));
  for (const page of [10, 15]) seed('search', key('여비규정', false, 1, page, '0'), { total: 1, hits: [catalog[0]] });
  const missing = await call('lookup_dongguk_rule', { query: '드론택시운영규정' });
  check('없는 제목: 첫머리에 알림과 구조화 표시', missing.sc.ok && missing.text.startsWith('# 통합 규정 조회: \'드론택시운영규정\'\n\n> **같은 제목의 규정 없음:**') && missing.text.indexOf('같은 제목의 규정 없음') < missing.text.indexOf('## [1]') && missing.sc.data.search.requestedTitle.inCurrentCatalog === false && missing.sc.data.search.requestedTitle.catalogTotal === catalog.length);
  const present = await call('lookup_dongguk_rule', { query: '여비규정' });
  check('있는 제목에는 알림 없음', present.sc.ok && !present.sc.data.search.requestedTitle && !present.text.includes('같은 제목의 규정 없음'));
  const titles = ['여비규정', '학부 장학규정', '위임전결규정', 'LMO(유전자변형생물체)연구시설 생물안전관리규정', '등록금에 관한 시행세칙'];
  check('제목 판정: 붙여 쓴 제목·일부·별칭·기관명 접두는 있는 것', ['여비규정', '학부장학규정', '장학규정', '전결규정', '연구시설생물안전관리규정', '동국대학교여비규정', '등록금에관한시행세칙'].every(name => !namesMissingTitle(name, titles)));
  const written = ['연구기관 설립 및 운영규정', 'LMO(유전자변형생물체)연구시설 생물안전관리규정', '학점은행제 운영에 관한 시행세칙', '학부 학과신설 등 정원조정에 관한 규정', '정보공시 및 통계관리규정'];
  check('가까운 제목: 및·괄호·에 관한·등·의를 뺀 이름은 현행 제목을 제시', [['연구기관설립운영규정', 0], ['LMO연구시설생물안전관리규정', 1], ['학점은행제운영시행세칙', 2], ['학부학과신설등정원조정규정', 3], ['동국대학교정보공시통계관리규정', 4]].every(([name, i]) => nearTitles(name, written).join() === written[i]));
  check('가까운 제목: 지어낸 이름에는 없음', ['드론택시운영규정', '연구기관폐지규정', '장학금경매시행세칙'].every(name => nearTitles(name, written).length === 0));
  check('가까운 제목: 다른 캠퍼스의 규정은 제시하지 않음', ['WISE캠퍼스정보공시통계관리규정', '경주캠퍼스정보공시통계관리규정'].every(name => nearTitles(name, written).length === 0) && nearTitles('경주캠퍼스정보공시통계관리규정', ['WISE캠퍼스 정보공시 및 통계관리규정']).length === 1);
  check('제목 판정: 규약·수칙·준칙·강령으로 끝나는 지어낸 이름도', ['드론택시이용수칙', '화성기지거주준칙', '우주선승무원행동강령', '해저터널통행규약'].every(name => namesMissingTitle(name, written)));
  const near = await call('lookup_dongguk_rule', { query: '연구기관설립운영규정' });
  check('표기만 다른 제목: 현행 제목을 알리고 다른 규정이라 단정하지 않음', near.sc.ok && near.sc.data.search.requestedTitle.nearTitles.join() === '연구기관 설립 및 운영규정' && near.text.includes('표기만 조금 다른 현행 제목: 「연구기관 설립 및 운영규정」') && !near.text.includes('낱말이 겹치는 다른 제목'));
  check('없는 제목: 요청한 이름과 다르다고 알림', missing.text.includes('아래 규정은 요청한 이름과 제목이 다릅니다') && !missing.sc.data.search.requestedTitle.nearTitles);
  check('제목 판정: 없는 한 낱말 제목만 알림', namesMissingTitle('드론택시운영규정', titles) && !namesMissingTitle('드론 택시 운영규정', titles) && !namesMissingTitle('출장비', titles) && !namesMissingTitle('규정', titles) && !namesMissingTitle('드론택시운영규정', []));

  // The official title search is literal: a title typed without its spaces finds nothing there.
  const compact = '연구기관설립및운영규정';
  const spaced = await call('search_rule', { keyword: compact });
  check('붙여 쓴 제목: 검색이 현행 목록에서 찾고 그 사실을 알림', spaced.sc.ok && spaced.sc.data.rules.length === 1 && spaced.sc.data.rules[0].lawId === 5 && spaced.sc.data.query.matchedBy === 'title_ignoring_spaces' && spaced.text.includes('띄어쓰기를 빼고'));
  const looked = await call('lookup_dongguk_rule', { query: compact });
  check('붙여 쓴 제목: 조회가 그 규정을 정확한 제목으로 고름', looked.sc.ok && looked.sc.data.rules[0].lawId === 5 && looked.sc.data.search.identityStatus === 'exact_title' && !looked.sc.data.search.requestedTitle);
  const cited = await call('verify_rule_citations', { text: `「${compact}」 제1조에 따른다.` });
  check('붙여 쓴 제목: 인용 점검이 실존으로 확인', cited.sc.ok && cited.sc.data.citations[0].status === 'EXISTS' && cited.sc.data.citations[0].rule.lawId === 5);
  const asOf = await call('applicable_rule', { rule_keyword: compact, date: '2025-01-01' });
  check('붙여 쓴 제목: 기준일 조회', asOf.sc.ok && asOf.sc.data.lawId === 5);
  const hyphen = await call('lookup_dongguk_rule', { query: '교원-자녀간수강관리에관한규정' });
  check('붙임표가 있는 붙여 쓴 제목: 뒷부분이 아니라 전체 제목으로 고름', hyphen.sc.ok && hyphen.sc.data.rules[0].lawId === 6 && hyphen.sc.data.search.identityStatus === 'catalog_title');
  const nothing = await call('search_rule', { keyword: '드론택시운영규정' });
  check('없는 제목 검색은 그대로 NOT_FOUND', nothing.sc.error?.code === 'NOT_FOUND');
  const rows = ['여비규정', '학부 장학규정', '교원 인사 및 업적평가 내규(인문계열)', '교원 인사 및 업적평가 내규(자연계열)', '장학금 지급에 관한 시행세칙'].map((title, i) => ({ lawId: i + 1, title }));
  const ids = word => titlesIgnoringSpaces(word, rows).map(r => r.lawId).join(',');
  check('띄어쓰기 무시 대조: 같은 제목이 먼저, 괄호 구분 유지', ids('학부장학규정') === '2' && ids('교원인사및업적평가내규(자연계열)') === '4' && ids('교원인사및업적평가내규') === '3,4');
  check('띄어쓰기 무시 대조: 제목 모양일 때만 긴 제목의 일부', ids('업적평가내규(인문계열)') === '3' && ids('장학금지급에관한') === '' && ids('규정') === '' && ids('장학금') === '');
  check('띄어쓰기 무시 대조: 사생수칙·준칙·강령도 제목 모양', titlesIgnoringSpaces('남산학사사생수칙', [{ lawId: 9, title: '남산학사 사생수칙' }]).length === 1 && titlesIgnoringSpaces('연락처 문의 근거', rows).length === 0);

  // Names written with spaces are judged only when the caller marked them as a name.
  const known = ['여비규정', '학부 장학규정', '등록금에 관한 시행세칙'];
  check('띄어 쓴 이름: 이름으로 지정했을 때만 판정', namesMissingTitle('드론 택시 운영규정', known, { markedAsName: true }) && !namesMissingTitle('드론 택시 운영규정', known));
  check('띄어 쓴 이름: 현행 제목·일부와 주제어 구절은 알리지 않음', ['학부 장학규정', '등록금에 관한 시행세칙', '여비 규정', '휴학 관련 규정', '장학 관련 지침'].every(name => !namesMissingTitle(name, known, { markedAsName: true })));
  check('따옴표 안의 이름 인식', isQuotedName('「드론 택시 운영규정」 알려줘', '드론 택시 운영규정') && isQuotedName("'여비 규정'", '여비규정') && !isQuotedName('드론 택시 운영규정 알려줘', '운영규정'));
  for (const [label, args, name] of [['rule_keyword', { rule_keyword: '드론 택시 운영규정' }, '드론 택시 운영규정'], ['따옴표', { query: '「드론 택시 운영규정」 내용 알려줘' }, '드론 택시 운영규정'], ['핵심어로 옮겨진 rule_keyword', { rule_keyword: '드론택시운영규정', query: '연구기관의 운영을 알려줘' }, '드론택시운영규정']]) {
    const r = await call('lookup_dongguk_rule', args);
    check(`없는 이름(${label}): 알림`, r.sc.ok ? r.sc.data.search.requestedTitle?.name === name && r.text.includes('같은 제목의 규정 없음') : r.sc.error.code === 'NOT_FOUND');
  }
  const spacedReal = await call('lookup_dongguk_rule', { rule_keyword: '연구기관 설립 및 운영규정' });
  check('있는 띄어 쓴 이름에는 알림 없음', spacedReal.sc.ok && !spacedReal.sc.data.search.requestedTitle);

  // Originals write some headings as "제12조의 2".
  const body = '### 제12조(임용)\n임용한다.\n\n### 제12조의 2(임상교원 신규임용자격)\n임상교원의 자격은 다음과 같다.\n\n### 제13조(보수)\n보수는 따로 정한다.';
  const sub = extractRelevantBlocks(body, '제12조의2');
  check('띄어 쓴 가지번호 조문을 붙인 번호로 발췌', sub.text.includes('임상교원의 자격') && !sub.text.includes('보수는 따로'));
  check('"조의 2항"은 가지번호로 읽지 않음', extractRelevantBlocks('### 제4조(절차)\n제3조의 2항에 따른다.', '제3조의2').text === '');

  // Some titles arrive escaped twice.
  const row = '<p class="infoLeft"><span>1</span> 건</p><table><tbody class="tbody"><tr><td class="tbody_txt"><a onclick="lawSearchFullViewSrv(\'445\',\'1972\')">보기</a><a onclick="showSearchText(\'7-5-12\')">c</a><a onclick="showSearchText(\'도시&amp;amp;인간 센터 규정\')">t</a></td></tr></tbody></table>';
  check('두 번 이스케이프된 제목은 풀어서 읽음', parseSearch(row, 1, 10).hits[0].title === '도시&인간 센터 규정');

  // Follow-ups: parenthesis width, campus names, partial matches, null switches, an unavailable list.
  check('전각 괄호도 같은 제목', titlesIgnoringSpaces('LMO（유전자변형생물체）연구시설생물안전관리규정', [{ lawId: 7, title: 'LMO(유전자변형생물체)연구시설 생물안전관리규정' }]).length === 1);
  const campus = ['문서 규정', 'WISE캠퍼스 구매규정', '교원인사규정(WISE캠퍼스)', '여비규정'];
  check('캠퍼스 이름: 그 캠퍼스에 없는 규정은 알림', namesMissingTitle('WISE캠퍼스문서규정', campus) && namesMissingTitle('경주캠퍼스여비규정', campus));
  check('캠퍼스 이름: 접두·접미 어느 표기든 그 캠퍼스 규정은 있음', ['WISE캠퍼스구매규정', '경주캠퍼스구매규정', 'WISE캠퍼스교원인사규정', '동국대학교여비규정', '서울캠퍼스문서규정'].every(name => !namesMissingTitle(name, campus)));
  const part = await call('search_rule', { keyword: '기관설립및운영규정' });
  check('긴 제목의 일부로 맞춘 검색은 그렇게 알림', part.sc.ok && part.sc.data.query.partialTitle === true && part.text.includes('그 이름이 들어간 더 긴 제목') && part.text.includes('현행 목록 대조: 1건') && spaced.sc.data.query.partialTitle === false);
  const nulled = await call('search_rule', { keyword: '여비', full_text: null });
  check('null은 생략', nulled.sc.ok && nulled.sc.data.query.fullText === false);
  const cached = createDiskCache({ directory: () => path.join(root, 'cache-probe') });
  let loads = 0;
  for (let i = 0; i < 2; i++) await cached('probe', 'k', 600, async () => ({ hits: [], doNotCache: true, n: ++loads }));
  for (let i = 0; i < 2; i++) await cached('probe', 'j', 600, async () => ({ hits: [], n: ++loads }));
  check('목록 없이 낸 0건은 저장하지 않음', loads === 3);

  const branchBody = '제5조의 2(특례) 특례를 둔다.\n\n제21조(준용) 「지방공무원수당규정 제7조의 2」를 준용한다.\n\n제9조의2 삭제\n\n**제10조의3【보칙】** 보칙';
  check('가지번호가 제목인 조문은 그대로', !unheadedSubArticles(branchBody, '제5조의2 제9조의2').length && !unheadedSubArticles(branchBody, ['제10조의 3']).length);
  check('언급만 있는 가지번호는 구분', unheadedSubArticles(branchBody, '제7조의2 수당').join() === '제7조의2' && unheadedSubArticles(branchBody, '제21조의2').length === 1 && !unheadedSubArticles(branchBody, '제7조 수당').length);
  const separated = ['교원-자녀 간 수강 및 성적평가 관리에 관한 규정', '글로컬문화융합연구원 부설연구소_규정', 'WISE캠퍼스 전임교원 인사규정 시행세칙'];
  check('붙임표·밑줄·와이즈 표기는 원 제목을 가까운 제목으로', nearTitles('교원 자녀 간 수강 및 성적평가 관리에 관한 규정', separated)[0] === separated[0] && nearTitles('글로컬문화융합연구원 부설연구소 규정', separated)[0] === separated[1] && nearTitles('와이즈캠퍼스 전임교원 인사규정 시행세칙', separated)[0] === separated[2]);

  check('조문 뒤의 제목·항·호·목은 조 단위로', ['제5조 제1항', '제5조제1항제2호', '5조 1항', '제5조 ①', '제5조의2 제3항 가목', '부칙(2024.8.27.) 제1조 제2항', '부칙 제2조(경과조치)'].map(v => tidyArticleInput(v).value).join('|') === '제5조|제5조|5조|제5조|제5조의2|부칙(2024.8.27.) 제1조|부칙 제2조' && tidyArticleInput('제５조').value === '제5조');
  check('뜻이 갈리거나 조가 아닌 입력은 그대로', ['제5조의 2항', '5 1항', '제5조부터 제7조', '제5조, 제6조', '제오조', '별표 1', '제5조의2', '48', '부칙(2024.8.27.) 제1조', '제2조(경과조치)', '제1조(시행일)', '제5조(목적)', '제2조(경과조치) 제1항', '제1조(부칙)'].every(v => tidyArticleInput(v).value === v && !tidyArticleInput(v).dropped));
  const started = Date.now();
  for (const filler of [' '.repeat(1990), '\t'.repeat(1990), ' 1'.repeat(990), '( '.repeat(990)]) for (const head of ['1조', '부칙 제1조', '부칙(', '제']) tidyArticleInput(`${head}${filler}x`);
  check('긴 공백이 든 조문 입력도 바로 끝남', Date.now() - started < 500);
  const paragraph = await call('get_rule_content', { law_id: 1, article: '제1조 제1항' });
  check('항까지 적은 조문 조회는 조를 답하고 알림', paragraph.sc.ok && paragraph.text.includes('여비를 정한다') && paragraph.text.includes("입력의 '제1항' 부분") && paragraph.sc.data.filters.article === '제1조');

  const spacedDecree = extractRuleCitations('고등 교육 관련 특별 법 제3조 및 개인정보 보호법 시행령 제5조');
  check('띄어 쓴 법령명은 앞 낱말까지 한 이름', JSON.stringify(spacedDecree).includes('개인정보 보호법 시행령'));
  const slow = Date.now();
  extractRuleCitations('법 '.repeat(10000)); extractRuleCitations('관한 법 '.repeat(4000));
  check('법령명이 많은 긴 입력도 바로 끝남', Date.now() - slow < 1500);

  await client.close(); await server.close();
  fs.rmSync(root, { recursive: true, force: true });
  done = true;
  console.log(`quality-loop: ${passed} checks passed`);
})().catch(error => { done = true; console.error(error); process.exitCode = 1; });

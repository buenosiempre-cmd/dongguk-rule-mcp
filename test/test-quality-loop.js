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
const { namesMissingTitle, nearTitles } = require('../src/lookup.js');
const { sourceLines } = require('../src/source-line.js');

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
  const catalog = [{ lawId: 1, historyId: 10, title: '여비규정', code: '1-1-1', revisedAt: '2024.01.01' }, { lawId: 5, historyId: 50, title: '연구기관 설립 및 운영규정', code: '5-1-1', revisedAt: '2024.01.01' }];
  const bodies = { '1_10': { title: '여비규정', markdown: '# 여비규정\n\n### 제1조(목적)\n여비를 정한다.' }, '5_50': { title: '연구기관 설립 및 운영규정', markdown: '# 연구기관 설립 및 운영규정\n\n### 제1조(목적)\n이 운영규정은 연구기관의 운영을 정한다.' } };
  seed('catalog', 'all', catalog);
  for (const rule of catalog) {
    seed('history', String(rule.lawId), [{ historyId: rule.historyId, revisedAt: rule.revisedAt }]);
    seed('content-v4', `${rule.lawId}_${rule.historyId}`, bodies[`${rule.lawId}_${rule.historyId}`]);
    seed('original-structure-v2', `${rule.lawId}_${rule.historyId}`, { markdown: bodies[`${rule.lawId}_${rule.historyId}`].markdown, structure: { coverage: { articles: 'complete' } } });
  }
  saveCorpus(path.join(root, 'dongguk-rule-mcp/v2/public'), await buildCorpus({ catalog, loadContent: async (lawId, historyId) => bodies[`${lawId}_${historyId}`] }));
  for (const page of [10, 15]) seed('search', key('여비규정', false, 1, page, '0'), { total: 1, hits: [catalog[0]] });
  const missing = await call('lookup_dongguk_rule', { query: '드론택시운영규정' });
  check('없는 제목: 첫머리에 알림과 구조화 표시', missing.sc.ok && missing.text.startsWith('# 통합 규정 조회: \'드론택시운영규정\'\n\n> **같은 제목의 규정 없음:**') && missing.text.indexOf('같은 제목의 규정 없음') < missing.text.indexOf('## [1]') && missing.sc.data.search.requestedTitle.inCurrentCatalog === false && missing.sc.data.search.requestedTitle.catalogTotal === 2);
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

  await client.close(); await server.close();
  fs.rmSync(root, { recursive: true, force: true });
  done = true;
  console.log(`quality-loop: ${passed} checks passed`);
})().catch(error => { done = true; console.error(error); process.exitCode = 1; });

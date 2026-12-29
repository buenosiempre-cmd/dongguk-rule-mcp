'use strict';
// Tool audit (2026-12-26): long 별표 rows, 별표 selectors, national-law citations, 별표 changes by date, school names.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-audit-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '0';
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
require.cache[fetchPath].exports = async url => {
  if (String(url).includes('/search/')) return { ok: true, status: 200, headers: { get: () => 'text/html; charset=utf-8' }, text: async () => '<p class="infoLeft"><span>0</span>건</p>' };
  throw new Error(`Network disabled: ${url}`);
};
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');
const { focusAppendix } = require('../src/appendix-focus.js');
const { extractRelevantBlocks } = require('../src/lookup.js');
const { verifyRuleCitations } = require('../src/citations.js');
const { normalizeUniversities, isSchoolName, selectArticles, expandTopic } = require('../src/university-rules.js');
const { compareUniversityTopic, formatTopicComparison } = require('../src/university-topic-compare.js');

const seed = (category, key, value) => {
  const folder = path.join(root, 'dongguk-rule-mcp/v2/public', category);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `${key}.json`), JSON.stringify(value));
};
const key = (...parts) => crypto.createHash('md5').update(parts.join('|')).digest('hex');
let done = false, passed = 0;
process.on('exit', () => { if (!done) { console.error('tool-audit tests did not finish'); process.exitCode = 1; } });
const check = (name, condition) => { assert.ok(condition, name); passed++; console.log(`PASS ${name}`); };

// A made-up 전결 table: many departments, the asked rows last.
const HEAD = ['| 행 | 열 | 행 병합 | 열 병합 | 내용 |', '| --- | --- | --- | --- | --- |'];
const table = rows => [...HEAD, ...rows.flatMap((cells, r) => cells.map((text, c) => `| ${r + 1} | ${c + 1} | 1 | 1 | ${text} |`))].join('\n');
const department = name => `${name}\n\n${table([['업무명', '세부내용', '팀장', '처장'], ...Array.from({ length: 40 }, (_, i) => [`${name} 업무 ${i + 1}`, `계획 수립 및 시행 ${i + 1}`, '●', ''])])}`;
const purchase = `9. 구매팀\n\n${table([['업무명', '세부내용', '팀장', '처장'], ['물품 구매', '1,000만원 이하', '●', ''], ['', '1,000만원 초과', '', '●'], ['창고 관리', '재고 점검', '●', '']])}`;
const longAppendix = ['[별표 1] 위임전결사항', ...['1. 총무팀', '2. 학사팀', '3. 시설팀'].map(department), purchase].join('\n\n');

(async () => {
  // 1. Long 별표: the asked rows, not the first rows.
  const focus = focusAppendix(longAppendix, ['물품', '구매', '전결', '기준'], 3000);
  check('긴 별표에서 질문한 행을 고름', focus.text.includes('1,000만원 이하') && focus.text.length <= 3000);
  check('첫 열이 빈 이어진 행도 함께 보임', focus.text.includes('1,000만원 초과'));
  check('부서 표제와 머리행을 함께 보임', focus.text.includes('9. 구매팀') && /\| 1 \| 3 \| 1 \| 1 \| 팀장 \|/.test(focus.text));
  check('고른 행은 원문 줄 그대로', focus.text.split('\n').filter(line => line.startsWith('|')).every(line => longAppendix.includes(line)));
  check('생략한 행 수를 알림', /전체 \d+행 중 \d+행/.test(focus.text) && focus.shownRows < focus.totalRows);
  const wide = `[별표 1] 전결\n\n${table([['업무명', '내용', '팀장'], ['기관 운영', '발전계획', ''], ['', '기금 관리', ''], ['', '소액구매 검수', '●'], ['', '강사 관리', '']])}`;
  const narrow = focusAppendix(wide, ['구매'], 3000).text;
  check('묶음 이름이 질문과 다르면 맞는 행과 묶음 이름 행만', narrow.includes('소액구매 검수') && narrow.includes('기관 운영') && !narrow.includes('강사 관리') && /3행 중 2행|4행 중 2행/.test(narrow));
  const steps = `[별표 1] 전결\n\n${table([['업무명', '내용', '금액', '팀장', '처장', '총장'], ['장학 관리', '계획 수립', '', '●', '', ''],
    ['', '교내장학금 지급', '1천만원 이하', '●', '', ''], ['', '', '5천만원 이하', '', '●', ''], ['', '', '5천만원 초과', '', '', '●'],
    ['', '기숙사 배정', '', '●', '', ''], ['', '물품 구입 1천만원 이하', '', '●', '', ''], ['', '1천만원 초과', '', '', '●', ''], ['', '행사 지원', '', '●', '', '']])}`;
  const tiers = focusAppendix(steps, ['교내장학금', '전결권자'], 3000).text;
  check('업무 칸이 빈 아래 금액 구간 행도 함께 보임', ['1천만원 이하', '5천만원 이하', '5천만원 초과'].every(t => tiers.includes(t)) && !tiers.includes('기숙사'));
  check('금액으로만 이어지는 다음 행도 함께 보임', focusAppendix(steps, ['물품'], 3000).text.includes('| 1천만원 초과 |'));
  check('표에 없는 낱말이면 고르지 않음', focusAppendix(longAppendix, ['우주선'], 3000) === null);
  check('일반어만으로는 고르지 않음', focusAppendix(longAppendix, ['전결', '기준'], 3000) === null);
  const excerpt = extractRelevantBlocks(`### 제1조(목적)\n전결을 정한다.\n\n${longAppendix}`, '별표 1 물품 구매 전결 기준', { maxChars: 6000, maxBlocks: 6 });
  check('발췌가 길이 제한에서 잘려도 물품 구매 행이 남음', excerpt.text.includes('1,000만원 이하') && excerpt.truncated && excerpt.focusedAppendices[0].appendix === '별표 1');

  // 2. Citations: 별표 and national law.
  const hit = { lawId: 1, historyId: 11, title: '여비규정', revisedAt: '2026.01.01' };
  const law = {
    '사립학교법': { identity: { status: 'current', name: '사립학교법', effectiveAt: '2026-01-01', url: 'https://www.law.go.kr/법령/사립학교법' },
      articles: { '제29조': { status: 'found', title: '회계의 구분', text: '제29조(회계의 구분) ① 구분한다. ② 교비회계로 한다.' }, '제999조': { status: 'missing' } } },
    '없는법': { identity: { status: 'not_found', similar: ['있는법'] }, articles: {} },
    '옛날법': { identity: { status: 'renamed', name: '새이름법' }, articles: { '제3조': { status: 'missing' }, '제1조': { status: 'found', title: '목적', text: '제1조(목적) 이 법' } } },
  };
  const deps = {
    searchRule: async query => ({ hits: /여비/.test(query) ? [hit] : [] }), resolveLatest: async () => ({ historyId: 11, revisedAt: '2026.01.01' }),
    getRuleMarkdown: async () => '# 여비규정\n\n### 제1조(목적)\n여비를 정한다.',
    listAppendices: async () => [{ key: '별표 1', heading: '[별표 1] 국내 여비지급 구분표' }],
    inspectLaw: async ({ name, articles }) => law[name] ? { identity: law[name].identity, articles: articles.map(article => ({ article, ...(law[name].articles[article] || { status: 'unavailable' }) })) } : null,
  };
  const verify = async (text, extra = {}) => (await verifyRuleCitations(text, { ...deps, ...extra })).citations;
  const one = async (text, extra) => (await verify(text, extra))[0];
  check('있는 별표는 확인', (await one('「여비규정」 별표 1에 따른다.')).status === 'APPENDIX_EXISTS');
  const missing = await one('「여비규정」 별표 9에 따른다.');
  check('원문에 없는 별표는 미존재로 단정하지 않음', missing.symbol === '⚠' && /별도 첨부/.test(missing.note));
  check('별표를 읽지 못하면 기존 확인필요', (await one('「여비규정」 별표 1에 따른다.', { listAppendices: async () => { throw new Error('x'); } })).status === 'UNSUPPORTED_CITATION');
  check('법령 조문·항 확인', (await one('「사립학교법」 제29조 제2항에 따른다.')).status === 'EXTERNAL_LAW_EXISTS');
  check('법령의 없는 조문', (await one('「사립학교법」 제999조에 따른다.')).symbol === '✗');
  check('법령의 없는 항', (await one('「사립학교법」 제29조 제7항에 따른다.')).status === 'EXTERNAL_LAW_HANG_NOT_FOUND');
  check('법령 제목이 다르면 통과가 아님', (await one('「사립학교법」 제29조(목적)에 따른다.')).symbol === '⚠');
  check('법령 호는 통과가 아님', (await one('「사립학교법」 제29조 제2항 제1호에 따른다.')).symbol === '⚠');
  check('같은 이름의 법령이 없으면 확인필요', (await one('「없는법」 제1조에 따른다.')).symbol === '⚠');
  check('옛 법령명의 없는 조문은 단정하지 않음', (await one('「옛날법」 제3조에 따른다.')).symbol === '⚠' && (await one('「옛날법」 제1조에 따른다.')).symbol === '⚠');
  check('법령 서버가 없거나 실패하면 기존과 같음', (await one('「사립학교법」 제29조에 따른다.', { inspectLaw: undefined })).status === 'EXTERNAL_LAW' && (await one('「사립학교법」 제29조에 따른다.', { inspectLaw: async () => { throw new Error('down'); } })).status === 'EXTERNAL_LAW');

  // 3. 별표 by article selector and by date.
  const { buildOriginalEvidence } = require('../src/hwp-evidence.js');
  const cell = (row, col, text) => ({ row, col, rowSpan: 1, colSpan: 1, text, textHash: key(text) });
  const original = amount => {
    const markdown = `### 제1조(목적)\n여비를 정한다.\n\n[별표 1] 국내 여비지급 구분표\n\n${table([['구분', '식비'], ['직원', amount]])}`;
    const cells = [cell(1, 1, '구분'), cell(1, 2, '식비'), cell(2, 1, '직원'), cell(2, 2, amount)];
    return { markdown, bodyMarkdown: '### 제1조(목적)\n여비를 정한다.', structure: { coverage: { status: 'covered' }, images: [], objects: [],
      tables: [{ key: 't1', location: 't1', appendix: '별표 1', rows: 2, columns: 2, cells, sha256: key(amount) }] } };
  };
  assert.equal(typeof buildOriginalEvidence, 'function');
  seed('history', '1', [{ historyId: 11, revisedAt: '2026.01.01' }, { historyId: 10, revisedAt: '2024.01.01' }]);
  for (const [id, amount] of [[10, '30,000원'], [11, '36,000원']]) {
    seed('content-v4', `1_${id}`, { title: '여비규정', markdown: '# 여비규정\n\n### 제1조(목적)\n여비를 정한다.' });
    seed('original-structure-v2', `1_${id}`, original(amount));
  }
  const reworded = original('36,000원'), plain = original('36,000원');
  plain.markdown = plain.markdown.replace('[별표 1]', '< 별 표 1 >') + '\n\n① 실비로 지급한다.\n\n<별표 2> 등급표\n가';
  reworded.markdown += '\n\n① 정액으로 지급한다.\n\n[별표 2] 등급표\n가';
  seed('history', '3', [{ historyId: 31, revisedAt: '2026.01.01' }, { historyId: 30, revisedAt: '2024.01.01' }]);
  for (const [id, doc] of [[30, plain], [31, reworded]]) {
    seed('content-v4', `3_${id}`, { title: '글규정', markdown: '# 글규정\n\n### 제1조(목적)\n정한다.' });
    seed('original-structure-v2', `3_${id}`, doc);
  }
  seed('history', '2', [{ historyId: 21, revisedAt: '2026.01.01' }, { historyId: 20, revisedAt: '2024.01.01' }]);
  for (const id of [20, 21]) seed('content-v4', `2_${id}`, { title: '없는원문규정', markdown: '# 없는원문규정\n\n### 제1조(목적)\n정한다.' });
  const server = createServer({ profile: 'rules' });
  const client = new Client({ name: 'audit-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { sc: r.structuredContent, text: r.content[0].text }; };
  for (const selector of ['별표 1', '별표1', '[별표 1]', '별표 제1호']) {
    const got = await call('get_rule_content', { law_id: 1, article: selector });
    check(`get_rule_content가 "${selector}"을(를) 읽음`, got.sc.ok && got.text.includes('36,000원'));
  }
  check('과거 판의 별표', (await call('get_rule_content', { law_id: 1, history_id: 10, article: '별표 1' })).text.includes('30,000원'));
  check('별표 안 낱말 찾기', (await call('get_rule_content', { law_id: 1, article: '별표 1', grep: '직원' })).text.includes('36,000원'));
  const none = await call('get_rule_content', { law_id: 1, article: '별표 7' });
  check('없는 별표는 있는 별표를 알려 줌', none.sc.error?.code === 'NOT_FOUND' && /별표 1/.test(none.sc.error.message));
  check('원문을 못 받으면 없다고 하지 않음', (await call('get_rule_content', { law_id: 2, article: '별표 1' })).sc.error?.code === 'CONTENT_UNAVAILABLE');
  check('잘못된 조문 표기는 그대로 거절', (await call('get_rule_content', { law_id: 1, article: '별표 금액' })).sc.error?.code === 'INVALID_ARGUMENT');
  const dated = await call('applicable_rule', { law_id: 1, date: '2025-03-15' });
  check('기준일 조회가 별표 금액 변경을 보임', /30,000원 → 36,000원/.test(dated.text) && dated.sc.data.appendixComparison.changes[0].appendix === '별표 1');
  const single = await call('applicable_rule', { law_id: 1, date: '2025-03-15', article: '별표 1' });
  check('기준일 조회가 별표 하나만 읽음', single.sc.ok && single.sc.data.applied.historyId === 10 && single.sc.data.contentMarkdown.includes('30,000원') && /30,000원 → 36,000원/.test(single.text));
  check('그날 판에 없는 별표', (await call('applicable_rule', { law_id: 1, date: '2025-03-15', article: '별표 7' })).sc.error?.code === 'NOT_FOUND');
  const form = (title, body) => { const doc = original('30,000원'); doc.markdown += `\n\n${title}\n${body}`; return doc; };
  seed('history', '4', [{ historyId: 41, revisedAt: '2026.01.01' }, { historyId: 40, revisedAt: '2024.01.01' }]);
  for (const [id, title] of [[40, '<별지 제1호 서식>'], [41, '<서식1>']]) {
    seed('content-v4', `4_${id}`, { title: '서식규정', markdown: '# 서식규정\n\n### 제1조(목적)\n정한다.' });
    seed('original-structure-v2', `4_${id}`, form(title, '수신자'));
  }
  const renamedForm = (await call('applicable_rule', { law_id: 4, date: '2025-03-15', article: '서식 1' })).text;
  check('표기만 바뀐 서식을 삭제로 읽지 않음', /제목·띄어쓰기 표기만 다름/.test(renamedForm) && !/: 삭제/.test(renamedForm));
  const latestPair = await call('compare_rule_versions', { law_id: 1 });
  check('비교할 판을 안 적으면 직전 판과 비교', latestPair.sc.ok && /10 → 11/.test(latestPair.text));
  const prose = (await call('applicable_rule', { law_id: 3, date: '2025-03-15' })).text;
  check('표 밖 글의 변경을 보임', /이전 글: ① 실비로 지급한다/.test(prose) && /이후 글: ① 정액으로 지급한다/.test(prose));
  check('제목 표기만 다른 별표를 내용 변경으로 읽지 않게 함', /별표 2: 제목·띄어쓰기 표기만 다름/.test(prose));
  check('원문을 못 읽으면 별표 변경을 모른다고 함', /확인하지 못했습니다. 바뀌지 않았다는 뜻이 아닙니다/.test((await call('applicable_rule', { law_id: 2, date: '2025-03-15' })).text));

  // 4. Schools by the names people use; Seoul before WISE.
  assert.deepEqual(normalizeUniversities(['연세대', '고려대학교', '숙명여대', '숙명여자대학교', '서울시립대', 'yonsei', '동국대']), ['yonsei', 'korea', 'sookmyung', 'uos']);
  passed++;
  check('형식이 아닌 값은 이름이 아님', !isSchoolName('dongguk') && !isSchoolName('../x') && !isSchoolName(3) && isSchoolName('부산대'));
  const text = '### 제5조(겸직 허가)\n교원이 겸직하려면 총장의 허가를 받아야 한다.';
  const rules = [{ title: 'WISE캠퍼스 교원 인사규정', markdown: text }, { title: '전임교원 인사규정', markdown: text }];
  check('서울 규정이 WISE 규정보다 먼저', selectArticles(rules, ['겸직'], 2).articles[0]?.universityRule === '전임교원 인사규정');

  const travel = expandTopic('여비'), pick = (title, body) => selectArticles([{ title, lawId: 1, markdown: `### 제45조(기타)\n${body}` }], travel.terms, 3, travel.titleHints, travel.frame).articles.length;
  check('해외출장이 사유로만 나오는 논문심사 조문은 여비 비교에서 제외', pick('대학원 시행세칙', '심사위원이 질병, 해외출장 등 부득이한 사유로 심사를 계속할 수 없으면 총장의 승인을 받아 교체한다.') === 0);
  check('숙박권 같은 금품 조문도 제외', pick('교직원 행동강령', '금전, 숙박권, 회원권 등 일체의 재산적 이익을 말한다.') === 0);
  check('다른 규정의 여비 지급 조문은 유지', pick('연구비 관리규정', '교원의 해외출장 여비는 실비로 정산한다.') === 1);

  // 5. Topic comparison: tidy quotes, openable links, 결재권한 answered from 위임전결.
  const topic = await compareUniversityTopic({ topic: '결재권한' });
  const quoted = topic.rows.filter(row => row.status === 'quoted');
  check('결재권한 주제가 저장된 위임전결 인용으로 답함', quoted.some(row => row.university === 'dongguk'));
  const money = await compareUniversityTopic({ topic: '위임전결 금액' });
  const all = [...money.rows, ...quoted].filter(row => row.status === 'quoted');
  check('인용에 탭과 빈 줄이 없음', all.every(row => !/\t|\n\s*\n/.test([row.quote, ...row.quotes].join('|'))));
  const lines = formatTopicComparison(money).split('\n'), first = lines.findIndex(line => line.startsWith('| 대학 |'));
  check('비교 표가 중간에 끊기지 않음', lines.slice(first, first + 2 + money.rows.length).every(line => line.startsWith('|')));
  check('열리지 않는 첨부 주소를 내보내지 않음', all.every(row => !/fileDown\.(?:do|srv)$/.test(row.url || '')));
  done = true;
  console.log(`tool-audit: ${passed} passed`);
  await client.close();
})().catch(error => { console.error(error); process.exitCode = 1; });

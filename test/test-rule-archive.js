'use strict';
// 지난 판 보관소와 시점 조회: 날짜가 있는 질문은 그때 판으로, 날짜가 없는 질문은 현행판으로 답하고,
// 그때 판을 구하지 못하면 현행 본문으로 대신하지 않는다.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-archive-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '0';
process.env.DONGGUK_MCP_SEMANTIC = '0';
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
const fetched = [];
require.cache[fetchPath].exports = async (url, options) => {
  fetched.push(String(url));
  if (String(url).startsWith('https://rule.dongguk.edu/lmxsrv/search/')) return { ok: true, status: 200, text: async () => '<p class="infoLeft"><span>0</span>건</p>' };
  throw new Error('offline'); // 연혁·원문은 사이트에서 읽지 않는다.
};
const { createServer } = require('../src/index.js');
const { buildCorpus, saveCorpus } = require('../src/corpus.js');
const archive = require('../src/archive.js');

const dir = path.join(root, 'dongguk-rule-mcp', 'v2', 'public');
const seed = (category, key, data) => { fs.mkdirSync(path.join(dir, category), { recursive: true }); fs.writeFileSync(path.join(dir, category, `${key}.json`), JSON.stringify(data)); };
const body = half => `### 제1조(목적)\n\n이 규정은 교직원의 출장 여비를 정한다.\n\n### 제10조(일비 등의 감액)\n\n근무지역 인접 지역 출장의 일비는 ${half}에 상당한 액을 지급한다.`;
const CATALOG = [
  { lawId: 1, historyId: 30, title: '여비규정', code: '4-1-1', revisedAt: '2026.03.13' },
  { lawId: 2, historyId: 40, title: '취업규칙', code: '3-1-1', revisedAt: '2025.01.02' },
];
const CONTENT = { '1_30': { title: '여비규정', markdown: body('2분의 1') }, '2_40': { title: '취업규칙', markdown: '### 제5조(근무)\n\n직원의 근무시간을 정한다.' } };
seed('catalog', 'all', CATALOG);
for (const [key, value] of Object.entries(CONTENT)) seed('content-v4', key, value);
for (const rule of CATALOG) seed('history', String(rule.lawId), [{ historyId: rule.historyId, revisedAt: rule.revisedAt }]);
const HISTORY = [{ historyId: 30, revisedAt: '2026.03.13' }, { historyId: 20, revisedAt: '2025.04.29' }, { historyId: 15, revisedAt: '2022.01.01' }, { historyId: 12, revisedAt: '2021.01.01' }, { historyId: 10, revisedAt: '2019.01.01' }];
archive.putHistory(dir, 1, HISTORY);
archive.putEdition(dir, { lawId: 1, historyId: 20, revisedAt: '2025.04.29', source: 'original-structure-v2', textComplete: true, markdown: body('1/2') });
// 15판은 HWP 원문 캐시에만 있다: 처음 읽을 때 보관소에 들어가야 한다.
// 12판은 HTML 대체 본문만 있다: 경고와 함께 답하되 보관하지 않는다. 10판은 어디에도 없다.
seed('original-structure-v2', '1_15', { markdown: body('3분의 1'), structure: { coverage: { articles: 'complete' } } });
seed('content-v4', '1_12', { title: '여비규정', markdown: body('4분의 1') });

let passed = 0;
const check = (name, value) => { assert.ok(value, name); passed++; console.log(`  ✅ ${name}`); };

async function main() {
  const today = new Date('2026-12-08T03:00:00Z');
  const read = q => archive.parseQuestionDate(q, today);
  check('연월 + 기준은 그 달 1일', read('2025년 6월 기준 여비')?.asOf === '2025-06-01');
  check('연월일 + 당시는 그날', read('2026년 9월 1일 당시 학칙')?.asOf === '2026-09-01');
  check('작년 이맘때는 1년 전 같은 날', read('작년 이맘때 여비규정 일비')?.asOf === '2025-12-08');
  check('연도 + 기준은 그해 12월 31일', read('2019년 기준 강의료')?.asOf === '2019-12-31');
  check("'개정 전에는'은 바로 앞 판", read('여비규정 개정 전에는 일비가 얼마였나?')?.beforeLatest === true);
  check('지난 일만 말한 날짜는 판을 바꾸지 않음', read('작년에 출장 갔는데 여비규정 일비는?')?.asOf === null && read('2024년 입학생 졸업요건')?.unmarked === true);
  check('날짜 바로 뒤가 아닌 기준은 표지가 아님', ['2024년에 입사했는데 출장비 지급 기준은?', '2025년에 입사했는데 출장비 지급 기준이 얼마야', '2023년도 등록금 감면 기준'].every(q => read(q)?.asOf === null && read(q).unmarked));
  check('연도 뒤 도·의 기준은 표지', read('2019년도 기준 강의료')?.asOf === '2019-12-31' && read('2023년의 기준 금액')?.asOf === '2023-12-31');
  check('없는 날짜와 본문 인용 날짜는 읽지 않음', read('2025년 2월 30일 기준 여비') === null && read('2023.3.30. 개정된 조문 내용') === null && read('2023. 3. 30. 시행 규정') === null);
  check("개정 절차를 묻는 '개정 전에는'은 지난 판이 아님", read('규정 개정 전에는 위원회 심의를 거쳐야 하나요') === null && read('개정 전에는 어떤 절차를 거치나요') === null && read('개정 전 규정에서는 일비가 얼마?')?.beforeLatest === true);
  check('개정 절차를 묻는 말은 날짜로 읽지 않음', read('규정 개정 전에 거쳐야 하는 절차는?') === null);
  check('앞으로의 날짜와 날짜 없는 질문은 현행판', read('2027년 기준 등록금') === null && read('휴학 기간은?') === null);
  check('HTML 대체 본문은 보관하지 않음', archive.putEdition(dir, { lawId: 9, historyId: 9, revisedAt: '2020.01.01', source: 'content-v4', markdown: 'x' }) === false && archive.getEdition(dir, 9, 9) === null);
  check('지난 판은 덮어쓰지 않음', archive.putEdition(dir, { lawId: 1, historyId: 20, revisedAt: '2025.04.29', source: 'original-structure-v2', markdown: 'changed' }) === false && archive.getEdition(dir, 1, 20).markdown.includes('1/2'));

  saveCorpus(dir, await buildCorpus({ catalog: CATALOG, loadContent: async (lawId, historyId) => CONTENT[`${lawId}_${historyId}`] }));
  const server = createServer({ profile: 'rules' });
  const client = new Client({ name: 'archive', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  const call = async args => { const r = await client.callTool({ name: 'lookup_dongguk_rule', arguments: args }); return { sc: r.structuredContent, text: r.content.map(c => c.text || '').join('\n') }; };
  try {
    const current = await call({ query: '여비규정 근무지역 인접 출장 일비 감액' });
    const rule = current.sc.data.rules[0];
    check('날짜 없는 질문은 현행판', current.sc.ok && rule.historyId === 30 && rule.excerpt.text.includes('2분의 1') && !current.text.includes('1/2') && !current.text.includes('적용 판'));

    const dated = await call({ query: '2025년 6월 기준 여비규정 근무지역 인접 출장 일비 감액' });
    const old = dated.sc.data.rules[0];
    check('질문 속 날짜로 그때 판', dated.sc.ok && old.historyId === 20 && old.excerpt.text.includes('1/2') && !old.excerpt.text.includes('2분의 1'));
    check('적용 판과 다음 개정일을 표시', dated.text.includes('적용 판: 2025년 6월 1일 기준 → 2025.04.29 개정판') && dated.text.includes('2026.03.13 개정 전까지') && old.edition.archived === true && old.edition.until === '2026.03.13');

    const asOf = await call({ query: '여비규정 일비 감액', as_of: '2025-12-01' });
    check('as_of 입력은 질문보다 우선', asOf.sc.ok && asOf.sc.data.rules[0].historyId === 20 && asOf.sc.data.rules[0].targetDate === '2025-12-01');
    const before = await call({ query: '여비규정 개정 전에는 인접 출장 일비가 얼마였나?' });
    check('개정 전은 바로 앞 판', before.sc.ok && before.sc.data.rules[0].historyId === 20);

    const firstRead = await call({ query: '여비규정 일비 감액', as_of: '2023-01-01' });
    check('HWP 원문으로 읽은 지난 판은 처음 읽을 때 보관', firstRead.sc.ok && firstRead.sc.data.rules[0].historyId === 15 && firstRead.sc.data.rules[0].excerpt.text.includes('3분의 1') && archive.getEdition(dir, 1, 15)?.markdown.includes('3분의 1'));
    const fallback = await call({ query: '여비규정 일비 감액', as_of: '2021-06-01' });
    check('HTML 대체 본문으로 답한 지난 판은 경고를 두고 보관하지 않음', fallback.sc.ok && fallback.sc.data.rules[0].historyId === 12 && fallback.sc.data.rules[0].warning?.code === 'HWP_FALLBACK' && archive.getEdition(dir, 1, 12) === null && !fs.existsSync(path.join(archive.archiveDir(dir), 'editions', '1_12.json')));
    const again = await call({ query: '여비규정 일비 감액', as_of: '2021-06-01' });
    check('다음 조회도 대체 본문 경고 유지', again.sc.ok && again.sc.data.rules[0].warning?.code === 'HWP_FALLBACK');

    const missing = await call({ query: '여비규정 일비 감액', as_of: '2020-06-01' });
    check('그때 판을 못 구하면 현행으로 대신하지 않고 거절', missing.sc.ok === false && missing.sc.error.code === 'AS_OF_EDITION_UNAVAILABLE' && !missing.text.includes('2분의 1') && !missing.text.includes('1/2'));
    const early = await call({ query: '여비규정 일비 감액', as_of: '2010-01-01' });
    check('첫 판보다 이른 날짜도 거절', early.sc.ok === false && early.sc.error.code === 'AS_OF_EDITION_UNAVAILABLE');

    const unmarked = await call({ query: '작년에 출장 갔는데 여비규정 인접 출장 일비는?' });
    check('지난 일만 말하면 현행판 + as_of 안내', unmarked.sc.ok && unmarked.sc.data.rules[0].historyId === 30 && unmarked.text.includes('as_of(YYYY-MM-DD)'));
    const invalid = await call({ query: '여비규정 일비', as_of: '작년' });
    check('as_of가 날짜가 아니면 입력 오류', invalid.sc.ok === false && invalid.sc.error.code === 'INVALID_ARGUMENT');
    check('연혁은 보관 사본을 쓰고 사이트에서 읽지 않음', !fetched.some(url => url.includes('lawFullView')));
  } finally { await client.close(); }
  console.log(`test-rule-archive: ${passed} passed`);
}
main().then(() => process.exit(0), error => { console.error(error); process.exit(1); });

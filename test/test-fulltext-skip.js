'use strict';
// lookup_dongguk_rule skips the site's ~10 s full-text search only when the local
// index proves no current rule page holds the words. Every other case sends it.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-fulltext-skip-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '0';
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
const searches = [];
const empty = '<p class="infoLeft"><span>0</span>건</p>';
require.cache[fetchPath].exports = async (url, options) => {
  assert(String(url).startsWith('https://rule.dongguk.edu/lmxsrv/search/'), `unexpected fetch ${url}`);
  const params = new URLSearchParams(options.body);
  searches.push({ type: params.get('SEARCH_TYPE'), text: params.get('SEARCH_TEXT') });
  return { ok: true, status: 200, text: async () => empty };
};
const { createServer } = require('../src/index.js');
const { blocksOf, buildCorpus, saveCorpus, corpusLacks } = require('../src/corpus.js');

const dir = path.join(root, 'dongguk-rule-mcp', 'v2', 'public');
function seed(category, key, data) {
  fs.mkdirSync(path.join(dir, category), { recursive: true });
  fs.writeFileSync(path.join(dir, category, `${key}.json`), JSON.stringify(data));
}
const CATALOG = [
  { lawId: 1, historyId: 20, title: '여비규정', code: '4-1-1', revisedAt: '2026.09.01' },
  { lawId: 2, historyId: 30, title: '사무분장규정', code: '2-1-1', revisedAt: '2026.01.01' },
];
const CONTENT = {
  '1_20': { title: '여 비 규 정', markdown: '### 제1조(목적)\n이 규정은 교직원의 출장 여비를 정한다.\n\n### 제9조(일비 등의 지급)\n일비와 숙박비의 지급액은 총장이 따로 정한다.\n\n## 부칙\n\n이 규정은 개교기념일부터 시행한다.' },
  '2_30': { title: '사 무 분 장 규 정', markdown: '본 규정의 머리말은 행정조직을 설명한다.\n\n## 제 1 장 총칙\n\n### 제1조(목적)\n사무의 분장을 정한다.\n\n## 제 4 장 총장보좌기구\n\n### 제13조(비서실)\n비서실은 총장을 돕는다.' },
};
const load = async (lawId, historyId) => CONTENT[`${lawId}_${historyId}`];
const seedCatalog = list => seed('catalog', 'all', list);
const clearSearchCache = () => fs.rmSync(path.join(dir, 'search'), { recursive: true, force: true });

let passed = 0;
function check(name, value) { assert.ok(value, name); passed++; console.log(`  ✅ ${name}`); }

async function main() {
  seedCatalog(CATALOG);
  const corpus = await buildCorpus({ catalog: CATALOG, loadContent: load });
  const byId = new Map(corpus.rules.map(rule => [rule.lawId, rule]));
  check('조문 블록은 그대로이고 장 제목·머리말·조문 없는 부칙은 outside에 남음',
    corpus.rules.every(rule => JSON.stringify(rule.blocks) === JSON.stringify(blocksOf(CONTENT[`${rule.lawId}_${rule.historyId}`].markdown)))
    && ['머리말', '총장보좌기구'].every(word => byId.get(2).outside.includes(word) && !byId.get(2).blocks.some(b => b.content.includes(word)))
    && byId.get(1).outside.includes('개교기념일'));
  check('어느 페이지에도 없는 말만 없다고 판정', corpusLacks(corpus, CATALOG, '하늘고래연구비') && corpusLacks(corpus, CATALOG, '여비 하늘고래')
    && ['총장보좌기구', '머리말', '개교기념일', '숙박비', '여비 규정', '총장 보좌 기구', '총장·보좌기구', '사무분장규정'].every(word => !corpusLacks(corpus, CATALOG, word)));
  check('증명할 수 없으면 없다고 하지 않음: 색인·목록 없음, 색인에 없는 개정본, 실패 규정, outside 없는 색인',
    !corpusLacks(null, CATALOG, '하늘고래') && !corpusLacks(corpus, [], '하늘고래') && !corpusLacks(corpus, CATALOG, '   ')
    && !corpusLacks(corpus, [...CATALOG, { lawId: 3, historyId: 40, title: '새 규정' }], '하늘고래')
    && !corpusLacks(corpus, [{ ...CATALOG[0], historyId: 21 }, CATALOG[1]], '하늘고래')
    && !corpusLacks({ ...corpus, failed: [{ lawId: 3 }] }, CATALOG, '하늘고래')
    && !corpusLacks({ ...corpus, catalogTotal: 3 }, CATALOG, '하늘고래')
    && !corpusLacks({ ...corpus, rules: corpus.rules.map(({ outside, ...rule }) => rule) }, CATALOG, '하늘고래'));

  const old = { ...corpus, rules: corpus.rules.map(({ outside, ...rule }) => rule) };
  const upgraded = await buildCorpus({ catalog: CATALOG, loadContent: load, previous: old });
  check('outside 없는 이전 색인은 한 번 다시 읽어 채움', upgraded.reused === 0 && upgraded.rules.every(rule => typeof rule.outside === 'string') && upgraded.failed.length === 0);
  const again = await buildCorpus({ catalog: CATALOG, loadContent: async () => { throw new Error('read'); }, previous: upgraded });
  check('채운 뒤에는 다시 읽지 않음', again.reused === 2 && again.failed.length === 0);
  const offline = await buildCorpus({ catalog: CATALOG, loadContent: async () => { throw new Error('offline'); }, previous: old });
  check('다시 읽기가 실패해도 이전 규정을 버리지 않음', offline.rules.length === 2 && offline.failed.length === 0 && !corpusLacks(offline, CATALOG, '하늘고래'));

  saveCorpus(dir, corpus);
  for (const rule of CATALOG) {
    seed('content-v4', `${rule.lawId}_${rule.historyId}`, CONTENT[`${rule.lawId}_${rule.historyId}`]);
    seed('history', String(rule.lawId), [{ historyId: rule.historyId, revisedAt: rule.revisedAt }]);
  }
  const server = createServer({ profile: 'rules' });
  const client = new Client({ name: 'fulltext-skip', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  const run = async (name, args) => {
    clearSearchCache(); searches.length = 0;
    const r = await client.callTool({ name, arguments: args });
    return { sc: r.structuredContent, text: r.content.find(c => c.type === 'text')?.text || '', contents: searches.filter(s => s.type === 'CONTENTS').map(s => s.text), titles: searches.filter(s => s.type === 'LAWNAME').map(s => s.text) };
  };
  try {
    const missing = await run('lookup_dongguk_rule', { query: '쿼크글루온규정' });
    check('없는 규정명: 제목 검색은 하고 원문 전문검색은 보내지 않음', missing.sc.error?.code === 'NOT_FOUND' && missing.titles.length === 2 && missing.contents.length === 0);
    check('생략한 사실과 직접 검색하는 방법을 알림', JSON.stringify(missing.sc.error.details.fullTextSkipped) === JSON.stringify(['쿼크글루온규정', '쿼크글루온'])
      && missing.text.includes('원문 전문검색 생략') && missing.text.includes('mode="live"'));
    const words = await run('lookup_dongguk_rule', { query: '하늘고래 우주선' });
    check('여러 낱말이 모두 없으면 핵심어 전문검색도 보내지 않음', words.sc.error?.code === 'NOT_FOUND' && words.contents.length === 0);
    for (const word of ['총장보좌기구', '개교기념일']) {
      const found = await run('lookup_dongguk_rule', { query: word });
      check(`색인 조문 밖의 페이지 글(${word})은 원문 전문검색을 보냄`, found.contents.includes(word));
    }
    const live = await run('search_rule_deep', { query: '하늘고래연구비', mode: 'live' });
    check('search_rule_deep mode=live는 생략하지 않음', live.contents.includes('하늘고래연구비'));

    seedCatalog([...CATALOG, { lawId: 3, historyId: 40, title: '새 규정', code: '9-9-9', revisedAt: '2026.12.01' }]);
    const newer = await run('lookup_dongguk_rule', { query: '하늘고래연구비' });
    check('현행 목록에 색인에 없는 개정본이 있으면 전문검색을 보냄', newer.contents.includes('하늘고래연구비') && !newer.sc.error?.details?.fullTextSkipped);
    seedCatalog(CATALOG);

    saveCorpus(dir, old);
    const legacy = await run('lookup_dongguk_rule', { query: '하늘고래연구비' });
    check('outside 없는 색인에서는 이전처럼 전문검색을 보냄', legacy.contents.includes('하늘고래연구비'));

    fs.rmSync(path.join(dir, 'corpus'), { recursive: true, force: true });
    const none = await run('lookup_dongguk_rule', { query: '하늘고래연구비' });
    check('색인이 없으면 이전처럼 전문검색을 보냄', none.contents.includes('하늘고래연구비'));
  } finally { await client.close(); await server.close(); }
  fs.rmSync(root, { recursive: true, force: true });
  console.log(`📊 원문 전문검색 생략 검증: ${passed}개 통과`);
}
main().catch(e => { console.error(e); process.exitCode = 1; });

'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { sentenceTitleFallback } = require('../src/title-fallback.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-title-fallback-'));
Object.assign(process.env, { XDG_CACHE_HOME: root, DONGGUK_RULE_COOKIE: '', DONGGUK_MCP_NO_CACHE: '0', DONGGUK_MCP_PROFILE: 'rules', DONGGUK_LEGAL_MCP_ENABLED: '0', DONGGUK_MCP_SEMANTIC: '0' });
const rows = [
  { lawId: 1, title: '표본실 운영규정', markdown: '### 제2조(표본)\n표본을 보관한다.' },
  { lawId: 2, title: '도서관 운영규정', markdown: '### 제2조(자료)\n자료를 열람한다.' },
  { lawId: 3, title: '실습공간 관리내규', markdown: '### 제7조(온실 예약)\n온실 예약 신청은 관리부서에 제출한다. 온실 예약 신청은 일주일 전에 한다.' },
  { lawId: 4, title: '운영규정에 관한 시행세칙', markdown: '### 제3조(담당)\n담당자가 확인한다.' },
].map(r => ({ ...r, historyId: r.lawId * 10, revisedAt: '2026.01.01', code: `test-${r.lawId}` }));
const dir = path.join(root, 'dongguk-rule-mcp/v2/public');
const seed = (kind, key, value) => { fs.mkdirSync(path.join(dir, kind), { recursive: true }); fs.writeFileSync(path.join(dir, kind, `${key}.json`), JSON.stringify(value)); };
seed('catalog', 'all', rows);
for (const r of rows) {
  seed('history', r.lawId, [{ historyId: r.historyId, revisedAt: r.revisedAt }]);
  seed('content-v4', `${r.lawId}_${r.historyId}`, r);
  seed('original-structure-v2', `${r.lawId}_${r.historyId}`, { markdown: r.markdown, structure: { coverage: { articles: 'complete' } } });
}
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
require.cache[fetchPath].exports = async (url, options) => {
  assert(String(url).includes('/lmxsrv/search/'), `unexpected fetch ${url}`);
  const p = new URLSearchParams(options.body);
  const text = p.get('SEARCH_TEXT') || '';
  const hits = p.get('SEARCH_TYPE') === 'LAWNAME' ? rows.filter(r => r.title.replace(/\s/g, '').includes(text.replace(/\s/g, ''))) : [];
  return { ok: true, status: 200, text: async () => `<p class="infoLeft"><span>${hits.length}</span>건</p><table><tbody class="tbody">${hits.map(r => `<tr><td class="tbody_txt"><a href="javascript:lawSearchFullViewSrv('${r.lawId}','${r.historyId}');"><span onclick='showSearchText("${r.code}")'></span><span onclick='showSearchText("${r.title}")'></span></a></td></tr>`).join('')}</tbody></table>` };
};
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');
const { buildCorpus, saveCorpus, corpusPath } = require('../src/corpus.js');

async function main() {
  const sentence = '운영규정에서 온실 예약은 어떻게 하나요?';
  for (const query of [sentence, '운영규정상 온실 예약은 언제 할 수 있는지', '운영규정에서 온실 예약 절차를 알려 주세요.']) assert.equal(sentenceTitleFallback({ query }, '운영규정'), true, query);
  for (const query of ['운영규정', '운영규정?', '운영규정 알려주세요', '위원회 설치 및 운영규정', '운영규정 온실 예약', '「운영규정에 관한 시행세칙」', '운영규정 제7조에서 온실 예약은 어떻게 하나요?', '운영규정 별표 1에서 온실 예약은 어떻게 하나요?']) assert.equal(sentenceTitleFallback({ query }, '운영규정'), false, query);
  for (const extra of [{ law_id: 3 }, { rule_keyword: '운영규정' }, { terms: '제7조' }, { keywords: '별표 1' }]) assert.equal(sentenceTitleFallback({ query: sentence, ...extra }, '운영규정'), false);
  saveCorpus(dir, await buildCorpus({ catalog: rows, loadContent: async lawId => rows.find(r => r.lawId === lawId) }));
  const server = createServer({ profile: 'rules' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(a);
  const client = new Client({ name: 'title-fallback-test', version: '1' });
  await client.connect(b);
  const call = async args => client.callTool({ name: 'lookup_dongguk_rule', arguments: args });
  try {
    for (const ranking of ['legacy', 'hybrid']) {
      process.env.DONGGUK_MCP_RANKING = ranking;
      const result = await call({ query: sentence });
      const data = result.structuredContent.data;
      assert.equal(result.structuredContent.ok, true);
      assert.equal(data.search.mode, '핵심어 색인');
      assert.equal(data.query.keyword, sentence);
      assert(data.rules.some(r => r.lawId === 3 && r.excerpt.text.includes('제7조')));
      assert.deepEqual(data.search.titleFallback.candidates.map(r => r.lawId).sort(), [1, 2, 4]);
      assert.equal(data.search.identityStatus, 'candidate_preview');
      assert(result.content[0].text.includes('제목 검색 후보(확정 아님)'));
      for (const args of [{ query: '운영규정' }, { query: '운영규정?' }, { query: '운영규정 알려주세요' }, { query: '운영규정 제7조에서 온실 예약은 어떻게 하나요?' }, { query: sentence, terms: '제7조' }, { query: sentence, keywords: '별표 1' }]) {
        const r = (await call(args)).structuredContent;
        assert.equal(r.error.code, 'AMBIGUOUS_RULE', JSON.stringify(args));
      }
      for (const args of [{ query: sentence, law_id: 3 }, { query: '표본실 운영규정에서 온실 예약은 어떻게 하나요?' }, { query: '운영규정에 관한 시행세칙에서 온실 예약은 어떻게 하나요?' }]) {
        const r = (await call(args)).structuredContent;
        assert.equal(r.ok, true);
        assert.equal(r.data.search.titleFallback, undefined);
        assert.equal(r.data.rules.length, 1);
      }
      const limited = (await call({ query: sentence, max_rules: 2 })).structuredContent.data;
      assert.equal(limited.search.titleFallback, undefined);
    }
    // An unavailable index must not replace the useful title candidates with NOT_FOUND.
    fs.renameSync(corpusPath(dir), corpusPath(dir) + '.saved');
    const missing = (await call({ query: sentence })).structuredContent;
    assert.equal(missing.error.code, 'AMBIGUOUS_RULE');
    console.log('title fallback: sentence boundary, candidates, selectors, unique titles and missing index passed');
  } finally {
    await client.close();
    await server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });

'use strict';
// Improvement loop (2026-12-08): malformed requests, sole title candidate, "제5조 제목", finance input text.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-improve-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '0';
process.env.DONGGUK_FINANCE_CONTEXT_ENABLED = '1';
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
require.cache[fetchPath].exports = async url => {
  if (String(url).includes('/search/')) return { ok: true, status: 200, headers: { get: () => 'text/html; charset=utf-8' }, text: async () => '<p class="infoLeft"><span>0</span>건</p>' };
  throw new Error(`Network disabled: ${url}`);
};
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { createServer } = require('../src/index.js');
const { tidyArticleInput } = require('../src/parsers.js');
const { selectRuleCandidate, searchVariants } = require('../src/lookup.js');
const { extractReferences } = require('../src/references.js');
const { compareUniversityRules } = require('../src/university-rules.js');

function seed(category, key, value) {
  const folder = path.join(root, 'dongguk-rule-mcp/v2/public', category);
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, `${key}.json`), JSON.stringify(value));
}
const key = (...parts) => crypto.createHash('md5').update(parts.join('|')).digest('hex');
const hit = { lawId: 1, historyId: 10, title: '여비규정', revisedAt: '2024.01.01', code: '1-1-1' };
const spaced = [
  { lawId: 3, historyId: 30, title: '개방이사추천위원회규정', revisedAt: '2024.01.01', code: '1-1-3' },
  { lawId: 4, historyId: 40, title: '총장후보자 추천 위원회 규정', revisedAt: '2024.01.01', code: '1-1-4' },
  { lawId: 5, historyId: 50, title: '성과기반 급여제 내규', revisedAt: '2024.01.01', code: '1-1-5' },
];
seed('catalog', 'all', [hit, { lawId: 2, historyId: 20, title: '재정시행세칙(학생자치기구)', revisedAt: '2024.01.01', code: '1-1-2' }, ...spaced]);
seed('search', key('추천위원회', false, 1, 10, '0'), { total: 1, hits: [spaced[0]] });
seed('search', key('급여', false, 1, 10, '0'), { total: 1, hits: [spaced[2]] });
seed('search', key('여비', false, 1, 10, '0'), { total: 1, hits: [hit] });
seed('search', key('여비규정 시행세칙', false, 1, 10, '0'), { total: 1, hits: [hit] });
seed('search', key('여비', true, 1, 10, '0'), { total: 1, hits: [hit] });
const wideHit = { lawId: 2, historyId: 20, title: '재정시행세칙(학생자치기구)', revisedAt: '2024.01.01', code: '1-1-2' };
for (const variant of [...searchVariants('재정시행세칙(학생자치기구)'), ...searchVariants('재정시행세칙（학생자치기구）')]) {
  seed('search', key(variant, false, 1, 10, '0'), { total: 1, hits: [wideHit] });
}
seed('history', '2', [{ historyId: 20, revisedAt: '2024.01.01' }]);
seed('content-v4', '2_20', { markdown: '# 재정시행세칙(학생자치기구)\n\n### 제3조(학생자치기구)\n학생자치기구를 둔다.', title: wideHit.title });
seed('history', '1', [{ historyId: 10, revisedAt: '2024.01.01' }]);
seed('content-v4', '1_10', { markdown: '# 여비규정\n\n### 제1조(목적)\n여비를 정한다.\n\n### 제5조(숙박비)\n숙박비는 실비로 지급한다.', title: '여비규정' });

let done = false, passed = 0;
process.on('exit', () => { if (!done) { console.error('improve-loop tests did not finish'); process.exitCode = 1; } });
const check = (name, condition) => { assert.ok(condition, name); passed++; console.log(`PASS ${name}`); };

(async () => {
  const server = createServer({ profile: 'finance' });
  const client = new Client({ name: 'improve-test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { sc: r.structuredContent, text: r.content[0].text }; };
  const raw = async (method, params) => { try { await client.request({ method, params }, require('zod').z.any()); return null; } catch (e) { return e; } };

  // 1. Malformed requests are the caller's mistake: -32602, no schema dump.
  for (const [label, method, params] of [
    ['도구 이름이 숫자', 'tools/call', { name: 123 }],
    ['arguments가 문자열', 'tools/call', { name: 'search_rule', arguments: 'x' }],
    ['arguments가 배열', 'tools/call', { name: 'search_rule', arguments: [1] }],
    ['tools/list cursor가 숫자', 'tools/list', { cursor: 5 }],
  ]) {
    const error = await raw(method, params);
    check(`형식 오류(${label}) → -32602`, error && error.code === -32602);
    check(`형식 오류(${label}) → 스키마 덤프 없음`, !/invalid_type|"expected"|\[\s*\{/.test(error.message) && error.message.length < 200);
  }
  const serverSide = await server._requestHandlers.get('tools/call')({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 5 } }, {}).catch(error => error);
  check('서버가 보내는 메시지에는 코드가 두 번 붙지 않음', serverSide.code === -32602 && !/^MCP error/.test(serverSide.message));
  const unknown = await client.callTool({ name: 'no_such_tool', arguments: {} });
  check('없는 도구 이름은 기존대로 isError 결과', unknown.isError === true);

  // 2. A rule_keyword that is part of only one title previews that rule as unconfirmed.
  const sole = await call('lookup_dongguk_rule', { rule_keyword: '여비' });
  check('rule_keyword가 한 규정 제목에만 들어 있으면 미확정 미리보기', sole.sc.ok === true && sole.sc.data.rules[0].lawId === 1 && sole.sc.data.search.identityStatus === 'candidate_preview');
  check('미리보기는 확정 아님과 제목 불일치를 알림', /똑같은 제목의 규정은 없습니다/.test(sole.text) && /확정된 결과가 아닙니다/.test(sole.text));
  check('query로 준 부분 제목은 기존대로 선택 요청', (await call('lookup_dongguk_rule', { query: '여비' })).sc.error?.code === 'AMBIGUOUS_RULE');
  const longer = await call('lookup_dongguk_rule', { rule_keyword: '여비규정 시행세칙' });
  check('제목보다 긴 입력은 다른 규정을 가리키므로 선택 요청 유지', longer.sc.error?.code === 'AMBIGUOUS_RULE');
  const spacedAsk = await call('lookup_dongguk_rule', { rule_keyword: '추천위원회' });
  check('현행 목록에 같은 말이 든 제목이 더 있으면(띄어쓰기만 다름) 선택 요청', spacedAsk.sc.error?.code === 'AMBIGUOUS_RULE');
  const topicWord = await call('lookup_dongguk_rule', { rule_keyword: '급여' });
  check('제목 중간에 든 짧은 낱말(주제어)은 미리보기로 바꾸지 않음', topicWord.sc.error?.code === 'AMBIGUOUS_RULE');
  const exact = await call('lookup_dongguk_rule', { rule_keyword: '여비규정' });
  check('정확한 제목은 변함없이 확정', exact.sc.ok === true && exact.sc.data.search.identityStatus === 'exact_title');

  // 2b. Full-width parentheses name the same title.
  check('전각 괄호 제목은 반각 제목과 같은 규정으로 확정', selectRuleCandidate([wideHit], '재정시행세칙（학생자치기구）').status === 'unique');
  const wide = await call('verify_rule_citations', { text: '「재정시행세칙（학생자치기구）」 제3조에 따라 집행한다.' });
  check('인용 점검: 전각 괄호 규정명도 확인됨', wide.sc.data.summary.exists === 1 && wide.sc.data.summary.needsReview === 0);

  // 2c. 「동 법 시행령」 names the decree of the law quoted just before it.
  const upper = extractReferences('이 규정은 「산업교육진흥 및 산학협력촉진에 관한 법률」 및 「동 법 시행령 시행령」(이하 ‘관련 법령’이라 한다)에 따라 운영한다.', { classify: name => ({ scope: 'external_law', target: { lawName: name } }) }).map(item => item.name);
  check('「동 법 시행령」은 앞서 인용한 법률의 시행령으로 읽음', upper.includes('산업교육진흥 및 산학협력촉진에 관한 법률 시행령') && !upper.some(name => /^동/.test(name)));

  // 3. "제5조 제목" asks for the article's title, not 목 "제".
  check('제5조 제목 → 제5조 + 제목 안내', JSON.stringify(tidyArticleInput('제5조 제목')) === JSON.stringify({ value: '제5조', dropped: '제목' }));
  check('제5조 표제 → 제5조', tidyArticleInput('제5조 표제').value === '제5조');
  check('제5조 가목은 그대로 목으로 읽음', tidyArticleInput('제5조 가목').dropped === '가목');
  check('제5조 거목은 목이 아님', tidyArticleInput('제5조 거목').dropped === '');
  const article = await call('get_rule_content', { law_id: 1, article: '제5조 제목' });
  check('get_rule_content 제5조 제목 → 제5조 본문 + 안내', article.sc.ok === true && /숙박비는 실비/.test(article.text) && /'제목' 부분은 따로 고르지 않고/.test(article.text));

  // 4. Every finance input has a description.
  const tools = (await client.listTools()).tools;
  const missing = [];
  for (const tool of tools) for (const [name, prop] of Object.entries(tool.inputSchema.properties || {})) if (!prop.description) missing.push(`${tool.name}.${name}`);
  check(`도구 입력 항목 설명 누락 0 (${missing.join(',') || '없음'})`, missing.length === 0);
  check('finance 프로필 도구가 나열됨', tools.some(tool => tool.name === 'get_finance_context'));

  // 4b. Strict clients compile every schema as JSON Schema 2020-12 (unknown keywords and conflicting types are errors).
  const Ajv2020 = require('ajv/dist/2020');
  const uncompiled = [];
  for (const profile of ['rules', 'finance']) {
    const other = createServer({ profile });
    const [x, y] = InMemoryTransport.createLinkedPair();
    const probe = new Client({ name: 'schema-probe', version: '1' });
    await other.connect(y); await probe.connect(x);
    for (const tool of (await probe.listTools()).tools) for (const part of ['inputSchema', 'outputSchema']) {
      if (!tool[part]) continue;
      try { new Ajv2020({ strict: true, allErrors: true }).compile(tool[part]); } catch (error) { uncompiled.push(`${profile}.${tool.name}.${part}: ${String(error.message).slice(0, 80)}`); }
    }
    await probe.close(); await other.close();
  }
  check(`모든 도구 스키마가 엄격 JSON Schema로 컴파일됨 (${uncompiled.join('; ') || '실패 0'})`, uncompiled.length === 0);

  // 5. University comparison reads schools a few at a time and keeps the requested column order.
  let inFlight = 0, widest = 0;
  const slow = async () => { inFlight++; widest = Math.max(widest, inFlight); await new Promise(resolve => setTimeout(resolve, 60)); inFlight--; return { rules: [], coverage: { complete: true }, failures: [] }; };
  const started = Date.now();
  const compared = await compareUniversityRules({ topic: '여비', universities: ['korea', 'uos', 'konkuk', 'kookmin', 'ssu'] }, {
    loadDongguk: slow, loadExternalImpl: slow, client: { request: async () => { throw new Error('unused'); } },
  });
  check('타대학 비교: 열 순서는 요청한 순서', compared.columns.map(c => c.university).join() === 'dongguk,korea,uos,konkuk,kookmin,ssu');
  check('타대학 비교: 대학을 3곳까지 동시에 조회', widest === 3);
  check('타대학 비교: 6곳을 차례로 기다리지 않음', Date.now() - started < 6 * 60 - 60);

  await client.close(); await server.close();
  fs.rmSync(root, { recursive: true, force: true });
  done = true;
  console.log(`📊 개선 루프 검증: ${passed}개 통과`);
})().catch(error => { console.error(error); process.exitCode = 1; });

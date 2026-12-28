// From a national law back to the rules that cite it, and the amendment watch. Offline:
// rule sentences and law-server answers were saved on 2026-12-26 (fixtures/law-amendments).
'use strict';
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-by-law-'));
process.env.XDG_CACHE_HOME = root;
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '0';
process.env.DONGGUK_LEGAL_MCP_ENABLED = '0';
delete process.env.DONGGUK_MCP_QUERY_LOG_DIR;
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
let networkCalls = 0;
require.cache[fetchPath].exports = async () => { networkCalls++; throw new Error('Network disabled in offline regression test'); };
const { createServer } = require('../src/index.js');
const { saveCorpus } = require('../src/corpus.js');
const { CONTENT_PARSER_VERSION } = require('../src/parsers.js');
const { normalizeName } = require('../src/references.js');
const { buildLawLinks, saveLawLinks, loadLawLinks, lawLinksFor, linksOf, linkEffect, citedLaws } = require('../src/law-links.js');
const watch = require('../src/law-watch.js');
const impact = require('../src/law-impact.js');
const { findRulesByLaw, formatRulesByLaw, parseAmendment } = require('../src/find-rules-by-law.js');
const { confirmedTopics, topicLinks } = require('../src/law-topics.js');
const { checkLawUpdates, formatLawUpdates, loadState, saveState } = require('../src/law-updates.js');
const { inspectLaws, legalTools } = require('../src/legal-client.js');

const DIR = path.join(__dirname, 'fixtures', 'law-amendments');
const saved = name => fs.readFileSync(path.join(DIR, `${name}.txt`), 'utf8');
const RULES = JSON.parse(fs.readFileSync(path.join(DIR, 'rules.json'), 'utf8')).rules;
const TODAY = '2026-12-26';
const DECREE = '국가를 당사자로 하는 계약에 관한 법률 시행령';
const corpusOf = rules => ({ version: 1, contentVersion: CONTENT_PARSER_VERSION, builtAt: '2026-12-26T00:00:00.000Z', catalogTotal: rules.length, failed: [], rules });
const CORPUS = corpusOf(RULES);
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`  ✅ ${name}`); }

// Current versions as listed on 2026-12-26: [법령ID, MST, 시행일, pending rows].
const LISTED = {
  [DECREE]: ['002652', '292671', '2026-12-10', ['일부개정 시행예정 2027-01-01 (MST 292671, 2026-12-10 공포)']],
  고등교육법: ['000899', '292779', '2026-12-16', ['일부개정 시행예정 2027-06-17 (MST 292779, 2026-12-16 공포)', '일부개정 시행예정 2027-03-11 (MST 283883, 2026-03-10 공포)']],
  사립학교법: ['000888', '290777', '2026-10-02', []],
  소득세법: ['001565', '280405', '2026-07-01', ['일부개정 시행예정 2027-01-01 · 2028-01-01 · 2029-01-01 (MST 292829, 2026-12-22 공포)']],
  '사학기관 재무ㆍ회계 규칙에 대한 특례규칙': ['007333', '251375', '2023-06-09', []],
  관세법: ['001556', '290001', '2026-01-02', []],
  저작권법: ['000798', '290002', '2026-01-02', []],
};
function bulk(queries, listed = LISTED) {
  const rows = [], none = [];
  for (const query of queries) {
    const name = Object.keys(listed).find(key => normalizeName(key) === normalizeName(query));
    if (!name) { none.push(query); continue; }
    const [lawId, mst, effectiveAt, pending] = listed[name];
    rows.push(`${rows.length + 1}. ${name} [현행]\n   ID ${lawId} | MST ${mst} | 시행 ${effectiveAt}${pending.map(line => `\n   🔜 ${line}`).join('')}`);
  }
  return `법령 대량 조회 (요청 ${queries.length}건 / 확인 ${rows.length}건)\n\n${rows.join('\n')}\n${none.length ? `\n⚠️ 검색 0건 ${none.length}건: ${none.map(name => `「${name}」`).join(', ')}\n` : ''}`;
}
// A law server that answers from the saved files. `override(tool, params)` may answer or throw first.
function server({ listed = LISTED, override = () => undefined, calls = [] } = {}) {
  const tools = async (tool, params) => {
    calls.push([tool, params]);
    const answer = override(tool, params);
    if (answer !== undefined) return answer;
    if (tool === 'search_law_bulk') return bulk(params.queries, listed);
    if (tool === 'search_historical_law') return saved(params.lawName === DECREE ? 'historical_002652' : 'historical_000899');
    if (tool === 'compare_old_new') return saved(`compare_${params.mst}${params.jo ? `_jo${params.jo.replace(/\D/g, '')}` : ''}`);
    if (tool === 'get_law_info') {
      if (fs.existsSync(path.join(DIR, `info_${params.mst}.txt`))) return saved(`info_${params.mst}`);
      const dates = { 280803: ['2025-12-30', '2026-01-02'], 285893: ['2026-05-19', '2026-06-03'] }[params.mst];
      return `법령 기본정보: ${DECREE} (대통령령, 법령ID 002652, MST ${params.mst})\n공포: ${dates[0]} 제1호 (타법개정) · 시행: ${dates[1]}\n`;
    }
    throw new Error(`unexpected ${tool}`);
  };
  tools.calls = calls;
  return tools;
}
const labels = matches => [...new Set(matches.map(match => `${match.rule.title} ${match.ruleArticle}`))].sort();
const ask = (index, options, tools = server()) => findRulesByLaw({ limit: 50, ...options }, { index, catalog: RULES, tools, today: TODAY });

async function main() {
  const index = await buildLawLinks({ corpus: CORPUS, tools: server() });

  await check('11. 물품관리규정 제14조가 법령ID가 붙은 특례규칙 제34조 연결로 나옴', () => {
    const link = index.links.find(item => item.rule.title === '물품관리규정' && item.ruleArticle === '제14조');
    assert.deepEqual([link.law.lawId, link.lawArticle, link.ruleParagraph, link.basis, link.effect], ['007333', '제34조', 1, 'citation', 'refers']);
    assert.match(link.excerpt, /제34조를 준용한다/);
  });
  await check('색인: 조문 없는 인용은 따로, 이름을 못 정한 인용은 남김, 범위 인용은 사이 조문도 찾음', async () => {
    assert(index.links.some(item => item.rule.title === '도서관운영규정' && item.law.name === '저작권법' && item.lawArticle === null));
    assert(index.unresolved.some(item => item.law.name === '대학도서관진흥법' && item.nameStatus === 'unchecked'));
    assert.equal(index.coverage.unresolved, index.unresolved.length);
    const ranged = await buildLawLinks({ corpus: corpusOf([{ lawId: 1, historyId: 1, title: '가상규정', blocks: [{ article: '제1조', supplementary: false, supplementaryHeading: null, content: '### 제1조(목적)\n「가상법」 제5조부터 제9조까지에 따른다.' }] }]) });
    const links = linksOf(ranged, { name: '가상법' });
    const read = { articles: [{ article: '제7조', before: '제7조(갑) 삼 일', after: '제7조(갑) 오 일' }], unreadArticles: [], info: null };
    assert.deepEqual(impact.matchAmendment(links, read).map(match => [match.lawArticle, match.citedRange]), [['제7조', { from: '제5조', to: '제9조' }]]);
  });
  await check('색인 파일은 규정 색인·추출기 판이 같을 때만 쓰고, 다르면 다시 읽되 확인한 법령 번호는 이어 씀', async () => {
    const directory = path.join(root, 'links');
    saveLawLinks(directory, index);
    assert(loadLawLinks(directory, CORPUS));
    const newer = { ...CORPUS, builtAt: '2027-01-03T00:00:00.000Z' };
    assert.equal(loadLawLinks(directory, newer), null);
    const again = await lawLinksFor(directory, newer);
    assert.equal(again.corpusBuiltAt, newer.builtAt);
    assert.equal(again.links.length, index.links.length);
    saveLawLinks(directory, { ...index, extractorVersion: 0 });
    assert.equal(loadLawLinks(directory, CORPUS), null);
  });
  await check('연결 성격: 참조형·고정형·섞임·불명', () => {
    assert.equal(linkEffect('계약보증금은 시행령 제50조제1항을 준용한다.<개정 2026.3.18>'), 'refers');
    assert.equal(linkEffect('숙박비는 1박 100,000원으로 한다.'), 'fixed');
    assert.equal(linkEffect('「관세법」에 따라 수입신고수리일부터 3년간 관리한다.'), 'mixed');
    assert.equal(linkEffect('「저작권법」의 보호를 받는 저서'), 'unknown');
  });

  await check('5. 2026-12-10 계약 시행령 개정: 7개 조문, 조항마다 다른 시행일', async () => {
    const result = await ask(index, { lawName: DECREE, amendment: 'latest' });
    assert.deepEqual(labels(result.matches), ['WISE캠퍼스 구매규정 제21조', 'WISE캠퍼스 구매규정 제23조', 'WISE캠퍼스 구매규정 제9조', '구매규정 제10조', '구매규정 제19조', '재무회계규정 제45조', '재무회계규정 제48조']);
    assert.deepEqual([result.counts.rules, result.counts.ruleArticles], [3, 7]);
    const bond = result.matches.find(match => match.lawArticle === '제37조' && match.ruleParagraph === 4);
    assert.deepEqual(bond.effective, [{ unit: '제3항 각 호 외의 부분 단서', date: '2027-01-01' }]);
    assert.deepEqual([bond.sameParagraph, bond.change, bond.checkPoint], [true, 'content', '제3항: 단서가 새로 생김']);
    const other = result.matches.find(match => match.lawArticle === '제37조' && match.ruleParagraph === 1);
    assert.equal(other.sameParagraph, false);
    const direct = result.matches.find(match => match.lawArticle === '제26조');
    assert.deepEqual(direct.effective, [{ unit: '그 밖의 개정 부분', date: '2026-12-10' }, { unit: '제1항제5호차목', date: '2027-01-01' }]);
    assert.deepEqual(result.matches.find(match => match.lawArticle === '제30조').effective, [{ unit: null, date: '2026-12-10' }]);
    assert.deepEqual(result.amendments[0].effectiveDates, ['2026-12-10', '2027-01-01']);
    const text = formatRulesByLaw(result, { today: TODAY });
    assert.match(text, /재무회계규정 제48조④ ← 제37조③/); assert.match(text, /같은 조, 다른 항/); assert.match(text, /근거 상태: partial/);
  });
  await check('6. 2025-12-30 개정: 10개 조문이 모두 명칭 정리로 한 줄', async () => {
    const result = await ask(index, { lawName: DECREE, amendment: '280803' }, server({ override: (tool, params) => { if (params.jo) throw new Error('인용하지 않은 조문을 더 읽음'); } }));
    assert.equal(result.counts.ruleArticles, 10);
    assert(result.matches.every(match => match.change === 'naming' && match.priority === 'reference'));
    const text = formatRulesByLaw(result, { today: TODAY });
    assert.equal(text.split('\n').filter(line => /제26조/.test(line)).length, 1);
    assert.equal(impact.onlyNames('기획재정부장관이 정하는 3일', '재정경제부장관이 정하는 5일'), false);
    assert.equal(impact.onlyNames('특허청이 정한다', '지식재산처가 정한다'), true);
  });
  await check('7. 2026-05-12 개정 5개, 05-19 개정 4개 조문. 05-19는 보통', async () => {
    const first = await ask(index, { lawName: DECREE, amendment: '285979' }), second = await ask(index, { lawName: DECREE, amendment: '285893' });
    assert.equal(first.counts.ruleArticles, 5); assert.equal(second.counts.ruleArticles, 4);
    assert(second.matches.every(match => match.change === 'wording' && match.priority === 'normal' && match.effective[0].date === '2026-06-03'));
  });
  await check('8. 2026-12-22 공포 소득세법: 2027·2028·2029년 시행예정이 모두 나옴', async () => {
    const rules = [...RULES, { lawId: 900, historyId: 9001, title: '가상 강사료 지침', code: '', revisedAt: '', blocks: [{ article: '제3조', supplementary: false, supplementaryHeading: null, content: '### 제3조(원천징수)\n강사료는 「소득세법」 제21조와 제37조제5항에 따른다.' }] }];
    const result = await ask(await buildLawLinks({ corpus: corpusOf(rules), tools: server() }), { lawName: '소득세법', amendment: 'pending' });
    assert.deepEqual(result.amendments.map(entry => entry.effectiveDates), [['2027-01-01', '2028-01-01', '2029-01-01']]);
    assert.deepEqual(result.matches.map(match => [match.lawArticle, match.effective.at(-1).date]).sort(), [['제21조', '2027-01-01'], ['제37조', '2029-01-01']]);
    // get_rule_upper_laws: the listing shows none of 소득세법's own, so the full list is asked for.
    const client = { callTool: async ({ name }) => ({ content: [{ type: 'text', text: saved(name === 'search_law' ? 'search_law_sodeuk' : 'bulk_sodeuk') }] }) };
    const now = new Date('2026-12-26T03:00:00Z');
    const [plain] = (await inspectLaws([{ name: '소득세법' }], { client, now })).laws;
    assert.deepEqual(plain.identity.pendingAmendments, []);
    const [full] = (await inspectLaws([{ name: '소득세법' }], { client, now, completePending: true })).laws;
    assert.equal(full.identity.pendingAmendments.length, 8);
    assert.deepEqual(full.identity.pendingAmendments.find(item => item.promulgatedAt === '2026-12-22'), { kind: '일부개정', promulgatedAt: '2026-12-22', effectiveAt: '2027-01-01', effectiveDates: ['2027-01-01', '2028-01-01', '2029-01-01'] });
  });

  await check('고등교육법 2026-03-10 개정: 자체평가 규정이 인용한 제11조의2가 제11조의3으로 옮겨진 것을 찾음', async () => {
    const result = await ask(index, { lawName: '고등교육법', amendment: 'pending' });
    const moved = result.matches.find(match => match.lawArticle === '제11조의2');
    assert.deepEqual([moved.rule.title, moved.ruleArticle, moved.change, moved.movedTo, moved.priority], ['WISE캠퍼스 자체평가 규정', '제1조', 'moved', '제11조의3', 'high']);
    // The move is in force; only the new 제11조의2 waits for 2027-03-11.
    assert.deepEqual(moved.effective, [{ unit: '제11조의3(으)로 옮김', date: '2026-09-11' }, { unit: '새 제11조의2', date: '2027-03-11' }]);
    assert.match(moved.checkPoint, /평가 등.*제11조의3.*기숙사비/);
    assert.equal(result.counts.matches, 1);
  });
  await check('사립학교법 2026-08-04 개정: 정관과 강사 시행세칙이 함께 나옴', async () => {
    const result = await ask(index, { lawName: '사립학교법', amendment: 'latest' });
    assert.deepEqual(labels(result.matches), ['WISE캠퍼스 강사 인사규정 시행세칙 제30조', '학교법인 동국대학교 정관 제62조', '학교법인 동국대학교 정관 제66조의2']);
    assert(result.matches.every(match => match.effective[0].date === '2026-10-02'));
    const since = await ask(index, { lawName: '고등교육법', amendment: '2026-03-01' }, server({ override: (tool, params) => (tool === 'compare_old_new' && !['283883'].includes(params.mst) ? saved('compare_missing') : undefined) }));
    assert(since.matches.some(match => match.movedTo === '제11조의3'));
    assert(since.amendments.some(entry => entry.status === 'no_comparison'));
    assert.equal(since.coverage.amendmentsComplete, false);
  });

  await check('9. 법령 서버 실패·41개 이상 조문·중간 중단: 확인 못 함으로 남기고 다음에 다시 찾음', async () => {
    const down = server({ override: () => { throw Object.assign(new Error('down'), { code: 'LEGAL_TIMEOUT' }); } });
    await assert.rejects(ask(index, { lawName: DECREE, amendment: 'latest' }, down), error => error.code === 'AMENDMENT_LOOKUP_FAILED' && /개정이 없다는 뜻이 아니/.test(error.message));
    // Article 65 lies past the 40 printed ones: it is asked for by itself.
    const rules = [{ lawId: 901, historyId: 9010, title: '가상 계약 지침', code: '', revisedAt: '', blocks: [{ article: '제2조', supplementary: false, supplementaryHeading: null, content: `### 제2조(대가)\n대가 지급은 「${DECREE}」 제65조에 따른다.` }] }];
    const far = await buildLawLinks({ corpus: corpusOf(rules), tools: server() });
    const one = `법령명: ${DECREE}\n개정구분: 타법개정\n구법 공포일: 20251001\n신법 공포일: 20251230\n\n---\n신구법 대조\n---\n\n\n---\n제65조\n---\n\n[개정 전]\n제65조(갑) 기획재정부령으로 정한다.\n\n[개정 후]\n제65조(갑) 재정경제부령으로 정한다.\n`;
    const read = await ask(far, { lawName: DECREE, amendment: '280803' }, server({ override: (tool, params) => (params.jo === '제65조' ? one : undefined) }));
    assert.deepEqual(read.matches.map(match => [match.lawArticle, match.change]), [['제65조', 'naming']]);
    const lost = await ask(far, { lawName: DECREE, amendment: '280803' }, server({ override: (tool, params) => { if (params.jo) throw new Error('x'); } }));
    assert.deepEqual([lost.matches[0].change, lost.matches[0].priority, lost.amendments[0].unreadArticles], ['unread', 'high', ['제65조']]);
    // Watch: a failed law keeps its old record and is found on the next run.
    const only = { index, today: TODAY, laws: [DECREE] };
    const base = await checkLawUpdates({ ...only, today: '2026-07-01', tools: server({ listed: { ...LISTED, [DECREE]: ['002652', '285893', '2026-06-03', []] } }) });
    assert.equal(base.report.amendments.length, 0);
    const failed = await checkLawUpdates({ ...only, state: base.state, tools: server({ override: tool => { if (tool === 'compare_old_new') throw new Error('x'); } }) });
    assert.deepEqual(failed.report.unconfirmed.map(law => law.name), [DECREE]);
    assert.match(formatLawUpdates(failed.report), /확인 못 한 법령 1개: 국가를 당사자로 하는 계약에 관한 법률 시행령/);
    assert.deepEqual(failed.state.laws['002652'].retry.map(item => [item.mst, item.status]), [['292671', 'new']]);
    const next = await checkLawUpdates({ ...only, state: failed.state, tools: server() });
    assert.deepEqual(next.report.amendments.map(entry => [entry.mst, entry.status]), [['292671', 'new']]);
    assert.equal(next.report.counts.ruleArticles, 7);
  });
  await check('10. 두 점검 사이에 개정이 2번 있으면 둘 다 나옴', async () => {
    const before = await checkLawUpdates({ index, today: '2026-04-01', laws: [DECREE], tools: server({ listed: { ...LISTED, [DECREE]: ['002652', '280803', '2026-01-02', []] } }) });
    const after = await checkLawUpdates({ index, today: '2026-06-10', laws: [DECREE], state: before.state, tools: server({ listed: { ...LISTED, [DECREE]: ['002652', '285893', '2026-06-03', []] }, override: tool => (tool === 'search_historical_law' ? saved('historical_002652').replace(/시행: 2027[\s\S]*?(?=시행: 2026\.06\.03)/, '') : undefined) }) });
    assert.deepEqual(after.report.amendments.map(entry => entry.mst).sort(), ['285893', '285979']);
    assert.deepEqual(after.report.amendments.map(entry => impact.countArticles(entry.matches)).sort(), [4, 5]);
  });
  await check('점검: 첫 실행은 시행 전 개정 한 장, 같은 개정은 한 번만, 시행 30일 전에 한 번 더', async () => {
    const first = await checkLawUpdates({ index, tools: server(), today: TODAY });
    assert.equal(first.report.first, true);
    const text = formatLawUpdates(first.report);
    assert.match(text, /첫 점검/); assert.match(text, /자체평가 규정 제1조 ← 제11조의2/); assert.match(text, /재무회계규정 제48조④ ← 제37조③/);
    assert(!/사립학교법/.test(text.split('■').slice(1).join('')), '이미 시행이 끝난 개정은 첫 목록에 없음');
    const second = await checkLawUpdates({ index, tools: server(), today: '2027-01-02', state: first.state });
    assert.equal(second.report.amendments.length, 0);
    const third = await checkLawUpdates({ index, tools: server(), today: '2027-02-20', state: second.state });
    assert.deepEqual(third.report.amendments.map(entry => [entry.lawName, entry.mst, entry.status]), [['고등교육법', '283883', 'reminder']]);
    assert.match(formatLawUpdates(third.report), /시행 임박/);
    const fourth = await checkLawUpdates({ index, tools: server(), today: '2027-02-27', state: third.state });
    assert.equal(fourth.report.amendments.length, 0);
    const since = await checkLawUpdates({ index, tools: server({ override: (tool, params) => (tool === 'search_historical_law' && params.lawName !== DECREE && params.lawName !== '고등교육법' ? (() => { throw new Error('x'); })() : undefined) }), today: TODAY, since: '2026-05-01', laws: [DECREE] });
    assert.deepEqual(since.report.amendments.map(entry => entry.mst).sort(), ['285893', '285979', '292671']);
  });
  await check('기록 파일: 저장·읽기, 깨진 기록은 첫 실행으로 보지 않음', () => {
    const file = path.join(root, 'state', 'law-watch.json');
    assert.equal(loadState(file).updatedAt, null);
    saveState(file, { version: 1, updatedAt: TODAY, laws: { a: {} } });
    assert.equal(loadState(file).updatedAt, TODAY);
    fs.writeFileSync(file, '{');
    assert.throws(() => loadState(file), /이전 기록을 읽을 수 없습니다/);
  });

  await check('법령 이름 확인: 약칭은 법령 서버로, 다른 법령의 개정 번호와 없는 법령은 거절', async () => {
    const search = '검색 결과 (총 1건):\n\n📍 정확매칭 (1건):\n1. 국가를 당사자로 하는 계약에 관한 법률 시행령 [현행]\n   - 법령ID: 002652\n   - MST: 292671\n   - 공포일: 20261210 / 시행일: 20261210\n   - 구분: 대통령령\n';
    const short = await ask(index, { lawName: '국가계약법 시행령', article: '제37조' }, server({ override: tool => (tool === 'search_law' ? search : undefined) }));
    assert.deepEqual([short.law.name, short.law.askedAs, short.counts.matches], [DECREE, '국가계약법 시행령', 2]);
    await assert.rejects(ask(index, { lawName: '고등교육법', amendment: '292671' }), { code: 'INVALID_ARGUMENT' });
    const none = '[NOT_FOUND] 검색 결과가 없습니다.';
    await assert.rejects(ask(index, { lawName: '없는가상법', amendment: 'latest' }, server({ override: tool => (tool === 'search_law' ? none : undefined) })), { code: 'LAW_NOT_CONFIRMED' });
    const unknown = await ask(index, { lawName: '없는가상법' }, server({ override: tool => (tool === 'search_law' ? none : undefined) }));
    assert.equal(unknown.counts.matches, 0);
    assert.match(formatRulesByLaw(unknown, { today: TODAY }), /인용·확인된 연결에서는 찾지 못했습니다/);
    for (const [value, type] of [['latest', 'latest'], ['pending', 'pending'], ['292671', 'mst'], ['2026-01-01', 'since']]) assert.equal(parseAmendment(value).type, type);
    for (const value of ['2026-13-01', '2026-02-30', '최신', '26']) assert.equal(parseAmendment(value), false);
  });
  await check('주제 연결표: 후보는 쓰지 않고, 담당자가 확인한 줄만 근거를 달아 나옴', () => {
    assert.deepEqual(confirmedTopics(), []);
    const row = { law: '소득세법 시행령', lawArticles: ['제12조'], rule: '여비규정', ruleArticle: null, reason: '비과세', type: '세무 처리', status: '확인됨', confirmedBy: '재무팀 담당', confirmedAt: '2027-01-05' };
    assert.equal(confirmedTopics({ links: [row, { ...row, status: '후보' }, { ...row, confirmedAt: null }, { ...row, status: '사용 안 함' }] }).length, 1);
    const [link] = topicLinks([row], { lawId: '003956', name: '소득세법 시행령' }, [{ lawId: 184, historyId: 1, title: '여비규정' }]);
    assert.deepEqual([link.basis, link.rule.lawId, link.lawArticle, link.topic.confirmedAt], ['topic', 184, '제12조', '2027-01-05']);
  });
  await check('법령 서버 답 읽기: 표시 형식이 바뀌면 빈 결과로 답하지 않음', () => {
    const mixed = watch.parseBulk(saved('bulk_mixed'), ['없는법령이름시험법', '사립학교법', '소득세법 시행규칙']);
    assert.deepEqual([mixed.byQuery.get('사립학교법').lawId, mixed.byQuery.get('소득세법 시행규칙').pending.length, mixed.notFound], ['000888', 5, ['없는법령이름시험법']]);
    const missing = watch.parseBulk(bulk(['사립학교법']), ['사립학교법', '민법']);
    assert.deepEqual(missing.unanswered, ['민법']);
    for (const read of [watch.parseBulk, watch.parseComparison, watch.parseLawInfo, watch.parseHistory]) assert.throws(() => read('점검 중입니다'));
    assert.equal(watch.parseComparison(saved('compare_292829_jo1')).unchanged, '제1조');
    assert.equal(watch.parseComparison(saved('compare_280803')).omitted.length, 21);
    assert.throws(() => watch.parseComparison(saved('compare_280803').replace(/제65조, 제66조, /, '')), { code: 'LEGAL_COMPARISON_INCOMPLETE' });
    assert.deepEqual(watch.parseHistory(saved('historical_000899')).versions[1].effectiveDates, ['2026-09-11', '2027-03-11']);
    const unit = watch.parseUnit('제37조제3항 각 호 외의 부분 단서');
    assert.deepEqual([unit.article, unit.paragraph, unit.proviso, unit.whole], ['제37조', 3, true, false]);
  });
  await check('법령 도구 호출: 안쪽 도구별로 캐시하고, 실패한 답은 남기지 않음', async () => {
    const calls = [], kept = new Map();
    const cache = async (category, key, ttl, load) => { if (!kept.has(key)) kept.set(key, await load()); return kept.get(key); };
    let fail = true;
    const client = { callTool: async request => { calls.push(request.arguments.tool_name); return fail ? { isError: true, content: [{ type: 'text', text: '오류: 일시 장애' }] } : { content: [{ type: 'text', text: saved('compare_285893') }] }; } };
    const tools = legalTools({ client, cache });
    await assert.rejects(tools('compare_old_new', { mst: '285893' }), { code: 'LEGAL_LOOKUP_FAILED' });
    fail = false;
    await tools('compare_old_new', { mst: '285893' }); await tools('compare_old_new', { mst: '285893' }); await tools('unknown_tool', { mst: '1' }); await tools('unknown_tool', { mst: '1' });
    assert.deepEqual(calls, ['compare_old_new', 'compare_old_new', 'unknown_tool', 'unknown_tool']);
  });

  await check('도구 호출: 법령 연결 없이도 인용은 찾고, 개정 조회는 연결 안내, 입력 검사', async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createServer({ profile: 'rules' }).connect(a);
    const client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(b);
    const tool = (await client.listTools()).tools.find(item => item.name === 'find_rules_by_law');
    assert.deepEqual([tool.inputSchema.required, tool.annotations.readOnlyHint], [['law_name'], true]);
    assert(!/재무|계약|구매/.test(tool.description), '전교용 설명');
    const call = async args => (await client.callTool({ name: 'find_rules_by_law', arguments: args })).structuredContent;
    assert.equal((await call({ law_name: '고등교육법' })).error.code, 'INDEX_UNAVAILABLE');
    const dir = path.join(root, 'dongguk-rule-mcp', 'v2', 'public');
    saveCorpus(dir, CORPUS); saveLawLinks(dir, index);
    fs.mkdirSync(path.join(dir, 'catalog'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'catalog', 'all.json'), JSON.stringify(RULES.map(rule => (rule.title === '등록금심의위원회규정' ? { ...rule, historyId: 99999 } : rule))));
    const found = await call({ law_name: '고등교육법', article: '11조의2' });
    assert.deepEqual(found.data.matches.map(match => [match.rule.title, match.ruleVersion]), [['WISE캠퍼스 자체평가 규정', 'current']]);
    assert.equal(found.data.evidenceStatus, 'partial');
    const all = await call({ law_name: '사립학교법', limit: 3 });
    assert.deepEqual([all.data.matches.length, all.data.nextOffset], [3, 3]);
    const rest = await call({ law_name: '사립학교법', offset: 3 });
    assert.equal(rest.data.matches.length + 3, all.data.counts.matches);
    assert((await call({ law_name: '고등교육법' })).data.matches.some(match => match.ruleVersion === 'revised_since_index'));
    // offset stops at 500: the last page that can be asked for says so instead of pointing past it.
    const many = { ...index, links: Array.from({ length: 560 }, () => index.links.find(link => link.law.name === '사립학교법')) };
    const pageAt = async offset => { const data = await findRulesByLaw({ lawName: '사립학교법', limit: 50, offset }, { index: many, today: TODAY }); return [data.matches.length, data.nextOffset, data.offsetLimitReached, /offset은 500까지/.test(formatRulesByLaw(data, { today: TODAY }))]; };
    assert.deepEqual(await pageAt(450), [50, 500, undefined, false]);
    assert.deepEqual(await pageAt(500), [50, null, true, true]);
    assert.equal((await call({ law_name: '고등교육법', amendment: 'latest' })).error.code, 'LAW_LINK_NOT_CONFIGURED');
    for (const args of [{ law_name: ' ' }, { law_name: '민법', article: '부칙 제1조' }, { law_name: '민법', amendment: '어제' }, { law_name: '민법', include_topics: 'maybe' }]) assert.equal((await call(args)).error.code, 'INVALID_ARGUMENT', JSON.stringify(args));
    assert.equal(networkCalls, 0);
    await client.close();
  });
  // --- cases from the independent review ---
  const own = (mst, promulgatedAt, effectiveAt, article, title) => ({
    compare: `신구법 대조:\n\n법령명: 가상법\n개정구분: 일부개정\n구법 공포일: 20200101\n신법 공포일: ${promulgatedAt.replace(/-/g, '')}\n\n---\n신구법 대조\n---\n\n\n---\n${article}\n---\n\n[개정 전]\n${article}(${title}) 3일 이내에 신고한다.\n\n[개정 후]\n${article}(${title}) 5일 이내에 신고한다.\n`,
    info: `법령 기본정보: 가상법 (법률, 법령ID 009999, MST ${mst})\n공포: ${promulgatedAt} 제1호 (일부개정) · 시행: ${effectiveAt}\n`,
  });
  const ownRule = (extra = {}) => ({ lawId: 7, historyId: 70, title: '가상규정', code: '', revisedAt: '2020.01.01', blocks: [{ article: '제3조', supplementary: false, supplementaryHeading: null, content: '### 제3조(신고)\n신고는 「가상법」 제5조에 따른다.' }], ...extra });
  const ownLaws = {
    1100: own('1100', '2020-01-01', '2020-01-01', '제9조', '갑'), 1200: own('1200', '2026-12-20', '2027-01-05', '제5조', '신고'),
  };
  const historyRow = ([mst, promulgatedAt, effectiveAt]) => `시행: ${effectiveAt.replace(/-/g, '.')} | 일부개정\n   공포: ${promulgatedAt.replace(/-/g, '.')} (제1호)\n   MST: ${mst}\n`;
  const ownServer = ({ current, pending = [], versions = [], fail = () => false }) => async (tool, params) => {
    if (fail(tool, params)) throw Object.assign(new Error('x'), { code: 'LEGAL_TIMEOUT' });
    if (tool === 'search_law_bulk') return bulk(params.queries, { 가상법: ['009999', ...current, pending] });
    if (tool === 'search_historical_law') return `가상법 연혁 (법령ID 009999)\n\n${versions.map(historyRow).join('\n')}`;
    return ownLaws[params.mst][tool === 'compare_old_new' ? 'compare' : 'info'];
  };
  const ownIndex = await buildLawLinks({ corpus: corpusOf([ownRule()]), tools: ownServer({ current: ['1100', '2020-01-01'] }) });
  const VERSIONS = [['1200', '2026-12-20', '2027-01-05'], ['1100', '2020-01-01', '2020-01-01']];
  const later = ownServer({ current: ['1200', '2027-01-05'], versions: VERSIONS });

  await check('첫 점검에서 못 본 법령은 그날부터의 개정을 다음 점검에서 찾음', async () => {
    const down = await checkLawUpdates({ index: ownIndex, today: '2026-12-01', tools: ownServer({ current: ['1100', '2020-01-01'], fail: () => true }) });
    assert.deepEqual(down.state.waiting, { '009999': '2026-12-01' });
    assert.match(formatLawUpdates(down.report), /확인한 범위에서는 다시 볼 규정이 없습니다. 다만 법령 1개는/);
    const found = await checkLawUpdates({ index: ownIndex, today: '2027-01-10', state: down.state, tools: later });
    assert.deepEqual([found.report.amendments.map(entry => [entry.mst, entry.status]), found.report.counts.ruleArticles, found.state.waiting], [[['1200', 'new']], 1, {}]);
    // Not cited at the first run, cited now: read from the previous run on.
    const late = await checkLawUpdates({ index: ownIndex, today: '2027-01-10', state: { ...down.state, waiting: {}, updatedAt: '2026-12-01' }, tools: later });
    assert.deepEqual(late.report.amendments.map(entry => entry.mst), ['1200']);
  });
  await check('--since는 기록이 있어도 적용되고, 끝내지 못하면 다음 점검에서 이어 봄', async () => {
    const first = await checkLawUpdates({ index: ownIndex, today: '2027-01-10', tools: later });
    assert.equal(first.report.amendments.length, 0);
    const since = await checkLawUpdates({ index: ownIndex, today: '2027-01-10', since: '2026-12-01', state: first.state, tools: later });
    assert.deepEqual(since.report.amendments.map(entry => entry.mst), ['1200']);
    const broken = await checkLawUpdates({ index: ownIndex, today: '2027-01-10', since: '2026-12-01', state: first.state, tools: ownServer({ current: ['1200', '2027-01-05'], versions: VERSIONS, fail: tool => tool === 'compare_old_new' }) });
    assert.match(formatLawUpdates(broken.report), /다만 법령 1개는/);
    const resumed = await checkLawUpdates({ index: ownIndex, today: '2027-01-17', state: broken.state, tools: later });
    assert.equal(resumed.report.counts.ruleArticles, 1);
  });
  await check('첫 점검 전에 시행된 개정은, 현행 표시가 옛 개정으로 되돌아가도 새 개정이 아님', async () => {
    ownLaws[1150] = own('1150', '2026-03-10', '2026-09-11', '제9조', '갑'); ownLaws[1160] = own('1160', '2026-05-19', '2026-06-03', '제5조', '신고');
    const versions = [['1200', '2026-12-20', '2027-01-05'], ['1160', '2026-05-19', '2026-06-03'], ['1150', '2026-03-10', '2026-09-11'], ['1100', '2020-01-01', '2020-01-01']];
    const first = await checkLawUpdates({ index: ownIndex, today: '2026-10-01', tools: ownServer({ current: ['1150', '2026-09-11'], versions }) });
    const second = await checkLawUpdates({ index: ownIndex, today: '2027-01-10', state: first.state, tools: ownServer({ current: ['1200', '2027-01-05'], versions }) });
    assert.deepEqual(second.report.amendments.map(entry => entry.mst), ['1200']);
  });
  await check('법령 서버가 답하지 않은 재색인은 이미 확인한 법령 번호를 지우지 않음', async () => {
    const old = { ...ownIndex, names: Object.fromEntries(Object.entries(ownIndex.names).map(([key, item]) => [key, { ...item, checkedAt: '2026-01-01T00:00:00.000Z' }])) };
    for (const tools of [undefined, async () => { throw new Error('x'); }]) {
      const again = await buildLawLinks({ corpus: corpusOf([ownRule()]), previous: old, tools });
      assert.deepEqual([again.links.length, again.coverage.namesToRecheck], [1, 1]);
    }
  });
  await check('조문이 하나도 없는 대조 답은 "바뀐 조문 없음"으로 보지 않음', async () => {
    const head = ownLaws[1200].compare.split('---')[0];
    assert.equal(watch.parseComparison(head).available, false);
    assert.throws(() => watch.parseComparison(`${head}\n[UNCONFIRMED] 자료를 끝까지 보지 못했습니다.`));
    ownLaws[1300] = { compare: head, info: ownLaws[1200].info.replace('1200', '1300') };
    const result = await ask(ownIndex, { lawName: '가상법', amendment: '1300' }, later);
    assert.deepEqual([result.amendments[0].status, result.coverage.amendmentsComplete], ['no_comparison', false]);
  });
  await check('조문·호·목마다 다른 시행일은 빠짐없이 적음', () => {
    const before = '제12조(비과세)\n① 다음과 같다.\n3. 다음 소득\n머. 식사\n1) 월 10만원\n2) 월 20만원', after = before.replace('10만원', '15만원').replace('20만원', '25만원');
    const item = impact.compareArticle({ article: '제12조', before, after });
    const unit = (raw, date) => ({ ...watch.parseUnit(raw), date });
    const dates = units => impact.effectiveOf(item, { effectiveAt: '2027-01-01', units }).map(row => row.date);
    assert.deepEqual(dates([unit('제12조제1항제3호머목1)', '2028-01-01')]), ['2027-01-01', '2028-01-01']);
    assert.deepEqual(dates([unit('제12조', '2027-06-01'), unit('제12조제1항제3호머목2)', '2028-01-01')]), ['2027-06-01', '2028-01-01']);
    assert.deepEqual(dates([unit('제12조제1항제3호머목', '2028-01-01')]), ['2028-01-01']);
  });
  await check('시행 전 개정을 물으면 이미 시행된 부분은 빼고 그 수를 알림', async () => {
    const rules = [...RULES, ownRule({ title: '가상 학칙', blocks: [{ article: '제3조', supplementary: false, supplementaryHeading: null, content: '### 제3조(평가)\n「고등교육법」 제11조의3에 따른다.' }] })];
    const wider = await buildLawLinks({ corpus: corpusOf(rules), tools: server() });
    const pending = await ask(wider, { lawName: '고등교육법', amendment: 'pending' });
    assert.deepEqual([pending.counts.matches, pending.amendments.find(entry => entry.mst === '283883').alreadyInForce], [1, 1]);
    assert.equal((await ask(wider, { lawName: '고등교육법', amendment: '283883' })).counts.matches, 2);
  });
  await check('두 번째 검토: 못 읽은 개정만 다시 나오고, 되돌아온 현행·짧은 이름·범위 인용을 놓치지 않음', async () => {
    const run = (options) => checkLawUpdates({ index: ownIndex, ...options });
    // 1. Only the unreadable amendment comes again, not the whole law.
    const versions = [['1210', '2027-01-04', '2027-01-06'], ...VERSIONS];
    ownLaws[1210] = own('1210', '2027-01-04', '2027-01-06', '제5조', '신고');
    const base = await run({ today: '2026-12-01', tools: ownServer({ current: ['1100', '2020-01-01'] }) });
    const bad = ownServer({ current: ['1210', '2027-01-06'], versions, fail: (tool, params) => tool === 'compare_old_new' && params.mst === '1200' });
    const one = await run({ today: '2027-01-10', state: base.state, tools: bad }), two = await run({ today: '2027-01-17', state: one.state, tools: bad });
    assert.deepEqual(one.report.amendments.map(entry => entry.mst).sort(), ['1200', '1210']);
    assert.deepEqual(two.report.amendments.map(entry => [entry.mst, entry.detail, entry.retried]), [['1200', 'unread', true]]);
    const good = await run({ today: '2027-01-24', state: two.state, tools: ownServer({ current: ['1210', '2027-01-06'], versions }) });
    assert.deepEqual([good.report.counts.ruleArticles, good.state.laws['009999'].retry], [1, undefined]);
    // 2. Between two runs a new version came and the current one went back to the older number.
    ownLaws[1220] = own('1220', '2027-03-04', '2027-03-04', '제5조', '신고');
    const back = [['1220', '2027-03-04', '2027-03-04'], ['1150', '2026-03-10', '2027-03-11'], ['1150', '2026-03-10', '2026-09-11'], ['1100', '2020-01-01', '2020-01-01']];
    const early = await run({ today: '2027-03-01', tools: ownServer({ current: ['1150', '2026-09-11'], pending: ['일부개정 시행예정 2027-03-11 (MST 1150, 2026-03-10 공포)'], versions: back.slice(1) }) });
    const after = await run({ today: '2027-03-12', state: early.state, tools: ownServer({ current: ['1150', '2027-03-11'], versions: back }) });
    assert.deepEqual(after.report.amendments.map(entry => [entry.mst, entry.status]), [['1220', 'new']]);
    // 3. --since does not call an old amendment new, and says when the history was cut.
    const cut = async (tool, params) => { const text = await ownServer({ current: ['1200', '2027-01-05'], versions: VERSIONS.slice(0, 1).concat([['1160', '2026-05-19', '2026-06-03']]) })(tool, params); return tool === 'search_historical_law' ? text.replace('009999)', '009999, 조회된 2개 버전, 전체 141개 중 최근 2개 표시)') : text; };
    const seen = await run({ today: '2027-01-10', tools: later }), old = await run({ today: '2027-01-10', since: '2020-01-01', state: seen.state, tools: cut });
    assert(old.report.amendments.every(entry => entry.status === 'baseline'));
    assert.deepEqual(old.report.unconfirmed.map(law => law.code), ['HISTORY_CUT']);
    const asked = await ask(ownIndex, { lawName: '가상법', amendment: '2020-01-01' }, cut);
    assert.deepEqual([asked.historyCut, asked.coverage.amendmentsComplete], [true, false]);
    // 4. A failed bulk lookup and a "not found" for a short name keep the confirmed id.
    const names = Object.fromEntries(Object.entries(ownIndex.names).map(([key, item]) => [key, { ...item, checkedAt: '2026-01-01T00:00:00.000Z' }]));
    const kept = await buildLawLinks({ corpus: corpusOf([ownRule()]), previous: { ...ownIndex, names }, tools: async () => { throw new Error('x'); }, inspectLaws: async () => ({ laws: [{ identity: { status: 'not_found' } }] }) });
    assert.equal(kept.links.length, 1);
    // 5. The range survives a plain citation of its first article in the same paragraph.
    const both = await buildLawLinks({ corpus: corpusOf([ownRule({ blocks: [{ article: '제3조', supplementary: false, supplementaryHeading: null, content: '### 제3조(신고)\n「가상법」 제5조에 따르고, 그 밖에는 「가상법」 제5조부터 제9조까지에 따른다.' }] })]) });
    for (const article of ['제7조', '제9조']) assert.equal((await ask(both, { lawName: '가상법', article }, null)).counts.ruleArticles, 1);
    // 6. "None" is not said above the lines that name some.
    const naming = await ask(index, { lawName: DECREE, amendment: '280803' });
    const report = { ...one.report, unconfirmed: [], counts: { ...one.report.counts, ruleArticles: 0 }, amendments: [{ ...one.report.amendments[0], detail: undefined, matches: naming.matches }] };
    assert.match(formatLawUpdates(report), /새로 다시 볼 규정은 없습니다. 참고할 것만/);
  });
  await check('개정 공포 뒤 고친 규정은 이미 반영됐는지 먼저 확인하라고 알림', async () => {
    const revised = await buildLawLinks({ corpus: corpusOf([ownRule({ revisedAt: '2027.01.03' })]), tools: later });
    const result = await ask(revised, { lawName: '가상법', amendment: '1200' }, later);
    assert.equal(result.matches[0].revisedAfter, '2027-01-03');
    assert.match(formatRulesByLaw(result, { today: TODAY }), /이미 반영됐는지 먼저 확인/);
  });
  await check('다른 법령의 개정 번호는 조문 인용이 없어도 거절하고, 범위 인용은 한 번만 셈', async () => {
    const bare = await buildLawLinks({ corpus: corpusOf([ownRule({ blocks: [{ article: '제3조', supplementary: false, supplementaryHeading: null, content: '### 제3조(신고)\n「고등교육법」을 따른다.' }] })]), tools: server() });
    await assert.rejects(ask(bare, { lawName: '고등교육법', amendment: '292829' }), { code: 'INVALID_ARGUMENT' });
    const ranged = await buildLawLinks({ corpus: corpusOf([ownRule({ blocks: [{ article: '제3조', supplementary: false, supplementaryHeading: null, content: '### 제3조(신고)\n「가상법」 제5조부터 제9조까지에 따른다.' }] })]) });
    for (const article of ['제5조', '제7조', '제9조']) assert.equal((await ask(ranged, { lawName: '가상법', article }, null)).counts.matches, 1);
  });
  await check('담당자가 확인한 주제 연결의 법령은 인용한 규정이 없어도 점검함', async () => {
    const topics = [{ law: '가상법', lawArticles: ['제5조'], rule: '여비규정', ruleArticle: null, reason: '비과세', type: '세무', status: '확인됨', confirmedBy: '담당', confirmedAt: '2026-01-05' }];
    const none = await buildLawLinks({ corpus: corpusOf([]) }), catalog = [{ lawId: 184, historyId: 1, title: '여비규정' }];
    const seen = await checkLawUpdates({ index: none, topics, catalog, today: '2027-01-10', since: '2026-12-01', tools: later });
    assert.equal(seen.report.counts.ruleArticles, 1);
    const lost = await checkLawUpdates({ index: none, topics, catalog, today: '2027-01-10', tools: async () => { throw new Error('x'); } });
    assert.deepEqual(lost.report.unconfirmed.map(law => law.name), ['가상법']);
    assert.match(formatLawUpdates(lost.report), /법령 1개 가운데 0개의 개정 목록/);
    // The id was unknown then; the day is kept under the name.
    const down = async () => { throw new Error('x'); };
    const first = await checkLawUpdates({ index: none, topics, catalog, today: '2026-12-01', tools: down });
    const second = await checkLawUpdates({ index: none, topics, catalog, today: '2026-12-22', state: first.state, tools: down });
    const third = await checkLawUpdates({ index: none, topics, catalog, today: '2027-01-10', state: second.state, tools: later });
    assert.deepEqual([third.report.counts.ruleArticles, third.state.waiting], [1, {}]);
  });
  await check('점검 스크립트: 법령 연결이 없으면 알리고 멈춤, 게시 기능 없음', () => {
    const run = args => spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'law-updates.js'), ...args], { encoding: 'utf8', env: { ...process.env, XDG_CACHE_HOME: root } });
    const off = run([]);
    assert.equal(off.status, 1); assert.match(off.stderr, /법령 연결을 꺼 두었습니다/);
    assert.match(run(['--post']).stderr, /알 수 없는 옵션: --post/);
  });
  assert(citedLaws(index).find(law => law.name === DECREE).rules === 3);
  await check('옛 법령 서버가 조문을 잘못 붙인 신구 대조는 읽지 못함으로 답하고 저장하지 않음', async () => {
    const row = (label, before, after) => `\n---\n${label}\n---\n\n[개정 전]\n${before}\n\n[개정 후]\n${after}\n\n`;
    const answer = rows => `법령명: 고등교육법\n개정구분: 일부개정\n구법 공포일: 20260519\n신법 공포일: 20261216\n\n---\n신구법 대조\n---\n\n${rows}`;
    // korean-law-mcp 4.15.6 labels 제34조제5항제1호 by the article that the item mentions.
    const wrong = answer(row('제34조', '제34조(학생의 선발방법) ⑤ (생  략)', '제34조(학생의 선발방법) ⑤ 다음 각 호') + row('제2조', '<신  설>', '1. 제2조제1호의 부정행위를 한 사람: 10년'));
    const numbered = answer(row('제34조', '제34조(학생의 선발방법) ⑤ (생  략)', '제34조(학생의 선발방법) ⑤ 다음 각 호') + row('조문 2', '<신  설>', '1. 부정행위를 한 사람: 10년'));
    const right = answer(row('제34조', '제34조(학생의 선발방법) ⑤ (생  략)', '제34조(학생의 선발방법) ⑤ 다음 각 호\n1. 제2조제1호의 부정행위를 한 사람: 10년'));
    for (const text of [wrong, numbered, answer(row('제2조', '제2조제1호에 따른 학교', '제2조제1호에 따른 대학'))]) assert.throws(() => watch.parseComparison(text), { code: 'LEGAL_COMPARISON_UNLABELED' });
    assert.deepEqual(watch.parseComparison(right).articles.map(x => x.article), ['제34조']);
    const chapter = answer(row('조문 1', '제3장 (생  략)', '제3장 학생') + row('제34조', '제34조(학생의 선발방법) (생  략)', '제34조(학생의 선발방법) 개정'));
    assert.deepEqual(watch.parseComparison(chapter).articles.map(x => x.article), ['제34조']);
    // The unread answer is asked again, and the corrected one is then kept.
    const stored = new Map();
    const cache = async (category, key, ttl, load) => { if (!stored.has(key)) stored.set(key, await load()); return stored.get(key); };
    let text = wrong, calls = 0;
    const tools = legalTools({ cache, client: { callTool: async ({ arguments: { tool_name: tool } }) => { calls++; return { content: [{ type: 'text', text: tool === 'compare_old_new' ? text : '[NOT_FOUND] 도구 없음' }] }; } } });
    const load = () => watch.loadAmendment(tools, { mst: '292779', lawName: '고등교육법', needInfo: () => false });
    await assert.rejects(load, { code: 'LEGAL_COMPARISON_UNLABELED' });
    assert.equal(stored.size, 0);
    text = right;
    assert.equal((await load()).articles.length, 1);
    await load();
    assert.equal(calls, 2);
  });
  await check('옛 이름으로 물으면 현행 이름과 함께 입력한 이름을 보여 줌', async () => {
    const index = { corpusBuiltAt: null, coverage: { rules: 1, failedRules: [], unresolved: 0, unread: 0 }, unresolved: [], links: [{
      law: { lawId: '001619', name: '예비군법', citedAs: '향토예비군설치법' }, lawArticle: '제3조', lawParagraphs: [], basis: 'citation', effect: 'refers', excerpt: '향토예비군설치법 제3조',
      rule: { lawId: 1, historyId: 1, title: '취업규칙' }, ruleArticle: '제41조', ruleParagraph: null }] };
    const result = await findRulesByLaw({ lawName: '향토예비군 설치법' }, { index, today: TODAY });
    assert.deepEqual([result.law.name, result.law.askedAs, result.counts.rules], ['예비군법', '향토예비군 설치법', 1]);
    assert.match(formatRulesByLaw(result, { today: TODAY }), /입력한 이름: 향토예비군 설치법/);
  });
  console.log(`📊 법령에서 규정 찾기·개정 점검 검증: ${passed}개 통과`);
}
main().then(() => process.exit(0)).catch(error => { console.error(error); process.exitCode = 1; }).finally(() => fs.rmSync(root, { recursive: true, force: true }));

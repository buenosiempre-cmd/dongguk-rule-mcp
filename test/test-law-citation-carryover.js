// Short names carried across articles, citations reported as unread, and the citation count script. Offline.
'use strict';
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-carryover-'));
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
const { createResolver, extractReferences, extractRuleReferences } = require('../src/references.js');
const { planLaws } = require('../src/upper-laws.js');
const { CLASSES, parseCsv, splitRule } = require('../scripts/measure-law-citations.js');
const CASES = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'law-citation-carryover.json'), 'utf8'));

let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`  ✅ ${name}`); }
const OPTIONS = { includeUnnumberedLaws: true };
const DECREE = '국가를 당사자로 하는 계약에 관한 법률 시행령';
const read = (blocks, catalog = []) => extractRuleReferences(blocks.map(b => (typeof b === 'string' ? { content: b } : b)), createResolver(catalog), OPTIONS);
const laws = result => result.flatMap((x, i) => x.references.filter(y => y.scope === 'external_law').map(y => [i + 1, y.name, y.article || '', (y.paragraphs || [y.paragraph]).filter(Boolean).join(',')].join('|')));
const gaps = result => result.flatMap((x, i) => x.gaps.map(y => [i + 1, y.text, y.reason].join('|')));
const byArticle = result => Object.fromEntries(result.map(x => [x.block.article, [...new Set(x.references.filter(y => y.scope === 'external_law' && y.article).map(y => `${y.name} ${y.article}`))].sort()]));

// Sentences from the current public rules (재무회계규정 2026.3.18., 구매규정 2026.11.10., 공익신고 규정 2026.3.13.).
const REAL = {
  재무회계규정: [
    ['제45조', '① 예정가격이 「국가를 당사자로 하는 계약에 관한 법률 시행령」(이하 " 시행령"이라 한다) 제26조제1항제5호에 따른 금액을 초과하는 계약은 일반경쟁 입찰에 따라야 한다.\n② 시행령 제23조제1항제1호·제6호·제9호 또는 제10호에 해당하거나 동조 제3항에 따라 수의계약으로 할 수 있는 경우에는 지명경쟁입찰로 할 수 있다.'],
    ['제48조', '① 입찰보증금의 금액·납부방법 등에 관해서는 시행령 제37조제1항 및 제2항의 규정을 준용한다.\n② 계약보증금의 금액·납부방법 등에 관해서는 시행령 제50조제1항부터 제3항까지 및 제7항의 규정을 준용한다.\n③ 계약이행의 보증방법 등에 관해서는 시행령 제52조제1항의 규정을 준용한다.'],
    ['제50조', '② 다만, 시행령 제56조제2호 또는 제3호에 해당하는 경우에는 검사조서의 작성을 생략할 수 있다.'],
  ],
  구매규정: [
    ['제10조', '① 추정가격이 「국가를 당사자로 하는 계약에 관한 법률 시행령」(이하 "시행령"이라 한다) 제26조제1항제5호가목에 따른 금액을 초과하는'],
    ['제22조', '이때 예정가격의 결정방법은 시행령 제8조와 제9조의 기준을 준용한다.'],
    ['제27조', '공사의 하자담보책임기간 및 하자보수보증금에 관한 사항은 시행령 제60조 및 제62조의 규정에 따른다.'],
  ],
  WISE구매규정: [
    ['제21조', '다만, “국가를 당사자로 하는 계약에 관한 법률 시행령” 제30조 제1항 각 호의 1에 해당하는 경우에는'],
    ['제26조', '공사의 하자담보책임기간 및 하자 보수 보증금에 관한 사항은 “국가를 당사자로 하는 계약에 관한 법률 시행령” 제60조 및 제62조의 규정을 따른다.'],
  ],
  공익신고규정: [
    ['제1조', '이 규정은 「공익신고자보호법」(이하 "법"이라 한다) 및 동법 시행령(이하 "시행령"이라 한다)에 따라 동국대학교(이하 "본교"라 한다)에 신고되는 공익신고의'],
    ['제2조', '  1. 침해하는 행위로서 법 제2조제1호에 따른 행위를 말한다.\n    다. 그 밖에 시행령 제3조의2에서 정하는 사람'],
    ['제16조', '③ 공익신고 담당부서는 법 제15조를 위반하여 공익신고등을 이유로'],
    ['제18조', '  1. 법 제12조를 위반하여\n  2. 법 제13조에 따른\n  3. 법 제14조에 따른\n  4. 법 제15조를 위반하여\n  5. 법 제16조에 따른\n  6. 법 제17조에 따른\n  7. 법 제22조에 따른'],
    ['제19조', '총장은 시행령 제29조에 따른 공익신고에 관한 사무를 수행하기 위하여 불가피한 경우 개인정보보호법 시행령 제19조 제1호에 따른 주민등록번호, 같은 조 제2호에 따른 여권번호'],
  ],
};
const EXPECTED = {
  재무회계규정: { 제45조: [23, 26], 제48조: [37, 50, 52], 제50조: [56] },
  구매규정: { 제10조: [26], 제22조: [8, 9], 제27조: [60, 62] },
  WISE구매규정: { 제21조: [30], 제26조: [60, 62] },
};

const article = (no, title, body) => `### ${no}(${title})\n${body}`;
const CATALOG = [
  { lawId: 1, historyId: 10, title: '가상회계규정', code: '1', revisedAt: '2026.03.18' },
  { lawId: 2, historyId: 20, title: '가상약칭규정', code: '2', revisedAt: '2026.03.18' },
  { lawId: 3, historyId: 30, title: '가상범위규정', code: '3', revisedAt: '2026.03.18' },
];
const CONTENT = {
  '1_10': [article('제45조', '계약의 원칙', `「${DECREE}」(이하 "시행령"이라 한다) 제26조에 따른다.`), article('제48조', '보증금', REAL.재무회계규정[1][1]), '## 부칙 (2026.3.18.)', article('제1조', '시행일', '이 규정은 공포한 날부터 시행한다.')].join('\n\n'),
  '2_20': article('제1조', '근거', '총장은 시행령 제3조에 따른다.'),
  '3_30': article('제1조', '근거', `「${DECREE}」 제41조부터 제45조까지 준용한다.`),
};

async function main() {
  await check('부록 A 시험 자료', async () => {
    assert.equal(CASES.length, 20);
    for (const { id, why, blocks, catalog = [], refs, gaps: unread, pending = [] } of CASES) {
      const result = read(blocks, catalog);
      assert.deepEqual(laws(result).sort(), [...refs].sort(), `${id} ${why}`);
      assert.deepEqual(gaps(result).sort(), [...unread].sort(), `${id} ${why}: 못 읽은 인용`);
      assert.deepEqual(result.flatMap((x, i) => x.references.filter(y => y.nameVerificationRequired).map(y => `${i + 1}|${y.name}`)), pending, `${id} ${why}: 이름 확인 필요`);
    }
  });
  await check('현행 규정 문장: 계약 규정 3개와 공익신고 규정', async () => {
    for (const [title, expected] of Object.entries(EXPECTED)) {
      const result = read(REAL[title].map(([no, content]) => ({ article: no, content })));
      assert.deepEqual(byArticle(result), Object.fromEntries(Object.entries(expected).map(([no, list]) => [no, list.map(n => `${DECREE} 제${n}조`).sort()])), title);
      assert.deepEqual(gaps(result), [], title);
    }
    const report = read(REAL.공익신고규정.map(([no, content]) => ({ article: no, content })));
    const act = n => `공익신고자보호법 제${n}조`;
    assert.deepEqual(byArticle(report), { 제1조: [], 제2조: ['공익신고자보호법 시행령 제3조의2', act(2)], 제16조: [act(15)], 제18조: [12, 13, 14, 15, 16, 17, 22].map(act), 제19조: ['개인정보보호법 시행령 제19조', '공익신고자보호법 시행령 제29조'] });
    assert(!report.some(x => x.references.some(y => /담당부서/.test(y.name))));
  });
  await check('조·항 표시: paragraphs, articleRange, 약칭 상태', async () => {
    const [first, second] = read([`「${DECREE}」(이하 "시행령"이라 한다) 제41조부터 제45조까지`, '시행령 제50조제1항부터 제3항까지 및 제7항']);
    assert.deepEqual(first.references.map(x => x.articleRange), [{ from: '제41조', to: '제45조' }, { from: '제41조', to: '제45조' }]);
    const [item] = second.references;
    assert.deepEqual([item.paragraph, item.paragraphs, item.resolutionStatus], ['제1항', ['제1항', '제2항', '제3항', '제7항'], 'inherited_abbreviation']);
    assert.deepEqual(gaps(read([`「${DECREE}」 제41조부터 제42조까지`])), []);
    assert.deepEqual(planLaws([{ ...item, sourceLocation: { article: '제2조' } }], { title: '가상규정' }).laws[0].citedBy[0].paragraphs, item.paragraphs);
  });
  await check('교내 규정을 가리키는 말은 법령으로도 못 읽은 인용으로도 세지 않음', async () => {
    const result = read(['「사학기관 재무ㆍ회계 규칙」(이하 "규칙"이라 한다)에 따른다.', '이 규칙 제5조와 이 시행규칙 제6조에 따른다.', '「취업규칙」(이하 "취업규칙"이라 한다)에 따른다. 취업규칙 제7조에 따른다.'], [{ lawId: 9, title: '취업규칙' }]);
    assert.deepEqual([laws(result), gaps(result)], [[], []]);
    assert(result[2].references.some(x => x.scope === 'dongguk_rule' && x.article === '제7조'));
  });
  await check('extractReferences는 배열을 돌려주고 조문 하나만 읽음', async () => {
    const list = extractReferences('총장은 시행령 제3조와 「사립학교법」 제29조에 따른다.', createResolver([]));
    assert(Array.isArray(list));
    assert.deepEqual(list.map(x => [x.name, x.article]), [['사립학교법', '제29조']]);
  });
  await check('약칭을 다시 정의하면 앞 뜻으로 잇지 않음', async () => {
    const first = '「가나법」(이하 "법"이라 한다)에 따른다.';
    for (const [text, wanted, unread] of [
      ['「다라법」(이하 “법”이라고 한다) 제2조. 법 제3조', ['2|다라법|제2조|', '2|다라법|제3조|'], []],
      ['「다라법」(이하 이 장에서 "법"이라 한다). 법 제3조', ['2|다라법||'], ['2|법 제3조|UNDEFINED_ABBREVIATION']],
      ['「다라법」(2020.1.1. 개정)(이하 "법"이라 한다). 법 제3조', ['2|다라법||'], ['2|법 제3조|UNDEFINED_ABBREVIATION']],
      ['「마바법」 제2조제1항(이하 "법"이라 한다). 법 제3조', ['2|마바법|제2조|제1항'], ['2|법 제3조|UNDEFINED_ABBREVIATION']],
      ['“다라법”(이하 "법"이라 한다)에 따른다. 법 제3조', ['2|다라법||', '2|다라법|제3조|'], []],
    ]) {
      const result = read([first, text]);
      assert.deepEqual([laws(result).filter(x => x.startsWith('2')), gaps(result)], [wanted, unread], text);
    }
    const decree = read(['「고등교육법」 제2조, 사립학교법 제5조 및 동법 시행령(이하 "시행령"이라 한다) 제3조', '시행령 제9조']);
    assert.deepEqual(laws(decree).filter(x => /시행령/.test(x)), ['1|사립학교법 시행령|제3조|', '2|사립학교법 시행령|제9조|']);
  });
  await check('두 번째 검토에서 나온 약칭·이름 경계', async () => {
    const official = '산업교육진흥 및 산학연협력촉진에 관한 법률';
    assert.deepEqual(laws(read([`「${official}」(이하 "산학협력법"이라 한다) 및 같은 법 시행령(이하 "시행령"이라 한다)`, '시행령 제6조'])).slice(-1), [`2|${official} 시행령|제6조|`]);
    assert.deepEqual(laws(read(['「교육기본법」 제3조, 사립학교법에 따라 동법 시행령(이하 "시행령"이라 한다)', '시행령 제6조'])).slice(-1), ['2|사립학교법 시행령|제6조|']);
    for (const text of ['「고등교육법」(법률 제1호, 이하 "법"이라 한다) 제3조. 법 제5조', '「고등교육법」(이하 법이라 한다) 제3조. 법 제5조', '「고등교육법」을 이하 "법"이라 한다. 법 제5조']) {
      const result = read(['「근로기준법」(이하 "법"이라 한다)', text]);
      assert(!laws(result).some(x => /^2\|근로기준법/.test(x)), text);
      assert(laws(result).includes('2|고등교육법|제5조|') || gaps(result).includes('2|법 제5조|UNDEFINED_ABBREVIATION'), text);
    }
    for (const text of ['“고등교육법 및 사립학교법” 제5조', '""연구개발성과"란 "특허법" 제5조', '‘사립학교법’ 제5조']) {
      const result = read([text]);
      assert.deepEqual([laws(result), gaps(result).length], [[], 1], text);
    }
    // WISE캠퍼스 LMO 규정 제2조, 기록물관리에 관한 규정 제2조, 산학협력단 정관 제4조.
    const defined = read(['「가나법」(이하 "법"이라 한다)', '“유전자변형생물체”란 법 제2조', '"전문요원"(이하 "전문요원"이라 한다)이란 법 제41조', '대학과 법 제37조, 국문학과 법 제38조']);
    assert.deepEqual([laws(defined).slice(1), gaps(defined).length], [['2|가나법|제2조|', '3|가나법|제41조|', '4|가나법|제37조|'], 1]);
    const nouns = read(['「가나법」(이하 "법"이라 한다)', '도로 법 제5조, 평가 법 제7조. 총장이 법 제8조']);
    assert.deepEqual([laws(nouns).slice(1), gaps(nouns).length], [['2|가나법|제8조|'], 2]);
  });
  await check('교내 규정·보통 낱말을 법령으로 잇지 않고, 못 이은 말은 알림', async () => {
    const own = read(['「사립학교법 시행규칙」(이하 "시행규칙"이라 한다)', '교원업적평가 시행규칙 제5조, 장학제도 시행규칙 제6조. 총장은 시행규칙 제8조'], [{ lawId: 9, title: '교원업적평가시행규칙' }]);
    assert.deepEqual(laws(own).slice(1), ['2|사립학교법 시행규칙|제8조|']);
    assert(own[1].references.some(x => x.scope === 'dongguk_rule' && x.article === '제5조'));
    assert.deepEqual(gaps(own), ['2|시행규칙 제6조|AMBIGUOUS_REFERENCE']);
    for (const text of ['“한글 맞춤법”에 따라 적는다.', '"교원"이란 고등교육법 "직원"']) assert.deepEqual(read([text])[0].references, [], text);
    assert.deepEqual(gaps(read(['동법 제4조, 같은법 제5조'])), ['1|동법 제4조|AMBIGUOUS_REFERENCE', '1|같은법 제5조|AMBIGUOUS_REFERENCE']);
    const linked = read(['「가나법」(이하 "법"이라 한다)', '유출등으로 인한 법 제39조, 또한 법 제3조, 이에 의해 법 제4조, 이를 위해 법 제5조, 준용하되 법 제6조 ※ 법 제7조']);
    assert.deepEqual([laws(linked).slice(1), gaps(linked)], [[39, 3, 4, 5, 6, 7].map(n => `2|가나법|제${n}조|`), []]);
  });
  await check('조문 제목이 끼거나 긴 목록도 끝까지 읽음', async () => {
    assert.deepEqual(laws(read(['「사립학교법」 제55조(복무) 및 제56조'])), ['1|사립학교법|제55조|', '1|사립학교법|제56조|']);
    assert.equal(laws(read([`「가나법」 ${Array.from({ length: 60 }, (_, i) => `제${i + 1}조`).join(', ')}`])).length, 60);
    assert.deepEqual(laws(read(['“민법” 제750조와 「가나법」 제3조제1항, 동조 제2항 및 제3항'])).sort(), ['1|가나법|제3조|제1항', '1|가나법|제3조|제2항,제3항', '1|민법|제750조|']);
  });
  await check('긴 입력을 1초 안에 처리', async () => {
    for (const unit of ['제1조 동조 제2항 ', '시행령 제1조 ', '「가법」(이하 "법"이라 한다) 법 제3조 ', '" 법', '법 제1조부터 ', '(이하 "법" ', '사립학교법 ', '제1조(가) 및 ', '이하 ', '사립학교법” ']) {
      const text = `「${DECREE}」(이하 "시행령"이라 한다) ` + unit.repeat(Math.floor(20000 / unit.length)), started = Date.now();
      read([text]);
      assert(Date.now() - started < 1000, `${JSON.stringify(unit)} ${Date.now() - started}ms`);
    }
  });

  const dir = path.join(root, 'dongguk-rule-mcp', 'v2', 'public');
  const seed = (category, key, data) => { fs.mkdirSync(path.join(dir, category), { recursive: true }); fs.writeFileSync(path.join(dir, category, `${key}.json`), JSON.stringify(data)); };
  seed('catalog', 'all', CATALOG);
  for (const rule of CATALOG) seed('history', String(rule.lawId), [{ historyId: rule.historyId, revisedAt: rule.revisedAt }]);
  for (const [key, markdown] of Object.entries(CONTENT)) seed('content-v4', key, { title: CATALOG.find(x => `${x.lawId}_${x.historyId}` === key).title, markdown });
  const server = createServer({ profile: 'rules' }), client = new Client({ name: 'carryover', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  const call = async (name, args) => { const result = await client.callTool({ name, arguments: args }); return { ...result.structuredContent, text: result.content[0].text }; };
  try {
    await check('조문 하나만 조회해도 다른 조문의 약칭 정의를 적용', async () => {
      const one = await call('get_rule_references', { law_id: 1, article: 48 });
      assert.deepEqual([...new Set(one.data.references.map(x => x.article))], ['제37조', '제50조', '제52조']);
      assert(one.data.references.every(x => x.sourceLocation.article === '제48조'));
      assert.deepEqual([one.data.coverage.outgoing.complete, one.data.evidenceStatus, one.data.unresolvedCitations], [true, 'retrieved', undefined]);
      const upper = await call('get_rule_upper_laws', { law_id: 1, article: 48 });
      assert.deepEqual(upper.data.laws.map(x => [x.lawName, x.articles.map(y => y.article)]), [[DECREE, ['제37조', '제50조', '제52조']]]);
      assert(!upper.data.incompleteReasons.includes('CITATION_UNRESOLVED'));
      assert.equal((await call('get_rule_references', { law_id: 1, article: 99 })).error.code, 'NOT_FOUND');
    });
    await check('못 읽은 인용이 있으면 두 도구 모두 partial', async () => {
      for (const [id, expression, reason] of [[2, '시행령 제3조', 'UNDEFINED_ABBREVIATION'], [3, '제41조부터 제45조까지', 'RANGE_NOT_EXPANDED']]) {
        const refs = await call('get_rule_references', { law_id: id });
        assert.deepEqual([refs.data.coverage.outgoing.complete, refs.data.evidenceStatus, refs.data.unresolvedCount], [false, 'partial', 1]);
        assert.deepEqual([refs.data.unresolvedCitations[0].text, refs.data.unresolvedCitations[0].reason, refs.data.unresolvedCitations[0].sourceLocation.article], [expression, reason, '제1조']);
        assert.match(refs.text, /읽지 못했거나 확인이 덜 된 인용 1건/);
        const upper = await call('get_rule_upper_laws', { law_id: id });
        assert(upper.data.incompleteReasons.includes('CITATION_UNRESOLVED'));
        assert.deepEqual([upper.data.evidenceStatus, upper.data.unresolvedCount, upper.data.unresolvedCitations[0].text], ['partial', 1, expression]);
      }
      const incoming = await call('get_rule_references', { law_id: 2, direction: 'incoming' });
      assert.deepEqual([incoming.data.coverage.outgoing, incoming.data.unresolvedCitations], [null, undefined]);
    });
    assert.equal(networkCalls, 0);
  } finally { await client.close(); await server.close(); }

  // 정관시행세칙 제21조, 직제규정 제40조, WISE캠퍼스 장비심의위원회 규정 제2조 (current public rules).
  await check('낫표 없는 임용령·"…에 관한 규정"·공포번호를 붙인 이름은 확인이 필요한 법령으로 읽음', () => {
    const catalog = [{ lawId: 1, title: '교직원 임용령', historyId: 1 }, { lawId: 2, title: '학생 상벌에 관한 규정', historyId: 2 }];
    const named = text => read([text], catalog)[0].references.filter(x => x.nameVerificationRequired).map(x => [x.name, x.nameCandidate, x.article, x.paragraph].filter(Boolean).join('|'));
    assert.deepEqual(named('최저승진소요연한은 지방공무원 임용령 제33조 규정에서 정한바에 따른다.'), ['지방공무원 임용령|제33조']);
    assert.deepEqual(named('병역법 제57조 제2항 및 학생군사교육실시령(대통령령 제20740호)에 따라'), ['학생군사교육실시령']);
    assert.deepEqual(named('  3. 국가연구개발사업의 관리 등에 관한 규정 제25조 9항'), ['국가연구개발사업의 관리 등에 관한 규정|제25조|제9항']);
    for (const text of ['교직원 임용령 제3조', '학생 상벌에 관한 규정 제5조', '이 규정 제5조', '본 규칙 제2조', '동 요령 제3조', '행동강령 제5조', '취업규칙 제50조']) assert.deepEqual(named(text), [], text);
  });
  await check('인용 비율 측정: 구분, 부칙 분리, 이름 확인, 덮어쓰기 거부', async () => {
    const block = (no, content, supplementary = false) => ({ article: no, supplementary, supplementaryHeading: supplementary ? '## 부칙' : null, content: no ? `### ${no}(제목)\n${content}` : content });
    const rule = (lawId, title, blocks, outside = '') => ({ lawId, historyId: lawId, title, code: '', revisedAt: '2026.01.01', blocks, outside });
    const rules = [
      rule(1, '가상회계규정', [block('제1조', `「${DECREE}」(이하 "시행령"이라 한다) 제26조`), block('제2조', '시행령 제37조제1항 및 제2항을 준용한다.'), block('제1조', '시행령 제26조는 시행일부터 적용한다.', true)]),
      rule(2, '가상신고규정', [block('제1조', '「공익신고자보호법」(이하 "법"이라 한다)에 따른다.'), block('제2조', '담당부서는 법 제15조를 위반한')]),
      rule(3, '가상물품규정', [block('제1조', '「사학기관 재무ㆍ회계 규칙에 대한 특례규칙」 제34조')]),
      rule(4, '가상약칭규정', [block('제1조', '총장은 시행령 제3조에 따른다.')]),
      rule(5, '가상일반규정', [block('제1조', '관계 법령에 따른다.')]),
      rule(6, '가상부칙규정', [block('제1조', '절차를 정한다.')], '## 부칙\n근로기준법 제2조'),
      rule(7, '가상내규', [block(null, '여비는 실비로 한다.\n## 부칙\n소득세법 제12조')]),
    ];
    const corpus = path.join(root, 'corpus.json'), out = path.join(root, 'out'), script = path.join(__dirname, '..', 'scripts', 'measure-law-citations.js');
    fs.writeFileSync(corpus, JSON.stringify({ version: 1, contentVersion: 4, builtAt: '2026-12-26T00:00:00.000Z', catalogTotal: 8, rules, failed: [{ lawId: 8, title: '가상실패규정', code: 'FETCH_FAILED' }] }));
    const run = args => execFileSync(process.execPath, [script, '--corpus', corpus, ...args], { encoding: 'utf8' });
    run(['--out', out]);
    const column = (dirName, name, header) => { const [head, ...rows] = parseCsv(fs.readFileSync(path.join(dirName, name), 'utf8')); return rows.map(row => row[head.indexOf(header)]); };
    assert.deepEqual(column(out, 'rules.csv', '구분(고친 뒤)'), [CLASSES[0], CLASSES[0], CLASSES[2], CLASSES[3], CLASSES[4], CLASSES[5], CLASSES[5], CLASSES[6]]);
    assert.deepEqual(column(out, 'rules.csv', '부칙 구분(고친 뒤)').slice(5, 7), [CLASSES[0], CLASSES[0]]);
    assert.match(fs.readFileSync(path.join(out, 'summary.md'), 'utf8'), /8개 중 \*\*2개\(25\.0%\)/);
    assert.deepEqual(splitRule(rules[6]).body.map(x => x.content.trim()), ['여비는 실비로 한다.']);
    // 이름 확인을 마치면 특례규칙은 법령으로, 확인 못 한 이름은 확인 안 된 이름으로 옮긴다.
    const verdicts = { [DECREE]: '법령', 공익신고자보호법: '확인 못 함', '사학기관 재무ㆍ회계 규칙에 대한 특례규칙': '법령', 근로기준법: '법령', 소득세법: '법령' };
    const checked = path.join(root, 'names.csv');
    fs.writeFileSync(checked, ['이름,넓혀 본 이름,나온 규정 수,나온 규정 번호,확인 결과,정식 이름', ...Object.entries(verdicts).map(([name, verdict]) => `${name},,1,1,${verdict},`)].join('\n'));
    const second = path.join(root, 'out2'), third = path.join(root, 'out3');
    run(['--out', second, '--names', checked]); run(['--out', third, '--names', checked]);
    assert.deepEqual(column(second, 'rules.csv', '구분(이름 확인 후)').slice(0, 3), [CLASSES[0], CLASSES[2], CLASSES[0]]);
    for (const name of fs.readdirSync(second)) assert.equal(fs.readFileSync(path.join(second, name), 'utf8'), fs.readFileSync(path.join(third, name), 'utf8'), name);
    // 줄임 이름은 정식 이름으로 묶고, 법령이 아니라고 확인된 이름은 숫자에서 뺀다.
    const small = path.join(root, 'small.json'), named = path.join(root, 'named.csv');
    fs.writeFileSync(small, JSON.stringify({ version: 1, contentVersion: 4, rules: [
      rule(1, '운영세칙', [block('제1조', '「사립학교법」 제5조')]), rule(2, '운영세칙', [block('제1조', '「사학법」 제5조, 「사립학교법」 제5조')]),
      rule(3, '가상작문규정', [block('제1조', '「글짓기법」 제3조')]), rule(4, '가상위임규정', [block('제1조', '「운영세칙」 제3조')]),
    ], failed: [] }));
    fs.writeFileSync(named, '\ufeff"이름","넓혀 본 이름","나온 규정 수","나온 규정 번호","확인 결과","정식 이름"\r\n"사학법","","1","2","법령","사립학교법"\r\n"사립학교법","","2","1 2","법령",""\r\n"글짓기법","","1","3","법령 아님",""\r\n');
    const smallOut = path.join(root, 'out4');
    execFileSync(process.execPath, [script, '--corpus', small, '--names', named, '--out', smallOut]);
    assert.deepEqual(column(smallOut, 'laws.csv', '법령명').filter(x => x !== '운영세칙'), ['사립학교법']);
    assert.equal(column(smallOut, 'laws.csv', '인용 조문 수')[0], '2');
    assert.deepEqual(column(smallOut, 'rules.csv', '인용 조문 수').slice(0, 3), ['1', '1', '0']);
    assert.deepEqual(column(smallOut, 'rules.csv', '구분(이름 확인 후)'), [CLASSES[0], CLASSES[0], CLASSES[5], CLASSES[2]]);
    assert(column(smallOut, 'names.csv', '정식 이름').includes('사립학교법'));
    const again = spawnSync(process.execPath, [script, '--corpus', corpus, '--out', out], { encoding: 'utf8' });
    assert.equal(again.status, 1); assert.match(again.stderr, /덮어쓰지 않습니다/);
  });
  await check('낫표 안의 "동 법 시행령"은 바로 앞 법령으로 읽고, 앞 법령이 없으면 못 읽은 인용으로 알림', () => {
    const one = text => { const result = read([text]); return [laws(result), gaps(result).map(x => x.split('|').slice(1).join('|'))]; };
    assert.deepEqual(one('「사립학교법」 제1조, 고등교육법 제3조 및 「같은 법 시행령」 제2조'), [['1|사립학교법|제1조|', '1|고등교육법|제3조|', '1|고등교육법 시행령|제2조|'], []]);
    assert.deepEqual(one('「고등교육법」 및 「동법」 시행령 제5조'), [['1|고등교육법||', '1|고등교육법 시행령|제5조|'], []]);
    assert.deepEqual(one('「사립학교법」 제1조 및 「동법」 제5조'), [['1|사립학교법|제1조|', '1|사립학교법|제5조|'], []]);
    assert.deepEqual(one('「고등교육법」 제2조 및 “동법 시행령” 제3조'), [['1|고등교육법|제2조|', '1|고등교육법 시행령|제3조|'], []]);
    assert.deepEqual(one('「고등교육법」과 「동 법 시행령」(이하 "영"이라 한다)에 따라 정한다. 영 제3조제2항을 따른다.'), [['1|고등교육법||', '1|고등교육법 시행령||', '1|고등교육법 시행령|제3조|제2항'], []]);
    // The nearest law wins, however it is written.
    const last = text => { const [names, missed] = one(text); assert.deepEqual(missed, [], text); return names.pop().slice(2); };
    const CONTRACT = '국가를 당사자로 하는 계약에 관한 법률';
    assert.equal(last(`「사립학교법」 제5조, ${CONTRACT} 제7조 및 「같은 법 시행령」 제26조`), `${CONTRACT} 시행령|제26조|`);
    // An unquoted name without an article stays to be verified, and so does its decree.
    const [unverified] = read([`${CONTRACT} 및 「같은 법 시행령」 제26조에 따른다.`]);
    assert.deepEqual(unverified.references.map(x => [x.name, x.article, x.nameVerificationRequired]), [[CONTRACT, null, true], [`${CONTRACT} 시행령`, '제26조', true]]);
    assert.equal(last('「고등교육법」(이하 "법"이라 한다) 제1조, 「사립학교법」 제5조, 법 제3조와 「동 법 시행령」 제4조'), '고등교육법 시행령|제4조|');
    assert.equal(last('「사립학교법」 제5조, 고등교육법시행령 제2조 및 「동 법」 제3조'), '고등교육법|제3조|');
    assert.equal(last('「사립학교법」 제5조, 고등교육법이나 「동 법 시행령」 제3조'), '고등교육법 시행령|제3조|');
    assert.equal(last('「고등교육법」 제2조 및 "동법 시행령"(이하 "영"이라 한다) 제3조'), '고등교육법 시행령|제3조|');
    assert.equal(last('이 규정(이하 "규정"이라 한다)은 「사립학교법」 제5조, 규정 제3조 및 「동 법」 제7조를 따른다.'), '사립학교법|제7조|');
    assert.deepEqual(one('「동 법 시행령」 제5조를 따른다.'), [[], ['「동 법 시행령」 제5조|AMBIGUOUS_REFERENCE']]);
  });
  await check('앞 단어까지가 이름인 법령: 상가건물 임대차보호법, 향토예비군 설치법, 노동조합 및 노동관계조정법', () => {
    const names = text => extractReferences(text, createResolver([]), OPTIONS).map(x => `${x.name}|${x.article || ''}`);
    // 구매규정 제4조, 대학직장예비군연대 운영규정 제2조, 노동조합 규약 제55조.
    assert.deepEqual(names('가. 복지매장 등 부동산 임대차 계약으로서 상가건물 임대차보호법에서 정한 계약갱신요구기간 내에서의 연장계약인 경우'), ['상가건물 임대차보호법|']);
    assert.deepEqual(names('향토예비군 설치법 제3조 및 동법 시행령 제5조에 의하여 대학총장 직속으로 직장예비군연대를 편성·운영한다.'), ['향토예비군 설치법|제3조', '향토예비군 설치법 시행령|제5조']);
    assert.deepEqual(names('① 조합은 노동조합 및 노동관계조정법 제28조에 의한 해산사유가 발생하였을 경우에는 해산한다.'), ['노동조합 및 노동관계조정법|제28조']);
    // The words before are taken only when they are that law's own name.
    assert.deepEqual(names('근로기준법 제2조 및 노동관계조정법 제28조'), ['근로기준법|제2조', '노동관계조정법|제28조']);
    assert.deepEqual(names('임대차보호법 제3조 및 설치법 제2조'), ['임대차보호법|제3조', '설치법|제2조']);
  });
  console.log(`📊 약칭 이어받기·못 읽은 인용·인용 비율 측정 검증: ${passed}개 통과`);
}
main().catch(error => { console.error(error); process.exitCode = 1; }).finally(() => fs.rmSync(root, { recursive: true, force: true }));

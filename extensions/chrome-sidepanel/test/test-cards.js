'use strict';

const assert = require('node:assert/strict');
const cards = require('../lib/cards');
const parse = require('../lib/parse');
const fixtures = require('./fixtures/tool-results-20261202.json');

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log(`  ok ${label}`);
}

const clone = value => JSON.parse(JSON.stringify(value));
const squash = value => String(value).replace(/#{1,6}[ \t]+/g, '').replace(/\s+/g, '');

// Every string the server sent, with the spaces taken out.
function corpusOf(data) {
  const parts = [];
  (function walk(value) {
    if (typeof value === 'string') parts.push(value);
    else if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === 'object') Object.values(value).forEach(walk);
  })(data);
  return squash(parts.join('\u0001'));
}

const itemsOf = model => model.sections.filter(section => section.kind === 'items').flatMap(section => section.items);
const sectionTitled = (model, start) => model.sections.find(section => section.title.startsWith(start));

// The long text on a card: quotes, signals, old and new text, article text.
function quotedText(model) {
  const out = [];
  for (const section of model.sections) {
    if (section.kind === 'items') for (const item of section.items) out.push(...item.quotes.map(quote => quote.text), ...item.signals.map(signal => signal.text));
    if (section.kind === 'diff') for (const item of section.items) out.push(item.before, item.after);
    if (section.kind === 'prose') out.push(section.text);
    if (section.kind === 'outline') out.push(...section.items.map(item => item.text));
  }
  return out.filter(Boolean);
}

function linksOf(model) {
  const urls = [model.sourceUrl, ...model.actions.filter(action => action.kind === 'link').map(action => action.url)];
  for (const item of itemsOf(model)) if (item.link) urls.push(item.link.url);
  return urls.filter(Boolean);
}

const TOOL_OF = {
  upper_cited: 'get_rule_upper_laws', upper_none: 'get_rule_upper_laws', references: 'get_rule_references', history: 'list_rule_history',
  versions: 'compare_rule_versions', verify: 'verify_rule_citations', applicable: 'applicable_rule', updates_since: 'check_rule_updates',
  updates_first: 'check_rule_updates', updates_changed: 'check_rule_updates', updates_same: 'check_rule_updates', toc: 'get_rule_toc',
  service: 'get_service_info', titles: 'search_rule',
};
const build = (key, context) => cards.build(TOOL_OF[key], fixtures[key].data, context);

check('시험 자료는 서버가 실제로 돌려준 응답이다', () => {
  for (const [key, tool] of Object.entries(TOOL_OF)) {
    assert.equal(fixtures[key].tool, tool, key);
    assert.equal(fixtures[key].ok, true, key);
  }
});

check('상위 법령: 대표 질문의 재무회계규정은 인용 법령 6건이 카드와 요약에 나온다', () => {
  const data = fixtures.upper_cited.data;
  const model = build('upper_cited');
  assert.equal(model.heading, '재무회계규정 — 상위 법령');
  assert.equal(model.empty, '');
  const section = sectionTitled(model, '규정이 인용한 법령');
  assert.equal(section.title, '규정이 인용한 법령 (6건)');
  assert.equal(section.items.length, data.laws.filter(law => law.relation === 'cited').length);
  section.items.forEach((item, index) => {
    const law = data.laws[index];
    // 법령명은 현행 이름, 옛 이름을 인용했으면 "옛 이름 → 현행 이름".
    assert.ok(item.title === law.identity.name || item.title === `${law.lawName} → ${law.identity.name}`, item.title);
    // 종류와 현행 여부.
    assert.deepEqual(item.badges.map(badge => badge.text), [law.identity.kind, cards.WORDS.IDENTITY[law.identity.status]]);
    // 인용한 교내 조문.
    const where = item.lines.find(line => line.label === '인용한 교내 조문');
    assert.deepEqual(where.text.split(', '), [...new Set(law.citedBy.map(entry => entry.ruleArticle))]);
    // 인용 조문과 그 현행 상태.
    const cited = item.lines.find(line => line.label === '인용 조문(현행 상태)');
    assert.equal(Boolean(cited), law.articles.length > 0, item.title);
    for (const article of law.articles) assert.ok(cited.text.includes(`${article.article}(${article.title}) 있음`), cited.text);
    // 법령 원문 링크.
    assert.equal(item.link.text, '법령 원문 열기');
    assert.ok(item.link.url.startsWith('https://www.law.go.kr/'), item.link.url);
    assert.equal(item.quotes.length, law.citedBy.length);
    assert.deepEqual(item.signals.map(signal => signal.text), law.signals.map(signal => signal.message));
    for (const signal of item.signals) assert.ok(Object.values(cards.WORDS.LEVEL).includes(signal.label));
  });
  const renamed = section.items.find(item => item.title.includes(' → '));
  assert.equal(renamed.title, '지가공시 및 토지 등의 평가에 관한 법률 → 부동산 가격공시에 관한 법률');
  assert.equal(renamed.badges[1].text, '제명 변경');
  // 요약의 '인용 법령' 줄.
  assert.equal(model.summary[0].label, '인용 법령');
  for (const item of section.items) assert.ok(model.summary[0].text.includes(item.title));
  assert.deepEqual(model.summary[1], { label: '점검 신호', text: '검토 필요 3건 · 확인 2건' });
  assert.ok(model.notes.includes(data.caveat));
  assert.equal(model.sourceUrl, data.source.sourceUrl);
  assert.deepEqual(section.table.head, cards.LAW_HEAD);
  assert.equal(section.table.rows.length, 6);
});

check('상위 법령: 인용한 법령이 없으면 그렇다고 적고, 주제 후보는 따로 보인다', () => {
  const model = build('upper_none');
  assert.equal(model.empty, '이 규정 조문에 명시 인용된 국가 법령이 없습니다');
  assert.deepEqual(model.summary[0], { label: '인용 법령', text: '이 규정 조문에 명시 인용된 국가 법령이 없습니다' });
  assert.equal(sectionTitled(model, '규정이 인용한 법령'), undefined);
  const topical = sectionTitled(model, '주제 후보(인용 없음)');
  assert.equal(topical.title, '주제 후보(인용 없음) (3건)');
  assert.deepEqual(topical.items.map(item => item.title), fixtures.upper_none.data.laws.map(law => law.identity.name));
  assert.ok(topical.items.every(item => item.lines.some(line => line.label === '주제')));
  // 후보가 근거 법령으로 확정된 것이 아니라는 서버의 말이 붙는다.
  assert.ok(model.notes.some(note => note.includes('근거 법령으로 확정된 것이 아닙니다')));
  const bare = cards.build('get_rule_upper_laws', { source: { title: '시험규정' }, laws: [], counts: { cited: 0 } });
  assert.equal(bare.empty, cards.NOTICE.noUpperLaws);
  assert.equal(bare.sections.length, 0);
});

check('상위 법령: 법령 서버를 못 쓸 때, 법령명 미확인, 남은 법령', () => {
  const data = clone(fixtures.upper_cited.data);
  data.lookup = { status: 'not_configured', notice: '법령 서버 연결 정보가 없습니다.' };
  data.laws.forEach(law => { law.identity = { status: 'not_checked' }; law.signals = []; });
  data.unverifiedLawMentions = [{ name: '사학기관재무회계규칙', article: '제3조', code: 'LAW_NAME_UNCONFIRMED', sourceLocation: { article: '제9조' } }];
  data.omitted = [{ lawName: '국가재정법' }, { lawName: '보조금 관리에 관한 법률' }];
  data.limits = { maxLaws: 8 };
  data.page = { offset: 0, returned: 6, total: 8, nextOffset: 6 };
  const model = cards.build('get_rule_upper_laws', data);
  assert.equal(model.notes[0], '법령 서버 연결 정보가 없습니다.');
  const cited = sectionTitled(model, '규정이 인용한 법령');
  assert.ok(cited.items.every(item => item.badges.map(badge => badge.text).join() === '미확인' && item.link === null));
  assert.equal(cited.items[0].title, '사립학교법');
  const unsure = sectionTitled(model, '법령명 확인 필요');
  assert.equal(unsure.items[0].title, '사학기관재무회계규칙 제3조');
  assert.equal(unsure.items[0].lines[0].text, '제9조');
  assert.ok(model.notes.includes('한 번에 8개 법령까지 확인합니다. 남은 법령 2건: 국가재정법, 보조금 관리에 관한 법률'));
  assert.deepEqual(model.actions, [{ kind: 'more', label: '남은 법령 2건 보기', offset: 6 }]);
  data.lookup = { status: 'unavailable', code: 'LEGAL_LOOKUP_FAILED' };
  assert.equal(cards.build('get_rule_upper_laws', data).notes[0], '법령 조회 상태: unavailable (LEGAL_LOOKUP_FAILED)');
});

check('인용 관계: 인용하는 근거와 인용받는 규정을 건수와 함께 나눠 보인다', () => {
  const data = fixtures.references.data;
  const model = build('references');
  assert.equal(model.heading, '재무회계규정 — 인용 관계');
  assert.deepEqual(model.sections.map(section => section.title), [
    `이 규정이 인용하는 근거 (${data.counts.outgoing}건)`,
    `인용한 국가 법령 (${data.externalLaws.length}건)`,
    `이 규정을 인용하는 교내 규정 (${data.counts.incoming}건)`,
  ]);
  const outgoing = model.sections[0].items;
  assert.equal(outgoing.length, data.references.filter(row => row.direction === 'outgoing').length);
  assert.equal(outgoing[0].title, '사립학교법 제32조의2 제3항');
  assert.equal(outgoing[0].badges[0].text, '국가 법령');
  assert.equal(outgoing[0].lines[0].text, '제7조');
  const incoming = model.sections[2].items;
  const first = data.references.find(row => row.direction === 'incoming');
  assert.equal(incoming[0].title, `${first.sourceLocation.title} ${first.sourceLocation.article}`);
  assert.deepEqual(incoming[0].actions[0], { kind: 'lookup', label: '이 규정 검색', rule: { lawId: first.sourceLocation.lawId, title: first.sourceLocation.title } });
  assert.ok(model.sections[2].note.startsWith('색인 기준: '));
  assert.ok(model.sections[1].items.some(item => item.text.endsWith('(법령 여부 미확인)')));
  assert.ok(model.notes.some(note => note.startsWith(`표시 한도를 넘은 ${data.omittedCount}건은 생략했습니다.`)));
  assert.ok(model.notes.includes(cards.NOTICE.references));
  assert.equal(model.partial, true);
  assert.deepEqual(model.actions, [{ kind: 'tool', id: 'upper', label: '상위 법령으로 보기' }]);
  assert.deepEqual(model.summary.map(line => line.label), ['이 규정이 인용하는 근거', '이 규정을 인용하는 교내 규정', '인용 법령']);
  // "…을 인용하는 규정"을 물으면 인용받는 쪽이 먼저.
  assert.ok(cards.build('get_rule_references', data, { incomingFirst: true }).sections[0].title.startsWith('이 규정을 인용하는 교내 규정'));
  const none = cards.build('get_rule_references', { source: { title: '시험규정' }, references: [], externalLaws: [], counts: { outgoing: 0, incoming: 0 }, coverage: { incoming: { scanned: true, complete: true, indexedRules: 513, totalRules: 513 } } });
  assert.equal(none.sections[0].note, cards.NOTICE.noOutgoing);
  assert.ok(none.sections[1].note.startsWith(cards.NOTICE.noIncoming));
});

check('개정 연혁: 개정본마다 원문과 최신본 비교 단추', () => {
  const data = fixtures.history.data;
  const model = build('history', { rule: { title: '여비규정' } });
  assert.equal(model.heading, '여비규정 — 개정 연혁');
  const items = model.sections[0].items;
  assert.equal(items.length, data.history.length);
  assert.deepEqual(items.map(item => item.title), data.history.map(row => row.revisedAt));
  assert.deepEqual(items[0].badges, [{ text: '최신', tone: 'ok' }]);
  assert.deepEqual(items[0].actions, []);
  assert.deepEqual(items[1].actions[0], { kind: 'tool', id: 'versions', label: '최신본과 비교', extra: { fromHistoryId: data.history[1].historyId, toHistoryId: data.history[0].historyId } });
  assert.equal(items[1].link.url, `https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=184&SEQ_HISTORY=${data.history[1].historyId}`);
  assert.deepEqual(model.summary, [{ label: '최근 개정일', text: data.history[0].revisedAt }, { label: '개정본', text: `${data.history.length}건` }]);
  // 서버가 차례를 바꿔 보내도 날짜로 최신과 그 앞을 고른다.
  const shuffled = cards.revisions({ history: [data.history[2], data.history[0], data.history[1]] });
  assert.deepEqual([shuffled.latest.historyId, shuffled.previous.historyId], [data.history[0].historyId, data.history[1].historyId]);
  assert.equal(cards.revisions({ history: [data.history[0]] }).previous, null);
  assert.equal(cards.build('list_rule_history', { lawId: 1, history: [] }).empty, cards.NOTICE.noHistory);
});

check('개정 전후 비교: 건수와 조문별 이전·이후 본문', () => {
  const data = fixtures.versions.data;
  const model = build('versions');
  assert.equal(model.heading, '여비규정 — 개정 전후 비교');
  assert.deepEqual(model.meta, [`${data.fromRevisedAt} → ${data.toRevisedAt}`]);
  assert.deepEqual(model.summary[0], { label: '비교 구간', text: '2025.04.29 → 2026.03.13' });
  assert.deepEqual(model.summary[1], { label: '조문', text: '추가 2건 · 삭제 0건 · 변경 8건 · 동일 28건' });
  assert.equal(model.summary[2].label, '별표');
  const articles = sectionTitled(model, '조문');
  assert.equal(articles.items.length, data.changes.length);
  assert.equal(articles.items[0].title, '제1조 — 변경 · 조문명 변경');
  assert.ok(articles.items.every(item => !/^#/m.test(item.before) && !/^#/m.test(item.after)));
  assert.ok(articles.items[0].after.startsWith('제1조(목적) 이 규정은 동국대학교'));
  assert.equal(sectionTitled(model, '별표').items[0].title, '별표 1 — 변경');
  assert.ok(model.notes.some(note => note.startsWith('변경이 많아 앞의 3건만 받았습니다.')));
  assert.equal(model.partial, true);
  assert.equal(model.sourceUrl, data.source.toUrl);
  assert.deepEqual(model.actions, [{ kind: 'link', label: '이전 개정본 원문', url: data.source.fromUrl }]);
  const same = cards.build('compare_rule_versions', { title: '시험규정', counts: { added: 0, removed: 0, changed: 0, unchanged: 12 }, changes: [] });
  assert.equal(same.empty, cards.NOTICE.noChanges);
  assert.equal(same.summary[0].text, '추가 0건 · 삭제 0건 · 변경 0건 · 동일 12건');
});

check('인용 점검: 인용마다 서버의 판정 기호와 설명', () => {
  const data = fixtures.verify.data;
  const model = build('verify');
  assert.deepEqual(model.meta, ['총 3건: 조문 실존 1 · ✗ 미존재 1 · ⚠ 확인필요 1']);
  const items = model.sections[0].items;
  assert.deepEqual(items.map(item => item.title), data.citations.map(row => `${row.symbol} ${row.raw}`));
  assert.deepEqual(items.map(item => item.tone), ['ok', 'bad', 'warn']);
  assert.deepEqual(items.map(item => item.lines[0].text), data.citations.map(row => row.note));
  assert.deepEqual(items[0].actions, [{ kind: 'tool', id: 'article', label: '조문 보기', rule: { lawId: 184, title: '여비규정' }, extra: { article: '제7조' } }]);
  assert.deepEqual(items[1].actions, []);
  assert.deepEqual(items[2].actions, []);
  assert.ok(model.notes.includes(`검증 기준: ${data.basis}`));
  assert.ok(model.notes.includes(cards.NOTICE.verify));
  assert.equal(cards.build('verify_rule_citations', { summary: { total: 0 }, citations: [] }).empty, cards.NOTICE.noCitations);
  const floating = cards.build('verify_rule_citations', { summary: { total: 0 }, citations: [], floating: [{ raw: '제3조', reason: '선행 규정명 없음' }] });
  assert.equal(sectionTitled(floating, '규정명 미상 조문 인용').items[0].title, '⚠ 제3조');
  assert.deepEqual(model.cautions, []);
});

// 레드팀 검수(2026-12-02) P1-1·P2-3: 점검한 글이 잘렸거나 문단이 없었으면 판정보다 먼저 알린다.
check('인용 점검: 잘린 글과 문단 없는 글은 카드 위쪽에 그 사실을 적는다', () => {
  const data = fixtures.verify.data;
  const draft = { total: 4674, sent: 3998, truncated: true, paragraphs: true, selection: false };
  const cut = cards.build('verify_rule_citations', data, { draft });
  assert.deepEqual(cut.cautions, ['앞 3,998자만 점검했습니다(전체 4,674자). 뒷부분의 인용은 점검하지 않았습니다.']);
  assert.deepEqual(cut.summary.map(line => line.label), ['인용 점검', '점검 범위']);
  assert.ok(cards.bundle(cut).text.includes('앞 3,998자만 점검했습니다(전체 4,674자).'));
  assert.ok(cards.summaryBundle(cut).text.includes('앞 3,998자만 점검했습니다(전체 4,674자).'));
  // 우클릭으로 고른 글: 줄바꿈이 전해지지 않는다.
  const picked = cards.build('verify_rule_citations', data, { draft: { total: 300, sent: 300, truncated: false, paragraphs: false, selection: true } });
  assert.deepEqual(picked.cautions, [cards.NOTICE.selectionParagraph]);
  assert.ok(cards.NOTICE.selectionParagraph.includes('문단 구분 없이 점검했습니다'));
  // 검색칸에 넣었지만 빈 줄로 나뉜 문단이 없는 글.
  const flat = cards.build('verify_rule_citations', data, { draft: { total: 300, sent: 300, truncated: false, paragraphs: false, selection: false } });
  assert.deepEqual(flat.cautions, [cards.NOTICE.oneParagraph]);
  assert.ok(cards.NOTICE.oneParagraph.includes('문단 구분 없이 점검했습니다'));
  // 둘 다이면 둘 다 적는다.
  const both = cards.build('verify_rule_citations', data, { draft: { total: 5000, sent: 4000, truncated: true, paragraphs: false, selection: true } });
  assert.equal(both.cautions.length, 2);
  assert.ok(both.cautions[0].startsWith('앞 4,000자만 점검했습니다(전체 5,000자).'));
  // 문단이 나뉜 글에는 문단 안내가 없다.
  assert.deepEqual(cards.build('verify_rule_citations', data, { draft: { total: 300, sent: 300, truncated: false, paragraphs: true, selection: false } }).cautions, []);
  // 재검수 신규 1: 인용이 하나뿐이어도 적는다. "「여비규정」에 따라 지급한다.(줄바꿈)붙임 사업계획서
  // 제3조 참조."는 문단이 없어 글에 없는 '여비규정 제3조'가 ✓로 나온다.
  const one = { summary: { total: 1, exists: 1 }, citations: [{ raw: '여비규정 제3조', symbol: '✓', note: '제3조(여비의 종류) 실존', article: '제3조', rule: { lawId: 184, title: '여비규정' } }] };
  const typed = cards.build('verify_rule_citations', one, { draft: { total: 52, sent: 52, truncated: false, paragraphs: false, selection: false } });
  assert.deepEqual(typed.cautions, [cards.NOTICE.oneParagraph]);
  assert.equal(typed.sections[0].items[0].title, '✓ 여비규정 제3조');
  assert.ok(cards.bundle(typed).text.includes(cards.NOTICE.oneParagraph));
  assert.deepEqual(cards.build('verify_rule_citations', one, { draft: { total: 52, sent: 52, truncated: false, paragraphs: false, selection: true } }).cautions, [cards.NOTICE.selectionParagraph]);
  assert.deepEqual(cards.build('verify_rule_citations', one, { draft: { total: 53, sent: 53, truncated: false, paragraphs: true, selection: false } }).cautions, []);
  // 규정에 붙은 인용이 하나도 없으면 물려 읽은 것이 없으므로 적지 않는다.
  // 한 줄에 적은 한 문장의 인용 1건에는 안내를 붙이지 않는다. 앱의 예시가 이 경우다.
  const line = { total: 31, sent: 31, truncated: false, paragraphs: false, oneSentence: true, selection: false };
  assert.deepEqual(cards.build('verify_rule_citations', one, { draft: line }).cautions, []);
  // 줄이 바뀌었거나 문장이 둘 이상이면, 우클릭이면, 인용이 2건 이상이면 붙인다.
  assert.deepEqual(cards.build('verify_rule_citations', one, { draft: { ...line, oneSentence: false } }).cautions, [cards.NOTICE.oneParagraph]);
  assert.deepEqual(cards.build('verify_rule_citations', one, { draft: { ...line, selection: true } }).cautions, [cards.NOTICE.selectionParagraph]);
  assert.deepEqual(cards.build('verify_rule_citations', data, { draft: line }).cautions, [cards.NOTICE.oneParagraph]);
  // 앞부분만 보냈는데 서버가 인용이 없다고 답하면(카드가 없다) 잘렸다는 말을 함께 적는다.
  assert.match(cards.failureNote(draft, 'NOT_FOUND'), /^앞 3,998자만 점검했습니다\(전체 4,674자\)\. 뒷부분의 인용은 점검하지 않았습니다\.$/);
  assert.equal(cards.failureNote(draft, 'UPSTREAM_ERROR'), '');
  assert.equal(cards.failureNote(draft, undefined), '');
  assert.equal(cards.failureNote({ ...draft, truncated: false }, 'NOT_FOUND'), '');
  assert.equal(cards.failureNote(undefined, 'NOT_FOUND'), '');
  const none = { summary: { total: 0 }, citations: [], floating: [{ raw: '제3조', reason: '같은 문단에 규정명 없음' }] };
  assert.deepEqual(cards.build('verify_rule_citations', none, { draft: { total: 20, sent: 20, truncated: false, paragraphs: false, selection: true } }).cautions, []);
  // 다른 카드에는 이 칸이 비어 있다.
  assert.deepEqual(build('toc').cautions, []);
});

check('인용이 없는 글과 결과 0건은 서버가 실패로 알리고, 그 말을 그대로 전한다', () => {
  for (const key of ['verify_none', 'titles_none', 'deep_none']) {
    const answer = fixtures[key];
    const parsed = parse.parseToolResult({ result: { structuredContent: { ok: false, tool: answer.tool, error: answer.error } } });
    assert.equal(parsed.ok, false, key);
    assert.equal(parsed.code, 'NOT_FOUND', key);
    assert.equal(parsed.message, answer.error.message, key);
  }
});

check('기준일 규정: 그날 적용 개정본과 앞뒤 개정본, 조문 본문', () => {
  const data = fixtures.applicable.data;
  const model = build('applicable');
  assert.equal(model.heading, '여비규정 — 기준일 규정');
  const facts = Object.fromEntries(model.sections[0].items.map(item => [item.label, item.text]));
  assert.equal(facts['기준일'], '2025-03-01');
  assert.equal(facts['기준일 적용 개정본'], data.applied.revisedAt);
  assert.equal(facts['직전 개정본'], data.previous.revisedAt);
  assert.equal(facts['다음 개정본'], data.next.revisedAt);
  assert.equal(facts['최신 개정본'], data.latest.revisedAt);
  assert.equal(facts['현행 여부'], `이후 ${data.laterCount}회 개정됨`);
  assert.equal(facts['판단 기준'], data.basis);
  assert.equal(sectionTitled(model, '기준일 적용 본문').title, '기준일 적용 본문 — 제7조');
  assert.equal(sectionTitled(model, '기준일 적용본과 현행본').items.length, data.comparison.changes.length);
  assert.ok(model.notes.includes(data.caveat));
  assert.deepEqual(model.actions.map(action => [action.id, action.extra]), [
    ['fulltext', { historyId: data.applied.historyId }],
    ['versions', { fromHistoryId: data.applied.historyId, toHistoryId: data.latest.historyId }],
  ]);
  const current = cards.build('applicable_rule', { ...data, isLatest: true, laterCount: 0 });
  assert.equal(current.summary[1].text, '기준일 적용본이 곧 현행');
  assert.deepEqual(current.actions.map(action => action.id), ['fulltext']);
});

check('개정 여부 점검: 날짜 이후 목록, 첫 확인, 개정됨, 변동 없음', () => {
  const since = build('updates_since');
  const recent = fixtures.updates_since.data.recent;
  assert.equal(since.sections[0].title, `2026-11-01 이후 개정된 규정 (${recent.total}건, 상위 ${recent.rules.length}건 표시)`);
  assert.deepEqual(since.sections[0].items.map(item => item.title), recent.rules.map(rule => rule.title));
  assert.deepEqual(since.summary, [{ label: '2026-11-01 이후 개정된 규정', text: `${recent.total}건` }]);
  assert.deepEqual(since.snapshot, {});
  const first = build('updates_first');
  assert.equal(first.sections[0].items[0].badges[0].text, '첫 확인');
  assert.ok(first.notes.includes(cards.NOTICE.firstSeen));
  assert.deepEqual(first.snapshot, { 184: 3856 });
  const changed = build('updates_changed', { seenAt: '2026-11-30 09:00' });
  assert.deepEqual(changed.sections[0].items[0].badges[0], { text: '개정됨', tone: 'warn' });
  assert.deepEqual(changed.sections[0].items[0].lines, [{ label: '개정일', text: '2026.03.13' }, { label: '지난 확인', text: '2026-11-30 09:00' }]);
  assert.deepEqual(changed.sections[0].items[0].actions[0], { kind: 'tool', id: 'versions', label: '바뀐 내용 보기', rule: { lawId: 184, title: '여비규정' }, extra: { fromHistoryId: 3350, toHistoryId: 3856 } });
  assert.equal(changed.notes.includes(cards.NOTICE.firstSeen), false);
  const same = build('updates_same');
  assert.deepEqual(same.sections[0].items[0].badges[0], { text: '변동 없음', tone: 'ok' });
  assert.deepEqual(same.summary, [{ label: '여비규정', text: '변동 없음 · 개정 2026.03.13' }]);
  const none = cards.build('check_rule_updates', { results: [], recent: { since: '2026-12-01', total: 0, rules: [] }, coverage: { catalogRules: 513 } });
  assert.equal(none.sections[0].note, cards.NOTICE.noRecent);
});

check('목차: 장과 조문 제목, 조문은 눌러 볼 수 있게 번호가 붙는다', () => {
  const data = fixtures.toc.data;
  const model = build('toc');
  assert.equal(model.heading, '여비규정 — 목차');
  const lines = model.sections[0].items;
  assert.equal(lines.length, data.headings.length - 1);
  assert.deepEqual(lines[0], { level: 2, text: '제 1 장 총 칙', article: '' });
  assert.deepEqual(lines[1], { level: 3, text: '제1조(목적)', article: '제1조' });
  assert.equal(model.summary[0].text, `${lines.filter(line => line.article).length}개`);
  assert.equal(cards.build('get_rule_toc', { title: '시험규정', headings: [] }).empty, cards.NOTICE.noHeadings);
});

check('서비스 정보와 규정 이름 찾기', () => {
  const service = build('service');
  const facts = Object.fromEntries(service.sections[0].items.map(item => [item.label, item.text]));
  assert.equal(facts['서버 버전'], fixtures.service.data.version);
  assert.equal(facts['도구'], '16개');
  assert.equal(facts['읽기 전용'], '예');
  assert.ok(service.notes.includes(fixtures.service.data.disclaimer));
  const titles = build('titles');
  const data = fixtures.titles.data;
  assert.equal(titles.heading, '‘연구’ — 규정 이름 찾기');
  assert.deepEqual(titles.sections[0].items.map(item => item.title), data.rules.map(rule => rule.title));
  assert.equal(titles.sections[0].items[0].lines[0].text, data.rules[0].code);
  assert.deepEqual(titles.meta, [`전체 ${data.counts.sourceTotal}건 가운데 ${data.rules.length}건`]);
  assert.deepEqual(titles.actions, [{ kind: 'more', label: '다음 결과 보기', offset: data.nextOffset }]);
  assert.equal(cards.build('search_rule', { rules: [], counts: { sourceTotal: 0 } }).empty, cards.NOTICE.noTitles);
});

check('여러 규정 본문 탐색: 찾은 규정은 보통 규정 카드로 넘긴다', () => {
  const data = fixtures.deep.data;
  const { model, rules } = cards.deep(data);
  assert.equal(model.heading, '‘법인카드 사용 제한’ — 여러 규정 본문 탐색');
  assert.deepEqual(rules.map(rule => rule.title), data.documents.map(document => document.title));
  assert.equal(rules[0].sourceUrl, `https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=${data.documents[0].lawId}&SEQ_HISTORY=${data.documents[0].historyId}`);
  assert.deepEqual(rules[0].articles.map(article => article.label), data.documents[0].articles.map(article => article.article));
  const corpus = corpusOf(data);
  for (const rule of rules) for (const article of rule.articles) assert.ok(corpus.includes(squash(article.text)), article.label);
  assert.equal(model.sections[0].items[0].label, '찾은 말');
  assert.equal(cards.deep({ query: '없는말', documents: [] }).model.empty, cards.NOTICE.noDocuments);
});

check('전문·별표: 전문은 블록 그대로, 별표를 물으면 그 별표만', () => {
  const sections = [
    { label: '제1조', title: '목적', text: '이 규정은 여비에 관한 사항을 정한다.' },
    { label: '제7조', title: '운임의 지급', text: '① 국내출장에 대하여는 「별표1」에 따라 지급한다.' },
    { label: '[별표 1]', title: '국내 여비지급 구분표', text: '| 구분 | 금액 |\n|---|---|\n| 숙박비 | 실비 |' },
    { label: '[별표 2]', title: '국외 여비지급 구분표', text: '| 구분 | 금액 |' },
  ];
  const rule = { lawId: 184, historyId: 3856, title: '여비규정', revisedAt: '2026.03.13' };
  const whole = cards.fullText({ rule, sections, complete: true, annexKeys: [] });
  assert.equal(whole.heading, '여비규정 — 전문');
  assert.deepEqual(whole.sections.map(section => section.title), ['제1조 (목적)', '제7조 (운임의 지급)', '[별표 1] 국내 여비지급 구분표', '[별표 2] 국외 여비지급 구분표']);
  assert.deepEqual(whole.summary, [{ label: '조문', text: '2개' }, { label: '별표', text: '[별표 1], [별표 2]' }]);
  assert.equal(whole.sourceUrl, 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=184&SEQ_HISTORY=3856');
  const annex = cards.fullText({ rule, sections, complete: true, annexKeys: ['1'] });
  assert.equal(annex.heading, '여비규정 — 별표');
  assert.deepEqual(annex.sections.map(section => section.title), ['[별표 1] 국내 여비지급 구분표']);
  const missing = cards.fullText({ rule, sections, complete: false, annexKeys: ['9'] });
  assert.equal(missing.sections.length, 4);
  assert.ok(missing.notes.includes(cards.NOTICE.noAnnex));
  assert.ok(missing.notes.includes(cards.NOTICE.fullTextCut));
});

check('카드의 긴 글(인용 원문·점검 신호·이전·이후·본문·목차)은 서버 응답에 있는 글 그대로다', () => {
  let seen = 0;
  for (const key of Object.keys(TOOL_OF)) {
    const corpus = corpusOf(fixtures[key].data);
    for (const value of quotedText(build(key))) {
      assert.ok(corpus.includes(squash(value)), `${key}: ${value.slice(0, 40)}`);
      seen++;
    }
  }
  assert.ok(seen > 80, String(seen));
  // 판단을 적은 문장은 서버가 준 것(점검 신호·caveat)뿐이고, 패널이 덧붙이는 안내는 정해진 목록에 있다.
  const fixed = new Set(Object.values(cards.NOTICE));
  for (const key of Object.keys(TOOL_OF)) {
    const model = build(key);
    const corpus = corpusOf(fixtures[key].data);
    for (const note of model.notes) {
      assert.ok(fixed.has(note) || corpus.includes(squash(note)) || /^(?:표시 한도를 넘은|변경이 많아 앞의|검증 기준: |한 번에 )/.test(note), `${key}: ${note}`);
    }
  }
});

check('링크는 규정 사이트와 법령 사이트의 https 주소뿐이고, 다른 주소는 버린다', () => {
  let count = 0;
  for (const key of Object.keys(TOOL_OF)) {
    for (const url of linksOf(build(key))) {
      assert.match(url, /^https:\/\/(?:rule\.dongguk\.edu|www\.law\.go\.kr)\//, `${key}: ${url}`);
      count++;
    }
  }
  assert.ok(count > 25, String(count));
  const data = clone(fixtures.upper_cited.data);
  data.laws[0].identity.url = 'javascript:alert(1)';
  data.laws[1].identity.url = 'https://user:pw@example.com/';
  data.source.sourceUrl = 'https://example.com/lawFullView.srv?SEQ=1&SEQ_HISTORY=2';
  const model = cards.build('get_rule_upper_laws', data);
  assert.equal(itemsOf(model)[0].link, null);
  assert.equal(itemsOf(model)[1].link, null);
  assert.equal(model.sourceUrl, '');
});

check('복사: 표는 탭 구분 글자와 HTML 표 두 가지로, 값은 이스케이프한다', () => {
  const model = build('upper_cited');
  const bundle = cards.bundle(model);
  const rows = bundle.text.split('\n').filter(line => line.includes('\t'));
  assert.equal(rows[0], cards.LAW_HEAD.join('\t'));
  assert.equal(rows.length, 7);
  assert.ok(rows[1].startsWith('사립학교법\t규정이 인용\t현행\t법률\t2026-10-02\t제32조의2(적립금) 있음\t제7조'));
  assert.ok(bundle.text.startsWith('재무회계규정 — 상위 법령\n\n개정 2026.03.18'));
  assert.ok(bundle.text.includes('[검토 필요] '));
  assert.ok(bundle.text.trimEnd().endsWith(`원문: ${model.sourceUrl}`));
  assert.equal((bundle.html.match(/<tr>/g) || []).length, 7);
  assert.ok(bundle.html.includes('<th>법령</th>'));
  const data = clone(fixtures.upper_cited.data);
  data.laws[0].identity.name = '<script>alert(1)</script>법';
  data.laws[0].lawName = data.laws[0].identity.name;
  const unsafe = cards.bundle(cards.build('get_rule_upper_laws', data));
  assert.equal(unsafe.html.includes('<script>'), false);
  assert.ok(unsafe.html.includes('&lt;script&gt;'));
  const digest = cards.summaryBundle(model);
  assert.ok(digest.text.startsWith('요약 — 재무회계규정 — 상위 법령\n인용 법령: 사립학교법, '));
  assert.ok(digest.html.includes('<li><b>인용 법령</b>: 사립학교법, '));
  // 이전·이후 본문과 별표 표도 복사에 들어간다.
  const versions = cards.bundle(build('versions'));
  assert.ok(versions.text.includes('■ 제1조 — 변경 · 조문명 변경\n\n(이전)\n제1조(목적)'));
  assert.ok(versions.html.includes('<table'));
  for (const key of Object.keys(TOOL_OF)) assert.ok(cards.bundle(build(key)).text.length > 20, key);
  assert.deepEqual(cards.bundle(null), { text: '', html: '' });
});

check('응답 해석: 카드로 그릴 도구는 자료째 넘기고, 공개 프로필 밖 도구는 거절한다', () => {
  for (const [key, tool] of Object.entries(TOOL_OF)) {
    const parsed = parse.parseToolResult({ result: { structuredContent: { ok: true, tool, data: fixtures[key].data } } });
    assert.equal(parsed.ok, true, key);
    if (tool === 'search_rule') {
      assert.equal(parsed.kind, 'search');
      assert.equal(parsed.rules.length, fixtures[key].data.rules.length);
    } else assert.equal(parsed.kind, 'card', key);
    assert.equal(parsed.tool, tool);
    assert.equal(parsed.data, fixtures[key].data);
  }
  const deep = parse.parseToolResult({ result: { structuredContent: { ok: true, tool: 'search_rule_deep', data: fixtures.deep.data } } });
  assert.equal(deep.kind, 'card');
  const article = parse.parseToolResult({ result: { structuredContent: { ok: true, tool: 'get_rule_content', data: fixtures.article.data } } });
  assert.equal(article.kind, 'article');
  assert.equal(article.article.articles[0].label, '제7조');
  for (const tool of ['review_finance_case', 'get_finance_context', 'get_finance_evidence', 'search_finance_handbook']) {
    assert.equal(parse.parseToolResult({ result: { structuredContent: { ok: true, tool, data: {} } } }).code, 'UNEXPECTED_TOOL');
  }
  assert.equal(parse.ruleUrl(184, 3856), 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=184&SEQ_HISTORY=3856');
  assert.equal(parse.ruleUrl(184, null), '');
  assert.equal(parse.ruleLink(parse.ruleUrl(184, 3856)), parse.ruleUrl(184, 3856));
});

check('빈 응답이나 모양이 다른 응답에도 멈추지 않는다', () => {
  for (const tool of new Set(Object.values(TOOL_OF))) {
    for (const data of [{}, null, { laws: 'x', references: 3, history: {}, changes: null, citations: [null], results: [null], headings: [null, 7], rules: 'x', recent: 'x' }]) {
      const model = cards.build(tool, data);
      assert.ok(model && typeof model.heading === 'string', tool);
      assert.ok(typeof cards.bundle(model).text === 'string', tool);
    }
  }
  assert.equal(cards.build('없는_도구', {}), null);
  assert.deepEqual(cards.deep(null).rules, []);
  assert.equal(cards.when('2026-12-02T04:46:16.684Z').length, 16);
  assert.equal(cards.when('모름'), '모름');
});

check('패널 화면: 질문을 도구로 보내고, 결과 카드·요약·복사·다른 도구 단추를 그린다', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const dir = path.join(__dirname, '..');
  const html = fs.readFileSync(path.join(dir, 'sidepanel.html'), 'utf8');
  const at = name => html.indexOf(name);
  const panel0 = fs.readFileSync(path.join(dir, 'sidepanel.js'), 'utf8');
  // cards.js는 parse.js와 copy.js 뒤, 화면 코드 앞에 온다.
  assert.ok(at('lib/intent.js') > 0 && at('lib/cards.js') > at('lib/copy.js') && at('lib/copy.js') > at('lib/parse.js') && at('lib/cards.js') < at('"sidepanel.js"'));
  // 검색칸은 점검 한도(4,000자)보다 길게 받는다. 넘친 글은 패널이 자르고 카드에 알린다.
  assert.match(html, /maxlength="20000"/);
  assert.ok(panel0.includes("model.cautions.forEach(note => card.appendChild(el('p', 'caution', note)));"));
  const panel = panel0;
  // 순서: 인용 점검 → 타대학 비교 → 도구 의도 → 자주 묻는 질문 → 보통 검색.
  const order = ["if (draft?.id === 'verify')", 'compare.detect(normalized.text)', 'intent.detect(normalized.text)', 'faq.matchFaq(faqPack, normalized.text)', "callTool('lookup_dongguk_rule', args, seq)"].map(part => panel.indexOf(part));
  assert.ok(order.every(index => index > 0), order.join());
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  // 민감 입력 검사는 어떤 도구를 부르기보다 앞선다.
  assert.ok(panel.indexOf('sensitive.hasSensitiveInput(normalized.text)') < panel.indexOf("if (draft?.id === 'verify')"));
  for (const part of ['api.toolArguments(ask, context)', 'cards.build(parsed.tool, parsed.data, context)', 'cards.bundle(model)', 'cards.summaryBundle(model)', "el('h2', '', '다른 도구로 보기')", "'보통 검색'", 'intent.RULE_TOOLS']) {
    assert.ok(panel.includes(part), part);
  }
  // 개정 여부 점검의 지난 확인 기록은 세션 메모리에만 둔다. 디스크에는 쓰지 않는다.
  assert.ok(panel.includes('chrome.storage.session.set({ [SEEN_KEY]: seen })'));
  assert.equal(/storage\.(?:local|sync)/.test(panel), false);
  // 카드의 글은 글자로만 넣는다.
  assert.equal(/innerHTML|insertAdjacentHTML|outerHTML|document\.write/.test(panel), false);
  const css = fs.readFileSync(path.join(dir, 'sidepanel.css'), 'utf8');
  for (const selector of ['.items > li', '.facts', '.quote-box', '.signal', 'details.diff', '.outline', '.tools .row', '.badge.review', '.actions a.small', '.tool .caution']) assert.ok(css.includes(`${selector} `) || css.includes(`${selector},`), selector);
  // 좁은 패널에서 긴 법령명과 인용 원문이 카드를 넘치지 않게 줄을 바꾼다.
  for (const selector of ['.item-title', '.item-line', '.quote-box', '.facts dd']) {
    const start = css.indexOf(`${selector} {`);
    assert.ok(start >= 0 && css.slice(start, css.indexOf('}', start)).includes('overflow-wrap: anywhere'), selector);
  }
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  assert.equal(manifest.version, '0.1.5');
  assert.deepEqual(manifest.permissions, ['sidePanel', 'contextMenus', 'storage']);
  assert.deepEqual(manifest.host_permissions, ['https://dgu.kr-univ-rules.com/*']);
});

console.log(`sidepanel card tests passed (${passed})`);

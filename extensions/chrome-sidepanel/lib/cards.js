'use strict';

// Turns what a rule-server tool returned into a card the panel can draw.
// What a card says is what the server sent: its values, and its own words for
// its status codes (copied from the server's text output). This file adds the
// field names beside them and the notices for an empty result. It writes no
// sentence about what a rule means. sidepanel.js draws the cards.
//
// A card: { tool, label, heading, partial, meta[], sourceUrl, summary[],
//           empty, sections[], notes[], actions[], snapshot }
// A section is one of
//   items   { title, note, items: [{ title, tone, badges[], lines[], quotes[], signals[], link, actions[] }], table }
//   facts   { title, items: [{ label, text }] }
//   diff    { title, items: [{ title, before, after, truncated }] }
//   outline { title, items: [{ level, text, article }] }
//   prose   { title, text }
// `table` ({ head, rows }) is the same content as rows, for the copy button.
(function (root, factory) {
  const node = typeof module === 'object' && module.exports;
  const parse = node ? require('./parse') : root.DonggukRules.parse;
  const copy = node ? require('./copy') : root.DonggukRules.copy;
  const api = factory(parse, copy);
  if (node) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.cards = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function (parse, copy) {
  const text = value => (typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '');
  const list = value => (Array.isArray(value) ? value.filter(item => item != null) : []);
  const obj = value => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
  const count = value => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const uniq = values => [...new Set(values.filter(Boolean))];
  const squash = value => text(value).replace(/[\s·ㆍ‧•・.]/g, '');
  const name = value => parse.collapseSpacedTitle(text(value));
  // The server's markdown heading marks are not part of the rule's text.
  const plain = value => String(typeof value === 'string' ? value : '').replace(/^#{1,6}[ \t]+/gm, '').trim();
  const kept = lines => lines.filter(line => line && line.text);

  // "2026-12-02T04:46:16.684Z" → "2026-12-02 13:46" in the reader's time.
  function when(iso) {
    const date = new Date(text(iso));
    if (!text(iso) || Number.isNaN(date.getTime())) return text(iso);
    const two = n => String(n).padStart(2, '0');
    return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
  }

  // The server's words for its codes, as its text output prints them.
  const RELATION = { cited: '규정이 인용', topic_candidate: '주제 후보(인용 없음)' };
  const IDENTITY = { current: '현행', renamed: '제명 변경', not_found: '목록에 없음', unavailable: '확인 실패', not_checked: '미확인' };
  const ARTICLE_STATE = { found: '있음', deleted: '삭제됨', missing: '없음', unavailable: '확인 실패', not_checked: '미확인' };
  const LEVEL = { review: '검토 필요', check: '확인', info: '참고', unknown: '미확인' };
  const SCOPE = { same_rule: '같은 규정', dongguk_rule: '교내 규정', external_law: '국가 법령', unresolved: '미확정' };
  const UPDATE = { changed: '개정됨', unchanged: '변동 없음', first_seen: '첫 확인', unknown: '확인 불가' };
  const CHANGE = { changed: '변경', added: '추가', removed: '삭제' };

  const NOTICE = {
    noUpperLaws: '이 규정 조문에 명시 인용된 국가 법령이 없습니다',
    unverifiedLaws: '공식 법령명과 대조하지 못한 표현입니다. 국가 법령으로 확정하지 않았으며 인용 위치를 보존합니다.',
    noOutgoing: '명시적으로 인용한 다른 규정·법령을 찾지 못했습니다.',
    noIncoming: '색인 범위에서 이 규정을 이름으로 인용한 조문을 찾지 못했습니다.',
    references: '이름을 적은 인용과, 같은 조문 안에서 그 이름을 받는 "동법"·"같은 법"·정의된 약칭을 찾습니다. "관계 법령"처럼 이름이 없는 인용은 빠지며, 인용이 있다는 것과 해당 근거가 적용된다는 것은 다릅니다.',
    noCatalog: '현행 규정 목록을 불러오지 못해 교내 규정명 대조를 생략했습니다.',
    noHistory: '서버가 돌려준 개정 연혁이 없습니다.',
    oneRevision: '개정 연혁이 1건뿐이라 비교할 이전 개정본이 없습니다.',
    noChanges: '서버가 돌려준 변경 조문이 없습니다.',
    noCitations: '입력한 글에서 규정 인용(규정 이름과 제N조)을 찾지 못했습니다.',
    verify: '⚠(확인필요)는 통과가 아닙니다.',
    oneParagraph: '빈 줄로 나뉜 문단이 없어 문단 구분 없이 점검했습니다. 규정 이름이 없는 ‘제N조’는 앞에 나온 규정의 조문으로 읽힙니다.',
    selectionParagraph: '우클릭으로 고른 글은 줄바꿈이 전해지지 않아 문단 구분 없이 점검했습니다. 규정 이름이 없는 ‘제N조’는 앞에 나온 규정의 조문으로 읽힙니다. 문단이 여럿이면 검색칸에 붙여 넣어 점검하세요.',
    firstSeen: '첫 확인: 브라우저를 연 뒤 처음 확인한 규정이라 견줄 값이 없습니다. 확인 기록은 브라우저를 닫으면 지워집니다. 개정된 날짜는 개정일과 개정 연혁으로 확인하세요.',
    noRecent: '해당 기간에 개정일이 있는 규정이 없습니다.',
    noDocuments: '색인 범위에서 이 말이 든 조문을 찾지 못했습니다.',
    noTitles: '이 말이 이름에 든 규정을 찾지 못했습니다.',
    noHeadings: '서버가 돌려준 목차가 없습니다.',
    noAnnex: '이 규정의 전문에서 그 별표를 찾지 못해 전문을 보여 줍니다.',
    fullTextCut: '규정이 길어 앞부분만 읽었습니다. 나머지는 규정 원문 열기로 확인하세요.',
  };

  function base(tool, label, ruleTitle) {
    return {
      tool, label,
      heading: ruleTitle ? `${ruleTitle} — ${label}` : label,
      ruleTitle: ruleTitle || '',
      partial: false, meta: [], cautions: [], sourceUrl: '', summary: [], empty: '', sections: [], notes: [], actions: [], snapshot: null,
    };
  }

  const ruleRef = (lawId, title) => (parse.positiveInt(lawId) ? { lawId: parse.positiveInt(lawId), title: name(title) || `규정 ${lawId}` } : null);

  // ── get_rule_upper_laws ────────────────────────────────────────────────
  function lawOf(law) {
    const identity = obj(law.identity);
    const named = text(law.lawName);
    const current = text(identity.name);
    if (!named && !current) return null;
    const articles = list(law.articles)
      .map(item => ({ article: text(item.article), title: text(item.title), state: ARTICLE_STATE[item.status] || '' }))
      .filter(item => item.article);
    const citedBy = list(law.citedBy).map(item => ({
      ruleArticle: text(item.ruleArticle),
      lawArticle: [text(item.lawArticle), text(item.paragraph)].filter(Boolean).join(' '),
      quote: text(item.citationText),
    }));
    return {
      relation: law.relation === 'cited' ? 'cited' : 'topic_candidate',
      // "옛 이름 → 현행 이름" when the rule cites a law by a name it no longer has.
      title: current && squash(current) !== squash(named) ? `${named} → ${current}` : (current || named),
      kind: text(identity.kind),
      status: IDENTITY[identity.status] || '',
      current: identity.status === 'current',
      effectiveAt: text(identity.effectiveAt),
      url: parse.externalLink(identity.url),
      articles, citedBy,
      topics: list(law.topics).map(text).filter(Boolean),
      signals: list(law.signals)
        .map(signal => ({ level: LEVEL[signal.level] ? signal.level : 'unknown', label: LEVEL[signal.level] || LEVEL.unknown, text: text(signal.message) }))
        .filter(signal => signal.text),
    };
  }

  const articlesLine = law => law.articles.map(item => `${item.article}${item.title ? `(${item.title})` : ''} ${item.state}`.trim()).join(', ');
  const whereLine = law => uniq(law.citedBy.map(item => item.ruleArticle)).join(', ');

  function lawItem(law) {
    return {
      title: law.title,
      tone: '',
      badges: [law.kind ? { text: law.kind } : null, law.status ? { text: law.status, tone: law.current ? 'ok' : 'warn' } : null].filter(Boolean),
      lines: kept([
        { label: '현행본 시행일', text: law.effectiveAt },
        { label: '인용 조문(현행 상태)', text: articlesLine(law) },
        { label: '인용한 교내 조문', text: whereLine(law) },
        { label: '주제', text: law.topics.join(', ') },
      ]),
      quotes: law.citedBy.filter(item => item.quote).map(item => ({ label: [item.ruleArticle, item.lawArticle].filter(Boolean).join(' → '), text: item.quote })),
      signals: law.signals,
      link: law.url ? { text: '법령 원문 열기', url: law.url } : null,
      actions: [],
    };
  }

  const LAW_HEAD = ['법령', '관계', '현행 여부', '종류', '현행본 시행일', '인용 조문(현행 상태)', '규정 내 위치'];
  const lawRow = law => [law.title, RELATION[law.relation], law.status, law.kind, law.effectiveAt, articlesLine(law), whereLine(law) || law.topics.join(', ')];

  function upperLaws(data) {
    const source = obj(data.source);
    const counts = obj(data.counts);
    const lookup = obj(data.lookup);
    const page = obj(data.page);
    const laws = list(data.laws).map(lawOf).filter(Boolean);
    const cited = laws.filter(law => law.relation === 'cited');
    const topical = laws.filter(law => law.relation !== 'cited');
    const unverified = list(data.unverifiedLawMentions);
    const model = base('get_rule_upper_laws', '상위 법령', name(source.title));
    model.sourceUrl = parse.ruleLink(source.sourceUrl);
    model.partial = text(data.evidenceStatus) === 'partial';
    const signals = [count(counts.review) ? `검토 필요 ${count(counts.review)}건` : '', count(counts.check) ? `확인 ${count(counts.check)}건` : ''].filter(Boolean).join(' · ');
    model.meta = [
      text(source.article),
      source.revisedAt ? `개정 ${text(source.revisedAt)}` : '',
      `규정이 인용 ${count(counts.cited)}건`,
      topical.length ? `주제 후보 ${topical.length}건` : '',
      signals,
    ].filter(Boolean);
    if (text(lookup.notice)) model.notes.push(text(lookup.notice));
    else if (text(lookup.status) && !['retrieved', 'not_required'].includes(text(lookup.status))) {
      model.notes.push(`법령 조회 상태: ${text(lookup.status)}${text(lookup.code) ? ` (${text(lookup.code)})` : ''}`);
    }
    if (cited.length) {
      model.sections.push({ kind: 'items', title: `규정이 인용한 법령 (${cited.length}건)`, items: cited.map(lawItem), table: { head: LAW_HEAD, rows: cited.map(lawRow) } });
    } else model.empty = NOTICE.noUpperLaws;
    if (unverified.length) {
      model.sections.push({
        kind: 'items', title: `법령명 확인 필요 (${unverified.length}건)`, note: NOTICE.unverifiedLaws,
        items: unverified.map(item => ({
          title: [text(item.name), text(item.article)].filter(Boolean).join(' '), tone: 'warn',
          badges: [{ text: '확인 필요', tone: 'warn' }],
          lines: kept([{ label: '위치', text: text(obj(item.sourceLocation).article) || '조문 미상' }]),
          quotes: text(item.citationText) ? [{ label: '', text: text(item.citationText) }] : [], signals: [], link: null, actions: [],
        })),
      });
    }
    if (topical.length) {
      model.sections.push({ kind: 'items', title: `주제 후보(인용 없음) (${topical.length}건)`, items: topical.map(lawItem), table: { head: LAW_HEAD, rows: topical.map(lawRow) } });
    }
    const omitted = list(data.omitted).map(item => text(item.lawName)).filter(Boolean);
    if (omitted.length) {
      model.notes.push(`한 번에 ${count(obj(data.limits).maxLaws)}개 법령까지 확인합니다. 남은 법령 ${omitted.length}건: ${omitted.join(', ')}`);
      if (parse.positiveInt(page.nextOffset)) model.actions.push({ kind: 'more', label: `남은 법령 ${omitted.length}건 보기`, offset: page.nextOffset });
    }
    if (text(data.caveat)) model.notes.push(text(data.caveat));
    model.summary = kept([
      { label: '인용 법령', text: cited.length ? cited.map(law => law.title).join(', ') : NOTICE.noUpperLaws },
      { label: '점검 신호', text: signals },
      { label: '주제 후보(인용 없음)', text: topical.map(law => law.title).join(', ') },
    ]);
    return model;
  }

  // ── get_rule_references ────────────────────────────────────────────────
  function references(data, context = {}) {
    const source = obj(data.source);
    const counts = obj(data.counts);
    const coverage = obj(data.coverage);
    const incoming = obj(coverage.incoming);
    const rows = list(data.references);
    const model = base('get_rule_references', '인용 관계', name(source.title));
    model.sourceUrl = parse.ruleLink(source.sourceUrl);
    model.partial = text(data.evidenceStatus) === 'partial';
    model.meta = [text(source.article), source.revisedAt ? `개정 ${text(source.revisedAt)}` : ''].filter(Boolean);
    const target = row => {
      const to = obj(row.target);
      return [name(to.title) || text(to.lawName) || text(to.name) || text(row.name), text(row.article), text(row.paragraph)].filter(Boolean).join(' ');
    };
    const place = row => {
      const at = obj(row.sourceLocation);
      return [name(at.title), text(at.article) || text(at.supplementaryHeading)].filter(Boolean).join(' ');
    };
    const outgoing = rows.filter(row => row.direction === 'outgoing').map(row => ({
      title: target(row), tone: '',
      badges: SCOPE[row.scope] ? [{ text: SCOPE[row.scope] }] : [],
      lines: kept([{ label: '위치', text: text(obj(row.sourceLocation).article) || text(obj(row.sourceLocation).supplementaryHeading) }]),
      quotes: text(row.citationText) ? [{ label: '', text: text(row.citationText) }] : [],
      signals: [], link: null,
      actions: row.scope === 'dongguk_rule' && ruleRef(obj(row.target).lawId, obj(row.target).title)
        ? [{ kind: 'lookup', label: '이 규정 검색', rule: ruleRef(obj(row.target).lawId, obj(row.target).title) }] : [],
    }));
    const incomingRows = rows.filter(row => row.direction === 'incoming').map(row => ({
      title: place(row), tone: '',
      badges: [],
      lines: [],
      quotes: text(row.citationText) ? [{ label: '', text: text(row.citationText) }] : [],
      signals: [], link: null,
      actions: ruleRef(obj(row.sourceLocation).lawId, obj(row.sourceLocation).title)
        ? [{ kind: 'lookup', label: '이 규정 검색', rule: ruleRef(obj(row.sourceLocation).lawId, obj(row.sourceLocation).title) }] : [],
    }));
    const laws = list(data.externalLaws).map(law => ({
      name: text(law.lawName),
      line: `${text(law.lawName)}${list(law.articles).length ? ` ${list(law.articles).map(text).join(', ')}` : ''}${law.confirmedLawName ? '' : ' (법령 여부 미확인)'}`,
    })).filter(law => law.name);
    const tableOf = items => ({ head: ['인용 대상', '구분', '위치', '원문'], rows: items.map(item => [item.title, item.badges.map(badge => badge.text).join(', '), item.lines.map(line => line.text).join(', '), item.quotes.map(quote => quote.text).join(' ')]) });
    const outSection = {
      kind: 'items', title: `이 규정이 인용하는 근거 (${count(counts.outgoing)}건)`,
      note: outgoing.length ? '' : NOTICE.noOutgoing, items: outgoing, table: tableOf(outgoing),
    };
    const coverageLine = incoming.scanned
      ? `색인 기준: ${when(incoming.indexedAt)}, ${count(incoming.indexedRules)}/${count(incoming.totalRules)}개 규정${incoming.complete ? '' : ' (일부 누락)'}${incoming.stale ? ' — 색인이 오래되어 최근 개정이 빠졌을 수 있습니다' : ''}`
      : text(incoming.notice);
    const inSection = {
      kind: 'items', title: `이 규정을 인용하는 교내 규정 (${count(counts.incoming)}건)`,
      note: [incoming.scanned && !incomingRows.length ? NOTICE.noIncoming : '', coverageLine].filter(Boolean).join(' '),
      items: incomingRows, table: { head: ['위치', '원문'], rows: incomingRows.map(item => [item.title, item.quotes.map(quote => quote.text).join(' ')]) },
    };
    const lawSection = laws.length ? { kind: 'facts', title: `인용한 국가 법령 (${laws.length}건)`, items: laws.map(law => ({ label: '', text: law.line })) } : null;
    // "…을 인용하는 규정"을 물으면 그쪽을 먼저 보여 준다.
    const order = context.incomingFirst ? [inSection, outSection, lawSection] : [outSection, lawSection, inSection];
    model.sections = order.filter(Boolean);
    if (laws.length) model.actions.push({ kind: 'tool', id: 'upper', label: '상위 법령으로 보기' });
    if (coverage.catalogAvailable === false) model.notes.push(NOTICE.noCatalog);
    if (count(data.omittedCount)) model.notes.push(`표시 한도를 넘은 ${count(data.omittedCount)}건은 생략했습니다. 조문 번호를 함께 적으면 그 조문의 인용만 봅니다.`);
    model.notes.push(NOTICE.references);
    model.summary = kept([
      { label: '이 규정이 인용하는 근거', text: `${count(counts.outgoing)}건` },
      { label: '이 규정을 인용하는 교내 규정', text: `${count(counts.incoming)}건` },
      { label: '인용 법령', text: laws.map(law => law.name).join(', ') },
    ]);
    return model;
  }

  // ── list_rule_history ──────────────────────────────────────────────────
  const dayNumber = value => Number((/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/.exec(text(value)) || []).slice(1).map(part => part.padStart(2, '0')).join('')) || 0;

  // Revisions as the server lists them, and the newest by its date.
  function revisions(data) {
    const rows = list(obj(data).history).map(item => ({ historyId: parse.positiveInt(item.historyId), revisedAt: text(item.revisedAt) })).filter(item => item.historyId);
    const latest = rows.reduce((best, row) => (!best || dayNumber(row.revisedAt) > dayNumber(best.revisedAt) ? row : best), null);
    const previous = rows.filter(row => row !== latest).reduce((best, row) => (!best || dayNumber(row.revisedAt) > dayNumber(best.revisedAt) ? row : best), null);
    return { rows, latest, previous };
  }

  function history(data, context = {}) {
    const lawId = parse.positiveInt(data.lawId);
    const { rows, latest } = revisions(data);
    const model = base('list_rule_history', '개정 연혁', name(obj(context.rule).title));
    if (!rows.length) {
      model.empty = NOTICE.noHistory;
      return model;
    }
    model.sourceUrl = parse.ruleUrl(lawId, latest.historyId);
    model.meta = [`개정본 ${rows.length}건`];
    model.sections.push({
      kind: 'items', title: `개정 연혁 (${rows.length}건)`,
      items: rows.map(row => ({
        title: row.revisedAt || '개정일 미상', tone: '',
        badges: row === latest ? [{ text: '최신', tone: 'ok' }] : [],
        lines: [], quotes: [], signals: [],
        link: parse.ruleUrl(lawId, row.historyId) ? { text: '이 개정본 원문', url: parse.ruleUrl(lawId, row.historyId) } : null,
        actions: row === latest ? [] : [{ kind: 'tool', id: 'versions', label: '최신본과 비교', extra: { fromHistoryId: row.historyId, toHistoryId: latest.historyId } }],
      })),
      table: { head: ['개정일', 'HISTORY_ID'], rows: rows.map(row => [row.revisedAt, String(row.historyId)]) },
    });
    model.summary = kept([{ label: '최근 개정일', text: latest.revisedAt }, { label: '개정본', text: `${rows.length}건` }]);
    return model;
  }

  // ── compare_rule_versions ──────────────────────────────────────────────
  const countsLine = counts => `추가 ${count(counts.added)}건 · 삭제 ${count(counts.removed)}건 · 변경 ${count(counts.changed)}건 · 동일 ${count(counts.unchanged)}건`;

  function diffItems(changes, label) {
    return list(changes).map(change => ({
      title: `${text(label(change))} — ${CHANGE[change.status || change.type] || text(change.status || change.type)}${change.headingChanged ? ' · 조문명 변경' : ''}`,
      before: plain(change.before),
      after: plain(change.after),
      truncated: Boolean(change.truncated),
    })).filter(item => item.before || item.after);
  }

  function versions(data, context = {}) {
    const counts = obj(data.counts);
    const appendix = obj(data.appendixComparison);
    const source = obj(data.source);
    const model = base('compare_rule_versions', '개정 전후 비교', name(data.title) || name(obj(context.rule).title));
    model.sourceUrl = parse.ruleLink(source.toUrl);
    model.partial = text(data.evidenceStatus) === 'partial';
    const span = [text(data.fromRevisedAt), text(data.toRevisedAt)].filter(Boolean).join(' → ');
    model.meta = [text(data.article), span].filter(Boolean);
    const articles = diffItems(data.changes, change => change.key);
    const annexes = diffItems(appendix.changes, change => change.appendix);
    if (articles.length) model.sections.push({ kind: 'diff', title: `조문 (${articles.length}건)`, items: articles });
    if (annexes.length) model.sections.push({ kind: 'diff', title: `별표 (${annexes.length}건)`, items: annexes });
    if (!articles.length && !annexes.length) model.empty = NOTICE.noChanges;
    if (data.changesTruncated) model.notes.push(`변경이 많아 앞의 ${articles.length}건만 받았습니다. 조문 번호를 함께 적으면 그 조문만 비교합니다.`);
    if (text(obj(data.originalComparison).scopeDescription)) model.notes.push(text(obj(data.originalComparison).scopeDescription));
    if (parse.ruleLink(source.fromUrl)) model.actions.push({ kind: 'link', label: '이전 개정본 원문', url: parse.ruleLink(source.fromUrl) });
    model.summary = kept([
      { label: '비교 구간', text: span },
      { label: '조문', text: countsLine(counts) },
      { label: '별표', text: appendix.counts ? countsLine(obj(appendix.counts)) : '' },
    ]);
    return model;
  }

  // ── verify_rule_citations ──────────────────────────────────────────────
  // What the reader must know about the text that was checked, before the
  // verdicts: it was cut, or it had no paragraphs for the server to go by.
  // `draft` is { total, sent, truncated, paragraphs, oneSentence, selection }
  // from the panel.
  // Without paragraphs the server reads every "제N조" as an article of the
  // rule named before it: "「여비규정」에 따라 지급한다. 붙임 사업계획서 제3조
  // 참조." gives 여비규정 제3조, which the text does not cite. So the note
  // matters as soon as one citation came back, except for a single sentence
  // typed on one line. A selection from a page has lost its line breaks, so
  // its one line says nothing about it.
  function cutNote(draft) {
    return `앞 ${count(draft.sent).toLocaleString('en-US')}자만 점검했습니다(전체 ${count(draft.total).toLocaleString('en-US')}자). 뒷부분의 인용은 점검하지 않았습니다.`;
  }
  function draftNotes(draft, cited) {
    const notes = [];
    if (draft.truncated) notes.push(cutNote(draft));
    const single = cited === 1 && draft.oneSentence === true && !draft.selection;
    if (draft.paragraphs === false && cited >= 1 && !single) notes.push(draft.selection ? NOTICE.selectionParagraph : NOTICE.oneParagraph);
    return notes;
  }
  // The server answers a text with no citation with an error, not a card. When
  // only the front of a long text was sent, that answer is about the front.
  function failureNote(draft, code) {
    return draft && draft.truncated && code === 'NOT_FOUND' ? cutNote(draft) : '';
  }

  function verify(data, context = {}) {
    const totals = obj(data.summary);
    const rows = list(data.citations);
    const floating = list(data.floating);
    const cut = obj(data.truncated);
    const model = base('verify_rule_citations', '인용 점검', '');
    const line = `총 ${count(totals.total)}건: 조문 실존 ${count(totals.exists)} · ✗ 미존재 ${count(totals.notFound)} · ⚠ 확인필요 ${count(totals.needsReview)}`;
    model.meta = [line];
    model.cautions = draftNotes(obj(context.draft), rows.length);
    const tone = symbol => (symbol === '✓' ? 'ok' : symbol === '✗' ? 'bad' : 'warn');
    if (rows.length) {
      model.sections.push({
        kind: 'items', title: `인용 ${rows.length}건`,
        items: rows.map(row => {
          const rule = ruleRef(obj(row.rule).lawId, obj(row.rule).title);
          const article = /^제\d+조(?:의\d+)?$/.test(text(row.article)) ? text(row.article) : '';
          return {
            title: [text(row.symbol), text(row.raw)].filter(Boolean).join(' '), tone: tone(text(row.symbol)),
            badges: [], lines: kept([{ label: '', text: text(row.note) }]), quotes: [], signals: [], link: null,
            actions: rule && article && text(row.symbol) !== '✗' ? [{ kind: 'tool', id: 'article', label: '조문 보기', rule, extra: { article } }] : [],
          };
        }),
        table: { head: ['인용', '결과', '설명'], rows: rows.map(row => [text(row.raw), text(row.symbol), text(row.note)]) },
      });
    } else model.empty = NOTICE.noCitations;
    if (floating.length) {
      model.sections.push({
        kind: 'items', title: `규정명 미상 조문 인용 ${floating.length}건`, note: '문서 자체 조항이거나 문단 밖 규정 지칭일 수 있음',
        items: floating.map(item => ({ title: `⚠ ${text(item.raw)}`, tone: 'warn', badges: [], lines: kept([{ label: '', text: text(item.reason) }]), quotes: [], signals: [], link: null, actions: [] })),
      });
    }
    if (count(cut.citations) || count(cut.rules)) model.notes.push(`한도를 넘어 점검하지 않은 인용 ${count(cut.citations)}건, 규정 ${count(cut.rules)}건이 있습니다.`);
    if (text(data.basis)) model.notes.push(`검증 기준: ${text(data.basis)}`);
    model.notes.push(NOTICE.verify);
    model.summary = [{ label: '인용 점검', text: line }, ...model.cautions.map(note => ({ label: '점검 범위', text: note }))];
    return model;
  }

  // ── applicable_rule ────────────────────────────────────────────────────
  function applicable(data, context = {}) {
    const lawId = parse.positiveInt(data.lawId);
    const applied = obj(data.applied);
    const latest = obj(data.latest);
    const enforcement = obj(data.enforcement);
    const model = base('applicable_rule', '기준일 규정', name(data.title) || name(obj(context.rule).title));
    model.sourceUrl = parse.ruleLink(obj(data.source).url) || parse.ruleUrl(lawId, applied.historyId);
    const state = data.isLatest ? '기준일 적용본이 곧 현행' : `이후 ${count(data.laterCount)}회 개정됨`;
    model.meta = [`기준일 ${text(data.targetDate)}`];
    model.sections.push({
      kind: 'facts', title: '',
      items: kept([
        { label: '기준일', text: text(data.targetDate) },
        { label: '기준일 적용 개정본', text: text(applied.revisedAt) },
        { label: '현행 여부', text: state },
        { label: '직전 개정본', text: text(obj(data.previous).revisedAt) },
        { label: '다음 개정본', text: text(obj(data.next).revisedAt) },
        { label: '최신 개정본', text: text(latest.revisedAt) },
        { label: '부칙의 최신 시행일', text: text(enforcement.latest) },
        { label: '판단 기준', text: text(data.basis) },
      ]),
    });
    for (const article of list(data.articles)) {
      const body = plain(article.content);
      if (body) model.sections.push({ kind: 'prose', title: `기준일 적용 본문 — ${text(article.article)}`, text: body });
    }
    const changes = diffItems(obj(data.comparison).changes, change => change.key);
    if (changes.length) model.sections.push({ kind: 'diff', title: `기준일 적용본과 현행본 (${changes.length}건)`, items: changes });
    if (text(data.caveat)) model.notes.push(text(data.caveat));
    if (parse.positiveInt(applied.historyId)) {
      model.actions.push({ kind: 'tool', id: 'fulltext', label: '이 개정본 전문 보기', extra: { historyId: parse.positiveInt(applied.historyId) } });
      if (!data.isLatest && parse.positiveInt(latest.historyId)) {
        model.actions.push({ kind: 'tool', id: 'versions', label: '현행본과 비교', extra: { fromHistoryId: parse.positiveInt(applied.historyId), toHistoryId: parse.positiveInt(latest.historyId) } });
      }
    }
    model.summary = kept([
      { label: `기준일 ${text(data.targetDate)} 적용 개정본`, text: text(applied.revisedAt) },
      { label: '현행 여부', text: state },
    ]);
    return model;
  }

  // ── check_rule_updates ─────────────────────────────────────────────────
  function updates(data, context = {}) {
    const results = list(data.results);
    const recent = data.recent && typeof data.recent === 'object' ? data.recent : null;
    const model = base('check_rule_updates', '개정 여부 점검', '');
    model.meta = [data.checkedAt ? `확인 시각 ${when(data.checkedAt)}` : '', `현행 규정 목록 ${count(obj(data.coverage).catalogRules)}건`].filter(Boolean);
    model.snapshot = obj(data.nextSnapshot);
    if (results.length) {
      model.sections.push({
        kind: 'items', title: `규정 ${results.length}건`,
        items: results.map(row => {
          const rule = ruleRef(row.lawId, row.title);
          const changed = row.status === 'changed';
          return {
            title: name(row.title) || '(현행 목록에 없음)', tone: changed ? 'warn' : '',
            badges: UPDATE[row.status] ? [{ text: UPDATE[row.status], tone: changed ? 'warn' : row.status === 'unchanged' ? 'ok' : '' }] : [],
            lines: kept([
              { label: '개정일', text: text(row.revisedAt) },
              { label: '지난 확인', text: row.previousHistoryId ? text(context.seenAt) : '' },
            ]),
            quotes: [], signals: [], link: parse.ruleUrl(row.lawId, row.currentHistoryId) ? { text: '규정 원문 열기', url: parse.ruleUrl(row.lawId, row.currentHistoryId) } : null,
            actions: !rule ? [] : changed
              ? [{ kind: 'tool', id: 'versions', label: '바뀐 내용 보기', rule, extra: { fromHistoryId: parse.positiveInt(row.previousHistoryId), toHistoryId: parse.positiveInt(row.currentHistoryId) } }]
              : [{ kind: 'tool', id: 'history', label: '개정 연혁', rule }],
          };
        }),
        table: { head: ['규정', '상태', '개정일'], rows: results.map(row => [name(row.title) || '(현행 목록에 없음)', UPDATE[row.status] || '', text(row.revisedAt)]) },
      });
      if (results.some(row => row.status === 'first_seen')) model.notes.push(NOTICE.firstSeen);
    }
    if (recent) {
      const rules = list(recent.rules);
      model.sections.push({
        kind: 'items',
        title: `${text(recent.since)} 이후 개정된 규정 (${count(recent.total)}건${recent.truncated ? `, 상위 ${rules.length}건 표시` : ''})`,
        note: rules.length ? '' : NOTICE.noRecent,
        items: rules.map(row => {
          const rule = ruleRef(row.lawId, row.title);
          return {
            title: name(row.title), tone: '', badges: [],
            lines: kept([{ label: '개정일', text: text(row.revisedAt) }]),
            quotes: [], signals: [], link: null,
            actions: rule ? [{ kind: 'tool', id: 'versions', label: '개정 전후 비교', rule }] : [],
          };
        }),
        table: { head: ['개정일', '규정'], rows: rules.map(row => [text(row.revisedAt), name(row.title)]) },
      });
    }
    model.summary = kept([
      ...results.map(row => ({ label: name(row.title) || '(현행 목록에 없음)', text: [UPDATE[row.status], row.revisedAt ? `개정 ${text(row.revisedAt)}` : ''].filter(Boolean).join(' · ') })),
      recent ? { label: `${text(recent.since)} 이후 개정된 규정`, text: `${count(recent.total)}건` } : null,
    ]);
    return model;
  }

  // ── get_rule_toc ───────────────────────────────────────────────────────
  function toc(data, context = {}) {
    const lawId = parse.positiveInt(data.lawId);
    const lines = list(data.headings).map(line => {
      const match = /^(#{1,6})\s+(.*)$/.exec(text(line));
      const body = match ? match[2].trim() : text(line);
      const article = /^제\s*\d+\s*조(?:\s*의\s*\d+)?/.exec(body);
      return { level: match ? match[1].length : 3, text: match && match[1].length === 1 ? name(body) : body, article: article ? article[0].replace(/\s+/g, '') : '' };
    }).filter(line => line.text);
    const model = base('get_rule_toc', '목차', name(data.title) || name(obj(context.rule).title));
    model.sourceUrl = parse.ruleLink(obj(data.source).url) || parse.ruleUrl(lawId, data.historyId);
    model.meta = [data.revisedAt ? `개정 ${text(data.revisedAt)}` : ''].filter(Boolean);
    const body = lines.filter(line => line.level > 1);
    if (body.length) model.sections.push({ kind: 'outline', title: '', items: body });
    else model.empty = NOTICE.noHeadings;
    const articles = body.filter(line => line.article).length;
    model.summary = kept([{ label: '조문', text: articles ? `${articles}개` : '' }, { label: '개정일', text: text(data.revisedAt) }]);
    return model;
  }

  // ── get_service_info ───────────────────────────────────────────────────
  function service(data) {
    const privacy = obj(data.privacy);
    const model = base('get_service_info', '서비스 정보', '');
    model.sections.push({
      kind: 'facts', title: '',
      items: kept([
        { label: '서버 버전', text: text(data.version) },
        { label: '도구', text: data.toolCount != null ? `${count(data.toolCount)}개` : '' },
        { label: '읽기 전용', text: data.readOnly === true ? '예' : data.readOnly === false ? '아니요' : '' },
        { label: '규정 원문 출처', text: text(data.source) },
        { label: '조회 범위', text: text(obj(data.limits).contentScope) },
      ]),
    });
    const usage = list(data.usage).map(text).filter(Boolean);
    if (usage.length) model.sections.push({ kind: 'facts', title: '쓰는 방법', items: usage.map(line => ({ label: '', text: line })) });
    for (const note of [text(data.disclaimer), text(obj(privacy.queryLog).notice), text(obj(privacy.inputGate).notice), text(obj(data.campus).notice)]) {
      if (note) model.notes.push(note);
    }
    model.summary = kept([{ label: '서버 버전', text: text(data.version) }, { label: '도구', text: data.toolCount != null ? `${count(data.toolCount)}개` : '' }]);
    return model;
  }

  // ── search_rule (규정 이름 찾기) ────────────────────────────────────────
  function titles(data) {
    const rows = list(data.rules);
    const counts = obj(data.counts);
    const query = obj(data.query);
    const model = base('search_rule', '규정 이름 찾기', '');
    model.heading = text(query.keyword) ? `‘${text(query.keyword)}’ — 규정 이름 찾기` : model.heading;
    model.meta = [`전체 ${count(counts.sourceTotal)}건 가운데 ${rows.length}건`];
    if (rows.length) {
      model.sections.push({
        kind: 'items', title: '',
        items: rows.map(row => {
          const rule = ruleRef(row.lawId, row.title);
          return {
            title: name(row.title), tone: '', badges: [],
            lines: kept([{ label: '규정 번호', text: text(row.code) }, { label: '개정일', text: text(row.revisedAt) }]),
            quotes: [], signals: [],
            link: parse.ruleUrl(row.lawId, row.historyId) ? { text: '규정 원문 열기', url: parse.ruleUrl(row.lawId, row.historyId) } : null,
            actions: rule ? [{ kind: 'tool', id: 'toc', label: '목차', rule }, { kind: 'tool', id: 'upper', label: '상위 법령', rule }] : [],
          };
        }),
        table: { head: ['규정', '규정 번호', '개정일'], rows: rows.map(row => [name(row.title), text(row.code), text(row.revisedAt)]) },
      });
    } else model.empty = NOTICE.noTitles;
    if (parse.positiveInt(data.nextOffset)) model.actions.push({ kind: 'more', label: '다음 결과 보기', offset: data.nextOffset });
    model.summary = kept([{ label: '이름이 맞는 규정', text: `${count(counts.sourceTotal)}건` }]);
    return model;
  }

  // ── search_rule_deep ───────────────────────────────────────────────────
  // The found rules go to the ordinary rule cards; this is the card above them.
  function deep(raw) {
    const data = obj(raw);
    const index = obj(data.index);
    const documents = list(data.documents);
    const model = base('search_rule_deep', '여러 규정 본문 탐색', '');
    model.heading = text(data.query) ? `‘${text(data.query)}’ — 여러 규정 본문 탐색` : model.heading;
    model.partial = text(data.evidenceStatus) === 'partial';
    model.meta = [`규정 ${documents.length}건`];
    model.sections.push({
      kind: 'facts', title: '',
      items: kept([
        { label: '찾은 말', text: list(data.terms).map(text).filter(Boolean).join(', ') },
        { label: '찾지 못한 말', text: list(data.missingTerms).map(text).filter(Boolean).join(', ') },
        { label: '색인', text: index.indexedRules != null ? `${count(index.indexedRules)}/${count(index.totalRules)}개 규정${index.complete ? '' : ' (일부 누락)'}${index.stale ? ' — 색인이 오래되어 최근 개정이 빠졌을 수 있습니다' : ''}` : '' },
      ]),
    });
    if (!documents.length) model.empty = NOTICE.noDocuments;
    const rules = documents.map(document => {
      const lawId = parse.positiveInt(document.lawId);
      if (!lawId) return null;
      return {
        lawId,
        historyId: parse.positiveInt(document.historyId),
        title: name(document.title) || `규정 ${lawId}`,
        revisedAt: text(document.revisedAt),
        sourceUrl: parse.ruleUrl(lawId, document.historyId),
        partial: false,
        articles: list(document.articles).map(parse.articleOf).filter(Boolean),
      };
    }).filter(Boolean);
    model.summary = kept([{ label: '찾은 규정', text: rules.map(rule => rule.title).join(', ') }]);
    return { model, rules };
  }

  // ── get_rule_full_text ─────────────────────────────────────────────────
  // `sections` are the blocks of the whole text; `annexKeys` narrows it to the
  // appendices the question named.
  function fullText({ rule, sections, complete, annexKeys } = {}) {
    const all = list(sections);
    const wanted = list(annexKeys);
    const found = wanted.length ? parse.annexSections(all, wanted) : [];
    const shown = found.length ? found : all;
    const model = base('get_rule_full_text', found.length ? '별표' : '전문', name(obj(rule).title));
    model.sourceUrl = parse.ruleLink(obj(rule).sourceUrl) || parse.ruleUrl(obj(rule).lawId, obj(rule).historyId);
    model.meta = [obj(rule).revisedAt ? `개정 ${text(rule.revisedAt)}` : ''].filter(Boolean);
    for (const section of shown) {
      const heading = [text(section.label), section.title ? (/^제\d/.test(text(section.label)) ? `(${text(section.title)})` : text(section.title)) : ''].filter(Boolean).join(' ');
      if (heading || text(section.text)) model.sections.push({ kind: 'prose', title: heading, text: String(section.text || '') });
    }
    if (!model.sections.length) model.empty = '서버가 돌려준 본문이 없습니다.';
    if (wanted.length && !found.length) model.notes.push(NOTICE.noAnnex);
    if (!complete) model.notes.push(NOTICE.fullTextCut);
    const annexes = all.filter(section => parse.annexKey(section.label) !== null && /^[\[〔<]/.test(text(section.label)));
    model.summary = kept([
      { label: '조문', text: `${all.filter(section => /^제\d+조/.test(text(section.label))).length}개` },
      { label: '별표', text: annexes.length ? annexes.map(section => text(section.label)).join(', ') : '' },
    ]);
    return model;
  }

  const BUILDERS = {
    get_rule_upper_laws: upperLaws,
    get_rule_references: references,
    list_rule_history: history,
    compare_rule_versions: versions,
    verify_rule_citations: verify,
    applicable_rule: applicable,
    check_rule_updates: updates,
    get_rule_toc: toc,
    get_service_info: service,
    search_rule: titles,
  };

  function build(tool, data, context) {
    const builder = BUILDERS[tool];
    return builder ? builder(obj(data), obj(context)) : null;
  }

  // ── what the copy buttons take ────────────────────────────────────────
  const paragraph = value => `<p>${copy.escapeHtml(value).replace(/\n/g, '<br>')}</p>`;

  function tableForms(table) {
    const head = list(table.head);
    const rows = list(table.rows);
    const cell = value => text(value).replace(/\s*\n\s*/g, ' ');
    return {
      text: [head, ...rows].map(row => row.map(cell).join('\t')).join('\n'),
      html: `<table border="1" cellspacing="0" cellpadding="4"><tr>${head.map(value => `<th>${copy.escapeHtml(value)}</th>`).join('')}</tr>${rows.map(row => `<tr>${row.map(value => `<td>${copy.escapeHtml(cell(value))}</td>`).join('')}</tr>`).join('')}</table>`,
    };
  }

  function itemLines(item) {
    const out = [`${item.title}${item.badges.length ? ` (${item.badges.map(badge => badge.text).join(', ')})` : ''}`];
    for (const line of item.lines) out.push(`  ${line.label ? `${line.label}: ` : ''}${line.text}`);
    for (const quote of item.quotes) out.push(`  ${quote.label ? `${quote.label}: ` : ''}${quote.text}`);
    for (const signal of item.signals) out.push(`  [${signal.label}] ${signal.text}`);
    if (item.link) out.push(`  ${item.link.url}`);
    return out.join('\n');
  }

  function sectionForms(section) {
    const blocks = [];
    const push = (plainText, html) => { if (plainText) blocks.push({ text: plainText, html: html || paragraph(plainText) }); };
    if (section.title) push(`[${section.title}]`, `<p><b>${copy.escapeHtml(section.title)}</b></p>`);
    if (section.note) push(section.note);
    if (section.kind === 'items') {
      // A table for a document; the lines under it carry what the table leaves out.
      if (section.table && section.items.length) {
        const table = tableForms(section.table);
        push(table.text, table.html);
      }
      const detail = section.items.filter(item => !section.table || item.quotes.length || item.signals.length);
      if (detail.length) push(detail.map(itemLines).join('\n'));
    } else if (section.kind === 'facts') {
      push(section.items.map(item => `${item.label ? `${item.label}: ` : ''}${item.text}`).join('\n'));
    } else if (section.kind === 'outline') {
      push(section.items.map(item => `${'  '.repeat(Math.max(0, item.level - 2))}${item.text}`).join('\n'));
    } else if (section.kind === 'prose') {
      const body = copy.bodyForms(section.text);
      push(body.text, body.html);
    } else if (section.kind === 'diff') {
      for (const item of section.items) {
        push(`■ ${item.title}`, `<p><b>${copy.escapeHtml(item.title)}</b></p>`);
        const before = copy.bodyForms(item.before);
        const after = copy.bodyForms(item.after);
        push(`(이전)\n${before.text || '없음'}`, `<p>(이전)</p>${before.html || paragraph('없음')}`);
        push(`(이후)\n${after.text || '없음'}`, `<p>(이후)</p>${after.html || paragraph('없음')}`);
      }
    }
    return blocks;
  }

  // The whole card: heading, the server's values, its notes, the source link.
  function bundle(model) {
    if (!model) return { text: '', html: '' };
    const blocks = [{ text: model.heading, html: `<h3>${copy.escapeHtml(model.heading)}</h3>` }];
    const push = (plainText, html) => { if (plainText) blocks.push({ text: plainText, html: html || paragraph(plainText) }); };
    push(model.meta.join(' · '));
    for (const note of model.cautions || []) push(note);
    push(model.empty);
    for (const section of model.sections) blocks.push(...sectionForms(section));
    for (const note of model.notes) push(note);
    if (model.sourceUrl) push(`원문: ${model.sourceUrl}`, `<p>원문: <a href="${copy.escapeHtml(model.sourceUrl)}">${copy.escapeHtml(model.sourceUrl)}</a></p>`);
    return { text: blocks.map(block => block.text).join('\n\n'), html: blocks.map(block => block.html).join('') };
  }

  // The summary lines alone.
  function summaryBundle(model) {
    if (!model || !model.summary.length) return { text: '', html: '' };
    const title = `요약 — ${model.heading}`;
    const lines = model.summary.map(line => `${line.label}: ${line.text}`);
    return {
      text: [title, ...lines].join('\n'),
      html: `<p><b>${copy.escapeHtml(title)}</b></p><ul>${model.summary.map(line => `<li><b>${copy.escapeHtml(line.label)}</b>: ${copy.escapeHtml(line.text)}</li>`).join('')}</ul>`,
    };
  }

  const WORDS = { RELATION, IDENTITY, ARTICLE_STATE, LEVEL, SCOPE, UPDATE, CHANGE };
  return { NOTICE, WORDS, LAW_HEAD, build, deep, fullText, revisions, bundle, summaryBundle, when, failureNote };
});

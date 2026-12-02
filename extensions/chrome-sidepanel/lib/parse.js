'use strict';

// Turns a public /mcp/rules JSON or SSE body into the fields the panel shows.
// Finance tools are refused. Rule links stay on the official rule host.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.parse = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // The sixteen tools of the public rules profile. A result of any other tool
  // (the finance profile's) is refused.
  const PUBLIC_TOOLS = new Set([
    'get_service_info', 'lookup_dongguk_rule', 'search_rule', 'get_rule_content', 'get_rule_full_text', 'get_rule_toc',
    'list_rule_history', 'compare_rule_versions', 'verify_rule_citations', 'applicable_rule', 'search_rule_deep',
    'compare_university_rules', 'compare_university_topic', 'check_rule_updates', 'get_rule_references', 'get_rule_upper_laws',
  ]);
  // Tools whose result lib/cards.js turns into a card, from the data as sent.
  const CARD_TOOLS = new Set([
    'get_service_info', 'get_rule_toc', 'list_rule_history', 'compare_rule_versions', 'verify_rule_citations',
    'applicable_rule', 'search_rule_deep', 'check_rule_updates', 'get_rule_references', 'get_rule_upper_laws',
  ]);
  const RULE_VIEW = 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv';
  const COMPARISON_TOOLS = new Set(['compare_university_topic', 'compare_university_rules']);
  const RULE_URL = /^https:\/\/rule\.dongguk\.edu\/lmxsrv\/law\/lawFullView\.srv\?SEQ=\d+&SEQ_HISTORY=\d+$/;

  function positiveInt(value) {
    const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }

  function collapseSpacedTitle(title) {
    const text = String(title || '').replace(/\s+/g, ' ').trim();
    if (/^(?:\S\s+)+\S$/.test(String(title || '').trim())) return String(title).trim().replace(/\s+/g, '');
    return text;
  }

  function ruleLink(url) {
    return RULE_URL.test(String(url || '')) ? String(url) : '';
  }

  // The official page of one revision of a rule, from the two numbers the
  // server gives where it gives no address.
  function ruleUrl(lawId, historyId) {
    const law = positiveInt(lawId);
    const history = positiveInt(historyId);
    return law && history ? `${RULE_VIEW}?SEQ=${law}&SEQ_HISTORY=${history}` : '';
  }

  // A link to another university's site or to law.go.kr. The address comes
  // from the server; only plain web addresses are turned into links.
  function externalLink(url) {
    try {
      const parsed = new URL(String(url || ''));
      if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) return '';
      return parsed.href;
    } catch {
      return '';
    }
  }

  // "[별표 1]" → "1", "<별표1의2>" → "1의2", "[별표]" → "", "제7조" → null.
  function annexKey(label) {
    const match = /별\s*표\s*(\d+(?:\s*의\s*\d+)?)?/.exec(String(label || ''));
    return match ? (match[1] || '').replace(/\s+/g, '') : null;
  }

  // The appendices an article points to, in the order it names them.
  function annexRefs(text) {
    const keys = [];
    for (const match of String(text || '').matchAll(/별\s*표\s*(\d+(?:\s*의\s*\d+)?)?/g)) {
      const key = (match[1] || '').replace(/\s+/g, '');
      if (!keys.includes(key)) keys.push(key);
    }
    return keys;
  }

  // Appendix blocks of a full text that match the keys. A bare "별표" matches
  // only when the rule has a single appendix.
  function annexSections(sections, keys) {
    const annexes = (Array.isArray(sections) ? sections : []).filter(section => annexKey(section.label) !== null && /^[\[〔<]/.test(section.label));
    const wanted = Array.isArray(keys) ? keys : [];
    return annexes.filter(section => {
      const key = annexKey(section.label);
      if (wanted.includes(key)) return true;
      return wanted.includes('') && annexes.length === 1;
    });
  }

  function headingOf(line) {
    let trimmed = String(line || '').trim().replace(/^#{1,6}\s+/, '');
    if (trimmed.startsWith('**') && trimmed.endsWith('**') && trimmed.length > 4) trimmed = trimmed.slice(2, -2).trim();
    const article = /^(제\s*\d+\s*조(?:\s*의\s*\d+)?)(?:\s*[(（]([^)）\n]{1,80})[)）])?/.exec(trimmed);
    if (article) {
      const rest = trimmed.slice(article[0].length).trim();
      if (!article[2] && rest && /^[가-힣]/.test(rest)) return null;
      return { label: article[1].replace(/\s+/g, ''), title: (article[2] || '').trim(), rest };
    }
    const annex = /^(\[(?:별표|별지|서식)[^\]]{0,80}\]|〔(?:별표|별지|서식)[^〕]{0,80}〕|<[^>\n]{0,40}별\s*표[^>\n]{0,40}>)\s*(.*)$/.exec(trimmed);
    if (annex) return { label: annex[1].replace(/\s+/g, ' ').trim(), title: annex[2].trim(), rest: '' };
    return null;
  }

  function splitExcerpt(text) {
    const lines = String(text || '').replace(/\r\n?/g, '\n').split('\n');
    const sections = [];
    let current = null;
    const push = () => { if (current) sections.push(current); };
    for (const line of lines) {
      const head = headingOf(line);
      if (head) {
        push();
        current = { label: head.label, title: head.title, lines: head.rest ? [head.rest] : [] };
      } else if (!current) {
        if (line.trim()) current = { label: '', title: '', lines: [line] };
      } else current.lines.push(line);
    }
    push();
    return sections.map(section => ({
      label: section.label,
      title: section.title,
      text: section.lines.join('\n').replace(/^\n+|\n+$/g, ''),
    })).filter(section => section.label || section.text.trim());
  }

  function parseRpcPayload(text) {
    const raw = String(text || '').replace(/^\uFEFF/, '').trim();
    if (!raw) throw new Error('빈 응답');
    if (raw.startsWith('{') || raw.startsWith('[')) return JSON.parse(raw);
    const chunks = raw.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim())
      .filter(line => line && line !== '[DONE]');
    if (!chunks.length) throw new Error('응답 형식');
    return JSON.parse(chunks[chunks.length - 1]);
  }

  function candidateOf(item) {
    if (!item || typeof item !== 'object') return null;
    const lawId = positiveInt(item.lawId);
    if (!lawId) return null;
    return {
      lawId,
      title: collapseSpacedTitle(item.title) || `규정 ${lawId}`,
      revisedAt: typeof item.revisedAt === 'string' ? item.revisedAt : '',
    };
  }

  function articleOf(item) {
    if (!item || typeof item !== 'object') return null;
    const label = String(item.article || '').replace(/\s+/g, '');
    const text = String(item.content || '');
    if (!label && !text.trim()) return null;
    const lines = text.split('\n');
    const head = headingOf(lines[0] || '');
    // "### 제6조(제목) ① …" keeps its first paragraph on the heading line.
    const body = head ? [head.rest, lines.slice(1).join('\n').replace(/^\n+/, '')].filter(Boolean).join('\n') : text;
    return {
      label: /^제\d+조(?:의\d+)?$/.test(label) ? label : (head?.label || label),
      title: head?.title || '',
      text: body.trim() ? body : text,
    };
  }

  function parseRule(rule) {
    if (!rule || typeof rule !== 'object') return null;
    const lawId = positiveInt(rule.lawId);
    if (!lawId) return null;
    return {
      lawId,
      historyId: positiveInt(rule.historyId),
      title: collapseSpacedTitle(rule.title) || `규정 ${lawId}`,
      revisedAt: typeof rule.revisedAt === 'string' ? rule.revisedAt : '',
      sourceUrl: ruleLink(rule.sourceUrl),
      partial: rule.evidenceStatus === 'partial',
      articles: splitExcerpt(rule.excerpt && typeof rule.excerpt.text === 'string' ? rule.excerpt.text : ''),
    };
  }

  const SCHOOL_STATES = {
    quoted: 'found', retrieved: 'found', partial: 'found',
    '자료 없음': 'none', no_match_in_scope: 'none',
    unavailable: 'failed', unsupported: 'unsupported',
  };

  function text(value) {
    return typeof value === 'string' ? value : '';
  }

  // One appendix row of a delegation table, as a sentence the panel can list.
  function appendixRowOf(row) {
    if (!row || typeof row !== 'object') return null;
    const matter = [text(row.context), text(row.matter)].filter(Boolean).join(' > ');
    if (!matter) return null;
    const column = [text(row.headerGroup).replace(/\s+/g, ''), text(row.roleHeader)].filter(Boolean).join(' > ');
    const basis = row.confirmBasis === 'legend' ? '범례 확인' : row.confirmBasis === 'headerGroup' ? '머리칸 기준' : '뜻 미확인';
    const mark = text(row.mark) ? `표시 ${text(row.mark)}${column ? ` (${column})` : ''}` : '';
    const meaning = text(row.legend) ? `${text(row.legend)} · ${basis}` : basis;
    const citation = text(row.citation).replace(/\s*https?:\/\/\S+/g, '').trim();
    return { matter, mark, meaning, citation };
  }

  function schoolBase(entry) {
    const state = SCHOOL_STATES[entry.status] || 'failed';
    return {
      key: text(entry.university),
      name: text(entry.name) || text(entry.university) || '대학',
      state,
      partial: entry.status === 'partial',
      code: state === 'failed' ? text(entry.code) || text(entry.failures?.[0]?.code) : '',
      ruleName: '',
      items: [],
      amounts: [],
      appendixRows: [],
      note: text(entry.note) || text(entry.notice),
    };
  }

  function comparisonItem(ruleName, article, body, entry) {
    const parsed = articleOf({ article, content: body });
    if (!parsed) return null;
    return {
      ruleName: text(ruleName),
      label: parsed.label,
      title: parsed.title,
      text: parsed.text,
      url: externalLink(entry.url),
      revisedAt: text(entry.revisedAt),
      effectiveAt: text(entry.effectiveAt),
    };
  }

  // compare_university_topic: one row per university.
  function schoolFromRow(row) {
    const school = schoolBase(row);
    school.ruleName = text(row.ruleName);
    const item = text(row.quote) ? comparisonItem(row.ruleName, row.article, row.quote, row) : null;
    if (item) school.items.push(item);
    else if (school.state === 'found' && school.ruleName) {
      school.items.push({ ruleName: school.ruleName, label: text(row.article), title: '', text: '', url: externalLink(row.url), revisedAt: text(row.revisedAt), effectiveAt: text(row.effectiveAt) });
    }
    const amounts = Array.isArray(row.amountQuotes) ? row.amountQuotes : [];
    for (const amount of amounts) {
      const sentence = text(typeof amount === 'string' ? amount : amount?.quote || amount?.amountQuote).replace(/\s+/g, ' ').trim();
      if (sentence && !school.amounts.includes(sentence) && school.amounts.length < 8) school.amounts.push(sentence);
    }
    for (const entry of Array.isArray(row.delegationRows) ? row.delegationRows : []) {
      const line = appendixRowOf(entry);
      if (line && school.appendixRows.length < 12) school.appendixRows.push(line);
    }
    return school;
  }

  // compare_university_rules: one column per university, several articles.
  function schoolFromColumn(column) {
    const school = schoolBase(column);
    for (const article of Array.isArray(column.articles) ? column.articles : []) {
      const item = comparisonItem(article.universityRule, article.article, article.text, article);
      if (item) school.items.push(item);
    }
    school.ruleName = school.items[0]?.ruleName || '';
    return school;
  }

  function parseComparison(tool, data) {
    const entries = tool === 'compare_university_topic' ? data.rows : data.columns;
    const schools = (Array.isArray(entries) ? entries : [])
      .filter(entry => entry && typeof entry === 'object')
      .map(tool === 'compare_university_topic' ? schoolFromRow : schoolFromColumn);
    return {
      tool,
      topic: text(data.topic),
      checkedAt: text(data.checkedAt),
      stored: data.source === 'precomputed_index',
      frame: text(data.issueFrame?.label),
      schools,
    };
  }

  // A page of get_rule_full_text, split into articles and appendices.
  function parseFullText(data) {
    const coverage = data.textCoverage && typeof data.textCoverage === 'object' ? data.textCoverage : {};
    const next = coverage.nextArguments && typeof coverage.nextArguments === 'object' ? coverage.nextArguments : null;
    const more = Boolean(coverage.hasMore) && next && positiveInt(next.law_id) && typeof next.cursor === 'string';
    return {
      lawId: positiveInt(data.lawId),
      historyId: positiveInt(data.historyId),
      sourceUrl: ruleLink(data.sourceUrl),
      markdown: text(data.contentMarkdown),
      next: more ? { law_id: positiveInt(next.law_id), ...(positiveInt(next.history_id) ? { history_id: positiveInt(next.history_id) } : {}), ...(positiveInt(next.max_chars) ? { max_chars: positiveInt(next.max_chars) } : {}), cursor: next.cursor } : null,
    };
  }

  function failure(code, message, extra = {}) {
    return { ok: false, code, message, hint: extra.hint || '', candidates: extra.candidates || [] };
  }

  function parseToolResult(payload) {
    if (!payload || typeof payload !== 'object') return failure('BAD_RESPONSE', '응답을 읽지 못했습니다.');
    if (payload.error) return failure('RPC_ERROR', payload.error.message || '서버 오류');
    const structured = payload.result?.structuredContent;
    if (!structured || typeof structured !== 'object') {
      const text = Array.isArray(payload.result?.content)
        ? payload.result.content.find(item => item && item.type === 'text')?.text
        : '';
      return failure('BAD_RESPONSE', text || '구조화된 결과가 없습니다.');
    }
    if (!PUBLIC_TOOLS.has(structured.tool)) return failure('UNEXPECTED_TOOL', '공개 규정 조회 결과가 아닙니다.');
    if (structured.ok === false) {
      const error = structured.error || {};
      const details = error.details && typeof error.details === 'object' ? error.details : {};
      const candidates = Array.isArray(details.candidates) ? details.candidates.map(candidateOf).filter(Boolean) : [];
      return failure(error.code || 'ERROR', error.message || '조회에 실패했습니다.', { hint: error.hint || '', candidates });
    }
    const data = structured.data && typeof structured.data === 'object' ? structured.data : {};
    if (CARD_TOOLS.has(structured.tool)) return { ok: true, kind: 'card', tool: structured.tool, data };
    if (COMPARISON_TOOLS.has(structured.tool)) return { ok: true, kind: 'comparison', comparison: parseComparison(structured.tool, data) };
    if (structured.tool === 'get_rule_full_text') return { ok: true, kind: 'fulltext', fullText: parseFullText(data) };
    if (structured.tool === 'lookup_dongguk_rule') {
      const rules = Array.isArray(data.rules) ? data.rules.map(parseRule).filter(Boolean) : [];
      return { ok: true, kind: 'lookup', rules };
    }
    if (structured.tool === 'search_rule') {
      const rules = Array.isArray(data.rules) ? data.rules.map(candidateOf).filter(Boolean) : [];
      return { ok: true, kind: 'search', rules, tool: structured.tool, data };
    }
    const fromArticles = Array.isArray(data.articles) ? data.articles.map(articleOf).filter(Boolean) : [];
    return {
      ok: true,
      kind: 'article',
      article: {
        lawId: positiveInt(data.lawId),
        historyId: positiveInt(data.historyId),
        title: collapseSpacedTitle(data.title),
        revisedAt: typeof data.revisedAt === 'string' ? data.revisedAt : '',
        sourceUrl: ruleLink(data.source?.url),
        articles: fromArticles.length ? fromArticles : splitExcerpt(data.contentMarkdown || ''),
      },
    };
  }

  return { PUBLIC_TOOLS, CARD_TOOLS, parseRpcPayload, parseToolResult, splitExcerpt, articleOf, positiveInt, ruleLink, ruleUrl, externalLink, annexKey, annexRefs, annexSections, collapseSpacedTitle };
});

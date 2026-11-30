'use strict';

const { listArticleBlocks } = require('./parsers.js');
const { appendixHeading, isBodyBoundary } = require('./appendices.js');
const { articleSelectors, appendixSelectors } = require('./lookup.js');

const LIMITS = Object.freeze({ rules: 1, articles: 20, characters: 600 });
const NOTICE = '발췌에 답이 없으면 같은 질문에 규정 용어 keywords 2~6개를 넣어 재조회하거나, 목차의 조문을 get_rule_content(article)로 여세요. 목차 자체는 근거가 아닙니다.';

function assistMode(args, value = process.env.DONGGUK_MCP_QUERY_ONLY_ASSIST) {
  if (!['hint', 'toc', 'both'].includes(value) || typeof args.query !== 'string' || !args.query.trim()) return 'off';
  // Presence matters: even an explicit default limit is the caller's choice.
  if (['keywords', 'terms', 'law_id', 'rule_keyword', 'history_id', 'article', 'chapter', 'grep', 'head', 'as_of',
    'max_rules', 'max_sections', 'max_chars', 'include_history'].some(key => Object.hasOwn(args, key))) return 'off';
  if (articleSelectors(args.query).length || appendixSelectors(args.query).length || /제\s*\d+\s*(?:장|절|관)(?![가-힣])/.test(args.query)) return 'off';
  return value;
}

function bodyHeadings(markdown) {
  const lines = String(markdown || '').split('\n');
  const boundary = lines.findIndex(line => isBodyBoundary(line) === 'supplementary' || appendixHeading(line));
  const body = (boundary < 0 ? lines : lines.slice(0, boundary)).join('\n');
  return listArticleBlocks(body).filter(block => !block.supplementary).map(block => {
    // A converter can put prose after the title on the same line. Never ship it as a title.
    const start = /^###[ \t]*제[ \t]*\d+[ \t]*조(?:[ \t]*의[ \t]*\d+)?[ \t]*[(（]/.exec(block.heading);
    if (!start) return null;
    let depth = 1, end = start[0].length;
    for (; end < block.heading.length && depth; end++) {
      if ('(（'.includes(block.heading[end])) depth++;
      if (')）'.includes(block.heading[end])) depth--;
    }
    if (depth) return null;
    const title = block.heading.slice(start[0].length, end - 1).trim();
    if (!title || title.length > 200) return null;
    return { article: block.canonical, heading: `${block.canonical}(${title})` };
  });
}

function collectToc(markdown, excerpt, lawId, historyId) {
  const shown = new Set(bodyHeadings(excerpt).filter(Boolean).map(row => row.article));
  const rows = bodyHeadings(markdown);
  return { lawId, historyId, rows: rows.map(row => row && ({ ...row, excerpted: shown.has(row.article) })) };
}

function buildAssist(mode, query, sources, rules, limits = LIMITS) {
  if (mode === 'off' || !rules.length) return null;
  const data = { keywordsMissing: true };
  const parts = [];
  if (mode === 'hint' || mode === 'both') {
    data.notice = NOTICE;
    data.suggestedNextCalls = [
      { tool: 'lookup_dongguk_rule', arguments: { query }, fill: { keywords: '질문에 맞는 규정 용어 2~6개' } },
      { tool: 'get_rule_content', arguments: { law_id: rules[0].lawId, history_id: rules[0].historyId }, fill: { article: '확인할 본칙 조문 번호' } },
    ];
    parts.push(NOTICE);
  }
  if (mode === 'toc' || mode === 'both') {
    const label = '목차(근거 아님; *는 이미 발췌된 조문). 생략분은 get_rule_toc(law_id, history_id)로 확인하세요.';
    let remaining = limits.characters - label.length;
    data.toc = [];
    const display = [label];
    for (const source of sources.slice(0, limits.rules)) {
      const prefix = `LAW_ID ${source.lawId} / HISTORY_ID ${source.historyId}: `;
      // Reserve the entire footer before admitting headings; never truncate a title.
      const reserve = prefix.length + ` (생략 ${source.rows.length}개)`.length + 1;
      const headings = [];
      let used = reserve;
      for (const row of source.rows) {
        if (!row || headings.length >= limits.articles) continue;
        const heading = row.heading + (row.excerpted ? '*' : '');
        if (used + heading.length + 2 > remaining) break;
        headings.push(heading); used += heading.length + 2;
      }
      if (reserve > remaining) break;
      const omitted = source.rows.length - headings.length;
      data.toc.push({ lawId: source.lawId, historyId: source.historyId, headings, omitted });
      display.push(prefix + headings.join(', ') + ` (생략 ${omitted}개)`);
      remaining -= used;
    }
    data.tocNotice = label;
    parts.push(display.join('\n'));
  }
  return { data, text: '\n\n---\n\n' + parts.join('\n\n') };
}

module.exports = { assistMode, collectToc, buildAssist, LIMITS };

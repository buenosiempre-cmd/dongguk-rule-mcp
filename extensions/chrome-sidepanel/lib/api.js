'use strict';

// Public rules endpoint only. No Authorization header and no finance tools.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.api = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ENDPOINT = 'https://dgu.kr-univ-rules.com/mcp/rules';
  const FAQ_URL = 'https://dgu.kr-univ-rules.com/faq';
  // The sixteen tools of the public rules profile, as its tools/list names them.
  const TOOLS = new Set([
    'get_service_info', 'lookup_dongguk_rule', 'search_rule', 'get_rule_content', 'get_rule_full_text', 'get_rule_toc',
    'list_rule_history', 'compare_rule_versions', 'verify_rule_citations', 'applicable_rule', 'search_rule_deep',
    'compare_university_rules', 'compare_university_topic', 'check_rule_updates', 'get_rule_references', 'get_rule_upper_laws',
  ]);
  const FULL_TEXT_PAGE = 60000;
  const QUERY_MAX = 800;
  // A draft to check for citations can be longer than a search.
  const DRAFT_MAX = 4000;

  function normalizeQuery(value, max = QUERY_MAX) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return { text: text.slice(0, max), truncated: text.length > max };
  }

  function buildRequest(name, args) {
    if (!TOOLS.has(name)) {
      const error = new Error('이 확장은 공개 규정 조회만 호출합니다.');
      error.code = 'TOOL_NOT_ALLOWED';
      throw error;
    }
    return {
      url: ENDPOINT,
      init: {
        method: 'POST',
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
        },
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'tools/call',
          params: { name, arguments: args && typeof args === 'object' ? args : {} },
        }),
      },
    };
  }

  function lookupArguments(query) {
    const normalized = normalizeQuery(query);
    return { query: normalized.text, max_rules: 3, max_sections: 4, max_chars: 8000 };
  }

  function articleArguments(rule, label) {
    const lawId = Number(rule && rule.lawId);
    if (!Number.isSafeInteger(lawId) || lawId <= 0) {
      const error = new Error('규정 번호가 없습니다.');
      error.code = 'INVALID_ARGUMENT';
      throw error;
    }
    const args = { law_id: lawId };
    const historyId = Number(rule.historyId);
    if (Number.isSafeInteger(historyId) && historyId > 0) args.history_id = historyId;
    if (/^제\d+조(?:의\d+)?$/.test(label || '')) args.article = label;
    return args;
  }

  // The whole rule, appendices included. Used to show an appendix in full.
  function fullTextArguments(rule) {
    const { law_id, history_id } = articleArguments(rule, '');
    return { law_id, ...(history_id ? { history_id } : {}), max_chars: FULL_TEXT_PAGE };
  }

  function invalid(message) {
    const error = new Error(message);
    error.code = 'INVALID_ARGUMENT';
    return error;
  }

  const positive = value => (Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : null);

  // The call for a request that lib/intent.js read from the question.
  // `ask` is that request. `context` holds what the panel found on the way:
  // the rule, a starting revision, the last revision this browser saw.
  function toolArguments(ask, context = {}) {
    const rule = context.rule;
    const lawId = () => articleArguments(rule, '').law_id;
    const article = /^제\d+조(?:의\d+)?$/.test(ask.article || '') ? { article: ask.article } : {};
    const words = () => {
      const rest = normalizeQuery(ask.rest).text;
      if (!rest) throw invalid('찾을 말이 없습니다.');
      return rest;
    };
    switch (ask.id) {
      case 'upper': {
        const offset = positive(context.offset);
        return { tool: 'get_rule_upper_laws', args: { law_id: lawId(), ...article, ...(offset ? { law_offset: offset } : {}) } };
      }
      case 'references':
        return { tool: 'get_rule_references', args: { law_id: lawId(), ...article, direction: 'both', limit: 50 } };
      case 'history':
        return { tool: 'list_rule_history', args: { law_id: lawId() } };
      case 'versions': {
        const from = positive(context.fromHistoryId);
        if (!from) throw invalid('비교할 이전 개정본이 없습니다.');
        const to = positive(context.toHistoryId);
        return { tool: 'compare_rule_versions', args: { law_id: lawId(), from_history_id: from, ...(to ? { to_history_id: to } : {}), ...article, max_changes: 20 } };
      }
      case 'applicable':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(ask.date || '')) throw invalid('기준일이 없습니다.');
        return { tool: 'applicable_rule', args: { date: ask.date, law_id: lawId(), ...article } };
      case 'updates': {
        if (rule) {
          const id = lawId();
          const seen = positive(context.seenHistoryId);
          return { tool: 'check_rule_updates', args: { law_ids: [id], ...(seen ? { previous: { [id]: seen } } : {}) } };
        }
        const since = /^\d{4}-\d{2}-\d{2}$/.test(ask.date || '') ? ask.date : context.since;
        if (!/^\d{4}-\d{2}-\d{2}$/.test(since || '')) throw invalid('기준 날짜가 없습니다.');
        return { tool: 'check_rule_updates', args: { since, limit: 50 } };
      }
      case 'toc':
        return { tool: 'get_rule_toc', args: { law_id: lawId() } };
      case 'fulltext':
        return { tool: 'get_rule_full_text', args: fullTextArguments(rule) };
      case 'article':
        if (!article.article) throw invalid('조문 번호가 없습니다.');
        return { tool: 'get_rule_content', args: { ...articleArguments(rule, ask.article) } };
      case 'deep':
        return { tool: 'search_rule_deep', args: { query: words(), top: 3 } };
      case 'titles': {
        const offset = positive(context.offset);
        return { tool: 'search_rule', args: { keyword: words(), limit: 20, ...(offset ? { offset } : {}) } };
      }
      case 'service':
        return { tool: 'get_service_info', args: {} };
      case 'verify': {
        const draft = normalizeQuery(ask.rest || ask.text, DRAFT_MAX).text;
        if (!draft) throw invalid('점검할 글이 없습니다.');
        return { tool: 'verify_rule_citations', args: { text: draft } };
      }
      default:
        throw invalid('이 요청에 맞는 도구가 없습니다.');
    }
  }

  return { ENDPOINT, FAQ_URL, TOOLS, QUERY_MAX, DRAFT_MAX, normalizeQuery, buildRequest, lookupArguments, articleArguments, fullTextArguments, toolArguments };
});

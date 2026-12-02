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
  const TOOLS = new Set(['lookup_dongguk_rule', 'search_rule', 'get_rule_content', 'get_rule_full_text', 'compare_university_topic', 'compare_university_rules']);
  const FULL_TEXT_PAGE = 60000;
  const QUERY_MAX = 800;

  function normalizeQuery(value) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    return { text: text.slice(0, QUERY_MAX), truncated: text.length > QUERY_MAX };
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

  return { ENDPOINT, FAQ_URL, TOOLS, QUERY_MAX, normalizeQuery, buildRequest, lookupArguments, articleArguments, fullTextArguments };
});

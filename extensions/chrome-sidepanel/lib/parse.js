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
  const PUBLIC_TOOLS = new Set(['lookup_dongguk_rule', 'search_rule', 'get_rule_content']);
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
    const body = head ? lines.slice(1).join('\n').replace(/^\n+/, '') : text;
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
    if (structured.tool === 'lookup_dongguk_rule') {
      const rules = Array.isArray(data.rules) ? data.rules.map(parseRule).filter(Boolean) : [];
      return { ok: true, kind: 'lookup', rules };
    }
    if (structured.tool === 'search_rule') {
      const rules = Array.isArray(data.rules) ? data.rules.map(candidateOf).filter(Boolean) : [];
      return { ok: true, kind: 'search', rules };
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

  return { PUBLIC_TOOLS, parseRpcPayload, parseToolResult, splitExcerpt, ruleLink, collapseSpacedTitle };
});

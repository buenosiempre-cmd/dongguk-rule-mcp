'use strict';

// Match a typed question to bundled FAQ entries. No network and no model.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.faq = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const RULE_URL = /^https:\/\/rule\.dongguk\.edu\/lmxsrv\/law\/lawFullView\.srv\?SEQ=\d+&SEQ_HISTORY=\d+$/;

  function normalize(value) {
    return String(value || '').normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  }

  function validate(pack) {
    if (!pack || typeof pack !== 'object' || !Number.isInteger(pack.version) || pack.version < 1) return null;
    if (!Array.isArray(pack.entries)) return null;
    const entries = [];
    for (const entry of pack.entries) {
      if (!entry || typeof entry.id !== 'string' || typeof entry.question !== 'string' || typeof entry.answer !== 'string') return null;
      if (entry.status !== 'quoted' && entry.status !== 'needs_check') return null;
      const source = entry.source;
      if (!source || typeof source.ruleName !== 'string' || !/^제\d+조(?:의\d+)?$/.test(source.article || '')) return null;
      if (!Number.isSafeInteger(source.lawId) || source.lawId <= 0) return null;
      if (source.historyId != null && (!Number.isSafeInteger(source.historyId) || source.historyId <= 0)) return null;
      if (source.sourceUrl && !RULE_URL.test(source.sourceUrl)) return null;
      if (typeof source.excerpt !== 'string' || !source.excerpt.trim()) return null;
      entries.push(entry);
    }
    return { version: pack.version, updated: pack.updated || '', notice: pack.notice || '', entries };
  }

  function matchFaq(pack, query) {
    const text = normalize(query);
    if (text.length < 2) return [];
    const entries = validate(pack)?.entries || [];
    const ranked = [];
    for (const entry of entries) {
      const question = normalize(entry.question);
      let score = 0;
      if (question && question === text) score += 200;
      else if (question && text.length >= 4 && (question.includes(text) || text.includes(question))) score += 80;
      const keywords = Array.isArray(entry.keywords) ? entry.keywords : [];
      for (const keyword of keywords) {
        const word = normalize(keyword);
        if (word.length >= 2 && text.includes(word)) score += 12;
      }
      if (score >= 12) ranked.push({ entry, score });
    }
    ranked.sort((a, b) => b.score - a.score || a.entry.id.localeCompare(b.entry.id));
    return ranked.slice(0, 3).map(item => item.entry);
  }

  return { validate, matchFaq, normalize };
});

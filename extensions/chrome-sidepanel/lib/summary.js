'use strict';

// The "요약" at the top of a result. Nothing here is written by the panel:
// every line is a sentence cut out of an article exactly as it stands, with
// the rule and article it came from. A sentence is chosen when it holds an
// amount, a word of the question, or a word such as 기준·한도·대상. When no
// sentence qualifies, the caller shows "해당 내용 없음".
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.summary = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MAX_LINES = 3;
  const MIN_SCORE = 3;
  const LONG = 200;
  const AMOUNT = /\d[\d,]*\s*(?:억\s*원|천만\s*원|백만\s*원|만\s*원|천\s*원|원|%|퍼센트)|\d+\s*분의\s*\d+|[일이삼사오육칠팔구십백천]+\s*(?:억|만|천)\s*원/;
  const CRITERIA = /기준|한도|상한|이내|이하|이상|초과|지급|대상|요건|자격|범위|전결/;
  // Amounts usually sit in an appendix; the sentence that points to it says where.
  const ANNEX = /별\s*표/;
  const PARTICLE = /(?:으로써|으로서|에서는|에게는|으로|에서|에게|까지|부터|처럼|보다|이나|이며|이고|은|는|이|가|을|를|의|에|로|와|과|도|만)$/;

  const text = value => (typeof value === 'string' ? value : '');

  // A deletion mark or an amendment note is not a statement of the rule.
  function isNote(sentence) {
    const body = sentence.replace(/^[①-⑳\d.\s·\-]+/, '').trim();
    return !body || /^[<〈(\[]/.test(body) || /^삭제/.test(body) || /삭제\s*[>〉)\]]?$/.test(body);
  }

  // Sentences of an article, each an exact piece of its text. Table lines are
  // left out: a row of cells is not a sentence.
  function sentencesOf(body) {
    const out = [];
    for (const line of text(body).split('\n')) {
      if (!line.trim() || line.trim().startsWith('|')) continue;
      for (const match of line.matchAll(/.+?다\.(?=\s|\(|\[|<|$)|.+$/g)) {
        const sentence = match[0].trim();
        if (sentence && !isNote(sentence)) out.push(sentence);
      }
    }
    return out;
  }

  // Words of the question to look for. A word is used only in a form that
  // occurs in the texts: "출장갔을때" is tried as 출장갔을, 출장갔, 출장.
  function keywordsOf(query, corpus) {
    const hay = text(corpus);
    const found = [];
    for (const raw of text(query).split(/[\s,.?!·()「」"']+/)) {
      let word = raw.trim();
      if (word.length < 2) continue;
      const stripped = word.replace(PARTICLE, '');
      if (stripped.length >= 2) word = stripped;
      for (let length = word.length; length >= 2; length--) {
        const piece = word.slice(0, length);
        if (hay.includes(piece)) {
          if (!found.includes(piece)) found.push(piece);
          break;
        }
      }
    }
    return found;
  }

  function scoreOf(sentence, keys, topicWords) {
    // A heading or a list label is not a statement: it has to say something
    // ("…다.") or carry an amount.
    if (!/다\.$/.test(sentence) && !AMOUNT.test(sentence)) return 0;
    let score = 0;
    if (AMOUNT.test(sentence)) score += 3;
    if (ANNEX.test(sentence)) score += 2;
    for (const key of keys) if (sentence.includes(key)) score += key.length >= 3 ? 2 : 1;
    score += Math.min(2, topicWords.filter(word => sentence.includes(word)).length);
    if (CRITERIA.test(sentence)) score += 1;
    if (sentence.length > LONG) score -= 1;
    return score;
  }

  // Up to three lines for one source of articles. `items` are articles with
  // { ruleName, label, title, text }. Lines come back in the order they stand
  // in the rule.
  function pick(items, options = {}) {
    const list = (Array.isArray(items) ? items : []).filter(item => item && text(item.text));
    const keys = Array.isArray(options.keywords) ? options.keywords : [];
    const topicWords = Array.isArray(options.topicWords) ? options.topicWords : [];
    const candidates = [];
    list.forEach((item, itemIndex) => {
      sentencesOf(item.text).forEach((sentence, order) => {
        const score = scoreOf(sentence, keys, topicWords);
        if (score >= MIN_SCORE) candidates.push({ text: sentence, score, itemIndex, order, ruleName: text(item.ruleName), label: text(item.label) });
      });
    });
    const seen = new Set();
    const chosen = candidates
      .slice()
      .sort((a, b) => b.score - a.score || a.itemIndex - b.itemIndex || a.order - b.order)
      .filter(line => !seen.has(line.text) && seen.add(line.text))
      .slice(0, options.max || MAX_LINES)
      .sort((a, b) => a.itemIndex - b.itemIndex || a.order - b.order);
    return chosen.map(line => ({ text: line.text, source: [line.ruleName, line.label].filter(Boolean).join(' '), score: line.score }));
  }

  // One group per source: a university in a comparison, or Dongguk's rules in
  // an ordinary search. `groups` are { name, items }.
  function summarize(groups, query, topicWords) {
    const list = Array.isArray(groups) ? groups : [];
    const corpus = list.flatMap(group => (group.items || []).map(item => text(item.text))).join('\n');
    const keywords = keywordsOf(query, corpus);
    const words = (Array.isArray(topicWords) ? topicWords : []).filter(word => !keywords.includes(word));
    return {
      keywords,
      groups: list.map(group => ({ key: text(group.key), name: text(group.name), lines: pick(group.items, { keywords, topicWords: words }) })),
    };
  }

  const NONE = '해당 내용 없음';
  const escapeHtml = value => text(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  // What the summary's copy button puts on the clipboard.
  function bundle(title, groups) {
    const blocks = (Array.isArray(groups) ? groups : []).map(group => {
      const lines = group.lines.length ? group.lines.map(line => `- ${line.text} (${line.source})`) : [`- ${NONE}`];
      const items = group.lines.length
        ? group.lines.map(line => `<li>${escapeHtml(line.text)} (${escapeHtml(line.source)})</li>`)
        : [`<li>${NONE}</li>`];
      return {
        text: [group.name, ...lines].filter(Boolean).join('\n'),
        html: `${group.name ? `<p><b>${escapeHtml(group.name)}</b></p>` : ''}<ul>${items.join('')}</ul>`,
      };
    });
    return {
      text: [title, ...blocks.map(block => block.text)].filter(Boolean).join('\n\n'),
      html: `${title ? `<p><b>${escapeHtml(title)}</b></p>` : ''}${blocks.map(block => block.html).join('')}`,
    };
  }

  return { MAX_LINES, NONE, sentencesOf, keywordsOf, pick, summarize, bundle };
});

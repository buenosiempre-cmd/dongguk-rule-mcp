'use strict';

const { normalizeText, withoutRuleName, queryContentTokens, articleSelectors, appendixSelectors } = require('./lookup.js');

// Deliberately conservative: punctuation or a long title alone is not a sentence.
// Require a question/request ending and at least two content words beyond the title.
function sentenceTitleFallback(args, title) {
  const query = String(args.query || '').trim();
  if (!query || args.law_id || args.rule_keyword || normalizeText(query) === normalizeText(title)) return false;
  const selectors = [query, args.terms, args.keywords].filter(Boolean).join(' ');
  if (articleSelectors(selectors).length || appendixSelectors(selectors).length) return false;
  if (!/(?:나요|까요|습니까|는지|인지|해\s*주세요|알려\s*주세요|해\s*줘|알려\s*줘|궁금합니다|궁금해요|알고\s*싶습니다|알고\s*싶어요)[.?!。？！]*$/.test(query)) return false;
  return queryContentTokens(withoutRuleName(query, title)).length >= 2;
}

module.exports = { sentenceTitleFallback };

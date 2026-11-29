'use strict';

const { normalizeText, withoutRuleName, queryContentTokens, articleSelectors, appendixSelectors } = require('./lookup.js');

// Deliberately conservative: punctuation or a long title alone is not a sentence.
// Require a question/request ending and at least two content words beyond the title.
function sentenceTitleFallback(args, title) {
  const query = String(args.query || '').trim();
  if (!query || args.law_id || args.rule_keyword || normalizeText(query) === normalizeText(title)) return false;
  const selectors = [query, args.terms, args.keywords].filter(Boolean).join(' ');
  if (articleSelectors(selectors).length || appendixSelectors(selectors).length) return false;
  // Even unsupported structural references must stay on the original lookup path.
  if (/(?:부\s*칙|별\s*지|[①-⑳㉑-㉟㊱-㊿]|(?:제\s*)?\d+\s*(?:조|항|호|목|장|절|관))/.test(selectors)) return false;
  const sentenceEnding = /(?:나요|까요|습니까|는지|인지|해\s*주세요|알려\s*주세요|해\s*줘|알려\s*줘|궁금합니다|궁금해요|알고\s*싶습니다|알고\s*싶어요)[.?!。？！]*$/.test(query);
  // Everyday polite predicates (해요/돼요/있어요/되죠) also form questions.
  // Require a question mark here; a bare title plus 요, or punctuation alone, is insufficient.
  const politeQuestion = /(?:해요|돼요|[가-힣]+(?:어요|아요|여요|죠))[?？][?？!！.。]*$/.test(query);
  if (!sentenceEnding && !politeQuestion) return false;
  return queryContentTokens(withoutRuleName(query, title)).length >= 2;
}

module.exports = { sentenceTitleFallback };

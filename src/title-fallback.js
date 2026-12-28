'use strict';

const { normalizeText, withoutRuleName, queryContentTokens, articleSelectors, appendixSelectors } = require('./lookup.js');

// ㅏ ㅐ ㅓ ㅔ ㅕ ㅘ ㅙ ㅝ without a final consonant (medial index of the syllable).
const MERGED_VOWELS = new Set([0, 1, 4, 5, 6, 9, 10, 14]);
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
  // Everyday polite predicates (해요/돼요/있어요/되죠) also form questions, contracted ones
  // included (줘요/와요/봐요/걸려요): an open syllable with one of the vowels 아·어 merge into.
  // Require a question mark here; a bare title plus 요, or punctuation alone, is insufficient.
  const polite = /([가-힣])요[?？][?？!！.。]*$/.exec(query)?.[1];
  const politeQuestion = /죠[?？][?？!！.。]*$/.test(query) || (!!polite && MERGED_VOWELS.has((polite.charCodeAt(0) - 0xac00) % 588 / 28));
  if (!sentenceEnding && !politeQuestion) return false;
  return queryContentTokens(withoutRuleName(query, title)).length >= 2;
}

module.exports = { sentenceTitleFallback };

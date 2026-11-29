'use strict';
const { listArticleBlocks } = require('./parsers');
const canonical = value => String(value || '').replace(/\s/g, '');
const MAX_ADDED_CHARS = 3000;

// One extra main-body article per existing preview, at most three and 3000 characters.
// It is displayed after the unchanged baseline answer and is not inserted into its excerpts.
function appendEvidence(outcome, ranked, sources, { query, canAdd }) {
  const additionalRules = [];
  let addedChars = 0;
  for (const rule of outcome.data.rules?.slice(0, 3) || []) {
    if (!canAdd(rule, query)) continue;
    const source = sources.get(rule.lawId);
    if (!source || source.historyId !== rule.historyId) continue;
    const chosen = ranked.find(r => r.lawId === rule.lawId)?.articles[0]?.article;
    if (!chosen) continue;
    const already = new Set(listArticleBlocks(rule.excerpt.text).filter(b => !b.supplementary).map(b => canonical(b.canonical)));
    if (already.has(canonical(chosen))) continue;
    const block = listArticleBlocks(source.markdown).find(b => !b.supplementary && canonical(b.canonical) === canonical(chosen));
    if (!block?.content?.trim() || addedChars + block.content.length > MAX_ADDED_CHARS) continue;
    additionalRules.push({ lawId: rule.lawId, historyId: rule.historyId, title: rule.title,
      sourceType: rule.sourceType, sourceUrl: rule.sourceUrl, applicability: 'requires_enforcement_review',
      selectionBasis: 'jev_article', article: chosen, excerpt: { text: block.content, blockCount: 1, truncated: false } });
    addedChars += block.content.length;
  }
  if (additionalRules.length) {
    outcome.data.jevEvidence = { additionalRules, addedChars, basis: '실험 모델이 고른 추가 조문. 적용 여부는 원문 확인 필요.' };
    outcome.text += '\n\n## 추가 조문 후보\n\n기존 발췌와 별도로 고른 조문입니다. 질문에 적용되는지는 확인이 필요합니다.\n'
      + additionalRules.map(r => `\n### ${r.title} · ${r.article}\n- 출처: ${r.sourceType}, LAW_ID ${r.lawId} / HISTORY_ID ${r.historyId}\n- 원문: ${r.sourceUrl}\n\n${r.excerpt.text}`).join('\n');
  }
  return { addedArticles: additionalRules.length, addedChars };
}
module.exports = { appendEvidence, MAX_ADDED_CHARS };

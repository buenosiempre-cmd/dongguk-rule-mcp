'use strict';

const { questionScope, questionSubject, subjectWeight } = require('./aliases.js');

// Never evict a keyword preview. Question evidence fills a vacant preview slot
// or heads the overflow candidates when the preview is already full.
function preserveQuestionCandidate(hits, candidate, {limit, top}) {
  const preview=hits.slice(0,limit);
  if (!candidate || preview.some(hit=>hit.lawId===candidate.lawId)) return null;
  const kept={...(hits.find(hit=>hit.lawId===candidate.lawId)||candidate),selectedBy:'question'};
  return {lawId:candidate.lawId,hits:[...preview,kept,...hits.slice(limit).filter(hit=>hit.lawId!==candidate.lawId)].slice(0,top)};
}

// A question runner-up is an extra candidate only when both searches agree on
// their leader and the existing rank/topic conditions support considering it.
function preserveQuestionRunner(hits, question, { limit, top, query, keywordTerms, corpus, scopeWord }) {
  const runner = question.hits[1];
  const preview = hits.slice(0, limit);
  if (limit < 3 || question.dominant || !runner || runner.scopeNameOnly || runner.scopeMatch === false
    || hits[0]?.lawId !== question.hits[0]?.lawId || preview.some(hit => hit.lawId === runner.lawId)) return null;
  const questionIds = new Set(question.hits.slice(0, limit).map(hit => hit.lawId));
  const shared = preview.filter(hit => questionIds.has(hit.lawId)).length;
  const nearCutoff = hits[limit]?.lawId === runner.lawId && shared >= 2;
  const compact = text => String(text || '').replace(/\s/g, '');
  const rareTopic = !nearCutoff && keywordTerms.some(term => {
    if (scopeWord.test(term) || !compact(query).includes(compact(term))) return false;
    const matching = corpus.rules.filter(rule => rule.blocks.some(block => !block.supplementary && block.content.includes(term)));
    return matching.length <= corpus.rules.length * 0.01 && matching.some(rule => rule.lawId === runner.lawId);
  });
  if (preview.length === limit && !nearCutoff && !rareTopic) return null;
  return preserveQuestionCandidate(hits,runner,{limit,top});
}

// Extra context is optional: do not expand a candidate already marked as a
// scope mismatch, or a graduate-only rule for a question that did not ask it.
function canAddQuestionEvidence(hit, query) {
  return hit.scopeMatch !== false && !hit.scopeFirstArticle && !hit.scopeNameOnly
    && subjectWeight(hit.title, questionSubject(query)) === 1
    && (!/대학원/.test(hit.title) || questionScope(query).graduate);
}

module.exports = { preserveQuestionCandidate, preserveQuestionRunner, canAddQuestionEvidence };

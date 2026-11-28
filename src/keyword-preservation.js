'use strict';

const { questionScope, questionSubject, subjectWeight } = require('./aliases.js');

// Keep candidates on which both searches agree. A question-only runner-up may
// replace one other preview only when it also sits just below the keyword cut,
// or both inputs name a rare topic actually present in that rule's main body.
function preserveQuestionRunner(hits, question, { limit, top, query, keywordTerms, corpus, scopeWord }) {
  const runner = question.hits[1];
  const preview = hits.slice(0, limit);
  if (limit < 3 || question.dominant || !runner || runner.scopeNameOnly || runner.scopeMatch === false
    || hits[0]?.lawId !== question.hits[0]?.lawId || preview.some(hit => hit.lawId === runner.lawId)) return null;
  const questionIds = new Set(question.hits.slice(0, limit).map(hit => hit.lawId));
  const replaceAt = preview.findLastIndex((hit, index) => index > 0 && !questionIds.has(hit.lawId));
  if (replaceAt < 0) return null;
  const shared = preview.filter(hit => questionIds.has(hit.lawId)).length;
  const nearCutoff = hits[limit]?.lawId === runner.lawId && shared >= 2;
  const compact = text => String(text || '').replace(/\s/g, '');
  const rareTopic = !nearCutoff && keywordTerms.some(term => {
    if (scopeWord.test(term) || !compact(query).includes(compact(term))) return false;
    const matching = corpus.rules.filter(rule => rule.blocks.some(block => !block.supplementary && block.content.includes(term)));
    return matching.length <= corpus.rules.length * 0.01 && matching.some(rule => rule.lawId === runner.lawId);
  });
  if (!nearCutoff && !rareTopic) return null;
  const kept = { ...(hits.find(hit => hit.lawId === runner.lawId) || runner), selectedBy: 'question' };
  const displaced = preview[replaceAt];
  preview[replaceAt] = kept;
  return { lawId: runner.lawId, hits: [...preview, displaced,
    ...hits.slice(limit).filter(hit => hit.lawId !== runner.lawId)].slice(0, top) };
}

// Extra context is optional: do not expand a candidate already marked as a
// scope mismatch, or a graduate-only rule for a question that did not ask it.
function canAddQuestionEvidence(hit, query) {
  return hit.scopeMatch !== false && !hit.scopeFirstArticle && !hit.scopeNameOnly
    && subjectWeight(hit.title, questionSubject(query)) === 1
    && (!/대학원/.test(hit.title) || questionScope(query).graduate);
}

module.exports = { preserveQuestionRunner, canAddQuestionEvidence };

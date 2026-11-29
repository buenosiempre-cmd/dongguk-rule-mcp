'use strict';
const { createConceptSignal } = require('./ontology-concepts');
const { placeRequest, placeOf } = require('./ontology');

// Only explicit names of entire scope categories. In particular, 의과대학 is
// not the same entity as 의학계열, and 석사/논문 are not institution names.
const names = [
  { axis: 'institution', id: 'industry', forms: ['산학협력단', '산단'] },
  { axis: 'institution', id: 'medical', forms: ['의학계열', '의료원'] },
  { axis: 'campus', id: 'seoul', forms: ['서울캠퍼스'] },
  { axis: 'campus', id: 'wise', forms: ['WISE캠퍼스', '경주캠퍼스'] },
];

function scopeAlternative(query) {
  const matches = [];
  for (const match of query.matchAll(/[（(]([^()（）]{1,64})[）)]/g)) {
    const inner = match[1].replace(/\s+/g, '');
    for (const scope of names) for (const name of scope.forms) {
      if ([name + '제외', name + '을제외', name + '를제외'].some(text => text.toLowerCase() === inner.toLowerCase())) matches.push({ match, scope });
    }
  }
  if (matches.length !== 1) return { applied: false, reason: 'no_unambiguous_parenthetical_scope' };
  const { match, scope } = matches[0];
  const rest = (query.slice(0, match.index) + ' ' + query.slice(match.index + match[0].length)).replace(/\s+/g, ' ').trim();
  // Do not infer through a contrast, double negation, or a positive mention of
  // the same broad category. The original request/keywords are never rewritten.
  const positive = placeRequest(rest);
  if (/아니|아닌|않|제외|말고|빼고/.test(rest) || (scope.axis === 'campus' ? positive.campuses : positive.institutions).includes(scope.id)) return { applied: false, reason: 'scope_conflict_or_negation' };
  return { applied: true, query: rest, accept: hit => !placeOf(hit.title)[scope.axis].includes(scope.id) };
}

function makePlan({ mode, query, corpus }) {
  if (mode === 'scope') return scopeAlternative(query);
  if (mode !== 'concepts') return { applied: false, reason: 'disabled' };
  const concepts = createConceptSignal({ corpus, query });
  if (!concepts) return { applied: false, reason: 'insufficient_independent_concepts' };
  return { applied: true, query, concepts, accept: hit => concepts.shareOf(hit.lawId) > 1 };
}

module.exports = { makePlan, scopeAlternative };

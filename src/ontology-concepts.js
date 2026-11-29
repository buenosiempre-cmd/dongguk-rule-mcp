'use strict';

// Experimental, query-local concept co-occurrence. The existing dictionary is
// reused; no question, answer ID, new synonym, or legal hierarchy is learned.
const { data } = require('./ontology');
const { queryConcepts } = require('./lookup');
const { containsTerm } = require('./aliases');

const MAX_SHARE = 0.15;
const compact = text => text.replace(/\s+/g, '');
const vocabulary = data.concepts.map(group => ({ id: group.id, forms: [...new Set([...group.everyday, ...group.rule])] }));
const cache = new WeakMap();

function questionConcepts(query) {
  const tokens = queryConcepts(query).concepts.filter(x => !x.joinedFrom).map(x => compact(x.term));
  const selected = vocabulary.filter(group => group.forms.some(form => tokens.includes(compact(form))));
  // Synonyms (출장/여비) are one concept, not two independent pieces of evidence.
  const groups = [];
  for (const group of selected) {
    const overlaps = groups.filter(other => other.forms.some(form => group.forms.some(x => compact(x) === compact(form))));
    const merged = { ids: [group.id, ...overlaps.flatMap(x => x.ids)], forms: [...new Set([...group.forms, ...overlaps.flatMap(x => x.forms)])] };
    for (const other of overlaps) groups.splice(groups.indexOf(other), 1);
    groups.push(merged);
  }
  return groups;
}

function createConceptSignal({ corpus, query } = {}) {
  if (!corpus || !Array.isArray(corpus.rules)) return null;
  const groups = questionConcepts(query);
  if (groups.length < 2) return null;
  let indexed = cache.get(corpus);
  if (!indexed) { indexed = new Map(); cache.set(corpus, indexed); }
  const memberships = groups.map(group => {
    const key = group.ids.slice().sort().join(',');
    if (!indexed.has(key)) {
      const rules = new Map();
      for (const rule of corpus.rules) {
        const blocks = [];
        (rule.blocks || []).forEach((block, index) => {
          // Supplementary effective-date articles, appendices and mere title
          // matches must not manufacture main-article topical evidence.
          if (!block.supplementary && block.article && typeof block.content === 'string'
            && group.forms.some(form => containsTerm(block.content, form))) blocks.push(index);
        });
        if (blocks.length) rules.set(rule.lawId, blocks);
      }
      if (indexed.size >= 256) indexed.delete(indexed.keys().next().value);
      indexed.set(key, rules);
    }
    return indexed.get(key);
  });
  const shares = new Map();
  for (const rule of corpus.rules) {
    const counts = new Map();
    for (const members of memberships) for (const block of members.get(rule.lawId) || []) counts.set(block, (counts.get(block) || 0) + 1);
    const best = Math.max(0, ...counts.values());
    if (best >= 2) shares.set(rule.lawId, 1 + MAX_SHARE * best / groups.length);
  }
  return Object.freeze({ shareOf: lawId => shares.get(lawId) || 1, groupCount: groups.length, maxShare: MAX_SHARE });
}

module.exports = { questionConcepts, createConceptSignal, MAX_SHARE };

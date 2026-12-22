'use strict';

// Where a rule hands a matter over to another rule of the university. Many articles only say
// "「교원인사규정」 제28조에 따른다" or "따로 정한다": a question worded after such a rule is
// answered in the other one. Read from the text of the index, once per loaded index.
//
// A link shows that one text names the other. It does not show that the other rule applies.
const { createResolver, extractReferences } = require('./references.js');
const { articleHeading } = require('./parsers.js');

// The words after the citation that pass the matter on. "…에 따라 위원회를 둔다" gives a legal
// basis; the matter itself stays in the citing article.
const HANDS_OVER = /(?:준용|적용)(?:한다|하며|하고|하되|하여|함|받)|(?:에|을|를)\s*(?:따른다|따르며|따르고|따르되|따름|의한다|의함)|(?:에서|에|이|가)\s*정(?:한|하는)\s*(?:바|기준|사유|자격|사항|경우)|사유만\s*인정/;
// "…에 관한 사항은 따로 정한다": the rule written for it names this article in its purpose.
const LEFT_OPEN = /(?:따로|별도로)\s*정(?:한다|하며|하고|할\s*수|함)|(?:시행세칙|세칙|내규|규정|지침|규칙)[」』]?\s*(?:으로|로)\s*(?:따로\s*)?정한다/;

const cache = new WeakMap();
const key = (lawId, article) => `${lawId} ${article}`;
const mainArticle = (rule, article) => rule?.blocks.find(block => !block.supplementary && block.article === article);
function linksOf(corpus) {
  let links = cache.get(corpus);
  if (links) return links;
  links = { cited: new Map(), written: new Map() };
  const add = (map, at, lawId, article) => {
    if (!map.has(at)) map.set(at, new Map());
    const rules = map.get(at);
    if (!rules.has(lawId)) rules.set(lawId, []);
    if (article && !rules.get(lawId).includes(article)) rules.get(lawId).push(article);
  };
  for (const rule of corpus.rules) {
    let resolver = null;
    for (const block of rule.blocks) {
      if (block.supplementary || !block.article) continue;
      const text = block.content.replace(/^#{1,6}[^\n]*?[)）]/, '');
      if (!/[「『]|규정|세칙|학칙|정관|내규|규칙|지침/.test(text)) continue;
      resolver ||= createResolver(corpus.rules, rule);
      for (const reference of extractReferences(text, resolver)) {
        const lawId = reference.target?.lawId;
        if (reference.scope !== 'dongguk_rule' || lawId === rule.lawId) continue;
        // The purpose article of a rule names the article it was written under.
        if (block.article === '제1조') { if (reference.article) add(links.written, key(lawId, reference.article), rule.lawId); }
        else if (HANDS_OVER.test(reference.citationText)) add(links.cited, key(rule.lawId, block.article), lawId, reference.article);
      }
    }
  }
  cache.set(corpus, links);
  return links;
}

// Rules that one article passes its matter to: [{ lawId, relation, articles }]. `articles` are the
// ones meant in the other rule. Citations keep old numbers when a rule is renumbered, so an
// article with the same heading as the citing one ("지급일" → "지급일") goes before the number.
function linkedRules(corpus, lawId, article) {
  const { cited, written } = linksOf(corpus), at = key(lawId, article);
  const byId = id => corpus.rules.find(rule => rule.lawId === id);
  const block = mainArticle(byId(lawId), article);
  if (!block) return [];
  const heading = compactHeading(block);
  const links = [...(cited.get(at) || [])].map(([target, numbers]) => {
    const rule = byId(target);
    const same = heading && !COMMON_HEADING.test(heading) ? rule.blocks.find(item => !item.supplementary && item.article && compactHeading(item) === heading) : null;
    return { lawId: target, relation: 'cited', articles: same ? [same.article] : numbers.filter(number => mainArticle(rule, number)) };
  });
  if (LEFT_OPEN.test(block.content)) for (const [target] of written.get(at) || []) {
    if (!links.some(link => link.lawId === target)) links.push({ lawId: target, relation: 'delegated', articles: [] });
  }
  return links;
}
const COMMON_HEADING = /^(?:목적|정의|용어의정의|적용범위|기타|세칙|시행세칙|준용|준용규정)$/;
const compactHeading = block => (articleHeading(block.content) || '').replace(/\s+/g, '');

module.exports = { linkedRules, HANDS_OVER, LEFT_OPEN };

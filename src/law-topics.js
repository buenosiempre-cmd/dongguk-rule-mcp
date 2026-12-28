'use strict';

// Links between a rule and a law that the rule text does not cite. Only rows that a
// person confirmed are used; candidates never reach an answer.
const { normalizeName } = require('./references.js');
const TABLE = require('../config/law-topic-links.json');

const isDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value || '');
const confirmedTopics = (table = TABLE) => table.links.filter(row => row.status === '확인됨' && row.confirmedBy && isDate(row.confirmedAt) && row.law && row.rule);
function topicLinks(rows, law, catalog) {
  const links = [];
  for (const row of rows) {
    if (normalizeName(row.law) !== normalizeName(law.name)) continue;
    const rule = (catalog || []).find(item => normalizeName(item.title) === normalizeName(row.rule));
    for (const lawArticle of row.lawArticles?.length ? row.lawArticles : [null]) {
      links.push({
        law: { lawId: law.lawId, name: law.name }, lawArticle, lawParagraphs: [],
        rule: { lawId: rule?.lawId ?? null, historyId: rule?.historyId ?? null, title: rule?.title || row.rule, code: rule?.code || '', revisedAt: rule?.revisedAt || '' },
        ruleArticle: row.ruleArticle || null, ruleParagraph: null, basis: 'topic', resolution: 'confirmed_by_staff', effect: 'unknown', excerpt: row.reason,
        topic: { type: row.type, confirmedBy: row.confirmedBy, confirmedAt: row.confirmedAt, reviewAt: row.reviewAt || null },
      });
    }
  }
  return links;
}
module.exports = { confirmedTopics, topicLinks };

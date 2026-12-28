'use strict';

// Which rule article cites which national-law article, turned around: the index is
// searched by law. Built from the full-text index, so it shows only citations written
// in the rule text. Appendix tables are not in that text.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { EXTRACTOR_VERSION, normalizeName, createResolver, extractRuleReferences, paragraphAt } = require('./references.js');
const { parseBulk } = require('./law-watch.js');

const LINKS_VERSION = 1;
const LINKS_FILE = `law-links-v${LINKS_VERSION}.json`;
const BULK_SIZE = 15;
const NAME_TTL_MS = { resolved: 30 * 86400000, unresolved: 7 * 86400000 };
const MAX_NAME_INSPECTIONS = 120;
// A law server that keeps failing is left alone; the names wait for the next build.
const MAX_FAILURES = 3;

// --- how the rule uses the cited law (link nature) ---
const DATE_LIKE = /(?:19|20)\d{2}\s*[년.]\s*(?:\d{1,2}\s*[월.]\s*)?(?:\d{1,2}\s*[일.]?)?/g;
const OWN_FIGURE = /\d[\d,.]*\s*(?:천만|백만|십만|억|만|천)?\s*(?:원|%|퍼센트|개월|주일|일|년|시간|회|배|명|인|점|학점)(?![가-힣]*조)|\d+\s*분의\s*\d+/;
const REFERS = /준용|따른다|따라|따른|따르|의한다|의하여|의한|의거|정하는|정한|규정된|규정한|적용|해당하|해당되|말한다|위임|근거|준수/;
function linkEffect(sentence) {
  const text = String(sentence || '').replace(/[<(\[][^<>()\[\]]*(?:개정|신설|삭제|제정)[^<>()\[\]]*[>)\]]/g, '').replace(DATE_LIKE, '')
    .replace(/제\s*\d+\s*(?:조|항|호|장|절|차)(?:\s*의\s*\d+)?/g, '');
  const fixed = OWN_FIGURE.test(text), refers = REFERS.test(text);
  return fixed && refers ? 'mixed' : fixed ? 'fixed' : refers ? 'refers' : 'unknown';
}
const EFFECT_LABEL = { refers: '참조형', fixed: '고정형', mixed: '섞임', unknown: '불명' };

function excerptAt(body, position) {
  const from = body.lastIndexOf('\n', position - 1) + 1;
  const to = body.indexOf('\n', position);
  const line = body.slice(from, to < 0 ? body.length : to);
  const at = position - from, start = Math.max(0, at - 80), end = Math.min(line.length, at + 200);
  return { line, excerpt: `${start ? '…' : ''}${line.slice(start, end).replace(/\s+/g, ' ').trim()}${end < line.length ? '…' : ''}` };
}
const numberOf = paragraph => Number(/\d+/.exec(paragraph)[0]);

// Every national-law citation in the corpus, before names are checked.
function collectCitations(corpus) {
  const catalog = corpus.rules.map(({ lawId, historyId, title }) => ({ lawId, historyId, title }));
  const citations = [];
  let unread = 0;
  for (const rule of corpus.rules) {
    const resolver = createResolver(catalog, { lawId: rule.lawId, title: rule.title });
    for (const { block, body, references, gaps } of extractRuleReferences(rule.blocks, resolver, { includeUnnumberedLaws: true, positions: true })) {
      unread += gaps.length;
      for (const item of references) {
        if (item.scope !== 'external_law' && !item.externalCandidate && !item.nameVerificationRequired) continue;
        // "제5조부터 제9조까지" is one citation; the entry for its last article adds nothing.
        if (item.articleRange && item.articleRange.from !== item.article) continue;
        const { line, excerpt } = excerptAt(body, item.position);
        const paragraphs = item.paragraphs || (item.paragraph ? [item.paragraph] : []);
        citations.push({
          name: item.target.lawName || item.target.name,
          ...(item.nameCandidate ? { nameCandidate: item.nameCandidate } : {}),
          ...(item.nameExtended ? { nameExtended: true } : {}),
          // Written as a law with an article number, or only a name that may not be a law.
          mentionOnly: Boolean(item.nameVerificationRequired || item.externalCandidate),
          lawArticle: item.article || null, lawParagraphs: paragraphs.map(numberOf),
          ...(item.articleRange ? { lawArticleRange: item.articleRange } : {}),
          rule: { lawId: rule.lawId, historyId: rule.historyId, title: rule.title, code: rule.code || '', revisedAt: rule.revisedAt || '' },
          ruleArticle: block.article ? `${block.supplementary ? '부칙 ' : ''}${block.article}` : null,
          ruleParagraph: paragraphAt(body, item.position),
          ...(block.supplementary ? { supplementary: true } : {}),
          basis: 'citation', resolution: item.resolutionStatus, effect: linkEffect(line), excerpt,
        });
      }
    }
  }
  return { citations, unread };
}

const nameKey = item => [normalizeName(item.name), normalizeName(item.nameCandidate), item.nameExtended ? 'x' : ''].join('|');

// Official law ids for the cited names. `tools` runs the law server's tools and
// `inspectLaws` handles old names and names read from text without 낫표.
async function resolveNames(citations, { tools, inspectLaws, previous = {}, now = Date.now(), onProgress } = {}) {
  const names = {}, pending = [];
  for (const item of citations) {
    const key = nameKey(item);
    if (names[key]) continue;
    const kept = previous[key];
    const age = kept ? now - Date.parse(kept.checkedAt) : Infinity;
    if (kept && kept.status !== 'unchecked' && age < NAME_TTL_MS[kept.status]) { names[key] = kept; continue; }
    // A confirmed id stands until the server says otherwise; no answer does not undo it.
    names[key] = kept?.status === 'resolved' ? kept : { name: item.name, status: 'unchecked' };
    pending.push([key, item]);
  }
  const checkedAt = new Date(now).toISOString();
  const answered = new Set(), missed = new Set();
  const done = (key, law, extra = {}) => { answered.add(key); names[key] = { name: names[key].name, status: 'resolved', lawId: law.lawId, officialName: law.name, checkedAt, ...extra }; };
  let failures = 0;
  if (tools) {
    const queries = [...new Set(pending.map(([, item]) => item.name))];
    for (let i = 0; i < queries.length && failures < MAX_FAILURES; i += BULK_SIZE) {
      const batch = queries.slice(i, i + BULK_SIZE);
      try {
        const found = parseBulk(await tools('search_law_bulk', { queries: batch }), batch);
        for (const [key, item] of pending) {
          const law = found.byQuery.get(item.name);
          if (law && !law.partial) done(key, law);
        }
      } catch { failures++; for (const name of batch) missed.add(name); }
      onProgress?.({ step: 'names', done: Math.min(i + BULK_SIZE, queries.length), total: queries.length });
    }
  }
  if (inspectLaws && failures < MAX_FAILURES) {
    const before = failures;
    const left = pending.filter(([key]) => !answered.has(key)).slice(0, MAX_NAME_INSPECTIONS);
    for (let i = 0; i < left.length && failures - before < MAX_FAILURES; i += 8) {
      const batch = left.slice(i, i + 8);
      let laws = [];
      try {
        laws = (await inspectLaws(batch.map(([, item]) => ({ name: item.name, articles: [], suffixMatch: Boolean(item.nameExtended), ...(item.nameCandidate ? { nameCandidate: item.nameCandidate } : {}) })), { maxLaws: 8, maxArticles: 0 })).laws;
      } catch { failures++; }
      batch.forEach(([key, item], k) => {
        const identity = laws[k]?.identity;
        // "근무환경은 지방공무원 임용령": the official name must start at a word of the text.
        const words = `${item.nameCandidate || ''}\n${item.name}`.split('\n').filter(Boolean)
          .flatMap(name => name.trim().split(/\s+/).map((_, w, all) => normalizeName(all.slice(w).join(' '))));
        if (identity?.status === 'renamed') done(key, identity, { renamedFrom: identity.renamedFrom });
        else if (identity?.status === 'current' && words.includes(normalizeName(identity.name))) done(key, identity);
        // The single search does not know short names, so with the bulk lookup failed
        // its "not found" does not undo an id confirmed before.
        else if (names[key].status === 'resolved' && missed.has(item.name)) return;
        else if (identity?.status === 'not_found') names[key] = { name: item.name, status: 'unresolved', checkedAt, ...(identity.similar?.length ? { similar: identity.similar } : {}) };
      });
      onProgress?.({ step: 'rest', done: Math.min(i + 8, left.length), total: left.length });
    }
  }
  return { names, failures };
}

async function buildLawLinks({ corpus, previous, tools, inspectLaws, now = Date.now(), onProgress } = {}) {
  const { citations, unread } = collectCitations(corpus);
  const { names, failures } = await resolveNames(citations, { tools, inspectLaws, previous: previous?.names, now, onProgress });
  const links = [], unresolved = [], limit = now - NAME_TTL_MS.resolved;
  for (const { name, nameCandidate, nameExtended, mentionOnly, ...item } of citations) {
    const known = names[nameKey({ name, nameCandidate, nameExtended })];
    if (known.status === 'resolved') links.push({ law: { lawId: known.lawId, name: known.officialName, ...(normalizeName(name) !== normalizeName(known.officialName) ? { citedAs: name } : {}) }, ...item });
    else unresolved.push({ law: { lawId: null, name }, ...item, mentionOnly, nameStatus: known.status, ...(known.similar ? { similar: known.similar } : {}) });
  }
  return {
    version: LINKS_VERSION, extractorVersion: EXTRACTOR_VERSION, corpusBuiltAt: corpus.builtAt, builtAt: new Date(now).toISOString(),
    coverage: {
      rules: corpus.rules.length, totalRules: corpus.catalogTotal, failedRules: corpus.failed.map(rule => rule.lawId ?? rule),
      appendixText: false, links: links.length, unresolved: unresolved.length, unread,
      nameLookupFailures: failures, namesChecked: Boolean(tools || inspectLaws),
      namesToRecheck: Object.values(names).filter(item => item.status === 'unchecked' || (item.status === 'resolved' && Date.parse(item.checkedAt) <= limit)).length,
    },
    names, links, unresolved,
  };
}

const linksPath = directory => path.join(directory, 'corpus', LINKS_FILE);
function saveLawLinks(directory, index) {
  const filename = linksPath(directory);
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const temp = `${filename}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(index), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, filename);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
  return filename;
}
const memo = new Map();
function readLawLinks(directory) {
  const filename = linksPath(directory);
  try {
    const stat = fs.statSync(filename), kept = memo.get(filename);
    if (kept && kept.mtimeMs === stat.mtimeMs && kept.size === stat.size) return kept.index;
    const index = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (index?.version !== LINKS_VERSION || !Array.isArray(index.links) || !Array.isArray(index.unresolved)) return null;
    memo.set(filename, { mtimeMs: stat.mtimeMs, size: stat.size, index });
    return index;
  } catch { return null; }
}
// The stored index only when it belongs to this corpus and this extractor.
function loadLawLinks(directory, corpus) {
  const index = readLawLinks(directory);
  return index && index.extractorVersion === EXTRACTOR_VERSION && index.corpusBuiltAt === corpus?.builtAt ? index : null;
}
// Without a usable stored index the citations are read again. Law ids checked for
// an earlier index stay valid: they belong to the name, not to the rule text.
const derived = new WeakMap();
async function lawLinksFor(directory, corpus) {
  const stored = loadLawLinks(directory, corpus);
  if (stored) return stored;
  if (!derived.has(corpus)) derived.set(corpus, buildLawLinks({ corpus, previous: readLawLinks(directory) }));
  return derived.get(corpus);
}

const articleOrder = article => { const m = /제(\d+)조(?:의(\d+))?/.exec(article || ''); return m ? Number(m[1]) * 1000 + Number(m[2] || 0) : Infinity; };
function citesArticle(link, article) {
  if (link.lawArticle === article) return true;
  if (!link.lawArticleRange) return false;
  const at = articleOrder(article);
  return at >= articleOrder(link.lawArticleRange.from) && at <= articleOrder(link.lawArticleRange.to);
}
// Links to one law. A citation whose name was not confirmed is matched by the name only.
function linksOf(index, { lawId, name }) {
  const key = normalizeName(name);
  return [
    ...index.links.filter(link => (lawId ? link.law.lawId === lawId : normalizeName(link.law.name) === key || normalizeName(link.law.citedAs) === key)),
    ...index.unresolved.filter(link => key && normalizeName(link.law.name) === key),
  ];
}
// { lawId, name } of each law that some rule cites.
function citedLaws(index) {
  const laws = new Map();
  for (const link of index.links) {
    const entry = laws.get(link.law.lawId) || { lawId: link.law.lawId, name: link.law.name, rules: new Set(), articleLinks: 0 };
    entry.rules.add(link.rule.lawId);
    if (link.lawArticle) entry.articleLinks++;
    laws.set(link.law.lawId, entry);
  }
  return [...laws.values()].map(({ rules, ...law }) => ({ ...law, rules: rules.size }));
}

module.exports = { LINKS_VERSION, EFFECT_LABEL, linkEffect, buildLawLinks, saveLawLinks, readLawLinks, loadLawLinks, lawLinksFor, linksOf, citesArticle, citedLaws, articleOrder };

'use strict';

// Experimental, query-local one-hop graph. Edges are explicit citations in
// complete articles actually returned by lookup, never inferred legal priority.
const fs = require('node:fs/promises');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { setTimeout, clearTimeout } = require('node:timers');
const { blocksOf } = require('./corpus');
const { createResolver, extractReferences } = require('./references');
const { placeRequest, placeAgreement, bodyCampus } = require('./ontology');

const BUDGET_MS = 200;
const MAX_ARTICLES = 2;
const MAX_CHARS = 3000;
const MAX_EDGES = 24;
const compact = value => String(value || '').replace(/\s+/g, '');
const enabled = () => /^(?:1|true|on)$/i.test(process.env.DONGGUK_MCP_GRAPH_RAG || '');
const generic = /^(?:규정|규칙|기준|경우|사항|관한|따른|조문|대학|학교|동국|서울|경주|캠퍼스|WISE|wise)$/;
function mainBlocks(markdown) {
  // Form/example articles after an appendix heading are not main-rule nodes.
  const text = String(markdown || '');
  const boundary = text.search(/^\s*(?:#{1,6}\s*)?[<\[〈【]?별\s*(?:표|지|첨)|^```|^~~~/m);
  return blocksOf(boundary < 0 ? text : text.slice(0, boundary));
}
const relation = quote => /준용/.test(quote) ? 'applies_by_reference'
  : /(?:위임|정한다|정하는)/.test(quote) ? 'delegates_or_specifies'
  : /(?:의거|의하여|의한|따라|따른|근거)/.test(quote) ? 'based_on' : 'cites';

const references = (text, resolver) => extractReferences(text, resolver, { includeUnnumberedLaws: true, includeUnnumberedRules: true, includeSameRuleArticles: true });

// No remote loader, cache writes, or authenticated/private cache reads. An
// expired/missing document is omitted rather than delaying the primary answer.
function localReader(directory, signal) {
  return async (category, key, ttl) => {
    if (!/^[\w-]+$/.test(category) || !/^[\w-]+$/.test(String(key))) return null;
    const file = path.join(directory, category, `${key}.json`);
    try {
      const st = await fs.stat(file);
      if (signal.aborted || st.size > 2 * 1024 * 1024 || Date.now() - st.mtimeMs >= ttl * 1000) return null;
      return JSON.parse(await fs.readFile(file, { encoding: 'utf8', signal }));
    } catch { return null; }
  };
}

async function expand({ rules, documents, query, campus = 'all', tokens = [], directory, contentCategory,
  ttl, maxChars = MAX_CHARS, signal, now = () => performance.now(), deadline, read = localReader(directory, signal) }) {
  const result = { status: 'complete', budgetMs: BUDGET_MS, maxArticles: MAX_ARTICLES,
    maxChars: Math.min(MAX_CHARS, maxChars), additionalRules: [], externalReferences: [], omitted: [] };
  const expired = () => signal.aborted || now() >= deadline;
  const terms = [...new Set(tokens.filter(t => t.length >= 2 && !generic.test(t)))];
  if (!terms.length) return result;
  const catalog = await read('catalog', 'all', ttl.catalog);
  if (expired()) return { ...result, status: 'budget_exceeded' };
  if (!Array.isArray(catalog)) return { ...result, status: 'catalog_unavailable' };
  const byId = new Map(catalog.map(r => [r.lawId, r]));
  const request = placeRequest(query, campus), seen = new Set(), externalSeen = new Set();
  let chars = 0, count = 0, edges = 0;
  const overlap = text => terms.filter(t => compact(text).includes(compact(t))).length;
  const omit = (edge, reason) => result.omitted.push({ source: edge.source, target: edge.target, reason });
  for (const seed of rules.slice(0, 3)) {
    if (expired()) break;
    const document = documents.get(seed.lawId);
    if (!document || document.historyId !== seed.historyId) continue;
    const resolver = createResolver(catalog, seed);
    const returned = compact(seed.excerpt?.text);
    for (const block of mainBlocks(document.markdown)) {
      if (expired() || edges >= MAX_EDGES) break;
      // No appendix, addendum, partial article, or empty heading as a seed.
      if (!block.article || block.supplementary || block.content.length > 12000 || !returned.includes(compact(block.content)) || !overlap(block.content)) continue;
      const refs = references(block.content, resolver, catalog);
      for (const ref of refs) {
        if (expired() || edges++ >= MAX_EDGES) break;
        // Never reinterpret an addendum/appendix citation as a main article,
        // or present a negated/deleted reference as an operative relation.
        if (/부\s*칙|별\s*(?:표|지)|(?:준용|적용)하지|따르지|삭제|폐지/.test(ref.citationText)) continue;
        const edge = { source: { lawId: seed.lawId, historyId: seed.historyId, title: seed.title, article: block.article },
          target: ref.target, relation: relation(ref.citationText), quote: ref.citationText,
          resolutionStatus: ref.resolutionStatus, direction: 'outgoing', hops: 1 };
        if (ref.scope === 'external_law' || ref.nameVerificationRequired) {
          const key = [seed.lawId, block.article, ref.name, ref.article].join(':');
          if (!externalSeen.has(key) && result.externalReferences.length < 3) {
            externalSeen.add(key);
            result.externalReferences.push({ ...edge, verification: 'unverified',
              note: '인용 사실만 확인. 법령명·현행 조문·적용 여부 미확인. 외부 조회하지 않음.' });
          }
          continue;
        }
        if (!['dongguk_rule', 'same_rule'].includes(ref.scope)) continue;
        const target = byId.get(ref.target.lawId);
        if (!target) { omit(edge, 'TARGET_UNRESOLVED'); continue; }
        if (placeAgreement(target.title, request) < 0) { omit(edge, 'TITLE_SCOPE_MISMATCH'); continue; }
        if (count >= MAX_ARTICLES) { omit(edge, 'ARTICLE_LIMIT'); continue; }
        // Only an explicit article or an operative reference can expand a
        // document; a passing mention of its title is not enough.
        if (!ref.article && edge.relation === 'cites') { omit(edge, 'NO_TARGET_ARTICLE'); continue; }
        const history = await read('history', String(target.lawId), ttl.history);
        if (expired()) break;
        if (!Array.isArray(history) || history[0]?.historyId !== target.historyId) { omit(edge, 'CURRENT_VERSION_UNAVAILABLE'); continue; }
        const key = `${target.lawId}_${target.historyId}`;
        let content = await read('original-structure-v2', key, ttl.content), sourceType = '원문 HWP(캐시)';
        if (!content?.markdown) { content = await read(contentCategory, key, ttl.content); sourceType = 'HTML 본문(캐시)'; }
        if (expired()) break;
        if (!content?.markdown) { omit(edge, 'LOCAL_CONTENT_UNAVAILABLE'); continue; }
        const blocks = mainBlocks(content.markdown);
        const scope = bodyCampus({ blocks });
        const matches = blocks.filter(b => b.article && !b.supplementary && (!ref.article || b.article === ref.article));
        const ranked = matches.map(b => ({ b, score: overlap(b.content) })).filter(x => x.score >= (ref.article ? 1 : 2))
          .sort((a, b) => b.score - a.score);
        if (!ranked.length) { omit(edge, 'NO_TOPIC_MATCH'); continue; }
        const chosen = ranked[0].b;
        if (matches.filter(b => b.article === chosen.article).length !== 1) { omit(edge, 'AMBIGUOUS_ARTICLE'); continue; }
        const chosenKey = `${key}:${chosen.article}`;
        if (seen.has(chosenKey) || rules.some(r => r.lawId === target.lawId && r.historyId === target.historyId && compact(r.excerpt?.text).includes(compact(chosen.content)))) continue;
        const text = chosen.content.replace(/^\s*(?:#{1,6}\s*)?(제\s*\d+\s*조(?:\s*의\s*\d+)?)/, '### $1');
        if (chars + text.length > result.maxChars) { omit(edge, 'CHARACTER_LIMIT'); continue; }
        seen.add(chosenKey); chars += text.length; count++;
        result.additionalRules.push({ lawId: target.lawId, historyId: target.historyId, title: target.title,
          revisedAt: history[0].revisedAt, sourceType,
          sourceUrl: `https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=${target.lawId}&SEQ_HISTORY=${target.historyId}`,
          evidenceStatus: 'partial', applicability: 'requires_enforcement_review',
          incompleteReasons: ['GRAPH_RELATED_CANDIDATE', ...(sourceType.startsWith('HTML') ? ['HWP_NOT_CACHED'] : [])],
          ...(scope.length ? { scopeFirstArticle: scope } : {}),
          excerpt: { text, blockCount: 1, truncated: false }, graphPath: edge });
      }
    }
  }
  result.addedChars = chars;
  if (expired()) result.status = 'budget_exceeded';
  return result;
}

async function graphEvidence(options) {
  const controller = new AbortController(), started = performance.now();
  let timer;
  const fallback = status => ({ status, budgetMs: BUDGET_MS, additionalRules: [], externalReferences: [], omitted: [] });
  try {
    // The work checks the deadline between bounded parsing steps; async file
    // reads are abortable. No dangling network work survives the deadline.
    return await Promise.race([
      expand({ ...options, signal: controller.signal, deadline: started + BUDGET_MS }),
      new Promise(resolve => { timer = setTimeout(() => { controller.abort(); resolve(fallback('budget_exceeded')); }, BUDGET_MS); }),
    ]);
  } catch { return fallback('unavailable'); }
  finally { clearTimeout(timer); controller.abort(); }
}

function formatGraphEvidence(value) {
  if (!value.additionalRules.length && !value.externalReferences.length) return '';
  let text = '\n\n## 명시 인용으로 연결된 추가 근거(실험)\n\n> 기존 검색 순위와 별개인 1단계 인용 후보입니다. 적용 범위·시행일·법적 우열은 판단하지 않았습니다.\n';
  for (const r of value.additionalRules) {
    text += `\n### ${r.title} (LAW_ID ${r.lawId}, HISTORY_ID ${r.historyId})\n- 출처: ${r.sourceUrl}\n- 조회 개정일: ${r.revisedAt || '미확인'} / 원문 유형: ${r.sourceType}\n- 연결: ${r.graphPath.source.title} ${r.graphPath.source.article} → ${r.graphPath.relation}\n- 인용 문구: ${r.graphPath.quote}\n${r.scopeFirstArticle?.length ? '- 제1조에 캠퍼스 표기가 있습니다. 추가 후보의 적용범위 확인이 필요합니다.\n' : ''}\n${r.excerpt.text}\n`;
  }
  for (const r of value.externalReferences) text += `\n- 외부 법령 인용: ${r.target.lawName || r.target.name} ${r.target.article || ''} (${r.source.title} ${r.source.article}). ${r.note}\n`;
  return text;
}

module.exports = { enabled, graphEvidence, formatGraphEvidence, expand, references, localReader, BUDGET_MS };

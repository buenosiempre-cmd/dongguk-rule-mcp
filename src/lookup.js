'use strict';

const { expandAliases, middotVariants, normalizeMiddots, businessTerms, knownTerm, dictionaryVerb, compoundParts, phraseConcepts, questionVerb, questionScope, labelsEnabled, containsTerm, isGeneralRole } = require('./aliases.js');
const { appendixHeading, extractAppendices, isBodyBoundary } = require('./appendices.js');
const { readWord } = require('./question-words.js');
const { focusAppendix } = require('./appendix-focus.js');

function clampNumber(value, fallback, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(Math.floor(n), max));
}

function normalizeText(value) {
  // Full-width parentheses (재정시행세칙（학생자치기구）) name the same title as half-width ones.
  return normalizeMiddots(value).replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')').toLowerCase();
}

const NAMED_TITLE = /(?:규정|규칙|세칙|내규|지침|요강|요령|규약|헌장|정관|회칙|학칙|수칙|준칙|강령)(?:[(（][^()（）]*[)）])?$/;
const namedLikeTitle = value => { const name = normalizeText(value); return name.length >= 4 && name.length <= 80 && NAMED_TITLE.test(name); };

// Spaces and the width of parentheses are the writer's choice, not part of a title.
const compactTitle = value => normalizeText(value).replace(/（/g, '(').replace(/）/g, ')');

// Current titles that match a typed rule name once spaces are ignored. The official
// title search is literal, so "입학전형운영규정" finds nothing for "입학전형 운영 규정".
// An equal title wins; a name of six letters or more may also match inside longer ones.
function titlesIgnoringSpaces(keyword, catalog) {
  if (!namedLikeTitle(keyword)) return [];
  const name = compactTitle(keyword);
  const rows = (catalog || []).map(rule => ({ rule, title: compactTitle(rule.title) }));
  const equal = rows.filter(row => row.title === name);
  const found = equal.length ? equal : name.length >= 6 ? rows.filter(row => row.title.includes(name)) : [];
  return found.map(row => row.rule);
}

const SAME_INSTITUTION_PREFIX = /^(?:동국대학교|동국대|본교|서울캠퍼스)/;
const CAMPUS_PREFIX = /^(?:wise캠퍼스|와이즈캠퍼스|경주캠퍼스)/;

// True when a one-word question has the shape of a rule title and no current title
// is, or contains, that name. Questions in words and topics are never judged here.
// With spaces, only a name the caller marked as one (quoted, or rule_keyword) is judged,
// and a phrase such as "휴학 관련 규정" asks about a topic.
function namesMissingTitle(keyword, titles, { markedAsName = false } = {}) {
  const word = String(keyword || '').trim();
  if (!namedLikeTitle(word) || !titles?.length) return false;
  if (/\s/.test(word) && (!markedAsName || /(?:관련|어떤|무슨|해당|모든|전체)/.test(word))) return false;
  const names = [word, ...expandAliases(word)].map(normalizeText);
  names.push(...names.map(name => name.replace(SAME_INSTITUTION_PREFIX, '')).filter(name => name.length >= 2));
  const current = titles.map(normalizeText);
  // A WISE name is present only in a WISE title: a Seoul rule of the same name is another rule.
  return !names.some(name => {
    const campus = CAMPUS_PREFIX.exec(name)?.[0];
    if (!campus) return current.some(title => title.includes(name));
    const rest = name.slice(campus.length);
    return rest.length >= 2 && current.some(title => /wise|경주/.test(title) && title.includes(rest));
  });
}

const quotedNames = value => [...String(value || '').matchAll(/「([^「」\n]+)」|『([^『』\n]+)』|“([^“”\n]+)”|‘([^‘’\n]+)’|"([^"\n]+)"|'([^'\n]+)'/g)]
  .map(match => match.slice(1).find(Boolean).trim());
const isQuotedName = (query, name) => quotedNames(query).some(quoted => normalizeText(quoted) === normalizeText(name));

// Current titles that differ from the asked name only in how it is written:
// parentheses, middle dots and other separators, and the joining words 및·에 관한·의·등.
const looseTitle = value => normalizeText(String(value || '').replace(/[(（][^)）]*[)）]/g, ''))
  .replace(/[·ㆍ‧・•,._\-]/g, '').replace(/에관한|및|등의|등|의/g, '');
// A campus name is part of the title: never drop it, or a Seoul rule is offered for a WISE one.
function nearTitles(keyword, titles) {
  const name = looseTitle(keyword);
  const bare = name.replace(SAME_INSTITUTION_PREFIX, '');
  const renamed = value => value.replace(/^(?:경주|와이즈)캠퍼스/, 'wise캠퍼스');
  for (const wanted of [name, bare, renamed(name), renamed(bare)]) {
    const found = (titles || []).filter(title => looseTitle(title) === wanted);
    if (found.length) return found.slice(0, 4);
  }
  return [];
}

// Preserve an explicitly quoted official title, including its spaces. For
// unquoted questions, only recognize one named rule; multiple names remain a
// search question so the caller cannot silently choose the first regulation.
function ruleNameFromQuery(value) {
  const query = String(value || '').trim();
  const suffix = '(?:시행세칙|규정|규칙|세칙|학칙|정관|지침|내규|요령|헌장)';
  const titlePattern = new RegExp(`^[가-힣A-Za-z0-9·ㆍ‧•・()（） \\t]{0,120}${suffix}$`);
  const named = name => ['학칙', '정관', '헌장'].includes(name) || !new RegExp(`^${suffix}$`).test(name);
  const quotes = [...query.matchAll(/「([^「」\n]+)」|『([^『』\n]+)』|“([^“”\n]+)”|‘([^‘’\n]+)’|"([^"\n]+)"|'([^'\n]+)'/g)];
  const quoted = quotes
    .map(match => match.slice(1).find(Boolean).trim())
    .filter(name => titlePattern.test(name) && named(name));
  let unquoted = query;
  for (const match of quotes.slice().reverse()) {
    unquoted = unquoted.slice(0, match.index) + ' '.repeat(match[0].length) + unquoted.slice(match.index + match[0].length);
  }
  const bare = new RegExp(`(?<![가-힣A-Za-z0-9·ㆍ‧•・])([가-힣A-Za-z0-9·ㆍ‧•・]{0,80}${suffix}(?:[ \\t]+시행세칙)?)`, 'g');
  const names = [...quoted, ...[...unquoted.matchAll(bare)].map(match => match[1]).filter(named)];
  return new Set(names.map(normalizeText)).size === 1 ? names[0] : '';
}

// The longest current rule title written out in a question, spaces ignored.
// Returns null when no title (or two unrelated titles) appears, so the caller
// never picks one rule for a question that names several.
function titleInQuery(query, catalog) {
  const text = normalizeText(query);
  const hits = [];
  for (const rule of catalog || []) {
    const title = normalizeText(rule.title);
    if (title.length >= 4 && text.includes(title)) hits.push({ rule, title });
  }
  if (!hits.length) return null;
  hits.sort((a, b) => b.title.length - a.title.length);
  const longest = hits[0].title;
  if (hits.some(hit => !longest.includes(hit.title))) return null;
  const same = hits.filter(hit => hit.title === longest).map(hit => hit.rule);
  return { title: same[0].title, rules: same };
}

// The question without the rule's own name, for ranking articles inside that rule.
function withoutRuleName(query, name) {
  const source = String(query || '');
  const key = normalizeMiddots(String(name || '')).replace(/\s+/g, '');
  if (!key) return source.trim();
  const pattern = [...key].map(char => char === 'ㆍ' ? '[·ㆍ‧•・]' : char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ \\t]*');
  return source.replace(new RegExp(`[「『“‘"']?${pattern}[」』”’"']?(?:의|에서|에|은|는)?`, 'g'), ' ').replace(/\s+/g, ' ').trim();
}

function searchVariants(value) {
  const input = String(value || '').trim().replace(/\s+/g, ' ');
  if (!input) return [];
  const variants = [];
  const push = v => { const t = String(v || '').trim(); if (t && !variants.includes(t)) variants.push(t); };
  // 원 입력 → 별칭 확장 순으로, 각 후보에 가운뎃점 표기 변형·압축·'규정' 접미 축약을 적용
  for (const candidate of [input, ...expandAliases(input)]) {
    for (const dotted of middotVariants(candidate)) {
      push(dotted);
      const compact = dotted.replace(/\s+/g, '');
      push(compact);
      if (compact.endsWith('규정') && compact.length > 2) push(compact.slice(0, -2));
    }
  }
  return variants;
}

function rankRuleHits(hits, keyword) {
  const needle = normalizeText(keyword);
  const aliases = new Set(expandAliases(keyword).map(normalizeText));
  return (Array.isArray(hits) ? hits : [])
    .map((hit, index) => {
      const title = normalizeText(hit.title);
      let score = 0;
      if (needle && title === needle) score += 100;
      else if (title && aliases.has(title)) score += 95;
      else if (needle && title.includes(needle)) score += 80;
      else if (title && needle.includes(title)) score += 60;
      if (title.endsWith('규정')) score += 5;
      if (hit.revisedAt) score += 1;
      return { hit, index, score };
    })
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map(x => x.hit);
}

// A title search is not an identity lookup. Distinct LAW_IDs can share a title
// (including campus-specific rules), so never resolve such results by row order.
function selectRuleCandidate(hits, keyword) {
  const ranked = rankRuleHits(hits, keyword).filter(hit => normalizeText(hit.title));
  const byId = new Map();
  for (const hit of ranked) if (!byId.has(String(hit.lawId))) byId.set(String(hit.lawId), hit);
  const unique = [...byId.values()];
  const names = new Set([keyword, ...expandAliases(keyword)].map(normalizeText).filter(Boolean));
  const exact = unique.filter(hit => names.has(normalizeText(hit.title)));
  if (exact.length === 1) return { status: 'unique', hit: exact[0], candidates: exact, matchType: 'exact' };
  if (exact.length > 1) return { status: 'ambiguous', candidates: exact, matchType: 'exact' };
  const related = unique.filter(hit => [...names].some(name => {
    const title = normalizeText(hit.title);
    return title.includes(name) || name.includes(title);
  }));
  return {
    status: related.length ? 'ambiguous' : 'unrelated',
    candidates: related.length ? related : unique.slice(0, 5),
    matchType: related.length ? 'partial' : 'none',
  };
}

function normalizeAppendixLabels(value) {
  return String(value || '').replace(/(\d+)[ \t]*호[ \t]*의[ \t]*(\d+)/g, '$1의$2호')
    .replace(/별[ \t]*표(?:[ \t]*(?:제[ \t]*)?(\d+(?:[ \t]*(?:의|-)[ \t]*\d+)?)(?:[ \t]*호)?)?/g,
    (_, number) => '별표' + (number || '').replace(/\s/g, ''));
}

// Originals also write "제12조의 2"; selectors are compared without those spaces. "제3조의 2항" names a paragraph.
function normalizeArticleSpacing(value) {
  return value.replace(/제[ \t]*(\d+)[ \t]*조(?:[ \t]*의[ \t]*(\d+)(?![ \t]*[\d항호목]))?/g, (_, number, sub) => `제${number}조${sub ? `의${sub}` : ''}`);
}

function appendixSelectors(value) {
  return [...normalizeAppendixLabels(value).matchAll(/별표(?:\d+(?:(?:의|-)\d+)?)?/g)].map(match => match[0]);
}

function articleSelectors(value) {
  return [...String(value || '').matchAll(/제[ \t]*\d+[ \t]*조(?:[ \t]*의[ \t]*\d+)?/g)]
    .map(match => match[0].replace(/[ \t]/g, ''));
}

// Asked sub-articles (제N조의M) that head no paragraph of this text: an excerpt found for
// them only mentions the number, often another regulation's article.
function unheadedSubArticles(markdown, rawTerms) {
  const asked = articleSelectors(Array.isArray(rawTerms) ? rawTerms.join(' ') : rawTerms)
    .map(selector => /^제(\d+)조의(\d+)$/.exec(selector)).filter(Boolean);
  return [...new Set(asked.filter(([, article, branch]) => !new RegExp(
    `^[ \\t]*(?:#{1,6}[ \\t]*)?(?:\\*\\*)?(?:\\|[ \\t]*)?제[ \\t]*${article}[ \\t]*조[ \\t]*의[ \\t]*${branch}(?!\\d)(?=[ \\t]*(?:[(（\\[【<*|]|삭제|$))`, 'm',
  ).test(String(markdown || '').replace(/\r\n?/g, '\n'))).map(([selector]) => selector))];
}

function termTokens(rawTerms) {
  const source = normalizeAppendixLabels(Array.isArray(rawTerms) ? rawTerms.join(' ') : rawTerms);
  const base = source
    .split(/[\s,;|/·]+/)
    .map(x => x.trim().toLowerCase())
    .filter(x => x.length >= 2);
  // Natural-language particles ("별표를", "별표의") must not hide the
  // appendix selector. Numbered selectors remain distinct: 1 != 10 != 1의2.
  const expanded = [
    ...appendixSelectors(source),
    ...articleSelectors(source),
  ];
  for (const token of base) {
    expanded.push(token);
    if (token.length >= 4 && token.endsWith('운임')) expanded.push(token.slice(0, -2));
    if (token.length >= 3 && token.endsWith('비')) expanded.push(token.slice(0, -1));
  }
  return [...new Set(expanded.filter(x => x.length >= 2))];
}

function countOccurrences(text, token) {
  let count = 0;
  let pos = 0;
  while ((pos = text.indexOf(token, pos)) !== -1) {
    count++;
    pos += token.length;
  }
  return count;
}

function scoreBlock(block, tokens, context = '') {
  const isTable = /^\|.+\|/m.test(block);
  const appendix = appendixHeading(block.split('\n', 1)[0]);
  const requested = tokens.filter(token => /^별표\d+(?:(?:의|-)\d+)?$/.test(token));
  const appendixKey = appendix && normalizeAppendixLabels(appendix.key);
  if (appendixKey?.startsWith('별표') && requested.length && !requested.includes(appendixKey)) return null;
  const text = normalizeArticleSpacing(normalizeAppendixLabels(`${isTable && !appendix ? context : ''}\n${block}`)).toLowerCase();
  const selectors = appendixSelectors(text);
  const matched = tokens.filter(token => /^별표\d+(?:(?:의|-)\d+)?$/.test(token)
    ? selectors.includes(token) : text.includes(token));
  if (!matched.length) return null;
  let score = matched.length * 12;
  score += matched.reduce((sum, token) => sum + Math.min(countOccurrences(text, token), 4), 0);
  if (isTable) score += 18;
  if (/[0-9][0-9,]*(?:원|%|등급)/.test(block)) score += 8;
  if (/별\s*표|별표/.test(block)) score += 6;
  if (/^제\s*\d+\s*조/m.test(block)) score += 3;
  // Words in the article title mark what the article is about.
  const title = /^(?:#{1,6}[ \t]*)?(?:\*\*)?제[ \t]*\d+[ \t]*조(?:[ \t]*의[ \t]*\d+)?[ \t]*[(（]([^)）\n]{1,40})[)）]/.exec(block);
  if (title) score += matched.filter(token => title[1].toLowerCase().includes(token)).length * 10;
  if (appendixKey && (tokens.includes('별표') || requested.includes(appendixKey))) score += 100;
  // An exact article heading outranks mentions in other articles, including
  // revision notes such as "제62조에서 제60조로 이동".
  const heading = /^(?:#{1,6}[ \t]*)?(?:\*\*)?(제[ \t]*\d+[ \t]*조(?:[ \t]*의[ \t]*\d+)?)(?=[ \t(（.:*]|$)/.exec(block);
  if (heading && tokens.includes(heading[1].replace(/[ \t]/g, ''))) score += 100;
  const wantsDomestic = tokens.includes('국내');
  const wantsForeign = tokens.includes('국외');
  // Notes can refer to a different travel scope. The appendix's own title
  // (before its table) determines scope, and an exact-label boost must not
  // cancel a scope exclusion.
  if (appendix) {
    const title = block.split(/^\|/m, 1)[0];
    if (wantsDomestic && !wantsForeign && /국외/.test(title) && !/국내/.test(title)) return null;
    if (wantsForeign && !wantsDomestic && /국내/.test(title) && !/국외/.test(title)) return null;
  }
  if (wantsDomestic && /국외/.test(text) && !/국내/.test(text)) score -= 100;
  if (wantsForeign && /국내/.test(text) && !/국외/.test(text)) score -= 100;
  if (score <= 0) return null;
  return { score, matched };
}

function truncateText(text, maxChars) {
  if (text.length <= maxChars) return { text, truncated: false };
  return { text: clipAtLine(text, maxChars) + LENGTH_NOTICE, truncated: true };
}

const LENGTH_NOTICE = '\n\n...(결과 길이 제한으로 일부 생략)';
function clipAtLine(text, maxChars) {
  const cut = text.lastIndexOf('\n', maxChars);
  const end = cut > maxChars * 0.7 ? cut : maxChars;
  return text.slice(0, end).trimEnd();
}

function clipPriorityArticles(clipped, maxChars, orderedIndexes, blocks, selectedMatches, articleContexts) {
  const heads = new Set(selectedMatches.filter(item => item.priority).map(item => item.index));
  if (!clipped.truncated || heads.size < 2) return clipped;
  const continuations = new Set();
  const chunks = [];
  for (const index of orderedIndexes) {
    if (continuations.has(index)) continue;
    if (!heads.has(index)) {
      chunks.push({ text: blocks[index], minimum: 0 });
      continue;
    }
    const context = articleContexts[index] || [index];
    for (const other of context) if (other !== index) continuations.add(other);
    const text = context.map(other => blocks[other]).join('\n\n');
    const headingEnd = text.search(/[)）]/) + 1;
    // Reserve the heading and the beginning of the body, including when the
    // first paragraph is in a different Markdown block from the heading.
    chunks.push({ text, minimum: Math.min(text.length, Math.max(80, headingEnd + 45)) });
  }
  let offset = 0;
  const clippedLength = clipped.text.length - LENGTH_NOTICE.length;
  const needsRedistribution = chunks.some(({ text, minimum }) => {
    const missing = minimum > 0 && offset + minimum > clippedLength;
    offset += text.length + 2;
    return missing;
  });
  if (!needsRedistribution) return clipped;
  const reserved = chunks.reduce((sum, chunk) => sum + (chunk.minimum ? chunk.minimum + 2 : 0), -2);
  // Extremely long headings still share the available space across the chosen articles.
  const cap = reserved <= maxChars ? Infinity : Math.floor((maxChars + 2) / heads.size) - 2;
  let spare = maxChars + 2 - chunks.reduce((sum, chunk) => sum + (chunk.minimum ? Math.min(chunk.minimum, cap) + 2 : 0), 0);
  const pieces = [];
  for (const { text, minimum } of chunks) {
    const floor = Math.min(minimum, cap);
    if (!floor && spare < 3) continue;
    const limit = Math.min(text.length, floor + spare - (floor ? 0 : 2));
    const piece = limit < text.length ? (floor ? text.slice(0, limit - 1).trimEnd() + '…' : clipAtLine(text, limit)) : text;
    if (!piece) continue;
    pieces.push(piece);
    spare -= piece.length - floor + (floor ? 0 : 2);
  }
  return { text: pieces.join('\n\n') + LENGTH_NOTICE, truncated: true };
}

// An annex counts as evidence for the question when it is among this many best word matches.
const ANNEX_POOL = 4;
function extractRelevantBlocks(markdown, rawTerms, options = {}) {
  const maxBlocks = clampNumber(options.maxBlocks, 6, 1, 12);
  const maxChars = clampNumber(options.maxChars, 12000, 1000, 30000);
  const source = String(markdown || '').replace(/\r\n?/g, '\n');
  const lines = source.split('\n');
  const blocks = [];
  const appendBlocks = text => blocks.push(...text.split(/\n\s*\n/).map(x => x.trim()).filter(Boolean));
  let cursor = 0;
  // A table's following notes can span many HWP paragraphs. Rank and return
  // the entire appendix, stopping at the next appendix or body boundary.
  const appendices = extractAppendices(source).filter(item => item.key.startsWith('별표'));
  for (const appendix of appendices) {
    appendBlocks(lines.slice(cursor, appendix.start).join('\n'));
    blocks.push(appendix.text);
    cursor = appendix.start + appendix.text.split('\n').length;
  }
  appendBlocks(lines.slice(cursor).join('\n'));
  const tokens = termTokens(rawTerms);
  const appendixKeys = appendices.map(item => normalizeAppendixLabels(item.key));
  const missingAppendices = [...new Set(tokens.filter(token => /^별표(?:\d+(?:(?:의|-)\d+)?)?$/.test(token)))]
    .filter(selector => selector === '별표' ? !appendices.length : !appendixKeys.includes(selector));

  if (!blocks.length) {
    return { text: '', matchedTerms: [], blockCount: 0, truncated: false, omittedBlockCount: 0, blocksTruncated: false, charactersTruncated: false, missingAppendices };
  }

  if (!tokens.length) {
    const selected = blocks.slice(0, Math.min(maxBlocks, blocks.length)).join('\n\n');
    const clipped = truncateText(selected, maxChars);
    const omittedBlockCount = Math.max(0, blocks.length - maxBlocks);
    return {
      ...clipped,
      text: clipped.text + (omittedBlockCount ? `\n\n...(블록 수 제한으로 원문 블록 ${omittedBlockCount}개 생략)` : ''),
      truncated: clipped.truncated || omittedBlockCount > 0,
      charactersTruncated: clipped.truncated,
      blocksTruncated: omittedBlockCount > 0,
      omittedBlockCount,
      matchedTerms: [],
      blockCount: Math.min(maxBlocks, blocks.length),
      missingAppendices,
    };
  }

  let outsideBody = false;
  // Each priority article is taken once, from the main body, in the order given.
  const priorityOrder = [...new Set(options.priorityArticles || [])].slice(0, maxBlocks);
  const priorityAssigned = new Set();
  const bodyArticleHeads = new Map();
  const scored = blocks
    .map((block, index) => {
      // Supplementary provisions restart article numbering. Once their boundary
      // (or an attachment) is reached, the same number is not a main article.
      if (block.split('\n').some(line => isBodyBoundary(line) === 'supplementary' || appendixHeading(line))) outsideBody = true;
      const context = index > 0 ? blocks[index - 1] : '';
      const heading = /^(?:#{1,6}[ \t]*)?(?:\*\*)?(제[ \t]*\d+[ \t]*조(?:[ \t]*의[ \t]*\d+)?)[ \t]*[(（]([^)）]+)[)）]/.exec(block);
      const article = heading?.[1].replace(/[ \t]/g, '');
      // With `annex` the caller has already weighed definition articles against the others.
      const genericHeading = heading && (options.annex ? /^목적$/ : /^(?:목적|정의|용어의정의)$/).test(heading[2].replace(/\s/g, ''));
      if (!outsideBody && !genericHeading && article && !bodyArticleHeads.has(article)) bodyArticleHeads.set(article, index);
      const priority = !outsideBody && !genericHeading && priorityOrder.includes(article) && !priorityAssigned.has(article);
      const result = scoreBlock(block, tokens, context) || (priority ? { score: 0, matched: [] } : null);
      if (priority) priorityAssigned.add(article);
      return result ? { block, index, ...result, priority: !!priority, priorityRank: priority ? priorityOrder.indexOf(article) : Infinity } : null;
    })
    .filter(Boolean)
    .sort((a, b) => a.priorityRank - b.priorityRank || b.score - a.score || a.index - b.index);

  if (!scored.length) {
    return { text: '', matchedTerms: [], blockCount: 0, truncated: false, omittedBlockCount: 0, blocksTruncated: false, charactersTruncated: false, missingAppendices };
  }

  // HWP paragraphs are separate Markdown blocks. A matching heading or one
  // matching paragraph must retain the rest of that article, including its
  // exceptions. Context does not consume another ranked match; maxChars still
  // bounds the response and reports any clipping.
  let articleContext = null;
  const articleContexts = blocks.map((block, index) => {
    const firstLine = block.split('\n', 1)[0];
    const boundary = isBodyBoundary(firstLine);
    if (appendixHeading(firstLine) || (boundary && boundary !== 'article')) articleContext = null;
    else if (boundary === 'article') articleContext = [];
    if (articleContext) articleContext.push(index);
    return articleContext;
  });
  // A priority article and its paragraphs consume one slot, never one slot
  // per paragraph. Fill remaining slots using the original keyword ranking.
  const priorityIndexes = new Set();
  for (const item of scored.filter(item => item.priority).slice(0, maxBlocks)) {
    for (const index of articleContexts[item.index] || []) if (index !== item.index) priorityIndexes.add(index);
  }
  const selectedMatches = scored.filter(item => !priorityIndexes.has(item.index)).slice(0, maxBlocks);
  let omittedAppendix = null;
  // Preserve previously selected annex evidence when a new priority article
  // would displace it. Replace a lower-ranked ordinary match, within the limit;
  // when priority articles fill every slot, the last of them gives way once.
  if (options.annex) {
    // Articles were chosen by the caller. The annex the words match best is evidence of another
    // kind: it is added beside them, or left out, and never takes the place of one.
    const isAnnex = item => !!appendixHeading(item.block.split('\n', 1)[0]);
    for (let i = selectedMatches.length - 1; i >= 0; i--) if (isAnnex(selectedMatches[i])) selectedMatches.splice(i, 1);
    const best = scored.filter(item => item.matched.length).sort((a, b) => b.score - a.score || a.index - b.index).slice(0, ANNEX_POOL).find(isAnnex);
    if (best && options.annex === 'extra') selectedMatches.push(best);
    else if (best) omittedAppendix = appendixHeading(best.block.split('\n', 1)[0]).key;
  } else if (scored[0]?.priority) {
    const originalMatches = scored.filter(item => item.matched.length)
      .sort((a, b) => b.score - a.score || a.index - b.index).slice(0, maxBlocks);
    const isAnnex = item => !!appendixHeading(item.block.split('\n', 1)[0]);
    let priorityGaveWay = false;
    for (const annex of originalMatches.filter(isAnnex)) {
      if (selectedMatches.includes(annex)) continue;
      let replaceAt = selectedMatches.findLastIndex(item => !item.priority && !isAnnex(item));
      if (replaceAt < 0 && !priorityGaveWay && !selectedMatches.some(item => !item.priority)) {
        replaceAt = selectedMatches.findLastIndex((item, at) => at > 0 && item.priority);
        priorityGaveWay = replaceAt >= 0;
      }
      if (replaceAt >= 0) selectedMatches[replaceAt] = annex;
    }
    selectedMatches.sort((a, b) => a.priorityRank - b.priorityRank || b.score - a.score || a.index - b.index);
  }
  const selectedIndexes = new Set(selectedMatches.map(x => x.index));
  for (const item of selectedMatches) {
    for (const index of articleContexts[item.index] || []) selectedIndexes.add(index);
    if (/^\|.+\|/m.test(item.block) && !appendixHeading(item.block.split('\n', 1)[0])) {
      if (item.index > 0) selectedIndexes.add(item.index - 1);
      if (item.index + 1 < blocks.length) {
        const next = blocks[item.index + 1];
        const firstLine = next.split('\n', 1)[0];
        if (!appendixHeading(firstLine) && !isBodyBoundary(firstLine)) {
          selectedIndexes.add(item.index + 1);
        }
      }
    }
  }

  // A rule whose whole main body fits the caller's limit is shown whole: choosing a few of its
  // articles can only leave the asked one out. The chosen articles keep their place (first, under
  // relevance order); the rest of the body follows in document order.
  let bodyEnd = blocks.findIndex(block => block.split('\n').some(line => isBodyBoundary(line) === 'supplementary' || appendixHeading(line)));
  if (bodyEnd < 0) bodyEnd = blocks.length;
  const wholeBodyCandidate = options.wholeBodyChars > 0 && bodyEnd > 0 && blocks.slice(0, bodyEnd).join('\n\n').length <= options.wholeBodyChars;

  // Document order by default. A question answered from a long rule reads
  // best-matching article first, so the length limit cuts the weaker ones.
  const rankOf = new Map();
  if (options.order === 'relevance') {
    selectedMatches.forEach((item, rank) => {
      for (const index of [item.index, ...(articleContexts[item.index] || [])]) if (!rankOf.has(index)) rankOf.set(index, rank);
    });
  }
  const rank = index => rankOf.has(index) ? rankOf.get(index) : maxBlocks;
  const orderIndexes = indexes => [...indexes].sort((a, b) => rank(a) - rank(b) || a - b);
  let orderedIndexes = orderIndexes(selectedIndexes);
  let selected = orderedIndexes.map(index => blocks[index]).join('\n\n');
  let wholeBody = false;
  if (wholeBodyCandidate) {
    const expanded = new Set(selectedIndexes);
    for (let index = 0; index < bodyEnd; index++) expanded.add(index);
    const expandedOrder = orderIndexes(expanded);
    const expandedText = expandedOrder.map(index => blocks[index]).join('\n\n');
    // Keep the original excerpt (including annex evidence) unless the expansion
    // fits without clipping. A short body alone does not imply room to return it.
    if (expandedText.length <= maxChars) {
      wholeBody = true;
      for (const index of expanded) selectedIndexes.add(index);
      orderedIndexes = expandedOrder;
      selected = expandedText;
    }
  }
  // An appendix table that cannot fit is narrowed to the rows the question names, instead of
  // being cut after its first rows. Without such rows the excerpt is cut as before.
  const focusedAppendices = [];
  if (selected.length > maxChars) {
    const isLong = index => blocks[index].length > maxChars / 2 && appendixHeading(blocks[index].split('\n', 1)[0]);
    const long = orderedIndexes.filter(isLong);
    const others = orderedIndexes.filter(index => !isLong(index)).reduce((sum, index) => sum + blocks[index].length + 2, 0);
    const budget = Math.floor(Math.max(maxChars - others, maxChars / 2) / Math.max(1, long.length)) - 2;
    const narrowed = new Map();
    for (const index of long) {
      const focus = focusAppendix(blocks[index], tokens, budget);
      if (!focus) continue;
      narrowed.set(index, focus.text);
      focusedAppendices.push({ appendix: appendixHeading(blocks[index].split('\n', 1)[0]).key,
        shownRows: focus.shownRows, totalRows: focus.totalRows, omittedTables: focus.omittedTables, omittedMatches: focus.omittedMatches });
    }
    if (narrowed.size) selected = orderedIndexes.map(index => narrowed.get(index) ?? blocks[index]).join('\n\n');
  }
  // Add only articles chosen by the independent searches, after the original
  // excerpt. Never displace its article/annex context or clip a new article.
  const included = [], omitted = [];
  const additionalSlots = clampNumber(options.additionalSlots, 0, 0, 3);
  for (const article of new Set(options.additionalArticles || [])) {
    const index = bodyArticleHeads.get(article);
    if (index === undefined || selectedIndexes.has(index)) continue;
    const context = articleContexts[index] || [index];
    const extra = context.filter(i => !selectedIndexes.has(i));
    const addition = extra.map(i => blocks[i]).join('\n\n');
    // An independently ranked article still needs evidence in the actual text.
    // One topic in its heading, or two question words in its body, avoids adding
    // a whole article merely for one incidental mention or a semantic score.
    if (options.additionalTerms) {
      const terms = [...new Set(options.additionalTerms)];
      const heading = /[(（]([^)）]+)[)）]/.exec(blocks[index].split('\n',1)[0])?.[1] || '';
      const matched = terms.filter(term => containsTerm(addition.toLowerCase(), term.toLowerCase()));
      if (!matched.some(term => containsTerm(heading.toLowerCase(), term.toLowerCase())) && matched.length < 2) continue;
    }
    const marker = included.length ? '' : '\n\n> 추가 참고 조문: 질문 낱말과 일치한 후보입니다. 적용 대상과 조건을 확인하세요.';
    if (included.length >= additionalSlots || selected.length + marker.length + 2 + addition.length > maxChars) {
      omitted.push(article); continue;
    }
    selected += marker + '\n\n' + addition;
    for (const i of extra) { selectedIndexes.add(i); orderedIndexes.push(i); }
    included.push(article);
  }
  // A lower-ranked article can use spare space after the normal excerpt has
  // been picked. It must fit in full and cannot take a slot from an existing match.
  let optionalSlots = maxBlocks - selectedMatches.length;
  for (const article of options.optionalArticles || []) {
    if (optionalSlots <= 0 || selected.length >= maxChars) break;
    const index = bodyArticleHeads.get(article);
    if (index === undefined || selectedIndexes.has(index)) continue;
    const extra = (articleContexts[index] || [index]).filter(i => !selectedIndexes.has(i));
    const addition = extra.map(i => blocks[i]).join('\n\n');
    if (selected.length + 2 + addition.length > maxChars) continue;
    selected += '\n\n' + addition;
    for (const i of extra) { selectedIndexes.add(i); orderedIndexes.push(i); }
    optionalSlots--;
  }
  const matchedTerms = [...new Set(
    selectedMatches.flatMap(x => x.matched)
  )];
  const clipped = clipPriorityArticles(truncateText(selected, maxChars), maxChars, orderedIndexes, blocks, selectedMatches, articleContexts);
  // Table context can recover a lower-ranked matching block. Only count
  // genuinely omitted matches, not every item below the score cutoff.
  const omittedBlockCount = scored.filter(item => !selectedIndexes.has(item.index)).length;
  return {
    ...clipped,
    text: clipped.text + (omittedBlockCount ? `\n\n...(블록 수 제한으로 관련 블록 ${omittedBlockCount}개 생략)` : ''),
    truncated: clipped.truncated || omittedBlockCount > 0 || focusedAppendices.length > 0,
    charactersTruncated: clipped.truncated || focusedAppendices.length > 0,
    blocksTruncated: omittedBlockCount > 0,
    omittedBlockCount,
    matchedTerms,
    blockCount: orderedIndexes.length,
    missingAppendices,
    ...(wholeBody ? { wholeBody: true } : {}),
    ...(omittedAppendix ? { omittedAppendix } : {}),
    ...(focusedAppendices.length ? { focusedAppendices } : {}),
    ...(included.length || omitted.length ? { additionalArticles: { included, omitted } } : {}),
  };
}

// Content words of a natural-language question for keyword search. The
// upstream full-text search ANDs every word, so one absent word ("상한",
// "자격은?") makes the whole question return nothing.
const QUESTION_STOPWORDS = new Set([
  '알려줘', '알려주세요', '알려', '주세요', '무엇', '뭐야', '뭔가요', '어떻게', '어떤', '있나요', '있는지',
  '되나요', '하나요', '인가요', '경우', '관련', '대한', '대해', '대해서', '관한', '내용', '규정', '기준은', '방법',
  '동국대', '동국대학교', '우리', '학교', '얼마', '얼마야', '얼마인가요', '가능', '가능한가요', '여부',
  // Question words and verb remnants carry no rule vocabulary; left in, their
  // rarity outweighs the nouns ("받아" once outranked "일비").
  '누가', '누구', '누구에게', '언제', '언제까지', '언제부터', '어디', '어디서', '무슨', '몇', '며칠', '몇일', '얼마나', '필요', '필요한', '있어', '있는', '없는',
  '있나', '없나', '있을', '없을', '받아', '받나', '받는', '받을', '하려면', '하면', '해야', '하는', '하나', '되는', '됩니까',
  '싶어', '싶은', '궁금', '궁금해', '어느', '무엇인가요', '뭐가', '뭘', '이런', '그런', '어떠한',
  // Everyday verbs and adverbs around the topic words ("출장 가서", "먼저 발주", "다른 걸로").
  '가는', '가서', '가면', '가도', '타고', '나면', '나와', '나오나', '걸리면',
  '누구한테', '누구한테서', '어디에', '어디로', '뭐해', '해도',
  '있어야', '없으면', '들어', '받기', '받으면', '받아도', '되나', '되면', '돼요', '싶은데',
  '전에', '후에', '먼저', '나중에', '대신', '다른', '걸로', '자기', '사람', '관련된', '때도', '그냥', '혹시', '아니면',
  '원래', '말고', '받은', '남는', '거야', '건가요', '때문에', '다시', '것들', '무슨', '일을', '주나요', '동안',
]);
const PARTICLE_SUFFIX = /(?:에서는|에서|으로|에게|까지|부터|이란|란|은|는|이|가|을|를|의|에|로|과|와|도|만)$/;
// With the names dictionary on: two particles together come first ("센터에는", "직원에게도"),
// so the noun is left whole.
const PARTICLE_SUFFIX_PAIRED = /(?:에서는|에서도|에게는|에게도|한테는|한테도|으로는|으로도|까지는|부터는|에는|에도|에서|으로|에게|한테|까지|부터|이란|란|은|는|이|가|을|를|의|에|로|과|와|도|만)$/;
// "겸직하려면" → 겸직, "전결해" → 전결: the noun before a 하다/되다/받다 ending.
const VERB_ENDING = /(?:하다가|받다가|하다|한다|했다|했어요|했어|하려면|하려고|하려는|하고자|하면서|하면|하여야|해야|하여|해서|해도|하는지|하는|하기|하나요|합니까|합니다|했는데|한다면|할까요|할지|하고|해요|해|할|한|되나요|되는지|되려면|되면|되는|된|받으려면|받아야|받으면|받는|받을|받아)$/;
// Nouns that end in 해; not "noun + 해".
// Nouns that end in 할; not "noun + 할" (역할, 분할).
const NOUN_ENDING_HAL = /(?:역할|분할|관할)$/;
const NOUN_ENDING_HAN = /(?:기한|권한|제한|상한|하한|시한|연한|무한|유한|소한|대한|북한|남한)$/;
const NOUN_ENDING_HAE = /(?:피해|손해|재해|이해|방해|침해|상해|견해|화해|양해|오해|저해|유해|무해)$/;
// Nouns that end in 도; not "noun + 도" (회계연도, 한도, 제도).
const NOUN_ENDING_DO = /(?:연도|년도|제도|한도|용도|양도|빈도|정도|지도|태도|속도|온도|강도|난이도)$/;
// Two-syllable nouns before the subject particle 가 (교수가 → 교수). Other
// three-syllable words ending in 가 (전문가, 낙찰가) are nouns themselves.
const SUBJECTS_BEFORE_GA = new Set(['교수', '강사', '조교', '부서', '학교', '이사', '감사', '회계', '근로자']);

const QUESTION_WORD_SEPARATOR = /[\s,;|/·?!.()（）"'「」]+/;
const DAY_NUMBERS = ['하루', '이틀', '사흘', '나흘', '닷새', '엿새', '이레', '여드레', '아흐레', '열흘'];
const DAY_WORD = new RegExp(`^(${[...DAY_NUMBERS, '보름'].join('|')})(?:간|동안|이내|까지|부터|은|는|을|를|이|만)?$`);

// One-syllable nouns that carry the topic of a question ("책 연체", "상 받을 때").
const ONE_SYLLABLE_NOUNS = new Set(['책', '상', '돈']);
// A counter with its particle ("시부터야", "년이", "명까지") is not a topic word.
const COUNTER_REMNANT = /^(?:시|분|일|년|월|주|번|회|명|개|살|점|원|배)(?:부터|까지|동안|이나|씩|마다|이내|안에|에)?(?:이|야|이야|이에요|예요|인가요|이죠|인지)?$/;
// `evidence` (see question-words.js) is what the loaded rule book says about a form. Without it the
// word is cut by its written ending alone.
function contentToken(raw, normalization = {}, evidence = null) {
  let token = String(raw || '').trim();
  if (!token || /^제?\d+조?$/.test(token) || QUESTION_STOPWORDS.has(token)) return null;
  const days = DAY_WORD.exec(token)?.[1];
  if (days) return days === '보름' ? '15일' : `${DAY_NUMBERS.indexOf(days) + 1}일`;
  const bare = token.replace(/(?:은|는|이|을|를|도)$/, '');
  if (ONE_SYLLABLE_NOUNS.has(bare) && token.length <= 2) return bare;
  if (knownTerm(token)) return token;
  const reading = evidence && !dictionaryVerb(token) ? readWord(token, evidence) : null;
  if (reading?.predicate === 'certain') return null;
  if (reading?.predicate) Object.assign(normalization, { weak: true, noRewrite: true, noPair: true });
  if (reading?.noun) {
    const noun = reading.noun;
    if (QUESTION_STOPWORDS.has(noun) || COUNTER_REMNANT.test(noun)) return null;
    // "학생인데요": the copula ends a clause, so the noun does not join the next one, and a broad
    // role before it describes who is asking. "학생이 징계 …" names whom the question is about.
    if (reading.ending === 'copula') Object.assign(normalization, { noPair: true }, isGeneralRole(noun) && { contextRole: true });
    if (reading.plural) normalization.from = token;
    return noun;
  }
  // A newly recovered noun is useful on its own, but the copula marks a
  // clause boundary. A broad role before it describes who is asking.
  if (token.endsWith('인데')) {
    token = token.slice(0, -2);
    normalization.noPair = true;
    if (isGeneralRole(token)) normalization.contextRole = true;
  } else token = token.replace(/(?:이에요|이예요|예요|이야|인가요|인가|이죠|인지|입니까|이니)$/, '');
  if (knownTerm(token)) return token;
  const verbStem = NOUN_ENDING_HAE.test(token) || NOUN_ENDING_HAL.test(token) || NOUN_ENDING_HAN.test(token) ? token : token.replace(VERB_ENDING, '');
  if (verbStem !== token) {
    // A bare verb ("받아", "해야") leaves nothing to search for.
    if (verbStem.length < 2) return null;
    if (/[한된]$/.test(token)) {
      // Keep the word's slot in the question budget when removing a new ending.
      normalization.priorityLength = token.length;
      normalization.noPair = true;
    }
    token = verbStem;
  } else {
    const stripped = NOUN_ENDING_DO.test(token) ? token : token.replace(labelsEnabled() ? PARTICLE_SUFFIX_PAIRED : PARTICLE_SUFFIX, '');
    // "년까지", "곳에서": a counter or pronoun before a long particle is not a search word.
    if (stripped.length < 2 && token.length - stripped.length >= 2) return null;
    if (stripped.length >= 2 && (!(token.length === 3 && token.endsWith('가')) || SUBJECTS_BEFORE_GA.has(stripped))) {
      // Keep the written form only for endings that may belong to the noun.
      // A grammatical object particle (기록을, 문서를) must not be restored
      // merely because that inflected form occurs inside a regulation.
      const coda = (stripped.charCodeAt(stripped.length - 1) - 0xac00) % 28;
      const objectParticle = /[가-힣]$/.test(stripped) && (token.endsWith('을') ? coda !== 0 : token.endsWith('를') && coda === 0);
      if (token.length === stripped.length + 1 && !objectParticle) normalization.written = token;
      token = stripped;
    }
  }
  if (token.length < 2 || QUESTION_STOPWORDS.has(token) || COUNTER_REMNANT.test(token)) return null;
  return token;
}

function queryContentTokens(value, maxTokens = 4) {
  const tokens = [];
  const rawWords = String(value || '').split(QUESTION_WORD_SEPARATOR);
  for (const [index, raw] of rawWords.entries()) {
    const context = questionVerb(raw, rawWords[index - 1] || '');
    const token = context?.term?.includes(' ') ? businessTerms(context.term)[1] : context?.term || contentToken(raw);
    if (token && !tokens.includes(token)) tokens.push(token);
  }
  // Prefer the most specific words while preserving the question order.
  const kept = new Set([...tokens].sort((a, b) => b.length - a.length).slice(0, maxTokens));
  return tokens.filter(token => kept.has(token));
}

// Everyday words for what the rules call something else. Each entry lists the
// rule vocabulary to try alongside the question word; only forms that occur in
// the indexed rules are used, so an entry cannot invent a match.


// Search concepts of a question: each content word with the rule vocabulary
// that may stand for it, plus adjacent words joined the way rules write them
// ("이중 수혜" → 이중수혜, "예산 전용" → 예산전용).
function queryConcepts(value, maxConcepts = 6, evidence = null) {
  const ordered = [], details = new Map();
  const rawWords = String(value || '').split(QUESTION_WORD_SEPARATOR);
  for (const [index, raw] of rawWords.entries()) {
    const context = questionVerb(raw, rawWords[index - 1] || '');
    const normalization = {};
    const token = context?.term || contentToken(raw, normalization, evidence);
    // "월급날" asks about two things, 보수 and its 지급일; each is its own concept.
    for (const part of token ? compoundParts(token) : []) {
      const derived = part !== token || !!context?.term;
      const previous = details.get(part);
      if (!previous) {
        ordered.push(part);
        details.set(part, { ...normalization, ...context, derived });
      } else if (!context?.weak) {
        details.set(part, { ...normalization, ...context, derived: previous.derived && derived,
          noPair: previous.noPair || normalization.noPair,
          contextRole: previous.contextRole && normalization.contextRole,
          priorityLength: Math.max(previous.priorityLength || part.length, normalization.priorityLength || part.length) });
      }
    }
  }
  const priorityLength = term => details.get(term).priorityLength ?? term.length;
  const kept = new Set([...ordered].sort((a, b) =>
    Number(!!details.get(a).weak) - Number(!!details.get(b).weak) || priorityLength(b) - priorityLength(a)
  ).slice(0, maxConcepts));
  const tokens = ordered.filter(token => kept.has(token));
  const concepts = tokens.map(term => ({ term, alternatives: businessTerms(term), ...details.get(term) }));
  // "없을 때" → 부재: a phrase adds the rule word as a concept of its own, not joined with its neighbours.
  for (const term of phraseConcepts(value)) {
    if (!tokens.includes(term)) concepts.push({ term, alternatives: businessTerms(term), derived: true });
  }
  const canJoin = term => !details.get(term).weak && !details.get(term).noPair && !term.includes(' ');
  for (let i = 0; i + 1 < tokens.length; i++) {
    if (!canJoin(tokens[i]) || !canJoin(tokens[i + 1])) continue;
    const joined = tokens[i] + tokens[i + 1];
    const concept = { term: joined, alternatives: businessTerms(joined, { verbs: false }), joinedFrom: [tokens[i], tokens[i + 1]] };
    concepts.push(concept);
  }
  return { tokens, concepts };
}

// Rule vocabulary the caller supplies next to the question ("분실, 변상, 계약 해지").
// One phrase per comma; the words are nouns as written, so no particle or verb
// ending is stripped. Words that carry no rule vocabulary are dropped.
const MAX_KEYWORDS = 8;
const KEYWORD_STOPWORDS = new Set(['규정', '규칙', '동국대', '동국대학교', '학교', '관련', '내용', '여부', '경우', '대한', '관한']);
function parseKeywords(value) {
  let source = normalizeMiddots(Array.isArray(value) ? value.join(',') : String(value || ''));
  const separator = /[,，、;；|/\nㆍ]+/;
  // Three or more words with no separator at all are a list written with spaces, not one phrase.
  if (!separator.test(source) && source.trim().split(/\s+/).length >= 3) source = source.trim().split(/\s+/).join(',');
  const phrases = [], seen = new Set();
  for (const part of source.split(separator)) {
    const words = part.replace(/[^가-힣A-Za-z0-9\s]/g, ' ').split(/\s+/)
      // Article and appendix numbers ("제10조", "별표1") are excerpt selectors, not vocabulary.
      .filter(word => word.length >= 2 && !KEYWORD_STOPWORDS.has(word) && !/^(?:\d+|제?\d+조(?:의\d+)?|별표\d*)$/.test(word));
    const key = words.join(' ');
    if (!words.length || seen.has(key)) continue;
    seen.add(key);
    phrases.push(words);
  }
  return phrases.slice(0, MAX_KEYWORDS);
}

// Keyword phrases as search concepts: each word with the rule vocabulary that
// may stand for it, and the words of one phrase joined the way rules may write
// them ("계약 해지" → 계약해지).
function keywordConcepts(phrases) {
  const concepts = [], terms = new Set();
  const add = concept => { if (!terms.has(concept.term)) { terms.add(concept.term); concepts.push(concept); } };
  (phrases || []).forEach((words, phrase) => {
    for (const term of words) add({ term, alternatives: businessTerms(term), keyword: true, phrase });
    for (let i = 0; i + 1 < words.length; i++) {
      const joined = words[i] + words[i + 1];
      add({ term: joined, alternatives: businessTerms(joined, { verbs: false }), joinedFrom: [words[i], words[i + 1]], keyword: true, phrase });
    }
  });
  return concepts;
}

// Campus and affiliate editions of one rule ("WISE캠퍼스 구매규정", "산학협력단
// 위임전결규정") share a family with the unprefixed rule.
const EDITION_PREFIX = /^(?:WISE캠퍼스\s*산학협력단|WISE캠퍼스|의학계열|산학협력단)\s*/;
function ruleFamily(title) {
  const text = String(title || '').trim();
  const prefix = (text.match(EDITION_PREFIX) || [''])[0].trim();
  return { family: text.replace(EDITION_PREFIX, '').replace(/\s+/g, ''), edition: prefix || null };
}

// Scope words select editions, not applicability. Conflicting campus inputs
// or multiple institutions remain ambiguous; an absent scope is not "general".
function requestedRuleScope(query, campus = 'all') {
  const text = String(query || '').replace(/\s+/g, '');
  const campuses = new Set(campus === 'all' ? [] : [campus]);
  const namedScope = questionScope(text);
  if (namedScope.wise) campuses.add('wise');
  if (/서울캠퍼스/.test(text)) campuses.add('seoul');
  const institutions = [namedScope.industry && '산학협력단', namedScope.medical && '의학계열'].filter(Boolean);
  return { campuses: [...campuses], institutions, specified: campuses.size > 0 || institutions.length > 0,
    ambiguous: campuses.size > 1 || institutions.length > 1 };
}

function selectRuleEditions(members, scope) {
  const matches = member => {
    const edition = member.edition || '';
    const campus = edition.startsWith('WISE캠퍼스') ? 'wise' : 'seoul';
    return (!scope.campuses.length || scope.campuses.includes(campus))
      && (!scope.institutions.length || scope.institutions.some(name => edition.includes(name)));
  };
  const matching = scope.specified ? members.filter(matches) : [];
  // Collapse only when a specified scope identifies one edition. Otherwise
  // keep each plausible edition's own score and body in the candidate list.
  const selected = matching.length ? matching : members;
  return selected.map(member => ({
    ...member,
    scopeMatch: scope.specified ? matches(member) : null,
    scopeAmbiguous: scope.ambiguous || selected.length > 1,
    editions: members.filter(other => other !== member).map(other => ({
      lawId: other.lawId, title: other.title, edition: other.edition, topArticle: other.topArticle,
    })),
  }));
}

module.exports = {
  clampNumber,
  normalizeText,
  namesMissingTitle,
  nearTitles,
  titlesIgnoringSpaces,
  namedLikeTitle,
  isQuotedName,
  compactTitle,
  unheadedSubArticles,
  ruleNameFromQuery,
  titleInQuery,
  withoutRuleName,
  searchVariants,
  rankRuleHits,
  selectRuleCandidate,
  termTokens,
  extractRelevantBlocks,
  queryContentTokens,
  queryConcepts,
  parseKeywords,
  keywordConcepts,
  MAX_KEYWORDS,
  ruleFamily,
  appendixSelectors,
  articleSelectors,
  requestedRuleScope,
  selectRuleEditions,
};

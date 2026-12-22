'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { listArticleBlocks, articleHeading, CONTENT_PARSER_VERSION } = require('./parsers.js');
const { businessTerms, knownTerm, dictionaryVerb, containsTerm, generalRuleWeight, headingCueStrength, asksIntent, questionSubject, subjectWeight, ruleSubject, isScopeWord, CAMPUS_WORD, BODY_SUFFIX } = require('./aliases.js');
const { queryConcepts, keywordConcepts, ruleFamily } = require('./lookup.js');
const { nounLexicon } = require('./question-words.js');
const { withoutExcludedPlaces } = require('./ontology.js');

// Local full-text index of every current rule. It only narrows candidates:
// callers re-check each hit against the current catalog before using its text.
const CORPUS_VERSION = 1;
const CORPUS_FILE = `corpus-v${CORPUS_VERSION}.json`;

function blocksOf(markdown) {
  const articles = listArticleBlocks(markdown).map(block => ({
    article: block.canonical,
    supplementary: block.supplementary,
    supplementaryHeading: block.supplementaryHeading || null,
    content: block.content,
  }));
  if (articles.length) return articles;
  const text = String(markdown || '').trim();
  // Short 내규 without 조 headings are indexed as one block.
  return text ? [{ article: null, supplementary: false, supplementaryHeading: null, content: text }] : [];
}

// What the page shows outside the indexed blocks: preamble, chapter headings and
// addenda without article headings. Ranking ignores it; it only answers whether
// a word is on any current page at all.
function textOutside(markdown, blocks) {
  let rest = String(markdown || '').trim();
  for (const block of blocks) rest = rest.replace(block.content, () => '\n');
  return rest.replace(/\n\s*\n+/g, '\n').trim();
}

// Spacing, middle dots and markup never decide that a word is absent.
const squash = text => String(text || '').toLowerCase().replace(/[\s·ㆍ‧・•∙|*_#`]+/g, '');
const pageTexts = new WeakMap();
function pageText(corpus) {
  let text = pageTexts.get(corpus);
  if (text === undefined) {
    const whole = !corpus.failed?.length && corpus.rules.length === corpus.catalogTotal && corpus.rules.every(rule => typeof rule.outside === 'string');
    text = whole ? corpus.rules.map(rule => [rule.title, ...rule.blocks.map(block => block.content), rule.outside].map(squash).join('\0')).join('\0') : null;
    pageTexts.set(corpus, text);
  }
  return text;
}

// True only when the index proves that no current rule page holds every word of
// `query`: it has the whole text of every edition in `catalog`, and at least one
// word is nowhere in it. Anything it cannot prove is false.
function corpusLacks(corpus, catalog, query) {
  const text = corpus ? pageText(corpus) : null;
  if (text === null || !catalog?.length) return false;
  const have = new Set(corpus.rules.map(rule => `${rule.lawId}_${rule.historyId}`));
  if (!catalog.every(entry => have.has(`${entry.lawId}_${entry.historyId}`))) return false;
  return String(query || '').split(/\s+/).map(squash).filter(Boolean).some(word => !text.includes(word));
}

async function buildCorpus({ catalog, loadContent, previous = null, onProgress = () => {}, now = () => new Date() }) {
  if (previous?.catalogTotal && catalog.length < previous.catalogTotal * 0.8) {
    throw new Error(`규정 목록이 이전 색인(${previous.catalogTotal}건)보다 크게 줄었습니다(${catalog.length}건). 원문 사이트 응답을 확인하세요.`);
  }
  // Matching history IDs do not make bodies from an older parser complete.
  const reusableRules = previous?.contentVersion === CONTENT_PARSER_VERSION ? previous.rules || [] : [];
  const reusable = new Map(reusableRules.map(rule => [`${rule.lawId}_${rule.historyId}`, rule]));
  const rules = [], failed = [];
  let reused = 0;
  for (let i = 0; i < catalog.length; i++) {
    const entry = catalog[i];
    const kept = reusable.get(`${entry.lawId}_${entry.historyId}`);
    const keep = () => { rules.push({ ...kept, title: entry.title, code: entry.code, revisedAt: entry.revisedAt }); reused++; };
    // An entry saved before `outside` existed is read once more to fill it in.
    if (typeof kept?.outside === 'string') keep();
    else {
      let code = null;
      try {
        const content = await loadContent(entry.lawId, entry.historyId);
        const blocks = blocksOf(content?.markdown);
        if (!blocks.length) code = 'CONTENT_UNAVAILABLE';
        else rules.push({ ...entry, blocks, outside: textOutside(content.markdown, blocks) });
      } catch (error) {
        code = 'FETCH_FAILED';
      }
      // A failed re-read must not drop a rule the previous index already had.
      if (code && kept) keep();
      else if (code) failed.push({ lawId: entry.lawId, title: entry.title, code });
    }
    onProgress({ done: i + 1, total: catalog.length, failed: failed.length, reused });
  }
  return { version: CORPUS_VERSION, contentVersion: CONTENT_PARSER_VERSION, builtAt: now().toISOString(), catalogTotal: catalog.length, reused, rules, failed };
}

function corpusPath(directory) { return path.join(directory, 'corpus', CORPUS_FILE); }

function saveCorpus(directory, corpus) {
  const filename = corpusPath(directory);
  fs.mkdirSync(path.dirname(filename), { recursive: true, mode: 0o700 });
  const temp = `${filename}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(corpus), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(temp, filename);
  } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
  return filename;
}

const loaded = new Map();
function loadCorpus(directory, { allowStaleParser = false } = {}) {
  const filename = corpusPath(directory);
  let stat;
  try { stat = fs.statSync(filename); } catch { return null; }
  const memo = loaded.get(filename);
  const usable = corpus => allowStaleParser || corpus.contentVersion === CONTENT_PARSER_VERSION ? corpus : null;
  // A replacement written in the same millisecond keeps mtime. Size distinguishes it.
  if (memo && memo.mtimeMs === stat.mtimeMs && memo.size === stat.size) return usable(memo.corpus);
  try {
    const corpus = JSON.parse(fs.readFileSync(filename, 'utf8'));
    if (corpus?.version !== CORPUS_VERSION || !Array.isArray(corpus.rules)) return null;
    loaded.set(filename, { mtimeMs: stat.mtimeMs, size: stat.size, corpus });
    return usable(corpus);
  } catch { return null; }
}

function corpusCoverage(corpus) {
  return {
    indexedAt: corpus.builtAt,
    indexedRules: corpus.rules.length,
    totalRules: corpus.catalogTotal,
    failedRules: corpus.failed.length,
    complete: corpus.failed.length === 0 && corpus.rules.length === corpus.catalogTotal,
  };
}

// Blocks that contain the most query words, rarer words weighing more.
function matchBlocks(blocks, tokens, weights) {
  let best = 0;
  const scored = [];
  for (const block of blocks) {
    const matched = tokens.filter(token => block.content.includes(token));
    if (!matched.length) continue;
    const score = matched.reduce((sum, token) => sum + (weights.get(token) || 1), 0);
    best = Math.max(best, score);
    scored.push({ block, matched, score });
  }
  return { best, scored: scored.sort((a, b) => b.score - a.score) };
}

// Rules write 근로장학금 where a question says 교내근로장학금, and 출장 where it
// says 국내출장. A word that no rule contains is replaced by its longest
// shorter form that some rule does contain. For four or more syllables the
// head noun is at the end, so leading syllables (교내·국내) are dropped first;
// a three-syllable word such as 특강료 or 강사료 keeps its first two syllables
// (특강, 강사) because its last two (강료, 사료) are fragments of other words.
// Forms shorter than two syllables or found in most rules are not used.
const VERB_REMNANT = /(?:면|고|서|는|야|어|아|이|요|니|게|던|든|도|만|지|해|돼|네|죠|까|나|라)$/;
const RULE_TYPE_SUFFIX = /(?:시행세칙|규정|규칙|세칙|지침|정관|내규|요강|규약)$/;
const NOUN_ENDING_GA = /^(?:전문가|낙찰가|입찰가|예정가|감정가|최저가|최고가|활동가|예술가|정치가|사업가)$/;
const CORE_PARTICLE = /[은는을를이가]$/;

function rewriteMissingToken(token, documentFrequency, total, supportsShorterForm = () => true) {
  if (token.length < 3) return null;
  const candidates = [];
  if (token.length === 3) candidates.push(token.slice(0, 2), token.slice(1));
  else {
    for (let drop = 1; token.length - drop >= 2; drop++) candidates.push(token.slice(drop));
    for (let cut = token.length - 1; cut >= 2; cut--) candidates.push(token.slice(0, cut));
    candidates.sort((a, b) => b.length - a.length);
  }
  const suffix = RULE_TYPE_SUFFIX.exec(token)?.[0];
  for (const form of candidates) {
    // "…허가규정" cut down to "가규정" names no rule and matches whatever sentence holds those letters.
    if (suffix && form.endsWith(suffix) && form.length - suffix.length === 1) continue;
    // Two syllables left of an inflected verb ("늦어지면" → 지면, "올리고" → 리고) are not a word.
    if (form.length === 2 && VERB_REMNANT.test(form)) continue;
    const df = documentFrequency(form);
    if (df && df <= total * 0.5 && supportsShorterForm(form)) return form;
  }
  return null;
}

const escapeRegExp = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Concepts of the question as the rules spell them. A question word keeps its
// rule vocabulary ("해외출장" also tries 국외출장·국외); a word no rule contains
// is replaced by vocabulary that exists, then by a shorter form.
// Every content word of the question counts: rarer words already weigh more, so there is no need
// to keep only the longest few and lose short nouns ("출석", "신청") to long verbs.
const MAX_QUESTION_CONCEPTS = 16;
function planConcepts(query, documentFrequency, total, hasWordEdge, titleNameForms, isNoun = null) {
  const { tokens: original, concepts: planned } = queryConcepts(query, MAX_QUESTION_CONCEPTS, isNoun && { isNoun, seen: form => documentFrequency(form) > 0 });
  const rewrittenTerms = {}, concepts = [], missingTerms = [];
  const strippedParticles = new Set();
  const indexed = forms => [...new Set(forms.filter(form => documentFrequency(form)))];
  const supportsStem = (stem, written) => documentFrequency(stem) && (
    knownTerm(stem) || documentFrequency(stem) > documentFrequency(written) || hasWordEdge(stem, 'whole', written.slice(-1))
  );
  for (const concept of planned) {
    let forms = indexed(concept.alternatives);
    if (concept.joinedFrom) {
      // "이중 수혜" joined as 이중수혜 counts only when rules write it that way.
      if (forms.length && !concept.joinedFrom.some(term => strippedParticles.has(term))) {
        concepts.push({ term: concept.term, forms, joined: true, joinedFrom: concept.joinedFrom });
      }
      continue;
    }
    const writtenFrequency = concept.written ? documentFrequency(concept.written) : 0;
    const particle = CORE_PARTICLE.test(concept.written || '');
    // A topic, object or subject particle must never compete with its indexed stem.
    // A stem found only inside the written form may be a fragment of a noun.
    if (writtenFrequency && (particle ? !supportsStem(concept.term, concept.written) : writtenFrequency >= documentFrequency(concept.term) * 0.8)) {
      // The dictionary may know the word either way ("동시에" → 동시 → 이중수혜).
      const vocabulary = concept.alternatives.filter(form => form !== concept.term);
      concept.term = concept.written;
      forms = indexed([...businessTerms(concept.written), ...vocabulary]);
    } else if (writtenFrequency && !particle && !forms.includes(concept.written)) {
      forms.push(concept.written);
    } else if (particle) {
      forms = forms.filter(form => form !== concept.written);
    }
    let term = concept.term, extra = null;
    // A verb the dictionary translates ("넘으면" → 초과) is searched as the rules say it. Its own
    // inflected form is in a rule only by chance, and being rare would count for more than 초과.
    if (dictionaryVerb(term)) {
      const translated = forms.filter(form => !dictionaryVerb(form));
      if (translated.length) forms = translated;
    }
    // A three-syllable subject form ("학과가") needs evidence for the bare noun.
    if (term.length === 3 && term.endsWith('가')) {
      const stem = term.slice(0, 2);
      if (!NOUN_ENDING_GA.test(term) && !knownTerm(term) && supportsStem(stem, term)) {
        rewrittenTerms[term] = stem;
        strippedParticles.add(term);
        if (original.includes(stem)) continue;
        forms = indexed(businessTerms(stem).filter(form => form !== term));
        term = stem;
      }
    }
    // A chair's office can be absent from the text even when the committee
    // is named in the catalog. Keep its full modifier, never a mid-word suffix.
    if (!forms.length && !concept.noRewrite && term.endsWith('위원장') && term.length >= 5) {
      forms = titleNameForms(term.slice(0, -3), '위원회');
    }
    const nameSuffix = (BODY_SUFFIX.exec(term) || RULE_TYPE_SUFFIX.exec(term))?.[0];
    const stemLength = nameSuffix ? term.length - nameSuffix.length : 0;
    if (!forms.length && !concept.noRewrite && stemLength >= 2) {
      forms = titleNameForms(term.slice(0, stemLength), nameSuffix);
      if (!forms.length) {
        // An abbreviation or a shorter name can keep part or all of the suffix.
        const shorter = rewriteMissingToken(term, documentFrequency, total, form =>
          (term.startsWith(form) && form.length > stemLength && hasWordEdge(form, 'start')) ||
          (form.endsWith(nameSuffix) && form.length >= nameSuffix.length + 2 && hasWordEdge(form, 'end')));
        if (shorter) forms = [shorter];
      }
    } else if (!forms.length && !concept.noRewrite && !/^\d+일$/.test(term)) {
      const prefix = form => term.startsWith(form);
      // Letters may only be dropped from the front as a word of their own ("시제품|검사료"), never
      // one syllable of a word ("검|사비", "규|정상").
      const separable = form => {
        const dropped = term.slice(0, -form.length);
        return prefix(form) || (dropped.length >= 2 ? isNoun?.(dropped) || hasWordEdge(dropped, 'start') : term.length >= 4 && hasWordEdge(form, 'start'));
      };
      const twoNouns = isNoun && splitNouns(term, documentFrequency, total, isNoun);
      let shorter = twoNouns || rewriteMissingToken(term, documentFrequency, total, form => hasWordEdge(form, prefix(form) ? 'whole' : 'start') && (prefix(form) || form.length < term.length - 1 || term.length >= 4));
      // A longer head noun at the end of an indexed compound or a prefix
      // used in an abbreviation may be more specific than a standalone prefix.
      // Keep an independently supported suffix ahead of loose substring matches.
      if (!shorter || prefix(shorter)) {
        const specific = rewriteMissingToken(term, documentFrequency, total, form => separable(form) &&
          (!shorter || (form.length >= shorter.length && documentFrequency(form) < documentFrequency(shorter))) &&
          (hasWordEdge(form, 'end') || (!shorter && prefix(form) && hasWordEdge(form, 'start'))));
        shorter = specific || shorter;
      }
      if (shorter) forms = [shorter];
      // The first half of a two-word compound is a topic word too ("봉사|학점").
      const modifier = twoNouns ? term.slice(0, -twoNouns.length) : '';
      if (modifier && !original.includes(modifier)) extra = { term: modifier, forms: indexed(businessTerms(modifier)), joined: false, derived: true, noPair: true };
    }
    if (forms.length && !documentFrequency(term) && !concept.noRewrite) rewrittenTerms[term] = forms[0];
    else if (concept.from && forms.length && !documentFrequency(concept.from)) rewrittenTerms[concept.from] = term;
    if (forms.length) concepts.push({ term, forms, joined: false, weak: concept.weak, derived: concept.derived, noPair: concept.noPair, contextRole: concept.contextRole });
    else if (!concept.noRewrite) missingTerms.push(term);
    if (extra?.forms.length && !concepts.some(item => item.term === extra.term)) concepts.push(extra);
  }
  return { original, concepts, rewrittenTerms, missingTerms };
}

// A compound no rule writes as one word, cut where both halves are nouns of the rule book. The
// head noun (the later half) is returned; the longest one wins ("산학협력|연구과제").
function splitNouns(term, documentFrequency, total, isNoun) {
  for (let cut = 2; cut <= term.length - 2; cut++) {
    const head = term.slice(cut);
    if (isNoun(term.slice(0, cut)) && isNoun(head) && documentFrequency(head) && documentFrequency(head) <= total * 0.5) return head;
  }
  return null;
}

// A keyword written as one word that the rules write as two ("휴학사유" → 휴학 + 사유).
// Both parts must occur in some rule; the pair with the rarest words is used.
function splitCompound(term, documentFrequency, total) {
  let best = null;
  for (let cut = 2; cut <= term.length - 2; cut++) {
    const parts = [term.slice(0, cut), term.slice(cut)];
    if (!parts.every(part => documentFrequency(part))) continue;
    const rarity = parts.reduce((sum, part) => sum + Math.log(1 + total / documentFrequency(part)), 0);
    if (!best || rarity > best.rarity) best = { parts, rarity };
  }
  return best?.parts || null;
}

// Caller-supplied keywords as the rules spell them. A keyword keeps the rule
// vocabulary the dictionary knows for it; one that no rule contains is tried
// as two shorter words and then by a shorter form. Keywords that still match
// nothing are reported, never guessed.
function planKeywordConcepts(phrases, documentFrequency, total) {
  const concepts = [], missingTerms = [], rewrittenTerms = {}, terms = new Set();
  const push = concept => { if (!terms.has(concept.term)) { terms.add(concept.term); concepts.push(concept); } };
  const existing = term => businessTerms(term).filter(form => documentFrequency(form));
  for (const concept of keywordConcepts(phrases)) {
    const base = { keyword: true, phrase: concept.phrase };
    let forms = concept.alternatives.filter(form => documentFrequency(form));
    if (concept.joinedFrom) {
      if (forms.length) push({ ...base, term: concept.term, forms, joined: true });
      continue;
    }
    if (!forms.length) {
      const parts = splitCompound(concept.term, documentFrequency, total);
      if (parts) {
        rewrittenTerms[concept.term] = parts.join(' ');
        for (const part of parts) push({ ...base, term: part, forms: existing(part), joined: false });
        continue;
      }
      const shorter = rewriteMissingToken(concept.term, documentFrequency, total);
      if (shorter) { rewrittenTerms[concept.term] = shorter; forms = [shorter]; }
    } else if (!documentFrequency(concept.term)) rewrittenTerms[concept.term] = forms[0];
    if (forms.length) push({ ...base, term: concept.term, forms, joined: false });
    else missingTerms.push(concept.term);
  }
  return { concepts, missingTerms, rewrittenTerms };
}

// How central a rule is in the rule book: rules that many other rules cite by
// name (「학칙」, 「교원인사규정」) and rules with many articles are the general
// ones people usually mean. A mild preference, computed once per index.
// 1 for a short rule nobody cites; 학칙 (cited by 46 rules, 70 articles) gets about 1.35, the cap.
const standings = new WeakMap();
function ruleStanding(corpus) {
  if (standings.has(corpus)) return standings.get(corpus);
  const compact = text => String(text || '').replace(/\s+/g, '');
  const citedBy = new Map();
  for (const rule of corpus.rules) {
    const names = new Set();
    for (const block of rule.blocks) for (const match of block.content.matchAll(/「([^「」\n]{2,60})」/g)) names.add(compact(match[1]));
    names.delete(compact(rule.title));
    for (const name of names) citedBy.set(name, (citedBy.get(name) || 0) + 1);
  }
  const result = new Map();
  for (const rule of corpus.rules) {
    const cited = citedBy.get(compact(rule.title)) || 0;
    const articles = rule.blocks.filter(block => block.article && !block.supplementary).length;
    result.set(rule.lawId, Math.min(1.35, 1 + 0.05 * Math.log2(1 + cited) + 0.04 * Math.log2(Math.max(1, articles / 10))));
  }
  standings.set(corpus, result);
  return result;
}
// Words in the rule's title are what every article is about, so inside the
// rule they tell articles apart far less than the other question words do.
const TITLE_WORD_SHARE = 0.3;

// With caller keywords, the question's own words still count, at this share of
// their weight: they add the context a short keyword list leaves out
// ("노트북" next to 분실·변상) without outvoting the keywords.
const QUESTION_SHARE_WITH_KEYWORDS = 0.35;
// A keyword in an article heading names what the article is about.
const KEYWORD_HEADING_SHARE = 1;
// A whole keyword phrase in one heading ("사적 사용" in 제16조(학교재산 등의 사적 사용·수익 금지)).
const KEYWORD_PHRASE_HEADING_SHARE = 1;
// Keywords already say what is asked ("기간", "자격"), so the intent read from
// the question's wording weighs less beside them.
const INTENT_SHARE_WITH_KEYWORDS = 0.5;

const GENERIC_HEADING = /^(?:목적|정의|용어의정의|적용범위)$/;
const GENERAL_BODY_SUBJECT = /^(?:위원회|심의회|연구소|연구기관|센터)$/;
// An article that can be the answer: in the main body, and not the purpose or definition article.
const answerable = block => {
  const heading = articleHeading(block.content)?.replace(/\s+/g, '');
  return !block.supplementary && !(heading && GENERIC_HEADING.test(heading));
};

// A definition or scope article answers some questions ("소모품인가요") and shares words with most
// others. Beside the meaning it may be chosen, but only when clearly ahead; the purpose article never is.
const GENERIC_RANK = 1000;
const GENERIC_HANDICAP = 0.6;
const purposeOnly = block => articleHeading(block.content)?.replace(/\s+/g, '') === '목적';

// Semantic search (semantic.js) scores every article by closeness in meaning to
// the question. It supports the word index and never replaces it: alone it
// names the right rule less often than the words do. Two uses:
// - a rule whose closest article is among the closest of all rules scores higher, up to twice
//   for the closest rule. The lift follows the similarity itself, not the rank: rules nearly as
//   close as the first are lifted nearly as much. It ends at the similarity of the rule at this rank;
const SEMANTIC_RULE_REACH = 10;
const SEMANTIC_RULE_SHARE = 1;
// - inside a rule, articles are ordered by the words and the meaning together, each scaled to the
//   best article of that rule and counted equally (see orderArticles).
function arrangeSemantic(corpus, scores) {
  if (!scores?.size) return null;
  const closestArticle = new Map(), closeness = [];
  for (const rule of corpus.rules) {
    let best = null, near = null;
    for (const block of rule.blocks) {
      if (!scores.has(block) || block.supplementary) continue;
      // What a rule is about is said best by its purpose article, so that one counts here.
      if (!(near >= scores.get(block))) near = scores.get(block);
      if (answerable(block) && !(scores.get(best) >= scores.get(block))) best = block;
    }
    if (best) closestArticle.set(rule.lawId, best);
    if (near !== null) closeness.push([rule.lawId, near]);
  }
  closeness.sort((a, b) => b[1] - a[1] || a[0] - b[0]);
  const ruleRank = new Map(closeness.map(([lawId], i) => [lawId, i + 1]));
  const nearest = closeness[0]?.[1], floor = closeness[Math.min(closeness.length - 1, SEMANTIC_RULE_REACH)]?.[1];
  const ruleLift = new Map(closeness.map(([lawId, value]) => [lawId, nearest > floor ? Math.max(0, (value - floor) / (nearest - floor)) : Number(value === nearest)]));
  return { closestArticle, ruleRank, ruleLift, scores };
}

// Articles of one rule by words and meaning. Either alone puts the asked article first less often;
// where the two agree the first article is nearly always the asked one, and `share` (score relative
// to the first) then drops quickly, which callers use to decide how many articles to show.
function orderArticles(articleOrder, rule, sem) {
  const meaning = rule.blocks.filter(block => sem.scores.has(block) && !block.supplementary && !purposeOnly(block));
  if (!meaning.length) return articleOrder;
  const known = new Map(articleOrder.map(item => [item.block, item]));
  const items = [...articleOrder, ...meaning.filter(block => !known.has(block))
    .map(block => ({ block, score: 0, matched: [], matchedConcepts: [], contributions: new Map(), rank: 0, topicCount: 0, headingCount: 0 }))];
  const values = meaning.map(block => sem.scores.get(block)), high = Math.max(...values), low = Math.min(...values);
  const handicapped = item => !item.block.supplementary && !purposeOnly(item.block) && !answerable(item.block);
  const rank = item => handicapped(item) && item.rank < 0 ? item.rank + GENERIC_RANK : item.rank;
  const words = Math.max(0, ...items.map(rank));
  const both = item => (words ? rank(item) / words : 0) - (handicapped(item) ? GENERIC_HANDICAP : 0)
    + (meaning.includes(item.block) && high > low ? (sem.scores.get(item.block) - low) / (high - low) : 0);
  const value = new Map(items.map(item => [item, both(item)]));
  items.sort((a, b) => value.get(b) - value.get(a) || b.rank - a.rank);
  for (const item of items) item.share = value.get(items[0]) > 0 ? Math.max(0, value.get(item) / value.get(items[0])) : 0;
  return items;
}

// Articles of one rule by meaning alone, for a rule the question shares no word with.
function articlesByMeaning(rule, scores, perDoc) {
  if (!scores?.size) return [];
  return orderArticles([], rule, { scores }).slice(0, perDoc).map(item => ({ article: item.block.article, supplementary: false, content: item.block.content, matchedTerms: [], share: item.share }));
}

// Rules holding each two-character piece of their title or of one block. A rule that contains a term
// holds every piece of it, so the rules listed under all the term's pieces include every such rule;
// only those are then read in full. Built once per loaded index.
const pieceIndexes = new WeakMap();
function pieceIndex(corpus) {
  let index = pieceIndexes.get(corpus);
  if (index) return index;
  const lists = new Map();
  corpus.rules.forEach((rule, position) => {
    for (const text of [rule.title, ...rule.blocks.map(block => block.content)]) {
      for (let i = 0; i + 1 < text.length; i++) {
        const piece = text.slice(i, i + 2);
        const list = lists.get(piece);
        if (!list) lists.set(piece, [position]);
        else if (list[list.length - 1] !== position) list.push(position);
      }
    }
  });
  index = new Map([...lists].map(([piece, list]) => [piece, Int32Array.from(list)]));
  pieceIndexes.set(corpus, index);
  return index;
}

// Number of rules whose title or some block contains the term, as a full scan would count them.
function* rulesHoldingTerm(corpus, term) {
  if (term.length < 2 || /^\d+일$/.test(term)) {
    yield* corpus.rules;
    return;
  }
  const index = pieceIndex(corpus);
  let shortest = null;
  for (let i = 0; i + 1 < term.length; i++) {
    const list = index.get(term.slice(i, i + 2));
    if (!list) return;
    if (!shortest || list.length < shortest.length) shortest = list;
  }
  for (const position of shortest) yield corpus.rules[position];
}

function countRulesContaining(corpus, term) {
  const holds = text => /^\d+일$/.test(term) ? containsTerm(text, term) : text.includes(term);
  let count = 0;
  for (const rule of rulesHoldingTerm(corpus, term)) if (holds(rule.title) || rule.blocks.some(block => holds(block.content))) count++;
  return count;
}

function searchCorpus(corpus, question, { top = 3, perDoc = 5, keywords = null, semantic = null } = {}) {
  const query = withoutExcludedPlaces(String(question || '')).text;
  const sem = arrangeSemantic(corpus, semantic);
  const total = corpus.rules.length || 1;
  const frequencies = new Map();
  const documentFrequency = term => {
    if (!frequencies.has(term)) frequencies.set(term, countRulesContaining(corpus, term));
    return frequencies.get(term);
  };
  const hasWordEdge = (term, edge, omitParticle) => {
    const start = edge === 'end' ? '' : '(?<![가-힣A-Za-z0-9])';
    const particles = ['은', '는', '이', '가', '을', '를', '의', '에', '에서', '에게', '도', '만', '으로', '로', '과', '와'];
    const end = edge === 'start' ? '' : `(?:${particles.filter(item => item !== omitParticle).join('|')})?(?![가-힣A-Za-z0-9])`;
    const word = new RegExp(`${start}${escapeRegExp(term)}${end}`);
    for (const rule of rulesHoldingTerm(corpus, term)) {
      if (word.test(rule.title) || rule.blocks.some(block => word.test(block.content))) return true;
    }
    return false;
  };
  const titleNameForms = (stem, suffix) => {
    // Prefer a fuller name actually used in a title to an unrelated match on
    // the bare stem. A short modifier may sit between the stem and the suffix.
    const name = new RegExp(`${escapeRegExp(stem)}[가-힣 \\t]{0,6}?${suffix}`);
    return [...new Set(corpus.rules.map(rule => name.exec(rule.title)?.[0]).filter(Boolean))];
  };
  const nouns = nounLexicon(corpus);
  const planned = planConcepts(query, documentFrequency, total, hasWordEdge, titleNameForms, nouns && (form => nouns.has(form)));
  const { original } = planned;
  let { concepts, rewrittenTerms, missingTerms } = planned;
  // Keywords lead only when some rule contains them; otherwise the question alone is searched, as without keywords.
  const keyed = keywords?.length ? planKeywordConcepts(keywords, documentFrequency, total) : null;
  const keywordMode = !!keyed?.concepts.length;
  const keywordReport = keyed ? {
    keywords: { used: keyed.concepts.filter(concept => !concept.joined).map(concept => concept.term), missing: keyed.missingTerms, rewritten: keyed.rewrittenTerms },
  } : {};
  if (!original.length && !concepts.length && !keywordMode) return { tokens: original, hits: [], ...keywordReport };
  if (keywordMode) {
    const keywordForms = new Set(keyed.concepts.flatMap(concept => concept.forms));
    const fromQuestion = concepts.filter(concept => !concept.forms.some(form => keywordForms.has(form)));
    concepts = [...keyed.concepts, ...fromQuestion.map(concept => ({ ...concept, share: QUESTION_SHARE_WITH_KEYWORDS }))];
    missingTerms = [...keyed.missingTerms, ...missingTerms];
    rewrittenTerms = { ...rewrittenTerms, ...keyed.rewrittenTerms };
  }
  const weight = form => Math.log(1 + total / documentFrequency(form));
  const hasTopic = concepts.some(concept => !concept.joined && !concept.weak && !concept.contextRole && !isScopeWord(concept.term));
  const contextRoles = new Set(hasTopic ? concepts.filter(concept => concept.contextRole) : []);
  // An edition name narrows the place. The generic word "캠퍼스" can
  // itself be part of the subject, as in campus facilities or transfers.
  const campusShare = concept => !keywordMode && hasTopic && concept.term !== '캠퍼스' && CAMPUS_WORD.test(concept.term) ? 0.45 : 1;
  // A rule-vocabulary form stands in for the question word, so it never counts
  // for more than that word itself would ("식사" → 금품등 must not outweigh a
  // rule that says 식사). A word no rule contains lends its full weight.
  for (const concept of concepts) {
    const own = documentFrequency(concept.term) ? weight(concept.term) : Infinity;
    const share = (concept.share || 1) * (concept.weak || contextRoles.has(concept) ? 0.4 : 1) * campusShare(concept);
    concept.weights = new Map(concept.forms.map(form => [form, (form === concept.term ? weight(form) : Math.min(weight(form), own) * 0.9) * share]));
  }
  const formWeight = (concept, forms) => Math.max(0, ...forms.map(form => concept.weights.get(form)));
  const words = concepts.filter(concept => !concept.joined);
  const directWords = new Set(words.filter(concept => !concept.weak && !concept.derived && !contextRoles.has(concept) &&
    (!hasTopic || !isScopeWord(concept.term))));
  const questionWords = new Map(words.filter(word => !word.keyword).map(word => [word.term, word]));
  const intent = asksIntent(query);
  // Adjacent question words that also sit together in an article ("예산의 전용").
  // Keywords pair only inside one phrase ("계약 해지"), never across commas or with question words.
  const adjacent = [];
  for (let i = 0; i + 1 < words.length; i++) {
    if (!!words[i].keyword !== !!words[i + 1].keyword || (words[i].keyword && words[i].phrase !== words[i + 1].phrase)) continue;
    if (words[i].weak || words[i + 1].weak || words[i].noPair || words[i + 1].noPair) continue;
    const [a, b] = [words[i].forms[0], words[i + 1].forms[0]];
    if (campusShare(words[i]) < 1 || campusShare(words[i + 1]) < 1) continue;
    adjacent.push({ pattern: new RegExp(`${escapeRegExp(a)}[^\\n]{0,3}${escapeRegExp(b)}`), bonus: (weight(a) + weight(b)) * 0.5 * (words[i].share || 1) });
  }
  // A concept scores by the rarest of its forms that the text contains.
  const scoreText = text => {
    let score = 0, directScore = 0;
    const matched = [], matchedConcepts = [], contributions = new Map();
    for (const concept of concepts) {
      const found = concept.forms.filter(form => containsTerm(text, form));
      if (!found.length) continue;
      let gained = formWeight(concept, found);
      if (concept.joinedFrom) {
        // A join supports the words only where both already supply evidence.
        const [left, right] = concept.joinedFrom.map(term => contributions.get(questionWords.get(term))?.gained || 0);
        gained = Math.min(gained, left, right) * 0.5;
        if (!gained) continue;
      } else if (concept.joined) gained *= 0.5;
      score += gained;
      if (directWords.has(concept) && found.includes(concept.term)) directScore += concept.weights.get(concept.term);
      contributions.set(concept, { gained, found });
      for (const form of found) if (!matched.includes(form)) matched.push(form);
      matchedConcepts.push(concept.term);
    }
    return { score, directScore, matched, matchedConcepts, contributions };
  };
  // Keyword phrases of two or more words, for headings that carry the whole phrase.
  const phrases = new Map();
  for (const word of words) if (word.keyword) phrases.set(word.phrase, [...(phrases.get(word.phrase) || []), word]);
  const multiwordPhrases = [...phrases.values()].filter(group => group.length >= 2);
  const searchForms = [...new Set(words.flatMap(word => word.forms))];
  const standing = ruleStanding(corpus);
  // Who the question is about, read from the question and the keywords together.
  const subject = questionSubject(query, keywordMode ? keywords.map(phrase => phrase.join(' ')).join(' ') : '');
  const generalFamilies = new Set(corpus.rules.filter(r => !ruleFamily(r.title).edition).map(r => ruleFamily(r.title).family));
  const namedInQuestion = query.replace(/\s+/g, '');
  const genericSubjects = new Set(original.filter(term => GENERAL_BODY_SUBJECT.test(term) &&
    (!keywordMode || words.some(word => word.keyword && word.term === term))));
  for (const rule of corpus.rules) {
    const name = ruleSubject(rule.title);
    for (const generic of genericSubjects) if (name !== generic && name.endsWith(generic) && namedInQuestion.includes(name)) genericSubjects.delete(generic);
  }
  const hits = [];
  for (const rule of corpus.rules) {
    const scored = [];
    for (const block of rule.blocks) {
      const result = scoreText(block.content);
      if (!result.matched.length) continue;
      for (const pair of adjacent) if (pair.pattern.test(block.content)) result.score += pair.bonus;
      // An article titled with a question word ("제31조(휴학)") is about that word, not a passing
      // mention; a heading that is exactly the word ("제4조(회계연도)") even more so.
      const heading = articleHeading(block.content);
      if (heading) {
        const compactHeading = heading.replace(/\s+/g, '');
        let headingBonus = 0;
        for (const word of words) {
          const inHeading = word.forms.filter(form => compactHeading.includes(form));
          if (!inHeading.length) continue;
          const share = inHeading.includes(compactHeading) ? 1 : word.keyword ? KEYWORD_HEADING_SHARE : 0.5;
          const bonus = formWeight(word, inHeading) * share;
          headingBonus += bonus;
          if (directWords.has(word) && inHeading.includes(word.term)) {
            const directShare = word.term === compactHeading ? 1 : word.keyword ? KEYWORD_HEADING_SHARE : 0.5;
            result.directScore += word.weights.get(word.term) * directShare;
          }
        }
        result.score += headingBonus;
        for (const group of multiwordPhrases) {
          const inHeading = group.map(word => word.forms.filter(form => compactHeading.includes(form)));
          if (inHeading.every(forms => forms.length)) result.score += group.reduce((sum, word, i) => sum + formWeight(word, inHeading[i]), 0) * KEYWORD_PHRASE_HEADING_SHARE;
        }
      }
      scored.push({ block, ...result });
    }
    scored.sort((a, b) => b.score - a.score);
    const title = scoreText(rule.title);
    if (!scored.length && !title.matched.length) continue;
    // Which article to show first. The rule is already chosen by its words; the
    // question's intent ("언제", "얼마", "어떤 제재") then prefers the article whose
    // heading answers it, and purpose or definition articles come last.
    const articleOrder = scored.map(item => {
      let words = 0, titleWords = 0;
      const topicForms = new Set(), headingForms = new Set();
      const heading = articleHeading(item.block.content) || '';
      for (const [concept, { gained, found }] of item.contributions) {
        words += gained;
        if (title.contributions.has(concept)) titleWords += gained;
        if (keywordMode || concept.joined || concept.weak || contextRoles.has(concept) || isScopeWord(concept.term) || title.contributions.has(concept)) continue;
        const inHeading = found.filter(form => containsTerm(heading, form) || containsTerm(heading.replace(/\s+/g, ''), form));
        const topic = inHeading.find(form => !topicForms.has(form)) || found.find(form => !topicForms.has(form));
        if (topic) topicForms.add(topic);
        if (inHeading.includes(topic)) headingForms.add(topic);
      }
      // Heading and adjacency bonuses of an article that matched title words only are title words too.
      const bonuses = item.score - words;
      const titleOnly = titleWords === words;
      return { ...item, rank: item.score - (titleWords + (titleOnly ? bonuses : 0)) * (1 - TITLE_WORD_SHARE),
        topicCount: topicForms.size, headingCount: headingForms.size };
    });
    if (intent) {
      const fullBonus = Math.max(...words.map(word => formWeight(word, word.forms)), 1) * (keywordMode ? INTENT_SHARE_WITH_KEYWORDS : 1);
      const seen = new Set(scored.map(item => item.block));
      for (const block of rule.blocks) {
        if (block.supplementary) continue;
        const strength = headingCueStrength(query, articleHeading(block.content));
        if (!strength) continue;
        const bonus = fullBonus * strength;
        const known = articleOrder.find(item => item.block === block);
        if (known) known.rank += bonus;
        // An article that answers the intent without repeating the topic word
        // ("제10조(감사의 종류와 시기)" in 내부감사규정) is a candidate when the rule's title carries the topic.
        else if (!seen.has(block) && title.matched.length) articleOrder.push({ block, score: 0, matched: [], matchedConcepts: [], contributions: new Map(), rank: bonus * 0.9, topicCount: 0, headingCount: 0 });
      }
    }
    const usable = item => answerable(item.block);
    for (const item of articleOrder) {
      const heading = articleHeading(item.block.content)?.replace(/\s+/g, '');
      if (heading && GENERIC_HEADING.test(heading)) item.rank -= GENERIC_RANK;
      if (item.block.supplementary) item.rank -= 2000;
    }
    articleOrder.sort((a, b) => b.rank - a.rank || b.topicCount - a.topicCount || b.headingCount - a.headingCount);
    const ordered = sem ? orderArticles(articleOrder, rule, sem) : articleOrder;
    const matchedTerms = [...new Set([...title.matched, ...scored.flatMap(item => item.matched)])];
    const matchedConcepts = [...new Set([...title.matchedConcepts, ...scored.flatMap(item => item.matchedConcepts)])].filter(term => words.some(word => word.term === term));
    const mostMatched = Math.max(0, ...scored.map(item => item.matched.length));
    const generalWeight = generalRuleWeight(rule.title, query, generalFamilies.has(ruleFamily(rule.title).family), { code: rule.code, forms: searchForms });
    const ruleWeight = score => score * generalWeight
      * (genericSubjects.has(ruleSubject(rule.title)) ? 1.28 : 1)
      * (standing.get(rule.lawId) || 1) * subjectWeight(rule.title, subject);
    const wordScore = ruleWeight((scored[0]?.score || 0) + title.score * 1.5 + matchedTerms.length * 0.01);
    // A single preview needs support from the normalized question words themselves.
    // Scope, rule-level weights and bonuses for combined words can order candidates.
    const directScore = scored.reduce((best, item) => Math.max(best, item.directScore), 0) + title.directScore * 1.5;
    const directCoverage = [...directWords].filter(word => matchedTerms.includes(word.term)).length;
    const semanticRuleRank = sem?.ruleRank.get(rule.lawId) || null;
    const closeness = sem?.ruleLift.get(rule.lawId) || 0;
    hits.push({
      lawId: rule.lawId, historyId: rule.historyId, title: rule.title, code: rule.code, revisedAt: rule.revisedAt,
      score: wordScore * (1 + SEMANTIC_RULE_SHARE * closeness),
      // The score from words alone. Callers judge how clearly one rule leads by this, not by the semantic lift.
      wordScore, directScore, directCoverage, semanticRuleRank, semanticArticle: sem?.closestArticle.get(rule.lawId)?.article || null,
      matchedTerms, matchedConcepts, ...ruleFamily(rule.title),
      // Concepts that only the rule's title carries say nothing about its articles.
      articleConcepts: [...new Set(scored.flatMap(item => item.matchedConcepts))].filter(term => words.some(word => word.term === term)),
      // The article that holds the most question words, before the intent reading reorders them.
      wordArticle: scored.find(usable)?.block.article || null,
      // Articles containing as many of the query words as the best article does.
      matchCount: scored.filter(item => item.matched.length === mostMatched).length,
      articles: ordered.slice(0, perDoc).map(item => ({
        ...(item.share === undefined ? {} : { share: item.share }),
        article: item.block.article, supplementary: item.block.supplementary,
        supplementaryHeading: item.block.supplementaryHeading, content: item.block.content, matchedTerms: item.matched,
      })),
    });
  }
  hits.sort((a, b) => b.score - a.score || a.lawId - b.lawId);
  const tokens = words.map(word => word.forms[0]);
  return {
    tokens: [...tokens, ...missingTerms], missingTerms, rewrittenTerms, semantic: !!sem,
    // Every form searched, for callers that re-read or excerpt the matched rules.
    searchTerms: [...new Set(concepts.flatMap(concept => concept.forms))],
    ...keywordReport, keywordMode, directWordCount: directWords.size,
    anchorTokens: words.filter(word => !word.weak && !contextRoles.has(word)).map(word => word.forms[0]),
    hits: hits.slice(0, top),
  };
}

module.exports = { articlesByMeaning, CORPUS_VERSION, blocksOf, buildCorpus, saveCorpus, loadCorpus, corpusPath, corpusCoverage, corpusLacks, matchBlocks, searchCorpus, rewriteMissingToken, countRulesContaining };

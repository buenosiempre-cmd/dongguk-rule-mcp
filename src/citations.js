'use strict';
const { formatFutureEditionNotices } = require('./future-edition');

// verify_rule_citations 핵심 모듈.
// korean-law-mcp v4.9에서 실사용 제보로 확인된 함정을 반영:
//  1) 「규정명」 낫표 표기에서 추출 실패 금지 — 낫표 내부만 캡처
//  2) 가운뎃점 표기 차이(·ㆍ‧•・)로 같은 규정이 불일치로 떨어지지 않게 정규화
//  3) "같은 규정 제N조" 조응은 승계하되, 빈 줄로 문단이 바뀌면 승계하지 않음
//  4) 검색 0건은 ✗(환각)이 아니라 ⚠(규정명 확인 필요) — 검증 미가동 ≠ 통과
//  5) 유사 규정만 검색되면(포함관계 없음) 무관 규정을 근거로 판정하지 않음

const { normalizeMiddots, aliasTable } = require('./aliases.js');
const { scanDatedAddenda, preserveDatedAddendum } = require('./citation-dates.js');
const { DETAIL_START_SOURCE, collectDetailRange } = require('./citation-scope.js');
const { listArticleBlocks, normalizeArticleSelector, supplementarySelector } = require('./parsers.js');
const { searchVariants, selectRuleCandidate, compactTitle } = require('./lookup.js');

const NAME_SUFFIX = '(?:시행세칙|규정|규칙|세칙|학칙|정관|지침|내규|요령|헌장)';
const STANDALONE_NAMES = new Set(['학칙', '정관', '헌장']);
const DEMONSTRATIVES = ['같은', '해당', '당해', '아래', '우리', '이', '그', '본', '동', '위'];
const NAME_CHAR = '[가-힣A-Za-z0-9·ㆍ‧•・]';
const LAW_SUFFIX = /(?:법률|법|시행령|시행규칙)$/;
const ORDINARY_LAW_WORD = /^(?:사법|동법|같은법)$|(?:방법|기법|문법|용법|요법|수법|편법|해법|화법|어법|위법|적법|불법|합법)$/;
const NAME_BOUNDARY = /^(?:같은|해당|당해|우리|이|그|본|동|위|아래|및|또는|다만|또한|관련|관계|경우|때)$|(?:따라|따른|의하여|의한|의거|하여|하며|하고|한다|에는|에서는|으로서|로서|이나|거나)$/;
// A source name ends at a lexical boundary, not at a particular article bridge.
// Keep a Korean particle attached to a name out of the name itself. In particular,
// 학교법인 / 법학 are not the source '학교법' / '법'.
const NAME_END = String.raw`(?=$|[\s:：;；,，.。()（）「」『』]|제\s*\d+\s*조|[에의을를은는과와][가-힣]*(?=$|[\s:：;；,，.。()（）]))`;
const PROSE_PREFIX = /^(?:(?:현행|현재|기존|이에|아울러|오늘은|근거는)|(?:확인|적용|참고|검토|인용|준용)(?:한|할|하는|된|되는))\s+/;

function withoutProsePrefix(name) {
  let previous;
  do { previous = name; name = name.replace(PROSE_PREFIX, ''); } while (name !== previous);
  return name;
}

// NAME_BOUNDARY ends a name at '및'/'또는', which cut official titles written without
// 「」 ("연구윤리 및 진실성 규정" was read as "진실성 규정"). A current title (or a
// configured alias) holding such a word is read whole only where the text spells that
// whole name; every other '및' still ends a name, so "A 규정 및 B 규정" stays two rules.
// Any title containing one of these titles contains the connector too, so the longest
// listed title always wins over a shorter one inside it.
const CONNECTOR = /및|또는/;
const MIDDOT_CLASS = '[·ㆍ‧•・]';
const ENFORCEMENT_AFTER = /^[ \t]*(?:의[ \t]*)?(?:시행세칙|시행규칙|시행령|세칙)(?![가-힣])/;

function knownNameEntries(titles) {
  const entries = new Map();
  const add = (name, exactName) => {
    const key = compactTitle(name);
    if (!CONNECTOR.test(key) || entries.has(key)) return;
    const body = [...key].map(char => char === 'ㆍ' ? MIDDOT_CLASS : char === '(' ? '[(（]' : char === ')' ? '[)）]'
      : char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[ \\t]*');
    entries.set(key, { name: String(name).trim(), exactName,
      pattern: new RegExp(`(?<![가-힣A-Za-z0-9「·ㆍ‧•・])${body}${NAME_END}`, 'gi') });
  };
  for (const title of Array.isArray(titles) ? titles : []) if (typeof title === 'string') add(title, true);
  // An alias is not an official title: it is resolved through alias expansion, not exactly.
  for (const alias of Object.keys(aliasTable())) add(alias, false);
  return [...entries.values()];
}

// The title starts the name only when the word before it would also have ended
// the name: another source (also listed with 과·와·이나), an article, a boundary
// word or prose. A name-like word there ('WISE캠퍼스 …', '본교 …') makes the title
// only a part of what was written, and the earlier reading is kept.
const LISTED_SOURCE = new RegExp(`(?:${NAME_SUFFIX}|법률|법|시행령|시행규칙)(?:과|와|이나|나)?$`);
function startsName(segment, start) {
  const previous = /(\S+)[ \t]+$/.exec(segment.slice(Math.max(0, start - 80), start));
  if (!previous) return true;
  const word = previous[1];
  return !/^[가-힣A-Za-z0-9·ㆍ‧•・]+$/.test(word) || NAME_BOUNDARY.test(word) || /제\d+(?:조|항|호)/.test(word)
    || LISTED_SOURCE.test(word) || PROSE_PREFIX.test(`${word} `);
}

function knownNameMentions(segment, entries, spans) {
  const found = [];
  for (const entry of entries) {
    for (const match of segment.matchAll(entry.pattern)) {
      found.push({ start: match.index, end: match.index + match[0].length, entry });
    }
  }
  found.sort((a, b) => a.start - b.start || b.end - a.end);
  const mentions = [];
  for (const { start, end, entry } of found) {
    if (overlaps(spans, start, end) || !startsName(segment, start)) continue;
    // '… 규정 시행세칙' names another rule; that one is not verified as the 규정.
    if (ENFORCEMENT_AFTER.test(segment.slice(end))) continue;
    mentions.push({ start, end, name: entry.name, rawName: segment.slice(start, end), kind: 'named-source', exactName: entry.exactName });
    spans.push({ start, end });
  }
  return mentions;
}

// Preserve the name before an article independently of classifying its source.
// Spaced generic tails need their preceding words; stop at prose/another citation.
// `all` holds the segment's words: splitting the text before every name took
// time that grew with the square of the input.
function extendCitationName(source, start, tail, all) {
  let before = 0;
  for (let high = all.length; before < high;) {
    const middle = (before + high) >> 1;
    if (all[middle].index < start) before = middle + 1; else high = middle;
  }
  // The word that runs into the name is read only up to it.
  const wordAt = i => i === before - 1 ? source.slice(all[i].index, Math.min(all[i].index + all[i][0].length, start)) : all[i][0];
  const generic = /^(?:법|법률|시행령|시행규칙|규칙|규정|정관|보장법|특별법|특례법|기본법|촉진법|지원법|진흥법|육성법|관리법|보호법|연금법|조치법)$/;
  if (!generic.test(tail.replace(/\s+시행(?:령|규칙)$/, '')) && !/(?:관한|위한|대한)$/.test(before ? wordAt(before - 1).slice(-2) : '')) return { name: tail, start };
  let from = start;
  for (let i = before - 1, count = 0; i >= 0 && count < 8; i--, count++) {
    const word = wordAt(i);
    if (!/^[가-힣A-Za-z0-9·ㆍ‧•・]+$/.test(word) || NAME_BOUNDARY.test(word)
      || /제\d+(?:조|항|호)/.test(word) || !/^[ \t]+$/.test(source.slice(all[i].index + word.length, from))) break;
    // A preceding named source is a boundary, except the base of its decree.
    if (new RegExp(`${NAME_SUFFIX}$`).test(word) || (LAW_SUFFIX.test(word) && !(count === 0 && /^시행/.test(tail)))) break;
    from = all[i].index;
  }
  return { name: source.slice(from, start) + tail, start: from };
}

// Scan the full citation before deciding which part this verifier supports.
// Unbounded digits plus numeric boundaries prevent matching only a number prefix.
const ADDENDUM_PREFIX_SOURCE = String.raw`부\s*칙\s*(?:[(（<〈\[](?:(?!제\s*\d+\s*조)[^)）>〉\]「」\n]){0,100}[)）>〉\]]?\s*|\d{4}[\d\s.\-/년월일]*(?:(?:개정|제정|신설)\s*)?)?(?:(?:의|중)\s*)?`;
// The article parser only reads the supported prefix. A separate lexical pass
// collects detail candidates before any existence/summary decision is made.
const ARTICLE_RE = new RegExp(
  String.raw`(${ADDENDUM_PREFIX_SOURCE})?제\s*(\d+)(?!\d)\s*조(?:\s*의\s*(\d+)(?!\d))?` +
  String.raw`(?:\s*\(([^)\n]{1,40})\))?(?:\s*제\s*(\d+)(?!\d)\s*항)?()` +
  String.raw`|(?<![가-힣A-Za-z0-9])(${DETAIL_START_SOURCE}|제\s*\d+\s*항)`,
  'g'
);

function supportedNumber(value, maximum) {
  return Number.isSafeInteger(value) && value > 0 && value <= maximum;
}

function citationRange(segment, start, text) {
  return { start: segment.offset + start, end: segment.offset + start + text.length, text };
}

function nkey(value) {
  return normalizeMiddots(value).replace(/\s+/g, '').replace(/（/g, '(').replace(/）/g, ')').toLowerCase();
}

// "제15조(2025.1.1. 개정)", "제7조(신설 2024.9.1.)", "제3조(삭제)" 같은
// 개정 주석 괄호는 조문 제목이 아니다 — 제목 대조(CONTENT_MISMATCH)에서 제외.
// '개정절차', '시행세칙'처럼 해당 단어로 시작하는 실제 제목은 다음 글자가
// 공백/숫자/괄호류가 아니므로 계속 제목으로 취급된다.
function isAnnotationParen(value) {
  const t = String(value || '').trim();
  if (!t) return false;
  if (/^\d{4}\s*[.\-/년]/.test(t)) return true; // 연도로 시작 (2025.1.1. 개정 등)
  return /^(전부\s*개정|전문\s*개정|일부\s*개정|본조\s*신설|개정|신설|삭제)([\s\d<〈(.].*)?$/.test(t);
}

function overlaps(spans, start, end) {
  return spans.some(s => start < s.end && end > s.start);
}

// 한 문단(segment) 안에서 규정명 멘션 수집: 낫표 → '및'·'또는'이 든 현행 제목 → 조응 → 무낫표 순
function scanMentions(segment, knownNames = []) {
  let mentions = [];
  // Alias definitions describe the preceding source. A quoted/bare word inside
  // '(이하 "법"이라 한다)' must not replace it with a source named '법'.
  const definitions = [...segment.matchAll(/[(（]\s*이하[^)）\n]{1,100}[)）]/g)]
    .map(m => ({ start: m.index, end: m.index + m[0].length }));
  const spans = [];
  let m;

  // 1) 「규정명」 — 내부만 캡처하므로 닫는 낫표 잔존 문제 없음
  const bracket = /「\s*([^「」\n]{1,40}?)\s*」/g;
  while ((m = bracket.exec(segment)) !== null) {
    if (overlaps(spans, m.index, bracket.lastIndex)) continue;
    const name = m[1].trim();
    if (!name) continue;
    mentions.push({ start: m.index, end: bracket.lastIndex, name, kind: 'bracket' });
    spans.push({ start: m.index, end: bracket.lastIndex });
  }

  // 1-2) 낫표 없이 쓴 현행 제목 중 '및'·'또는'이 든 것 — 제목 전체가 적힌 곳만
  mentions.push(...knownNameMentions(segment, knownNames, spans));

  // 2) 조응 표현: "같은 규정", "본 규칙", "같은 학칙 시행세칙" …
  const anaph = new RegExp(
    `(?<![가-힣])(${DEMONSTRATIVES.join('|')})\\s*(규정|규칙|학칙|정관|지침|내규|세칙|법률|법)` +
    `(\\s*(?:의\\s*)?(?:시행세칙|시행령|시행규칙))?${NAME_END}`, 'g'
  );
  while ((m = anaph.exec(segment)) !== null) {
    if (overlaps(spans, m.index, anaph.lastIndex)) continue;
    mentions.push({
      start: m.index, end: anaph.lastIndex,
      kind: 'anaphora',
      raw: m[0].trim(),
      suffixWord: m[2],
      enforcement: !!m[3],
      lawEnforcement: m[3]?.trim().replace(/^의\s*/, ''),
    });
    spans.push({ start: m.index, end: anaph.lastIndex });
  }

  // 3) Preserve explicit sources before reading articles, regardless of the
  // intervening connector, punctuation or alias definition.
  const named = new RegExp(`(?<![가-힣A-Za-z0-9「·ㆍ‧•・])(${NAME_CHAR}{0,40}(?:시행규칙|시행령|법률|법|${NAME_SUFFIX})(?:[ \\t]+시행(?:령|규칙))?)${NAME_END}`, 'g');
  const words = [...segment.matchAll(/\S+/g)];
  while ((m = named.exec(segment)) !== null) {
    if (overlaps(spans, m.index, named.lastIndex) || ORDINARY_LAW_WORD.test(m[1])) continue;
    const extended = extendCitationName(segment, m.index, m[1], words);
    if (overlaps(spans, extended.start, named.lastIndex)) continue;
    const spaced = extended.start < m.index;
    if (!spaced && !LAW_SUFFIX.test(m[1])) continue; // established rule-name pass below
    mentions.push({ start: extended.start, end: named.lastIndex, name: withoutProsePrefix(extended.name), rawName: extended.name,
      kind: 'named-source', exactName: true });
    spans.push({ start: extended.start, end: named.lastIndex });
  }

  // 4) 무낫표: 접미사로 끝나는 명칭 토큰
  const bare = new RegExp(
    `(?<![가-힣A-Za-z0-9「·ㆍ‧•・])(${NAME_CHAR}{0,24}${NAME_SUFFIX})(?![가-힣A-Za-z0-9」])`, 'g'
  );
  while ((m = bare.exec(segment)) !== null) {
    if (overlaps(spans, m.index, bare.lastIndex)) continue;
    const name = m[1];
    const suffixMatch = new RegExp(`${NAME_SUFFIX}$`).exec(name);
    const base = name.slice(0, name.length - suffixMatch[0].length);
    if (!base && !STANDALONE_NAMES.has(name)) continue;          // '규정' 단독 등 배제
    if (DEMONSTRATIVES.includes(base)) continue;                  // '이규정' 등 붙여쓴 지시어 배제
    mentions.push({ start: m.index, end: bare.lastIndex, name, kind: 'bare' });
    spans.push({ start: m.index, end: bare.lastIndex });
  }

  mentions.sort((a, b) => a.start - b.start);
  // Only suppress words inside a definition attached to an actually recognized
  // source. Guessing the attachment from a suffix can hide a real law named
  // after an ordinary word such as '방법(이하 「사립학교법」이라 한다)'.
  for (const definition of definitions) {
    const owner = [...mentions].reverse().find(x => x.end <= definition.start
      && /^\s*$/.test(segment.slice(x.end, definition.start)));
    if (owner) mentions = mentions.filter(x => x.start < definition.start || x.start >= definition.end);
  }
  return mentions;
}

// 조응 해소: 같은 문단 안의 직전 확정 규정명만 승계 (문단 경계에서 리셋)
function resolveMentionNames(mentions) {
  let lastConcrete = null;
  let lastMention = null;
  for (const mention of mentions) {
    if (mention.kind !== 'anaphora') {
      mention.resolved = mention.name;
      lastConcrete = mention.name;
      lastMention = mention;
      continue;
    }
    if (/^(?:법|법률)$/.test(mention.suffixWord)) {
      // '같은 법' after an internal rule is not evidence that both are one source.
      mention.resolved = lastConcrete && LAW_SUFFIX.test(nkey(lastConcrete)) ? lastConcrete : mention.raw;
      mention.sourceUnverified = !lastConcrete || !LAW_SUFFIX.test(nkey(lastConcrete)) || !!lastMention?.sourceUnverified;
      if (!mention.sourceUnverified && mention.lawEnforcement) {
        mention.resolved = `${lastConcrete.replace(/\s*(?:시행령|시행규칙)$/, '')} ${mention.lawEnforcement}`;
      }
      mention.exactName = true;
      lastConcrete = mention.resolved;
      lastMention = mention;
      continue;
    }
    if (!lastConcrete) {
      mention.resolved = null; // 선행 규정명 없음 → 규정명 불명확
      continue;
    }
    mention.resolved = mention.enforcement
      ? `${lastConcrete} 시행세칙`.replace(/시행세칙\s*시행세칙$/, '시행세칙')
      : lastConcrete;
    mention.exactName = lastMention?.exactName;
    mention.sourceUnverified = lastMention?.sourceUnverified;
  }
  return mentions;
}

// 텍스트에서 인용을 추출한다.
// options.knownTitles: 현행 규정 제목 목록(없으면 '및'·'또는'에서 이름을 끊는 기존 방식)
// 반환: { citations, floating, mentions }
//  - citations: 규정명이 확정된 인용(조문 유무 포함)
//  - floating : 같은 문단에 선행 규정명이 없는 제N조 인용 (문서 자체 조항일 수 있음)
function extractRuleCitations(text, options = {}) {
  const source = String(text || '');
  const knownNames = knownNameEntries(options?.knownTitles);
  const segments = [];
  let offset = 0;
  for (const separator of source.matchAll(/\n\s*\n/g)) {
    segments.push({ text: source.slice(offset, separator.index), offset });
    offset = separator.index + separator[0].length;
  }
  segments.push({ text: source.slice(offset), offset });

  const citations = [];
  const floating = [];
  const seen = new Set();
  const mentionsAll = [];

  for (const segment of segments) {
    const mentions = resolveMentionNames(scanMentions(segment.text, knownNames));
    mentionsAll.push(...mentions.map(x => ({ ...x, offset: segment.offset })));
    const bound = new Set();

    const datedAddenda = scanDatedAddenda(segment.text);
    let previousArticleEnd = 0;
    ARTICLE_RE.lastIndex = 0;
    let m;
    let previousArticle = null;
    while ((m = ARTICLE_RE.exec(segment.text)) !== null) {
      if (overlaps(mentions, m.index, ARTICLE_RE.lastIndex)) continue;
      const standaloneParagraph = m[7] && /^제\s*\d+\s*항$/.test(m[7]);
      if (standaloneParagraph && /^(?:목|구)/.test(segment.text.slice(ARTICLE_RE.lastIndex))) continue;
      const standaloneDetail = m[7] && !standaloneParagraph;
      const scope = collectDetailRange(segment.text, standaloneDetail ? m.index : ARTICLE_RE.lastIndex,
        { standalone: !!standaloneDetail });
      if (standaloneDetail && !scope) continue; // a noun, not a detail candidate
      if (scope) {
        const end = scope.end;
        if (!standaloneDetail) m[6] = segment.text.slice(ARTICLE_RE.lastIndex, end);
        m[0] = segment.text.slice(m.index, end);
        ARTICLE_RE.lastIndex = end;
      }
      const connectionUnverified = !!m[2] && preserveDatedAddendum(m, segment.text, datedAddenda, mentions, previousArticleEnd);
      if (m[2]) previousArticleEnd = ARTICLE_RE.lastIndex;
      const owner = [...mentions].reverse().find(x => x.end <= m.index);
      const paragraph = m[7] && /^제\s*(\d+)\s*항$/.exec(m[7]);
      const bridge = previousArticle ? segment.text.slice(previousArticle.end, m.index) : '';
      const inherited = paragraph && previousArticle && owner === previousArticle.owner
        && /^\s*(?:(?:및|또는|,|·)\s*)?(?:같은\s*조\s*)?$/.test(bridge)
        ? previousArticle : null;
      const supplementary = inherited ? inherited.article.supplementary : !!m[1];
      const number = inherited ? inherited.article.number : (m[2] ? Number(m[2]) : null);
      const subNumber = inherited ? inherited.article.subNumber : (m[3] ? Number(m[3]) : null);
      const rawParen = m[4] ? m[4].trim() : null;
      const citedTitle = rawParen && !isAnnotationParen(rawParen) ? rawParen : null;
      const hangToken = paragraph ? paragraph[1] : m[5];
      const hang = hangToken ? Number(hangToken) : null;
      const originalRange = citationRange(segment, m.index, m[0]);
      const unsupportedReasons = [];
      if (paragraph && !inherited) unsupportedReasons.push('UNBOUND_PARAGRAPH');
      else if (m[7] && !paragraph) unsupportedReasons.push('UNSUPPORTED_DETAIL');
      if (m[2] && (!supportedNumber(number, 999) || (m[3] && !supportedNumber(subNumber, 99)))) {
        unsupportedReasons.push('UNSUPPORTED_ARTICLE_NUMBER');
      }
      const selectorText = m[2] ? `${(m[1] || '').replace(/(?:의|중)\s*$/, '')}제${m[2]}조${m[3] ? `의${m[3]}` : ''}` : null;
      const selector = selectorText && !m.dateSyntaxUnverified ? normalizeArticleSelector(selectorText) : null;
      const selectorUnverified = inherited ? inherited.selectorUnverified : connectionUnverified || (!!m[1] && !selector);
      const originalSelector = m[2] ? `${m.sourcePrefix ?? (m[1] || '')}제${m[2]}조${m[3] ? `의${m[3]}` : ''}`.trim() : null;
      const canonical = inherited ? inherited.article.canonical : (selector?.label || originalSelector);
      const article = inherited ? { ...inherited.article } : m[2]
        ? { number, subNumber, supplementary, supplementaryDate: selector?.supplementaryDate || null, canonical }
        : null;
      let parsedText = unsupportedReasons.length || selectorUnverified ? '' : m[0].slice(0, m[6] ? -m[6].length : undefined);
      if (hangToken && !supportedNumber(hang, 50)) {
        unsupportedReasons.push('UNSUPPORTED_PARAGRAPH_NUMBER');
        parsedText = parsedText.replace(/\s*제\s*\d+\s*항$/, '');
      }
      if (m[6]) unsupportedReasons.push(/^\s*의\s*\d/.test(m[6]) ? 'UNSUPPORTED_SELECTOR_SUFFIX' : 'UNSUPPORTED_DETAIL');
      const parsedRange = parsedText ? citationRange(segment, m.index, parsedText) : null;
      const raw = m[0].replace(/\s+/g, ' ').trim();

      if (!owner || !owner.resolved) {
        previousArticle = null;
        floating.push({
          raw, canonical, originalRange, parsedRange, unsupportedReasons,
          reason: owner && !owner.resolved
            ? `조응(${owner.raw}) 선행 규정명 없음`
            : '같은 문단에 규정명 없음',
        });
        continue;
      }
      owner.boundCount = (owner.boundCount || 0) + 1;
      bound.add(owner);
      previousArticle = article && !unsupportedReasons.length
        ? { article, selectorUnverified, owner, end: ARTICLE_RE.lastIndex }
        : null;
      const key = [nkey(owner.resolved), canonical, hang || 0, citedTitle || '', selectorUnverified, unsupportedReasons.length ? raw : ''].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      citations.push({
        raw: `${owner.kind === 'anaphora' ? owner.raw : (owner.rawName || owner.resolved)} ${inherited ? `${canonical} ` : ''}${raw}`,
        originalRange, parsedRange, unsupportedReasons,
        ruleName: owner.resolved,
        exactName: !!owner.exactName,
        sourceUnverified: !!owner.sourceUnverified,
        anaphora: owner.kind === 'anaphora',
        article, selectorUnverified, inheritedArticle: !!inherited,
        hang, citedTitle,
      });
    }

    // 조문 없이 낫표로만 인용된 규정 → 규정 실존 검증 대상
    for (const mention of mentions) {
      if (mention.kind !== 'bracket' || mention.boundCount) continue;
      const key = ['RULE_ONLY', nkey(mention.name)].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      citations.push({
        raw: segment.text.slice(mention.start, mention.end),
        originalRange: citationRange(segment, mention.start, segment.text.slice(mention.start, mention.end)),
        parsedRange: citationRange(segment, mention.start, segment.text.slice(mention.start, mention.end)),
        unsupportedReasons: [],
        ruleName: mention.name,
        anaphora: false,
        article: null,
        hang: null,
        citedTitle: null,
      });
    }
  }

  return { citations, floating, mentions: mentionsAll };
}

// ── 제목 유사도 (LexDiff citation-content-matcher 경량 이식) ──
function normTitle(value) {
  return normalizeMiddots(value).replace(/[\s,.\-()·]/g, '').toLowerCase();
}
function bigrams(value) {
  const set = new Set();
  for (let i = 0; i < value.length - 1; i++) set.add(value.slice(i, i + 2));
  return set;
}
function titleMatches(cited, actual) {
  const a = normTitle(cited), b = normTitle(actual);
  if (!a || !b) return true;                       // 대조 불가 시 불일치 판정하지 않음
  if (a.includes(b) || b.includes(a)) return true; // 공통 substring
  const A = bigrams(a), B = bigrams(b);
  if (!A.size || !B.size) return a === b;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter) >= 0.4; // 문자 bigram Jaccard
}

// 조문 블록에서 최대 항 번호(①~⑳) 탐지 — 0이면 항 표기 없음
function maxHangOf(content) {
  return Math.max(0, ...paragraphNumbersOf(content));
}

function paragraphNumbersOf(content) {
  const numbers = new Set();
  const re = /(?:^|\n)[ \t]*([①-⑳㉑-㉟㊱-㊿])/g;
  for (const match of String(content || '').matchAll(re)) {
    const code = match[1].codePointAt(0);
    numbers.add(code <= 0x2473 ? code - 0x245f : code <= 0x325f ? code - 0x3251 + 21 : code - 0x32b1 + 36);
  }
  return [...numbers].sort((a, b) => a - b);
}

// 규정명 1건 해석: 검색 → 관련성 가드 → 최신본 본문 → 조문 인덱스
async function resolveRule(name, deps, citation = {}) {
  if (citation.sourceUnverified) return { status: 'sourceunverified', reason: 'anaphora' };
  const hits = [];
  let successfulSearches = 0;
  let failedSearches = 0;
  let selection = null;
  for (const variant of searchVariants(name)) {
    let result = null;
    try { result = await deps.searchRule(variant); } catch (e) { failedSearches++; continue; }
    if (!result || !Array.isArray(result.hits)) { failedSearches++; continue; }
    successfulSearches++;
    hits.push(...result.hits);
  }
  selection = selectRuleCandidate(hits, name);
  if (failedSearches) return { status: 'searcherror', candidates: selection.candidates };
  if (citation.exactName) {
    const exact = hits.filter(hit => nkey(hit.title) === nkey(name));
    if (!exact.length) {
      // 규칙/규정 is also an internal-title suffix; a failed exact lookup is not
      // evidence of a national law. Bare '법' can be ordinary prose (하는 법).
      const lawName = LAW_SUFFIX.test(nkey(name)) && !/(?:^|\s)법$/.test(name);
      return lawName ? { status: 'externalcandidate' } : { status: 'sourceunverified', reason: 'name' };
    }
    selection = selectRuleCandidate(exact, name);
  }
  if (!hits.length) return { status: successfulSearches ? 'miss' : 'searcherror' };
  if (!selection || selection.status !== 'unique') return { status: 'weak', candidates: selection?.candidates || [] };

  const best = selection.hit;
  let latest;
  try { latest = await deps.resolveLatest(best.lawId); } catch (e) { return { status: 'latestunavailable', hit: best }; }
  const historyId = typeof latest === 'object' ? latest?.historyId : latest;
  if (!Number.isSafeInteger(historyId) || historyId <= 0) return { status: 'latestunavailable', hit: best };
  // Never attach an old search-result date to a newly resolved history ID.
  const revisedAt = typeof latest === 'object' ? (latest.revisedAt || '') : (historyId === best.historyId ? best.revisedAt || '' : '');
  const hit = { ...best, historyId, revisedAt };
  let markdown;
  try { markdown = await deps.getRuleMarkdown(best.lawId, historyId); } catch (e) { return { status: 'nocontent', hit }; }
  if (!markdown) return { status: 'nocontent', hit };

  const blocks = listArticleBlocks(markdown);
  const main = blocks.filter(b => !b.supplementary);
  const range = main.length
    ? { min: Math.min(...main.map(b => b.number)), max: Math.max(...main.map(b => b.number)) }
    : null;
  const futureNotice=deps.describeFutureEdition?await deps.describeFutureEdition(markdown,best.lawId,latest):null;
  return { status: 'ok', hit, blocks, range, markdown, futureNotice };
}

// The source misprints a few article numbers with a doubled 제 ("제제69조(창업휴학) ① …"). Such a line
// is not an article heading, so the article is not found; but whether the line is a misprinted article
// or prose that refers to one cannot be told from the text. The article boundaries are left as the
// source has them. These lines only keep "not found" from being stated as a fact: the caller reports
// "cannot confirm" and shows them. They never make an article exist.
function misprintedArticleLines(markdown, number, subNumber = null) {
  if (typeof markdown !== 'string' || !/^(?:#{1,6}[ \t]*)?제제[ \t]*\d/m.test(markdown)) return [];
  const lines = [];
  for (const line of markdown.split('\n')) {
    const match = /^(?:#{1,6}[ \t]*)?제제[ \t]*(\d+)[ \t]*조(?:[ \t]*의[ \t]*(\d+))?[ \t]*[(（]/.exec(line);
    if (!match || Number(match[1]) !== number || (match[2] ? Number(match[2]) : null) !== (subNumber || null)) continue;
    const text = line.trim();
    lines.push(text.length > 120 ? `${text.slice(0, 120)}…` : text);
    if (lines.length === 3) break;
  }
  return lines;
}
function misprintNotice(lines, number, subNumber = null) {
  if (!lines.length) return '';
  const written = `제제${number}조${subNumber ? `의${subNumber}` : ''}`;
  return `원문에 "${written}"로 적힌 줄이 있어 조문 여부를 확정하지 못함 — 원문 확인 필요. 해당 줄: ${lines.map(line => `"${line}"`).join(' / ')}`;
}

function headingTitleOf(block) {
  const match = /제\s*\d+\s*조(?:\s*의\s*\d+)?\s*[(（]([^)）\n]*)[)）]/.exec(block.heading || '');
  return match ? match[1].trim() : '';
}

// 인용 1건 판정
function judgeCitation(citation, rec) {
  if (rec?.status === 'sourceunverified') {
    return { status: 'CITATION_SOURCE_UNVERIFIED', symbol: '⚠', note: rec.reason === 'name'
      ? '인용 출처명 확인 필요 — 교내 규정명 오기·약칭, 일반 서술 또는 다른 기관 규정일 수 있음. 정식 명칭을 특정하지 못해 조문은 미검증이며 국가 법령으로 분류하지 않음'
      : '법 조응의 선행 법령을 특정할 수 없음 — 앞 교내 규정의 조문으로 판정하지 않음. 법령명 확인 필요' };
  }
  if (rec?.status === 'externalcandidate') {
    return { status: 'EXTERNAL_LAW', symbol: '⚠', note: '국가 법령으로 보임 — 교내 규정의 정확한 명칭과 일치하지 않아 조문은 미검증. 국가 법령 여부·정식 명칭은 한국법령 MCP로 확인하세요' };
  }
  if (citation.unsupportedReasons?.length) {
    const note = citation.unsupportedReasons.includes('UNBOUND_PARAGRAPH')
      ? '항 인용의 앞 조문을 특정할 수 없음 — 조문 번호와 함께 적어 확인 필요'
      : '별표·서식·호·목·중첩 접미부 또는 지원 범위 밖 번호는 미검증 — 해당 원문 확인 필요';
    return { status: 'UNSUPPORTED_CITATION', symbol: '⚠', note };
  }
  if (citation.selectorUnverified) {
    return { status: 'ARTICLE_SELECTOR_UNVERIFIED', symbol: '⚠', note: '부칙 날짜·조문 선택자를 해석할 수 없음 — 원문 위치 확인 필요' };
  }
  if (!rec || rec.status === 'skipped') {
    return { status: 'RULE_SKIPPED', symbol: '⚠', note: '규정 수 상한 초과로 이번 호출에서는 검증 생략' };
  }
  if (rec.status === 'miss') {
    // 「사립학교법」 제29조 is a national-law citation, not a misspelled rule name.
    if (/(?:법|법률|시행령|시행규칙)$/.test(String(citation.ruleName || '').replace(/\s+/g, ''))) {
      return { status: 'EXTERNAL_LAW', symbol: '⚠', note: '국가 법령으로 보임 — 교내 규정집 검증 대상 아님. 한국법령 MCP로 조문을 확인하세요' };
    }
    return { status: 'RULE_SEARCH_MISS', symbol: '⚠', note: '규정 검색 0건 — 규정명 표기 확인 필요 (미존재 단정 아님)' };
  }
  if (rec.status === 'searcherror') {
    return { status: 'RULE_SEARCH_UNAVAILABLE', symbol: '⚠', note: '일부 또는 전체 규정 검색 요청 실패 — 후보 수집을 완료할 수 없어 규정 동일성은 미검증' };
  }
  if (rec.status === 'latestunavailable') {
    return { status: 'RULE_LATEST_UNAVAILABLE', symbol: '⚠', note: '최신 연혁 확인 실패 — 과거 검색결과로 인용을 판정하지 않음' };
  }
  if (rec.status === 'weak') {
    const names = rec.candidates.map(c => c.title).filter(Boolean).join(', ');
    return { status: 'RULE_AMBIGUOUS', symbol: '⚠', note: `규정 하나를 확정할 수 없음 — 공식 규정명·캠퍼스 확인 필요. 후보: ${names || '없음'}` };
  }
  if (rec.status === 'nocontent') {
    return { status: 'RULE_CONTENT_UNAVAILABLE', symbol: '⚠', note: '규정은 검색되나 본문 조회 실패 — 재시도 필요' };
  }
  if (!citation.article) {
    return { status: 'RULE_EXISTS', symbol: '✓', note: `규정 실존 — ${rec.hit.title} (LAW_ID ${rec.hit.lawId})` };
  }

  const { number, subNumber, supplementary, supplementaryDate, canonical } = citation.article;
  if (!rec.blocks.length) {
    return { status: 'RULE_CONTENT_UNAVAILABLE', symbol: '⚠', note: '조문 구조를 확인할 수 없어 미존재 판정 불가 — 공식 원문 확인 필요' };
  }
  const datedBlocks = supplementaryDate
    ? rec.blocks.filter(b => normalizeArticleSelector(supplementarySelector(b))?.supplementaryDate === supplementaryDate)
    : null;
  let matches = rec.blocks.filter(b => b.number === number && b.subNumber === subNumber);
  matches = supplementary
    ? matches.filter(b => b.supplementary)
    : (matches.some(b => !b.supplementary) ? matches.filter(b => !b.supplementary) : []);
  if (supplementaryDate) {
    matches = matches.filter(b => normalizeArticleSelector(supplementarySelector(b))?.supplementaryDate === supplementaryDate);
  }
  const block = matches[0];

  if (matches.length > 1) {
    return { status: 'ARTICLE_AMBIGUOUS', symbol: '⚠', note: `${canonical}가 ${matches.length}개 존재 — 부칙의 개정일·원문 위치를 특정한 뒤 확인 필요` };
  }

  if (!block) {
    if (supplementaryDate && !datedBlocks.length && rec.blocks.some(b => b.supplementary && !supplementarySelector(b))) {
      return { status: 'ARTICLE_SELECTOR_UNVERIFIED', symbol: '⚠', note: `${canonical} — 원문에 개정일을 확인할 수 없는 부칙이 있어 날짜·조문 실존은 미검증. 부칙 머리와 원문 위치 확인 필요` };
    }
    const rangeNote = supplementaryDate
      ? (datedBlocks.length
        ? `개정일 ${supplementaryDate}의 부칙은 있으나 해당 조문 없음`
        : `개정일 ${supplementaryDate}의 부칙 조문 블록을 확인하지 못함 — 날짜·원문 확인 필요`)
      : supplementary ? '부칙에 해당 조문 없음'
      : (rec.range ? `본칙 존재 범위: 제${rec.range.min}조~제${rec.range.max}조` : '조문 헤더를 찾을 수 없음');
    // Not a fact when the source carries a line that may be this article with its number misprinted.
    const misprinted = misprintedArticleLines(rec.markdown, number, subNumber);
    if (misprinted.length) {
      return { status: 'ARTICLE_MISPRINT_UNVERIFIED', symbol: '⚠', note: `${canonical} — ${misprintNotice(misprinted, number, subNumber)}`, sourceLines: misprinted };
    }
    return { status: 'NOT_FOUND', symbol: '✗', note: `${canonical} 없음 (${rangeNote})` };
  }

  const actualTitle = headingTitleOf(block);
  if (citation.citedTitle && !actualTitle) {
    return { status: 'TITLE_UNVERIFIED', symbol: '⚠', note: `${canonical} 실존하나 원문 제목을 추출할 수 없어 인용 제목은 미검증` };
  }
  if (citation.citedTitle && actualTitle && !titleMatches(citation.citedTitle, actualTitle)) {
    return {
      status: 'CONTENT_MISMATCH', symbol: '⚠', actualTitle,
      note: `${canonical} 실존하나 제목 불일치 — 인용 (${citation.citedTitle}) vs 실제 (${actualTitle})`,
    };
  }
  if (citation.citedTitle && normTitle(citation.citedTitle) !== normTitle(actualTitle)) {
    return {
      status: 'TITLE_SIMILAR', symbol: '⚠', actualTitle,
      note: `${canonical} 실존하나 인용 제목은 유사 표기 — 인용 (${citation.citedTitle}) vs 실제 (${actualTitle}); 의미 일치 확인 필요`,
    };
  }
  if (citation.hang) {
    const paragraphNumbers = paragraphNumbersOf(block.content);
    const maxHang = Math.max(0, ...paragraphNumbers);
    if (maxHang === 0) {
      return {
        status: 'HANG_UNVERIFIED', symbol: '⚠', actualTitle,
        note: `${canonical}${actualTitle ? `(${actualTitle})` : ''} 실존 — 항 표기 없어 제${citation.hang}항은 미검증`,
      };
    }
    if (!paragraphNumbers.includes(citation.hang)) {
      return {
        status: 'HANG_NOT_FOUND', symbol: '✗', actualTitle,
        note: `${canonical} 실존, 제${citation.hang}항 표기 없음 (최대 제${maxHang}항; 확인된 항: ${paragraphNumbers.join(', ')})`,
      };
    }
    return {
      status: 'EXISTS', symbol: '✓', actualTitle,
      note: `${canonical}${actualTitle ? `(${actualTitle})` : ''} 제${citation.hang}항 실존`,
    };
  }
  return { status: 'EXISTS', symbol: '✓', actualTitle, note: `${canonical}${actualTitle ? `(${actualTitle})` : ''} 실존` };
}

// "별표 1", "별표 제2호의3에" — a whole appendix and nothing below it. Rows, items and forms stay unverified.
const APPENDIX_ONLY = /^(별\s*표|별\s*지|서\s*식)\s*(?:제\s*)?(\d+(?:\s*의\s*\d+)?)\s*(?:호)?\s*(?:서\s*식)?\s*(?:에|의|을|를|로|과|와|은|는|및)?$/;
function appendixNumber(citation) {
  if (citation.article || citation.unsupportedReasons.length !== 1 || citation.unsupportedReasons[0] !== 'UNSUPPORTED_DETAIL') return null;
  const match = APPENDIX_ONLY.exec(String(citation.originalRange?.text || '').trim());
  return match && /^별\s*표$/.test(match[1]) ? `별표 ${match[2].replace(/\s/g, '')}` : null;
}

// Confirms only that the original document contains the appendix. A miss is not "없음":
// the appendix may be a separate attachment.
async function checkAppendices(citations, verdicts, recordOf, deps) {
  if (!deps.listAppendices) return;
  const lists = new Map();
  for (const [i, citation] of citations.entries()) {
    const wanted = appendixNumber(citation), rec = recordOf(citation);
    if (!wanted || rec.status !== 'ok' || verdicts[i].status !== 'UNSUPPORTED_CITATION') continue;
    const id = `${rec.hit.lawId}_${rec.hit.historyId}`;
    if (!lists.has(id)) lists.set(id, Promise.resolve().then(() => deps.listAppendices(rec.hit.lawId, rec.hit.historyId)).catch(() => null));
    const list = await lists.get(id);
    if (!list) continue;
    const found = list.filter(item => item.key.replace(/\s/g, '') === wanted.replace(/\s/g, ''));
    if (found.length === 1) verdicts[i] = { status: 'APPENDIX_EXISTS', symbol: '✓', note: `${wanted} 실존 — ${found[0].heading.slice(0, 80)}` };
    else if (!found.length) {
      const names = list.filter(item => item.key.startsWith('별표')).map(item => item.key).join(', ');
      verdicts[i] = { ...verdicts[i], note: `원문 HWP에서 ${wanted}을 확인하지 못함${names ? ` (확인된 별표: ${names})` : ''} — 별도 첨부일 수 있어 원문 확인 필요` };
    }
  }
}

// National-law citations are read from the current law text when a law server is connected.
// deps.inspectLaw({ name, articles }) → { identity, articles:[{ article, status, title, text, truncated }] } or null
async function checkNationalLaws(citations, verdicts, deps, { maxLaws = 6 } = {}) {
  if (!deps.inspectLaw) return;
  const groups = new Map();
  for (const [i, citation] of citations.entries()) {
    if (verdicts[i].status !== 'EXTERNAL_LAW' || !citation.article || citation.article.supplementary) continue;
    const name = nkey(citation.ruleName);
    if (!groups.has(name)) groups.set(name, { name: citation.ruleName, items: [] });
    groups.get(name).items.push(i);
  }
  await Promise.all([...groups.values()].slice(0, maxLaws).map(async group => {
    const articles = [...new Set(group.items.map(i => citations[i].article.canonical))].slice(0, 8);
    let law = null;
    try { law = await deps.inspectLaw({ name: group.name, articles }); } catch { law = null; }
    const identity = law?.identity;
    if (!['current', 'renamed', 'not_found'].includes(identity?.status)) return;
    for (const i of group.items) {
      const citation = citations[i], canonical = citation.article.canonical;
      if (identity.status === 'not_found') {
        verdicts[i] = { status: 'EXTERNAL_LAW_NAME_UNCONFIRMED', symbol: '⚠', note: `현행 법령 목록에 같은 이름이 없음 — 법령명 표기·제명 변경·폐지 확인 필요${identity.similar?.length ? `. 비슷한 이름: ${identity.similar.join(', ')}` : ''}` };
        continue;
      }
      const lawInfo = { name: identity.name, effectiveAt: identity.effectiveAt || null, url: identity.url || null };
      const where = `현행 「${identity.name}」${identity.effectiveAt ? `(${identity.effectiveAt} 시행)` : ''}`;
      const article = law.articles?.find(item => item.article === canonical);
      const renamed = identity.status === 'renamed';
      if (['missing', 'deleted'].includes(article?.status)) {
        // Under a new name the numbering may have moved, so an absent number is not a wrong citation.
        verdicts[i] = { status: 'EXTERNAL_LAW_ARTICLE_NOT_FOUND', symbol: renamed ? '⚠' : '✗', law: lawInfo,
          note: `${where}에서 ${canonical}${article.status === 'deleted' ? '는 삭제된 조문' : ' 없음'}${renamed ? ' — 옛 법령명 인용이라 조문 번호가 바뀌었을 수 있음' : ''}` };
        continue;
      }
      if (article?.status !== 'found') continue;
      const actualTitle = article.title || null;
      const label = `${where} ${canonical}${actualTitle ? `(${actualTitle})` : ''} 실존`;
      const open = [];
      if (renamed) open.push(`옛 법령명 인용, 현행 제명은 「${identity.name}」이라 같은 번호가 같은 내용인지 확인 필요`);
      if (citation.citedTitle && (!actualTitle || normTitle(citation.citedTitle) !== normTitle(actualTitle))) open.push(`인용 제목(${citation.citedTitle})과 실제 제목 확인 필요`);
      if (citation.unsupportedReasons?.length) open.push('호·목은 미검증');
      let missingParagraph = false;
      if (citation.hang) {
        const paragraphs = paragraphNumbersOf(String(article.text || '').replace(/[ \t]*([①-⑳㉑-㉟㊱-㊿])/g, '\n$1'));
        if (!paragraphs.includes(citation.hang)) {
          if (paragraphs.length && !article.truncated && !renamed) missingParagraph = true;
          else open.push(`제${citation.hang}항은 미검증`);
        }
      }
      verdicts[i] = missingParagraph
        ? { status: 'EXTERNAL_LAW_HANG_NOT_FOUND', symbol: '✗', actualTitle, law: lawInfo, note: `${label}, 제${citation.hang}항 표기 없음` }
        : { status: open.length ? 'EXTERNAL_LAW_REVIEW' : 'EXTERNAL_LAW_EXISTS', symbol: open.length ? '⚠' : '✓', actualTitle, law: lawInfo,
          note: label.replace(/ 실존$/, citation.hang && !open.length ? ` 제${citation.hang}항 실존` : ' 실존') + (open.length ? ` — ${open.join('; ')}` : '') };
    }
  }));
}

// 메인: 텍스트 전체 검증
// deps: { searchRule(query)→{hits}, getRuleMarkdown(lawId,historyId)→markdown, resolveLatest(lawId)→historyId,
//         listRuleTitles()→현행 제목 배열(선택) }
async function verifyRuleCitations(text, deps, options = {}) {
  const maxCitations = options.maxCitations || 40;
  const maxRules = options.maxRules || 8;
  // Titles are needed only to read '및'/'또는' inside a title; without them the name is
  // cut there as before, which leaves the citation to be checked (⚠), never passed.
  let knownTitles = [];
  if (deps.listRuleTitles && CONNECTOR.test(String(text || ''))) {
    try { knownTitles = await deps.listRuleTitles(); } catch (e) { knownTitles = []; }
  }
  const extracted = extractRuleCitations(text, { knownTitles });
  const citations = extracted.citations.slice(0, maxCitations);
  const truncatedCitations = extracted.citations.length - citations.length;

  const uniqueKeys = [...new Set(citations.map(c => nkey(c.ruleName)))];
  const activeKeys = uniqueKeys.slice(0, maxRules);
  const skippedRules = uniqueKeys.length - activeKeys.length;

  const ruleCache = new Map();
  for (const key of activeKeys) {
    const displayName = citations.find(c => nkey(c.ruleName) === key).ruleName;
    const sameName = citations.filter(c => nkey(c.ruleName) === key);
    ruleCache.set(key, await resolveRule(displayName, deps, {
      exactName: sameName.some(c => c.exactName),
      sourceUnverified: sameName.every(c => c.sourceUnverified),
    }));
  }

  const recordOf = citation => ruleCache.get(nkey(citation.ruleName)) || { status: 'skipped' };
  const verdicts = citations.map(citation => judgeCitation(citation, recordOf(citation)));
  await Promise.all([checkAppendices(citations, verdicts, recordOf, deps), checkNationalLaws(citations, verdicts, deps)]);

  const results = citations.map((citation, index) => {
    const rec = recordOf(citation), verdict = verdicts[index];
    return {
      raw: citation.raw,
      originalRange: citation.originalRange,
      parsedRange: citation.parsedRange,
      unsupportedReasons: citation.unsupportedReasons,
      ruleName: citation.ruleName,
      article: citation.article ? citation.article.canonical : null,
      hang: citation.hang,
      inheritedArticle: !!citation.inheritedArticle,
      citedTitle: citation.citedTitle,
      actualTitle: verdict.actualTitle || null,
      ...(rec.futureNotice?{futureEditionNotice:rec.futureNotice}:{}),
      status: verdict.status,
      symbol: verdict.symbol,
      note: verdict.note,
      ...(verdict.law ? { law: verdict.law } : {}),
      ...(verdict.sourceLines ? { sourceLines: verdict.sourceLines } : {}),
      rule: rec.status === 'ok' || rec.status === 'nocontent'
        ? { lawId: rec.hit.lawId, historyId: rec.hit.historyId, title: rec.hit.title, revisedAt: rec.hit.revisedAt || '' }
        : null,
    };
  });

  // exists는 '조문 실존' 기준 집계 — 제목·항의 확인이 필요한 인용도
  // exists와 needsReview 양쪽에 계수되므로 세 항목 합이 total을 넘을 수 있다.
  // (HANG_NOT_FOUND는 인용된 항 자체가 없으므로 notFound에만 계수)
  const ARTICLE_EXISTS = new Set(['EXISTS', 'RULE_EXISTS', 'CONTENT_MISMATCH', 'TITLE_SIMILAR', 'TITLE_UNVERIFIED', 'HANG_UNVERIFIED', 'APPENDIX_EXISTS', 'EXTERNAL_LAW_EXISTS', 'EXTERNAL_LAW_REVIEW']);
  const summary = {
    verified: results.filter(r => ['APPENDIX_EXISTS', 'EXTERNAL_LAW_EXISTS'].includes(r.status) || (['EXISTS', 'RULE_EXISTS'].includes(r.status) && !r.unsupportedReasons.length)).length,
    exists: results.filter(r => ARTICLE_EXISTS.has(r.status)).length,
    notFound: results.filter(r => r.symbol === '✗').length,
    needsReview: results.filter(r => r.symbol === '⚠').length,
    total: results.length,
    floating: extracted.floating.length,
  };

  const rules = [...ruleCache.entries()].map(([key, rec]) => ({
    key,
    status: rec.status,
    ...(rec.hit ? { lawId: rec.hit.lawId, historyId: rec.hit.historyId, title: rec.hit.title, revisedAt: rec.hit.revisedAt || '' } : {}),
    ...(rec.candidates ? { candidates: rec.candidates.map(c => ({ lawId: c.lawId, title: c.title })) } : {}),
  }));

  // ── 사람용 보고서 ──
  const mismatchCount = results.filter(r => r.status === 'CONTENT_MISMATCH').length;
  let out = `# 규정 인용 검증 — 총 ${summary.total}건: 조문 실존 ${summary.exists}` +
    `${mismatchCount ? ` (제목 불일치 ${mismatchCount} 포함)` : ''}` +
    ` · ✗ 미존재 ${summary.notFound} · ⚠ 확인필요 ${summary.needsReview}\n\n`;
  for (const r of results) {
    out += `${r.symbol}${r.futureEditionNotice?` [${r.futureEditionNotice.status==='not_yet_effective'?'시행 전 판본':'시행일 확인 필요'}]`:""} ${r.raw} — ${r.note}\n`;
  }
  if (extracted.floating.length) {
    const shown = extracted.floating.slice(0, 5);
    out += `\n규정명 미상 조문 인용 ${extracted.floating.length}건 (문서 자체 조항이거나 문단 밖 규정 지칭일 수 있음):\n`;
    shown.forEach(f => { out += `  ⚠ ${f.raw} — ${f.reason}\n`; });
    if (extracted.floating.length > shown.length) out += `  …외 ${extracted.floating.length - shown.length}건\n`;
  }
  if (truncatedCitations > 0) out += `\n(인용 상한 ${maxCitations}건 초과 — ${truncatedCitations}건 미검증)\n`;
  if (skippedRules > 0) out += `(규정 상한 ${maxRules}건 초과 — ${skippedRules}개 규정 검증 생략)\n`;
  out += `\n> 검증 기준: 각 규정의 최신 개정본${results.some(r => r.law) ? '과 현행 법령 조문' : ''}. ⚠(확인필요)는 통과가 아닙니다 — 검증 미가동을 통과로 읽지 마세요.`;

  return {
    text: formatFutureEditionNotices([...ruleCache.values()].map(r=>r.futureNotice).filter(Boolean)) + out,
    summary,
    citations: results,
    floating: extracted.floating,
    rules,
    truncated: { citations: truncatedCitations, rules: skippedRules },
  };
}

module.exports = {
  isAnnotationParen,
  extractRuleCitations,
  verifyRuleCitations,
  misprintedArticleLines,
  misprintNotice,
  titleMatches,
  maxHangOf,
  paragraphNumbersOf,
  judgeCitation,
  resolveRule,
};

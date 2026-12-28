'use strict';

// Explicit citations inside rule text: other Dongguk rules and national laws.
// An extracted citation shows that the text names a source. It does not show
// that the source applies to a given case.
const QUOTED = /[「『]([^」』\n]{2,60})[」』]/g;
const NOT_A_RULE = /^(?:별표|별지|서식|별첨|붙임|부록)/;
const ARTICLE_AFTER = /^\s*(?:\([^)\n]{0,60}\)\s*)?(?:에서\s*|의\s*)?(?=제\s*\d+\s*조)/;
// One cited article: 제N조(의M)(제K항)(제L호). 항 is kept; 호·목 are consumed only.
const ARTICLE_ITEM = /^제\s*(\d+)\s*조(?:\s*의\s*(\d+))?(?:\s*(?:제\s*)?(\d+)\s*항)?(?:\s*제\s*\d+\s*호(?:\s*[가-하]목)?)?/;
// "제29조, 제31조 및 제32조의2" lists belong to the law named before them.
const ARTICLE_SEPARATOR = /^\s*(?:까지)?\s*(?:,|ㆍ|·|및|또는|내지|부터|와|과)\s*(?=제\s*\d+\s*조)/;
// "제1항부터 제3항까지 및 제7항", "제1호·제6호 또는 제10호": the rest of one article's detail.
const NEXT_PARAGRAPH = /^\s*(부터|내지|[,ㆍ·]|및|또는|와|과)\s*제\s*(\d+)\s*항(?:\s*까지)?/;
const NEXT_ITEMS = /^(?:\s*(?:까지)?\s*(?:부터|내지|[,ㆍ·]|및|또는|와|과)?\s*제\s*\d+\s*호(?:\s*의\s*\d+)?(?:\s*[가-하]목)?)+(?:\s*까지)?/;
const ARTICLE_RANGE = /^\s*(?:부터|내지)\s*(?=제\s*\d+\s*조)/;
const LISTED_TITLE = /^\s*\([^()\n]{1,40}\)(?=\s*(?:까지)?\s*(?:,|ㆍ|·|및|또는|내지|부터|와|과)\s*제\s*\d+\s*조)/;
const MAX_PARAGRAPH_SPAN = 30;
const UNQUOTED_LAW = /([가-힣A-Za-z0-9·ㆍ]{0,30}(?:법률|법))((?:\s?시행령|\s?시행규칙)?)\s*(?=(?:\(\s*이하[^)\n]{1,60}\)\s*)?제\s*\d+\s*조)/g;
// "지방공무원 임용령 제33조", "…에 관한 규정 제25조": national decrees not named …법·시행령.
// A school rule or an ordinary word can look the same, so these always need confirmation.
const UNQUOTED_DECREE = /([가-힣A-Za-z0-9·ㆍ]{1,30}령|규정|규칙)[ \t]*(?=제\s*\d+\s*조)/g;
const NOT_A_DECREE = /(?:^영|시행령|법령|명령|훈령|발령|사령|수령|연령|요령|강령|본령|점령|전령|구령|대령|소령|중령|통령|영령|유령|부령)$/;
// "학생군사교육실시령(대통령령 제20740호)": the promulgation number marks a national law.
const PROMULGATED = /([가-힣A-Za-z0-9·ㆍ]{1,30})[ \t]*\([ \t]*(?:법률|대통령령|총리령|[가-힣]{2,10}부령)[ \t]*제[ \t]*\d+[ \t]*호[^)\n]{0,40}\)/g;
const ANAPHORA = /(?:동\s?법|같은\s?법)((?:\s?시행령|\s?시행규칙)?)\s*(?=제\s*\d+\s*조)/g;
// [1] "이 조에서" limits the short name to its own article. [2] the short name.
const ABBREVIATION = /^\s*\(\s*이하\s*(이\s*조\s*에서(?:는)?\s*)?["“”'‘’]\s*([^"“”'‘’\n]{1,20}?)\s*["“”'‘’]\s*(?:이)?라(?:고)?\s*(?:한다|함|칭한다|칭함)\.?\s*\)/;
// Any "이하 … "X"이라 한다". One that cannot be tied to a name still ends the earlier meaning of X.
const ANY_DEFINITION = /이하\s*([^()\n]{1,80}?)(\)|(?:이)?라(?:고)?\s*(?:한다|함|칭))/g;
const MARKED_WORD = /["“”'‘’]\s*([^"“”'‘’\n]{1,20}?)\s*["“”'‘’]/g;
// "사립학교법(이하 …", "동법 시행령(이하 …": a short name defined without 낫표.
const DEFINED_UNQUOTED = /(?:(?:동|같은)\s?법\s?(시행령|시행규칙)|([가-힣A-Za-z0-9·ㆍ]{0,30}(?:법률|법))((?:\s?시행령|\s?시행규칙)?))(?=\s*\(\s*이하\s*(?:이\s*조\s*에서(?:는)?\s*)?["“”'‘’])/g;
// A law name between “ ” or " ".
const NAME_IN_QUOTES = /^[가-힣A-Za-z0-9·ㆍ][가-힣A-Za-z0-9·ㆍ ]{1,59}$/;
const DECREE_AFTER_QUOTE = /^\s*(시행령|시행규칙)(?=\s*(?:\(\s*이하|제\s*\d+\s*조))/;
const UNNUMBERED_ANAPHORA = /(?:동|같은)\s?법\s?(시행령|시행규칙)(?!\s*제\s*\d+\s*조)/g;
// 「동 법 시행령」, "같은 법": the marks hold a back-reference, not a title. A doubled 시행령 is the rule's own typo.
const QUOTED_BACK_REFERENCE = /(?<!이하\s*(?:이\s*조\s*에서(?:는)?\s*)?)[「『"“'‘]((?:동|같은)\s?법)(?:\s*(시행령|시행규칙))?(?:\s*(?:시행령|시행규칙))*[」』"”'’](?!\s*이?(?:라|란))/g;
const SAME_ARTICLE = /(?:동|같은)\s?조\s*제\s*(\d+)\s*항/g;
const LAW_WORD = /[가-힣A-Za-z0-9·ㆍ]{1,30}(?:법률|법)(?![가-힣])|[가-힣A-Za-z0-9·ㆍ]{1,30}(?:법률|법)(?=(?:에|에서|에는|의|을|를|은|이|과|와|상|상의)(?![가-힣]))/g;
// A law name between the last law found and a back-reference: also "고등교육법시행령", "고등교육법이나".
const LAW_BETWEEN = /([가-힣A-Za-z0-9·ㆍ]{0,30}(?:법률|법))(?=시행령|시행규칙|(?:에|에서|에는|의|을|를|은|이|이나|과|와|상|상의)?(?![가-힣]))/g;
// An article right after a closing mark whose opening mark could not be paired.
const QUOTED_LEFTOVER = /([가-힣A-Za-z0-9·ㆍ]{1,30}(?:법률|법)(?:\s?(?:시행령|시행규칙))?)\s*["”’']\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?)/g;
const LAW_LIST = /(?:법|법률|시행령|시행규칙)\s*(?:및|또는|과|와|,|ㆍ|·)\s/;
// Law words left without a law after every pass.
const LEFTOVER = /(?<![가-힣A-Za-z0-9])((?:동|같은|이|본)?(?:법률|법)(?:\s?시행령|\s?시행규칙)?|영|시행령|시행규칙)["”'’」』]?\s*(제\s*\d+\s*조(?:\s*의\s*\d+)?)/g;
// A short name is linked only after one of these. Anything else ("학칙 시행규칙",
// "근로 기준 법") may be another name, and a wrong link is worse than a reported gap.
const LINKING_WORD = /(?:["”’)]란|이란|은|는|이|가|을|를|에|서|에게|로|까지|부터|와|과|도|만|및|또는|혹은|또한|다만|경우|때|따라|따른|의한|인한|의해|위해|하여|하고|하며|하되|거나|면)$/;
// School rules are also called 시행규칙·규칙, and nouns such as 평가, 제도, 근로, 학과
// end like a particle ("교원업적평가 시행규칙"). Only endings no noun shares count there.
const SCHOOL_RULE_WORD = /(?:규칙|규정|세칙|지침|기준)$/;
const PLAIN_LINKING_WORD = /(?:은|는|을|를|에|에서|에게|까지|부터|및|또는|혹은|또한|다만|경우|때|따라|따른|의한|인한|의해|위해|하여|하고|하며|하되|거나)$/;
const NOUN_ENDING = /(?:평가|국가|인가|허가|휴가|단가|원가|도로|근로|진로|경로|제도|한도|연도|년도|용도|지도|정도|(?<!대)학과|교과|결과|성과|효과|문서|부서|도서|순서|질서)$/;
const LINKING_MARK = /[.,:;()[\]·ㆍ\-①-⑳>※○●•*]$/;
const POINTING_WORD = /^(?:이|그|본|해당|같은|동|다른|관계|관련)$/;
const ANY_ARTICLE = /제\s*(\d+)\s*조(?:\s*의\s*(\d+))?/g;
const LAW_SUFFIX = /(?:법|법률|시행령|시행규칙)$/;
const EXTERNAL_CANDIDATE_SUFFIX = /(?:규칙|규정|고시|훈령|예규|기준|지침|조례)$/;
// "동법", "같은 법" refer back to an earlier name; words such as 방법 are not laws.
const LAW_STOP = /^(?:동법|이법|본법|같은법|해당법|관련법|관계법|방법|기법|용법|요법|수법|문법|편법|위법|적법|불법|합법)(?:시행령|시행규칙)?$/;
// "평가방법 제5조", "처리기법 제2조": compound nouns that end in 법 but name no law.
const NOT_A_LAW_TAIL = /(?:방법|기법|요법|수법|문법|용법|편법|위법|적법|불법|합법|해법|화법|작법|비법|어법)$/;
// Unquoted names written with spaces: only the last word reaches the pattern above.
const GENERIC_LAW_TAIL = /^(?:보장법|특별법|특례법|기본법|촉진법|지원법|진흥법|육성법|관리법|보호법|연금법|조치법|설치법|임대차보호법)$/;
// Official names whose last word alone reads as another law: the part before it, in order.
const JOINED_LAW_HEADS = { 노동관계조정법: ['노동조합', '및'] };
const NAME_WORD = /^[가-힣A-Za-z0-9·ㆍ]+$/;
const NAME_BOUNDARY = /^(?:이|그|본|및|또는|다만|또한|경우|때)$|(?:따라|따른|의하여|의한|의거|하여|하며|하고|한다|에는|에서는|으로서|로서|이나|거나)$/;
const MAX_NAME_WORDS = 8;
// Ordinary technique/language nouns, not aliases such as 사학법/세법.
const ORDINARY_NOUN = /^(?:(?:한글)?맞춤법|(?:불교)?수행법|교수법|학습법|공부법|표기법|독서법|계산법|호흡법|명상법|조리법|사용법|운용법|분석법|측정법)$/;

// Raise this when the citations read from the same text change: a stored link index is then rebuilt.
const EXTRACTOR_VERSION = 3;

function normalizeName(value) {
  return String(value || '').replace(/[\s·ㆍ‧•・.]/g, '');
}

function articleLabel(number, subNumber) {
  return number ? `제${Number(number)}조${subNumber ? `의${Number(subNumber)}` : ''}` : null;
}

function contextOf(text, start, end) {
  const from = Math.max(0, start - 30), to = Math.min(text.length, end + 40);
  return `${from > 0 ? '…' : ''}${text.slice(from, to).replace(/\s+/g, ' ').trim()}${to < text.length ? '…' : ''}`;
}

function createResolver(catalog, self = {}) {
  const byName = new Map();
  for (const rule of catalog || []) {
    const key = normalizeName(rule.title);
    // Two rules with the same normalized title cannot be told apart by name.
    byName.set(key, byName.has(key) ? null : rule);
  }
  const selfName = normalizeName(self.title);
  const titles = [...byName.keys()].sort((a, b) => b.length - a.length);

  function classify(name, quoted) {
    const key = normalizeName(name);
    if (selfName && key === selfName) return { scope: 'same_rule', target: { lawId: self.lawId || null, title: self.title }, resolutionStatus: 'exact_title' };
    if (byName.has(key)) {
      const rule = byName.get(key);
      if (!rule) return { scope: 'unresolved', target: { name }, resolutionStatus: 'ambiguous_title' };
      return { scope: 'dongguk_rule', target: { lawId: rule.lawId, title: rule.title }, resolutionStatus: 'exact_title' };
    }
    if (LAW_SUFFIX.test(key)) return { scope: 'external_law', target: { lawName: name.trim() }, resolutionStatus: quoted ? 'quoted_name' : 'name_heuristic' };
    return {
      scope: 'unresolved', target: { name: name.trim() },
      resolutionStatus: 'not_in_current_catalog',
      ...(quoted && EXTERNAL_CANDIDATE_SUFFIX.test(key) ? { externalCandidate: true } : {}),
    };
  }

  // Longest current rule title that ends right before an unquoted "제N조".
  function titleEndingAt(prefix) {
    const tail = normalizeName(prefix.slice(-60));
    return titles.find(title => title.length >= 3 && tail.endsWith(title)) || null;
  }

  return { classify, titleEndingAt, ruleByKey: key => byName.get(key) };
}

// The 항 and 호 that follow a cited article. `paragraphs` appears when more than one 항 is cited.
function readParagraphs(tail, firstParagraph) {
  let consumed = 0;
  const eat = pattern => {
    const part = pattern.exec(tail.slice(consumed));
    if (part) consumed += part[0].length;
    return part;
  };
  eat(NEXT_ITEMS);
  if (!firstParagraph) return { consumed };
  const numbers = [Number(firstParagraph)];
  for (let next; (next = eat(NEXT_PARAGRAPH)); eat(NEXT_ITEMS)) {
    const last = numbers[numbers.length - 1], number = Number(next[2]);
    if (/부터|내지/.test(next[1]) && number - last <= MAX_PARAGRAPH_SPAN) for (let k = last + 1; k < number; k++) numbers.push(k);
    numbers.push(number);
  }
  return { consumed, ...(numbers.length > 1 ? { paragraphs: [...new Set(numbers)].map(number => `제${number}항`) } : {}) };
}

// Articles listed right after a name: [{ article, paragraph, paragraphs?, articleRange? }]
// and the text length consumed. `paragraphs` appears when more than one 항 is cited.
function readArticles(tail) {
  const articles = [];
  let consumed = 0, rangeStart = null;
  const eat = pattern => {
    const part = pattern.exec(tail.slice(consumed));
    if (part) consumed += part[0].length;
    return part;
  };
  for (;;) {
    const item = eat(ARTICLE_ITEM);
    if (!item) break;
    const entry = { article: articleLabel(item[1], item[2]), paragraph: item[3] ? `제${Number(item[3])}항` : null };
    if (rangeStart && Number(item[1]) >= rangeStart.number) {
      // Articles in between are not listed: 가지조문 such as 제43조의2 cannot be known here.
      entry.articleRange = rangeStart.entry.articleRange = { from: rangeStart.entry.article, to: entry.article };
    }
    articles.push(entry);
    const rest = readParagraphs(tail.slice(consumed), item[3]);
    consumed += rest.consumed;
    if (rest.paragraphs) entry.paragraphs = rest.paragraphs;
    // "제55조(복무) 및 제56조": a title between two listed articles.
    eat(LISTED_TITLE);
    rangeStart = ARTICLE_RANGE.test(tail.slice(consumed)) ? { entry, number: Number(item[1]) } : null;
    const separator = ARTICLE_SEPARATOR.exec(tail.slice(consumed));
    if (!separator) break;
    consumed += separator[0].length;
  }
  return { articles, consumed };
}

// "근로자퇴직급여 보장법", "국가를 당사자로 하는 계약에 관한 법률": the words before
// the last one are part of the name. The result is a best guess; a caller that can
// reach a law server should confirm it against the official name.
function extendLawName(source, start, base, acrossAnd = false) {
  const words = source.slice(Math.max(0, start - 90), start).split('\n').pop().split(/[ \t]+/).filter(Boolean);
  // Nothing precedes on this line, or the base is glued to the previous character.
  if (!words.length || !/[ \t]$/.test(source.slice(0, start))) return { name: base, start };
  // "노동조합 및 노동관계조정법": the name itself holds 및, which otherwise ends a name.
  const heads = Object.hasOwn(JOINED_LAW_HEADS, base) ? JOINED_LAW_HEADS[base] : null;
  if (heads && heads.every((head, i) => words[words.length - heads.length + i] === head)) {
    const from = source.lastIndexOf(heads[0], start - 1);
    return { name: `${heads.join(' ')} ${base}`, start: from, extended: true };
  }
  const previous = words[words.length - 1];
  const bare = base === '법률' || base === '법' || base === '규정' || base === '규칙';
  const wide = bare || /(?:관한|위한|대한)$/.test(previous);
  if (!wide && !GENERIC_LAW_TAIL.test(base) && !/령$/.test(base)) return { name: base, start };
  const taken = [];
  for (let i = words.length - 1; i >= 0 && taken.length < (wide ? MAX_NAME_WORDS : 1); i--) {
    // Only a conjunction inside a bounded '…에 관한 법률' candidate may be
    // crossed. Ordinary sentence conjunctions remain boundaries, as do another
    // law's name on the left. The widened candidate still needs official matching.
    const internalAnd = acrossAnd && words[i] === '및' && /^(?:법률|규정|규칙)$/.test(base) &&
      taken.some(word => /^(?:관한|위한|대한)$/.test(word)) && taken.length + 1 < MAX_NAME_WORDS &&
      i > 0 && NAME_WORD.test(words[i - 1]) && !NAME_BOUNDARY.test(words[i - 1]) && !LAW_SUFFIX.test(words[i - 1]);
    if (!NAME_WORD.test(words[i]) || (NAME_BOUNDARY.test(words[i]) && !internalAnd)) break;
    taken.unshift(words[i]);
  }
  if (!taken.length) return { name: bare ? null : base, start };
  const prefix = taken.join(' ');
  const from = source.lastIndexOf(taken[0], start - 1 - (prefix.length - taken[0].length));
  return { name: `${prefix} ${base}`, start: from >= 0 ? from : start, extended: true };
}

const isLawShaped = name => {
  const key = normalizeName(name);
  return key.length > 1 && LAW_SUFFIX.test(key) && !/^(?:법률|그법|(?:법|법률)?(?:시행령|시행규칙))$/.test(key) &&
    !LAW_STOP.test(key) && !ORDINARY_NOUN.test(key) && !NOT_A_LAW_TAIL.test(key.replace(/(?:시행령|시행규칙)$/, ''));
};
const baseLawName = name => name.replace(/\s?(?:시행령|시행규칙)$/, '');
// Text inside “ ” or " ", paired within one line: [start, end of the closing mark, text].
function doubleQuoted(source) {
  const pairs = [];
  let open = -1;
  for (const { 0: mark, index } of source.matchAll(/["“”\n]/g)) {
    if (mark === '\n') open = -1;
    else if (mark === '“' || (mark === '"' && open < 0)) open = index;
    else if (open >= 0) { pairs.push([open, index + 1, source.slice(open + 1, index).trim()]); open = -1; }
  }
  return pairs;
}
const wordBefore = (source, at) => source.slice(Math.max(0, at - 40), at).split('\n').pop().trim().split(/\s+/).pop() || '';

// What the text right before a short name says about it.
//  part      not the short name: glued to another word, or owned by the law named before it
//  ambiguous may be another name; reported, never linked
//  link      reads as the defined short name
function shortNameContext(source, at, short, isShortName) {
  const line = source.slice(Math.max(0, at - 40), at).split('\n').pop();
  if (/[가-힣A-Za-z0-9]$/.test(line)) return 'part';
  const word = wordBefore(source, at);
  if (/(?:법|법률)$/.test(word) || /[」』”"’']$/.test(word)) return 'part';
  // "「근로기준법」과 시행령 제5조" may mean that law's decree.
  const joined = /([가-힣]*(?:법|법률)|[」』])\s*(?:과|와|및|의)\s*$/.exec(line);
  if (joined && !isShortName(joined[1])) return 'ambiguous';
  if (!word || LINKING_MARK.test(word)) return 'link';
  return (SCHOOL_RULE_WORD.test(short) ? PLAIN_LINKING_WORD : LINKING_WORD).test(word) && !POINTING_WORD.test(word) && !NOUN_ENDING.test(word) && word !== '가' ? 'link' : 'ambiguous';
}

// The 항 of the rule article a position falls in: "① …" at the start of a line. null when it has none.
function paragraphAt(source, position) {
  let found = null;
  for (const mark of source.matchAll(/(?:^|\n)[ \t]*([①-⑳])/g)) {
    if (mark.index + mark[0].length > position) break;
    found = mark[1].charCodeAt(0) - 0x2460 + 1;
  }
  return found;
}

// One block of text. `inherited` holds short names defined earlier in the same rule.
// `gaps` are citations that name an article but could not be tied to a law.
function readReferences(text, resolver, { includeUnnumberedLaws = false, inherited = [], positions = false } = {}) {
  const original = String(text || ''), quotedBacks = new Map();
  // The marks around a back-reference become spaces of the same length, so that it is read with
  // the unquoted ones, after every name that can stand before it.
  const source = original.replace(QUOTED_BACK_REFERENCE, (whole, law, decree, at) => {
    const read = `${law}${decree ? ` ${decree}` : ''}`;
    quotedBacks.set(at + whole.length - read.length, at);
    return read.padStart(whole.length);
  });
  const found = [];
  const taken = [];
  const definitions = [];
  const ambiguous = [];
  const schoolRules = [];
  // Inherited names come first, so the latest definition before a position wins.
  const abbreviations = inherited.map(item => ({ ...item, definedAt: -1 }));
  const define = item => { abbreviations.push(item); definitions.push(item); };
  const definitionAt = (short, at) => abbreviations.filter(x => x.short === short && x.definedAt <= at).sort((x, y) => x.definedAt - y.definedAt).pop();
  const overlaps = (start, end) => taken.some(([a, b]) => start < b && end > a);
  const push = (start, end, name, articles, quoted, forced) => {
    const resolved = forced || resolver.classify(name, quoted);
    const list = articles.length ? articles : [{ article: null, paragraph: null }];
    for (const { article, paragraph, paragraphs, articleRange } of list) {
      found.push({
        citationText: contextOf(original, start, end),
        name: name.trim(), article, ...(paragraph ? { paragraph } : {}), ...(paragraphs ? { paragraphs } : {}),
        ...(articleRange ? { articleRange } : {}), position: start, end,
        ...resolved,
        target: { ...resolved.target, ...(article ? { article } : {}) },
      });
    }
    taken.push([start, end]);
    return resolved;
  };
  // The nearest law named before `at`, whichever pass found it.
  const nearestLaw = at => found.filter(item => item.position < at && (item.scope === 'external_law' || item.nameVerificationRequired)).sort((x, y) => x.position - y.position).pop();
  // The law a back-reference stands for. A name may not be read yet, or may be left out because it
  // has no article number: look for one after the nearest law already found.
  const lawBefore = at => {
    const known = nearestLaw(at), from = known ? known.end : 0, between = source.slice(from, at);
    const named = [...between.matchAll(LAW_BETWEEN)].filter(x => {
      const start = from + x.index;
      return (isLawShaped(x[1]) || (x[1] === '법률' && /(?:관한|위한|대한)[ \t]+$/.test(source.slice(0, start).slice(-6)))) &&
        !/\(\s*이하[^()\n]*$/.test(source.slice(Math.max(0, start - 40), start)) && !overlaps(start, start + x[1].length);
    }).pop();
    const nearer = named && extendLawName(source, from + named.index, named[1]);
    // "법 제3조와 동법 시행령": the short name cited last, when it is not read yet.
    let short = null;
    for (const item of new Set(abbreviations.map(x => x.short))) {
      const index = between.search(new RegExp(`(?<![가-힣A-Za-z0-9])${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*제\\s*\\d+\\s*조(?![\\s\\S]*(?<![가-힣A-Za-z0-9])${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*제)`));
      if (index < 0 || overlaps(from + index, from + index + item.length) || (short && index < short.index)) continue;
      // "규정 제3조" of a school rule does not stand between a law and "동법".
      if (/(?:법|법률|영|시행령|시행규칙)$/.test(item) || definitionAt(item, from + index)?.law) short = { item, index };
    }
    if (short && (!nearer?.name || short.index > named.index)) {
      const defined = definitionAt(short.item, from + short.index);
      return defined?.law ? { name: defined.name, nameExtended: defined.resolved.nameExtended } : null;
    }
    return nearer?.name ? { name: nearer.name, nameExtended: nearer.extended } : known;
  };
  // The name a back-reference ("동법", "같은 법 시행령") stands for.
  const backReference = (at, suffix, antecedent = lawBefore(at)) => {
    if (!antecedent) return null;
    const base = baseLawName(antecedent.name);
    const name = suffix ? `${base} ${suffix}` : base;
    const candidateBase = antecedent.nameCandidate?.replace(/\s?(?:시행령|시행규칙)$/, '');
    return { name, forced: { scope: antecedent.nameVerificationRequired ? 'unresolved' : 'external_law', target: antecedent.nameVerificationRequired ? {name} : { lawName: name }, resolutionStatus: 'anaphora',
      ...(antecedent.nameVerificationRequired ? {nameVerificationRequired:true} : {}),
      ...(antecedent.nameExtended ? { nameExtended: true } : {}),
      ...(candidateBase ? { nameCandidate: suffix ? `${candidateBase} ${suffix}` : candidateBase } : {}),
    } };
  };
  // Articles that follow position `at`, after an optional "(이하 …)" or "의".
  const articlesAfter = at => {
    const lead = ARTICLE_AFTER.exec(source.slice(at, at + 200));
    if (!lead) return { articles: [], end: at };
    const from = at + lead[0].length;
    let { articles, consumed } = readArticles(source.slice(from, from + 200));
    // A list that fills the window may go on.
    if (consumed > 150) ({ articles, consumed } = readArticles(source.slice(from, from + 2000)));
    return { articles, end: at + lead[0].length + consumed };
  };

  let match;
  QUOTED.lastIndex = 0;
  while ((match = QUOTED.exec(source)) !== null) {
    let name = match[1].trim();
    if (NOT_A_RULE.test(name)) continue;
    let after = match.index + match[0].length;
    // 「…에 관한 법률」 시행령 제5조: that law's decree, not a short name defined elsewhere.
    const decree = /(?:법|법률)$/.test(normalizeName(name)) && DECREE_AFTER_QUOTE.exec(source.slice(after, after + 40));
    if (decree) { name = `${name} ${decree[1]}`; after += decree[0].length; }
    const { articles, end } = articlesAfter(after);
    const resolved = push(match.index, end, name, articles, true);
    const abbreviation = ABBREVIATION.exec(source.slice(after, after + 60));
    // A school rule that takes over a short name ends the law's use of it.
    if (abbreviation) define({ short: abbreviation[2].trim(), name, resolved, definedAt: after, local: Boolean(abbreviation[1]), law: resolved.scope === 'external_law' || Boolean(resolved.externalCandidate) });
  }

  for (const [start, after, name] of doubleQuoted(source)) {
    // The marks of a definition: (이하 "법"이라 한다), "교원"이란.
    if (!NAME_IN_QUOTES.test(name) && !abbreviations.some(x => x.short === name)) continue;
    if (/이하\s*(?:이\s*조\s*에서(?:는)?\s*)?$/.test(source.slice(Math.max(0, start - 12), start)) || /^\s*(?:이)?(?:라|란)/.test(source.slice(after, after + 4))) continue;
    const { articles, end } = articlesAfter(after);
    if (overlaps(start, end)) continue;
    const short = articles.length ? definitionAt(name, start) : null;
    if (short?.law) { push(start, end, short.name, articles, false, { ...short.resolved, resolutionStatus: short.definedAt < 0 ? 'inherited_abbreviation' : 'defined_abbreviation' }); continue; }
    const abbreviation = ABBREVIATION.exec(source.slice(after, after + 60));
    if (!isLawShaped(name) || LAW_LIST.test(name) || (!articles.length && !abbreviation && !includeUnnumberedLaws)) continue;
    const classified = resolver.classify(name, true);
    // Without an article number or a definition the name is only a mention until it is verified.
    const resolved = push(start, end, name, articles, true, articles.length || abbreviation || classified.scope !== 'external_law' ? undefined
      : { scope: 'unresolved', target: { name }, resolutionStatus: 'law_name_needs_review', nameVerificationRequired: true });
    if (abbreviation) define({ short: abbreviation[2].trim(), name, resolved, definedAt: after, local: Boolean(abbreviation[1]), law: resolved.scope === 'external_law' });
  }

  DEFINED_UNQUOTED.lastIndex = 0;
  while ((match = DEFINED_UNQUOTED.exec(source)) !== null) {
    const after = match.index + match[0].length;
    const abbreviation = ABBREVIATION.exec(source.slice(after, after + 60));
    if (!abbreviation || overlaps(match.index, after)) continue;
    let name, start = match.index, forced;
    if (match[1]) {
      const antecedent = lawBefore(match.index);
      if (!antecedent) continue;
      name = `${baseLawName(antecedent.name)} ${match[1]}`;
      forced = { scope: 'external_law', target: { lawName: name }, resolutionStatus: 'anaphora', ...(antecedent.nameExtended ? { nameExtended: true } : {}) };
    } else {
      const key = normalizeName(match[2]);
      if (/^(?:법|법률)$/.test(key) && !/(?:관한|위한|대한)[ \t]+$/.test(source.slice(Math.max(0, match.index - 6), match.index))) continue;
      if (LAW_STOP.test(key) || NOT_A_LAW_TAIL.test(key) || ORDINARY_NOUN.test(key)) continue;
      const extended = extendLawName(source, match.index, match[2]);
      if (!extended.name || overlaps(extended.start, after)) continue;
      const suffix = match[3] ? ` ${match[3].trim()}` : '';
      name = `${extended.name}${suffix}`;
      start = extended.start;
      const wider = extendLawName(source, match.index, match[2], true);
      const nameCandidate = wider.name && wider.name !== extended.name && !overlaps(wider.start, after) ? `${wider.name}${suffix}` : null;
      if (extended.extended) forced = { scope: 'external_law', target: { lawName: name }, resolutionStatus: 'name_heuristic', nameExtended: true, ...(nameCandidate ? { nameCandidate } : {}) };
    }
    const { articles, end } = articlesAfter(after);
    const resolved = push(start, end, name, articles, false, forced);
    define({ short: abbreviation[2].trim(), name, resolved, definedAt: after, local: Boolean(abbreviation[1]), law: resolved.scope === 'external_law' });
  }

  ANY_DEFINITION.lastIndex = 0;
  while ((match = ANY_DEFINITION.exec(source)) !== null) {
    const at = match.index, inside = match[1];
    let shorts = [...inside.matchAll(MARKED_WORD)].map(x => x[1]);
    // "(이하 법이라 한다)" without marks.
    const plain = match[2] !== ')' && /^(?:이\s*(?:조|장|절|규정)\s*에서(?:는)?\s*)?([가-힣]{1,20})$/.exec(inside.trim());
    if (!shorts.length && plain) shorts = [plain[1]];
    const lead = source.slice(Math.max(0, at - 80), at).replace(/[\s(]+$/, '');
    for (const short of shorts) {
      if (definitions.some(x => x.short === short && x.definedAt <= at && /^[\s(]*$/.test(source.slice(x.definedAt, at)))) continue;
      define({ short, definedAt: at, local: /^이\s*조/.test(inside), law: false, unbound: !resolver.titleEndingAt(lead) });
    }
  }

  // 「…법 시행령」(이하 "시행령"이라 한다) … 시행령 제30조. Read before unquoted names:
  // otherwise "담당부서는 법 제15조" becomes a law called "담당부서는 법".
  const shortNames = new Set(abbreviations.map(x => x.short));
  for (const short of [...shortNames].sort((a, b) => b.length - a.length)) {
    const pattern = new RegExp(`${short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s?(?:시행령|시행규칙))?\\s*(?=제\\s*\\d+\\s*조)`, 'g');
    while ((match = pattern.exec(source)) !== null) {
      const { articles, end } = articlesAfter(match.index + match[0].length);
      // A short name means the law only after its definition.
      const defined = definitionAt(short, match.index);
      if (!defined || !articles.length || overlaps(match.index, end)) continue;
      if (defined.unbound) continue;
      const context = shortNameContext(source, match.index, short, name => shortNames.has(name));
      if (context === 'part') continue;
      // "교원업적평가 시행규칙 제5조" names a current school rule, read below.
      const title = resolver.titleEndingAt(source.slice(Math.max(0, match.index - 80), match.index + match[0].length));
      if (title && title.length > normalizeName(match[0]).length) continue;
      if (context === 'ambiguous') {
        // "이 규칙 제5조" is the school rule itself.
        const ownRule = /(?:규칙|규정|세칙|지침)$/.test(short) && /^(?:이|본)$/.test(wordBefore(source, match.index));
        if (defined.law && !ownRule) ambiguous.push({ start: match.index, end, article: articles[0].article });
        continue;
      }
      if (!defined.law) { schoolRules.push([match.index, end]); continue; }
      const decree = (match[1] || '').trim();
      if (decree && !/(?:법|법률)$/.test(normalizeName(defined.name))) continue;
      const name = decree ? `${defined.name} ${decree}` : defined.name;
      const { nameCandidate, ...resolved } = defined.resolved;
      push(match.index, end, name, articles, false, {
        ...resolved, ...(decree ? { target: { lawName: name } } : {}),
        ...(nameCandidate ? { nameCandidate: decree ? `${nameCandidate} ${decree}` : nameCandidate } : {}),
        resolutionStatus: defined.definedAt < 0 ? 'inherited_abbreviation' : 'defined_abbreviation',
      });
    }
  }

  UNQUOTED_LAW.lastIndex = 0;
  while ((match = UNQUOTED_LAW.exec(source)) !== null) {
    const { articles, end } = articlesAfter(match.index + match[0].length);
    if (!articles.length || overlaps(match.index, end)) continue;
    const key = normalizeName(match[1]);
    if (LAW_STOP.test(key + normalizeName(match[2])) || NOT_A_LAW_TAIL.test(key)) continue;
    // "같은 법 제13조" is a back-reference handled below, not a law named "같은 법".
    if ((match[1] === '법' || match[1] === '법률') && /(?:같은|동|이|본|해당|관련|관계)[ \t]*$/.test(source.slice(Math.max(0, match.index - 6), match.index))) continue;
    // "총장은 법 제29조" with no definition names no law. It is reported as a gap.
    if (/^(?:법|법률)$/.test(match[1]) && !/(?:관한|위한|대한)[ \t]+$/.test(source.slice(Math.max(0, match.index - 6), match.index))) continue;
    const extended = extendLawName(source, match.index, match[1]);
    if (!extended.name || overlaps(extended.start, end)) continue;
    const suffix = match[2] ? ` ${match[2].trim()}` : '';
    const name = `${extended.name}${suffix}`;
    // Keep the established boundary in the extracted name. Crossing '및' only
    // supplies a candidate; a law provider must confirm its full official name.
    const wider = extendLawName(source, match.index, match[1], true);
    const nameCandidate = wider.name && wider.name !== extended.name && !overlaps(wider.start, end)
      ? `${wider.name}${suffix}` : null;
    push(extended.start, end, name, articles, false, extended.extended
      ? { scope: 'external_law', target: { lawName: name }, resolutionStatus: 'name_heuristic', nameExtended: true,
        ...(nameCandidate ? { nameCandidate } : {}) } : undefined);
  }

  // Without quotation marks or an article number, even a law-shaped name is
  // only a mention until the caller verifies it against the official listing.
  if (includeUnnumberedLaws) {
    // Keep the older quoted/numbered path unchanged; never exclude all *법.
    const unnumbered = /([가-힣A-Za-z0-9·ㆍ]{0,30}(?:법률|법))((?:\s?시행령|\s?시행규칙)?)(?=\s*(?:에\s*(?:의한|의하여|의해|따라|따른|근거|규정)|(?:을|를)\s*(?:준용|적용|따르)|의\s*규정|에서\s*정한|및\s|또는\s|[과와]\s))/g;
    while ((match = unnumbered.exec(source)) !== null) {
      const end = match.index + match[0].length;
      const key = normalizeName(match[1]);
      if (overlaps(match.index,end) || LAW_STOP.test(key) || NOT_A_LAW_TAIL.test(key) || ORDINARY_NOUN.test(key)) continue;
      const before = source.slice(Math.max(0,match.index-12),match.index);
      if ((key === '법' || key === '법률') && !/(?:관한|위한|대한)[ \t]+$/.test(before)) continue;
      if (/^(?:관계|관련|해당|본)법률$/.test(key)) continue;
      const extended = extendLawName(source,match.index,match[1]);
      if (!extended.name || overlaps(extended.start,end)) continue;
      const suffix = match[2] ? ` ${match[2].trim()}` : '';
      const name = extended.name + suffix;
      const resolved = resolver.classify(name,false);
      if (['same_rule','dongguk_rule'].includes(resolved.scope)) { push(extended.start,end,name,[],false,resolved); continue; }
      const wider = extendLawName(source,match.index,match[1],true);
      const nameCandidate = wider.name && wider.name !== extended.name && !overlaps(wider.start,end) ? wider.name + suffix : null;
      push(extended.start,end,name,[],false,{scope:'unresolved',target:{name},resolutionStatus:'law_name_needs_review',nameVerificationRequired:true,nameExtended:true,...(resolved.resolutionStatus==='ambiguous_title'?{nameVerificationBlocked:'AMBIGUOUS_RULE_TITLE'}:{}),...(nameCandidate?{nameCandidate}:{})});
    }
  }

  const pushDecree = (at, base, end, articles) => {
    if (overlaps(at, end)) return;
    const extended = extendLawName(source, at, base);
    if (!extended.name || overlaps(extended.start, end)) return;
    // A current school rule keeps its own reading below.
    if (resolver.titleEndingAt(source.slice(Math.max(0, at - 80), at + base.length))) return;
    const wider = extendLawName(source, at, base, true);
    const nameCandidate = wider.name && wider.name !== extended.name && !overlaps(wider.start, end) ? wider.name : null;
    push(extended.start, end, extended.name, articles, false, { scope: 'unresolved', target: { name: extended.name }, resolutionStatus: 'law_name_needs_review', nameVerificationRequired: true, nameExtended: true, ...(nameCandidate ? { nameCandidate } : {}) });
  };
  if (includeUnnumberedLaws) {
    PROMULGATED.lastIndex = 0;
    while ((match = PROMULGATED.exec(source)) !== null) {
      const after = match.index + match[0].length;
      const { articles, end } = articlesAfter(after);
      pushDecree(match.index, match[1], articles.length ? end : after, articles);
    }
    UNQUOTED_DECREE.lastIndex = 0;
    while ((match = UNQUOTED_DECREE.exec(source)) !== null) {
      const plain = /^(?:규정|규칙)$/.test(match[1]);
      if (plain ? !/(?:관한|위한|대한)[ \t]+$/.test(source.slice(Math.max(0, match.index - 6), match.index)) : NOT_A_DECREE.test(match[1])) continue;
      const { articles, end } = articlesAfter(match.index + match[0].length);
      if (articles.length) pushDecree(match.index, match[1], end, articles);
    }
  }

  // "동법 제4조", "같은 법 시행령 제5조": the nearest law named earlier in this text.
  ANAPHORA.lastIndex = 0;
  while ((match = ANAPHORA.exec(source)) !== null) {
    const { articles, end } = articlesAfter(match.index + match[0].length);
    if (!articles.length || overlaps(match.index, end)) continue;
    const back = backReference(match.index, match[1].trim());
    if (!back) continue;
    push(match.index, end, back.name, articles, false, back.forced);
  }

  // "「국가연구개발혁신법」 및 동법 시행령에 따른다": the decree is cited as a whole.
  // A name in marks is always reported, as other quoted names are.
  if (includeUnnumberedLaws || quotedBacks.size) {
    UNNUMBERED_ANAPHORA.lastIndex = 0;
    while ((match = UNNUMBERED_ANAPHORA.exec(source)) !== null) {
      if (!includeUnnumberedLaws && !quotedBacks.has(match.index)) continue;
      const end = match.index + match[0].length;
      if (overlaps(match.index, end)) continue;
      const antecedent = lawBefore(match.index);
      if (!antecedent) continue;
      const name = `${baseLawName(antecedent.name)} ${match[1]}`;
      push(match.index, end, name, [], false, antecedent.nameVerificationRequired
        ? { scope: 'unresolved', target: { name }, resolutionStatus: 'anaphora', nameVerificationRequired: true }
        : { scope: 'external_law', target: { lawName: name }, resolutionStatus: 'anaphora', ...(antecedent.nameExtended ? { nameExtended: true } : {}) });
    }
  }

  ANY_ARTICLE.lastIndex = 0;
  while ((match = ANY_ARTICLE.exec(source)) !== null) {
    const end = match.index + match[0].length;
    if (overlaps(match.index, end)) continue;
    const title = resolver.titleEndingAt(source.slice(Math.max(0, match.index - 80), match.index));
    if (!title) continue;
    const rule = resolver.ruleByKey(title);
    if (!rule) continue;
    const resolved = resolver.classify(rule.title, false);
    push(match.index, end, rule.title, [{ article: articleLabel(match[1], match[2]), paragraph: null }], false, { ...resolved, resolutionStatus: 'name_heuristic' });
  }

  // "시행령 제23조제1항 … 동조 제3항": the article cited last. When that is the rule's
  // own article ("제5조의 경우 동조 제2항"), nothing is linked.
  const mentions = [...source.matchAll(ANY_ARTICLE)].map(x => x.index);
  const cited = found.filter(x => x.article && (x.scope === 'external_law' || x.externalCandidate || x.nameVerificationRequired)).sort((x, y) => x.position - y.position);
  let mention = -1, reach = -1;
  for (const same of source.matchAll(SAME_ARTICLE)) {
    while (mention + 1 < mentions.length && mentions[mention + 1] < same.index) mention++;
    if (mention < 0) continue;
    while (reach + 1 < cited.length && cited[reach + 1].position <= mentions[mention]) reach++;
    const owner = reach >= 0 && cited[reach].end > mentions[mention] ? cited[reach] : null;
    const after = same.index + same[0].length;
    const { consumed, paragraphs } = readParagraphs(source.slice(after, after + 200), same[1]);
    const end = after + consumed;
    if (!owner || overlaps(same.index, end)) continue;
    const { article, target: { article: ignored, ...target }, scope, externalCandidate, nameVerificationRequired, nameExtended, nameCandidate } = owner;
    push(same.index, end, owner.name, [{ article, paragraph: `제${Number(same[1])}항`, paragraphs }], false, {
      scope, target, resolutionStatus: 'anaphora', ...(externalCandidate ? { externalCandidate } : {}), ...(nameVerificationRequired ? { nameVerificationRequired } : {}),
      ...(nameExtended ? { nameExtended } : {}), ...(nameCandidate ? { nameCandidate } : {}),
    });
  }

  const gaps = [];
  const gap = (start, end, article, reason, citedAs = original.slice(start, end)) => gaps.push({ text: citedAs.replace(/\s+/g, ' ').trim(), article, reason, citationText: contextOf(original, start, end), position: start });
  LEFTOVER.lastIndex = 0;
  while ((match = LEFTOVER.exec(source)) !== null) {
    const start = match.index, end = start + match[0].length;
    if (overlaps(start, end) || schoolRules.some(([a, b]) => start < b && end > a)) continue;
    const word = wordBefore(source, match.index);
    // "이 시행규칙 제5조" is the school rule itself.
    if (/^시행규칙$/.test(match[1]) && /^(?:이|본)$/.test(word)) continue;
    const unclear = POINTING_WORD.test(word) || /^(?:동|같은|이|본)/.test(match[1]) || /[」』”"’']$/.test(word) || ambiguous.some(x => x.start === match.index);
    const mark = [...quotedBacks].find(([at]) => at <= start && start - at <= 3);
    gap(mark ? mark[1] : start, end, match[2].replace(/\s+/g, ''), unclear ? 'AMBIGUOUS_REFERENCE' : 'UNDEFINED_ABBREVIATION');
  }
  QUOTED_LEFTOVER.lastIndex = 0;
  while ((match = QUOTED_LEFTOVER.exec(source)) !== null) {
    const start = match.index, end = start + match[0].length;
    if (isLawShaped(match[1]) && !overlaps(start, end)) gap(start, end, match[2].replace(/\s+/g, ''), 'AMBIGUOUS_REFERENCE');
  }
  for (const { start, end, article } of ambiguous) {
    if (!overlaps(start, end) && !gaps.some(x => x.position === start)) gap(start, end, article, 'AMBIGUOUS_REFERENCE');
  }
  const ranges = new Set();
  for (const { articleRange, name, position, end } of cited) {
    if (!articleRange) continue;
    const { from, to } = articleRange, key = `${position}|${name}|${from}|${to}`;
    const adjacent = !/의/.test(from + to) && Number(to.match(/\d+/)[0]) - Number(from.match(/\d+/)[0]) === 1;
    if (adjacent || ranges.has(key)) continue;
    ranges.add(key);
    gap(position, end, from, 'RANGE_NOT_EXPANDED', `${from}부터 ${to}까지`);
  }

  const seen = new Set();
  const references = found.sort((a, b) => a.position - b.position).filter(item => {
    const key = [item.scope, normalizeName(item.name), normalizeName(item.nameCandidate), item.article || '', (item.paragraphs || [item.paragraph || '']).join(','), positions ? `${paragraphAt(source, item.position)}|${item.articleRange ? `${item.articleRange.from}~${item.articleRange.to}` : ''}` : ''].join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).map(({ position, end, ...item }) => (positions ? { ...item, position } : item));
  return {
    references,
    gaps: gaps.sort((a, b) => a.position - b.position).map(({ position, ...item }) => item),
    definitions: definitions.filter(x => !x.local).sort((a, b) => a.definedAt - b.definedAt),
  };
}

function extractReferences(text, resolver, { includeUnnumberedLaws = false } = {}) {
  return readReferences(text, resolver, { includeUnnumberedLaws }).references;
}

// A whole rule, block by block in document order. A short name defined in one article
// stays in force in the later articles of the body. Addenda start without them.
// gaps[].reason: UNDEFINED_ABBREVIATION, AMBIGUOUS_REFERENCE, RANGE_NOT_EXPANDED.
// `positions` adds each citation's place in `body` and keeps the same citation in another 항.
function extractRuleReferences(blocks, resolver, { includeUnnumberedLaws = false, positions = false } = {}) {
  let inherited = [];
  return (blocks || []).map(block => {
    // The heading repeats the article's own number; cite only the body.
    const body = String(block.content || '').replace(/^###.*$/m, '');
    const { references, gaps, definitions } = readReferences(body, resolver, { includeUnnumberedLaws, positions, inherited: block.supplementary ? [] : inherited });
    if (!block.supplementary) inherited = [...inherited, ...definitions];
    return { block, references, gaps, ...(positions ? { body } : {}) };
  });
}

const MAX_UNRESOLVED_CITATIONS = 50;
const GAP_REASON = {
  UNDEFINED_ABBREVIATION: '약칭의 정의를 찾지 못함',
  AMBIGUOUS_REFERENCE: '가리키는 법령을 정할 수 없음',
  RANGE_NOT_EXPANDED: '사이 조문을 확인하지 않음',
};
function formatUnresolvedCitations(items) {
  if (!items.length) return '';
  const cell = value => String(value ?? '').replace(/\s+/g, ' ');
  const shown = items.slice(0, MAX_UNRESOLVED_CITATIONS);
  return `\n\n### 읽지 못했거나 확인이 덜 된 인용 ${items.length}건\n법령 이름을 확정하지 못해 위 목록에서 빠졌거나 일부만 확인한 인용입니다. 원문에서 확인하세요.\n` +
    shown.map(x => `- ${x.sourceLocation?.article || '조문 미상'}: ${cell(x.text)} — ${GAP_REASON[x.reason] || x.reason} (${cell(x.citationText)})`).join('\n') +
    (items.length > shown.length ? `\n- 외 ${items.length - shown.length}건` : '');
}

// Law names with the articles cited, ready to pass to a national-law lookup.
function summarizeExternalLaws(references) {
  const laws = new Map();
  for (const item of references) {
    if (item.scope !== 'external_law' && !item.externalCandidate) continue;
    const name = item.target.lawName || item.target.name;
    // 「사학기관 재무회계 규칙」 and 「사학기관 재무ㆍ회계 규칙」 are one law.
    const key = JSON.stringify([normalizeName(name), normalizeName(item.nameCandidate)]);
    const entry = laws.get(key) || { lawName: name, articles: [], citations: 0, confirmedLawName: item.scope === 'external_law', nameGuessed: true, ...(item.nameCandidate ? { nameCandidate: item.nameCandidate } : {}) };
    entry.citations++;
    // A name written without 낫표 and widened to earlier words is a guess until a law server confirms it.
    if (!item.nameExtended) entry.nameGuessed = false;
    if (item.article && !entry.articles.includes(item.article)) entry.articles.push(item.article);
    laws.set(key, entry);
  }
  return [...laws.values()].map(({ nameGuessed, ...law }) => (nameGuessed ? { ...law, nameGuessed } : law));
}

module.exports = { EXTRACTOR_VERSION, normalizeName, paragraphAt, createResolver, extractReferences, extractRuleReferences, formatUnresolvedCitations, MAX_UNRESOLVED_CITATIONS, summarizeExternalLaws };

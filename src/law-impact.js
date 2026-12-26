'use strict';

// What an amendment did to one article, and which rule articles cite it.
// It says what to look at again. It never says that a rule is wrong or that an
// amendment applies to it.
const { citesArticle, articleOrder, EFFECT_LABEL } = require('./law-links.js');
const NAME_CHANGES = require('../config/name-changes.json').changes;

const CHANGE_LABEL = {
  moved: '조문 이동', deleted: '조문 삭제', added: '조문 신설', content: '내용 변경', wording: '문구 변경', naming: '명칭 정리', unread: '전후 문구 확인 못 함',
};
const PRIORITY = { moved: 'high', deleted: 'high', added: 'high', content: 'high', unread: 'high', wording: 'normal', naming: 'reference' };
const PRIORITY_LABEL = { high: '높음', normal: '보통', reference: '참고' };
const RANK = { high: 0, normal: 1, reference: 2 };

const NEW_MARK = /<신\s*설>/, GONE_MARK = /<삭\s*제>/;
// Placeholders of the comparison table. They say nothing about the text.
const tidy = line => line.replace(/<(?:단서|후단|본문|전단)\s*(?:신설|삭제)>/g, '').replace(/\(현행과\s*같음\)|\(생\s*략\)/g, '(생략)').replace(/\s+/g, ' ').trim();
const squash = text => text.replace(/\s+/g, '');
const titleOf = (text, article) => new RegExp(`^${article}\\(([^)\\n]+(?:\\([^)\\n]*\\)[^)\\n]*)*)\\)`).exec(text)?.[1].trim() || null;

// Lines with their place: 항, 호, 목. The first line can hold the title and 항 ①.
function placed(text, article) {
  let paragraph = null, item = null, sub = null;
  const lines = [];
  for (const raw of String(text).split(/\r?\n/)) {
    let line = tidy(raw);
    if (!line || NEW_MARK.test(line) || GONE_MARK.test(line)) continue;
    const title = titleOf(line, article);
    if (title !== null) {
      lines.push({ text: `${article}(${title})`, paragraph: null, item: null, sub: null, title: true });
      line = line.slice(article.length + line.slice(article.length).indexOf(title) + title.length + 1).trim();
      if (!line) continue;
    }
    const circled = /^([①-⑳])/.exec(line), numbered = /^<(\d{1,2})>/.exec(line);
    if (circled || numbered) { paragraph = circled ? circled[1].charCodeAt(0) - 0x2460 + 1 : Number(numbered[1]); item = null; sub = null; }
    const itemMark = /^(\d+(?:의\d+)?)\.(?!\d)/.exec(line), subMark = /^([가-하])\.\s/.exec(line), leaf = /^(\d+|[가-하])\)/.exec(line);
    if (itemMark) { item = itemMark[1]; sub = null; }
    if (subMark) sub = subMark[1];
    lines.push({ text: line, paragraph, item, sub, leaf: leaf ? leaf[1] : null });
  }
  return lines;
}

const NAMES = [...NAME_CHANGES].sort((a, b) => b.from.length - a.from.length);
// Is `after` the same text with only the listed ministry names replaced?
function onlyNames(before, after) {
  const mark = new Map(NAMES.map((change, i) => [change, String.fromCharCode(0xe000 + i)]));
  let pattern = squash(before);
  if (pattern === squash(after)) return false;
  for (const change of NAMES) pattern = pattern.split(change.from).join(mark.get(change));
  if (![...mark.values()].some(sign => pattern.includes(sign))) return false;
  const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  let source = escape(pattern);
  // A particle follows the new name: 기획재정부와 → 재정경제부와, 특허청이 → 지식재산처가.
  for (const change of NAMES) source = source.split(mark.get(change)).join(`(?:${[change.from, ...change.to].map(escape).join('|')})`);
  source = source.replace(/(\)\)?)(이|가|은|는|을|를|과|와)(?=[^가-힣]|[가-힣])/g, (all, end, particle) => `${end}(?:${{ 이: '이|가', 가: '이|가', 은: '은|는', 는: '은|는', 을: '을|를', 를: '을|를', 과: '과|와', 와: '과|와' }[particle]})`);
  return new RegExp(`^${source}$`).test(squash(after));
}

const FIGURE = /\d[\d,.]*\s*(?:천만|백만|십만|억|만|천)?\s*(?:원|%|퍼센트|개월|주일|주|일|년|시간|회|배|명|인|점|학점|세|분의\s*\d+)/g;
const LIMIT = /이상|이하|초과|미만|이내|제외|한정|아니하|않|없|금지|면제|다만|단서|경우에는|할 수 있|하여야|해야/g;
// "제26조제1항제5호가목7)부터 9)까지": which provisions a sentence points to. Pointing to
// more or fewer is a change of content; another number in the same place may be a renumbering.
const POINTERS = /제\s*\d+\s*(?:조|항|호)(?:\s*의\s*\d+)?|[가-하]목|\d+\)/g;
const pointers = text => (text.match(POINTERS) || []).map(squash).sort().join('|');
const countOf = (text, pattern) => (text.match(pattern) || []).length;
// A clause added to or taken from a sentence, not a reworded one.
const CLAUSE_LENGTH = 12;
const list = (text, pattern) => (text.replace(/제\s*\d+\s*(?:조|항|호)(?:\s*의\s*\d+)?/g, '').match(pattern) || []).map(squash).sort().join('|');

function describePlace(line) {
  return [line.paragraph ? `제${line.paragraph}항` : '', line.item ? `제${line.item.replace('의', '호의')}${line.item.includes('의') ? '' : '호'}` : '', line.sub ? `${line.sub}목${/^\d+$/.test(line.leaf || '') ? `${line.leaf})` : ''}` : ''].join('');
}

/** One article of the comparison: what changed and where. */
function compareArticle({ article, before, after }) {
  const gone = GONE_MARK.test(after) && !placed(after, article).length || new RegExp(`^${article}\\s*삭제`).test(after.trim());
  const isNew = NEW_MARK.test(before) && !placed(before, article).length || new RegExp(`^${article}\\s*삭제`).test(before.trim());
  const old = placed(before, article), fresh = placed(after, article);
  const count = lines => { const map = new Map(); for (const line of lines) map.set(squash(line.text), (map.get(squash(line.text)) || 0) + 1); return map; };
  const leftOver = (lines, other) => lines.filter(line => { const key = squash(line.text), n = other.get(key) || 0; if (n) { other.set(key, n - 1); return false; } return true; });
  // Ranges of unchanged lines ("② ∼ ⑥ (생략)") shift when lines are added; they are not changes.
  const real = line => !/\(생략\)$/.test(line.text) || !/[∼~·]|^[①-⑳\d가-하]+[.)]?\s*\(생략\)$/.test(line.text);
  const removed = leftOver(old, count(fresh)).filter(real), added = leftOver(fresh, count(old)).filter(real);
  const place = line => [line.title ? 't' : '', line.paragraph, line.item, line.sub, line.leaf].join('/');
  const pairs = [];
  for (const line of added) {
    const from = removed.find(other => !other.used && place(other) === place(line));
    if (from) from.used = true;
    pairs.push({ before: from || null, after: line });
  }
  for (const line of removed) if (!line.used) pairs.push({ before: line, after: null });
  const paragraphs = [...new Set(pairs.map(pair => (pair.after || pair.before)).filter(line => !line.title).map(line => line.paragraph))].filter(Boolean).sort((a, b) => a - b);
  const text = { before: old.map(line => line.text).join('\n'), after: fresh.map(line => line.text).join('\n') };
  const oldTitle = titleOf(before.trim(), article), newTitle = titleOf(after.trim(), article);
  let change;
  if (gone) change = 'deleted';
  else if (isNew) change = 'added';
  else if (!pairs.length) change = null;
  else if (pairs.every(pair => pair.before && pair.after && onlyNames(pair.before.text, pair.after.text))) change = 'naming';
  else if (pairs.some(pair => !pair.before || !pair.after || list(pair.before.text, FIGURE) !== list(pair.after.text, FIGURE) || list(pair.before.text, LIMIT) !== list(pair.after.text, LIMIT) ||
    countOf(pair.before.text, POINTERS) !== countOf(pair.after.text, POINTERS) || Math.abs(squash(pair.before.text).length - squash(pair.after.text).length) >= CLAUSE_LENGTH)) change = 'content';
  else change = 'wording';
  return { article, change, pairs, paragraphs, text, oldTitle, newTitle, numbered: [...old, ...fresh].some(line => line.paragraph) };
}

const words = text => new Set((text.match(/[가-힣]{2,}/g) || []));
function overlap(a, b) {
  const x = words(a), y = words(b);
  let same = 0;
  for (const word of x) if (y.has(word)) same++;
  return x.size ? same / x.size : 0;
}
// "제11조의2(평가 등)" becomes "제11조의3(평가 등)": the number now names another article.
function markMoves(articles) {
  for (const item of articles) {
    if (!item.oldTitle || item.oldTitle === item.newTitle) continue;
    const target = articles.find(other => other.article !== item.article && other.newTitle === item.oldTitle && other.oldTitle !== item.oldTitle && overlap(item.text.before, other.text.after) >= 0.5);
    if (target) Object.assign(item, { change: 'moved', movedTo: target.article });
  }
  return articles;
}

// Does this effective-date unit hold this changed line?
function unitHolds(unit, pair) {
  const line = pair.after || pair.before;
  if (unit.whole) return true;
  if (unit.paragraph && unit.paragraph !== line.paragraph) return false;
  if (unit.item && unit.item !== line.item) return false;
  if (unit.sub && unit.sub !== line.sub) return false;
  if (unit.leaf && unit.leaf !== line.leaf) return false;
  if (/각 호 외의 부분/.test(unit.rest) && line.item) return false;
  if (unit.proviso) {
    if (!pair.before || !pair.after) return false;
    const main = text => squash(text.split(/다만,/)[0]);
    return main(pair.before.text) === main(pair.after.text);
  }
  return !/전단|후단|본문/.test(unit.rest || '');
}
const inUnit = (unit, article) => unit.article === article || (unit.to && articleOrder(article) >= articleOrder(unit.article) && articleOrder(article) <= articleOrder(unit.to));

/** [{ unit, date }] for a changed article. date null means it was not confirmed. */
function effectiveOf(item, info) {
  // One amendment can take effect on several days, so the listing's date is not this article's.
  if (!info) return [{ unit: null, date: null }];
  if (item.movedTo) {
    const target = info.units.find(unit => unit.whole && inUnit(unit, item.movedTo));
    const own = info.units.find(unit => unit.whole && inUnit(unit, item.article));
    const moved = target?.date || info.effectiveAt;
    return [{ unit: `${item.movedTo}(으)로 옮김`, date: moved }, ...(own && own.date !== moved ? [{ unit: `새 ${item.article}`, date: own.date }] : [])];
  }
  const units = info.units.filter(unit => inUnit(unit, item.article));
  // The article's own date, or the amendment's; dated parts of it come beside.
  const base = units.find(unit => unit.whole)?.date || info.effectiveAt;
  const parts = units.filter(unit => unit.date !== base), sameDay = units.filter(unit => !unit.whole && unit.date === base);
  const rows = parts.map(unit => ({ unit: unit.raw.replace(unit.article || '', '').trim() || null, date: unit.date }));
  if (!parts.length) return [{ unit: null, date: base }];
  // The base date holds for the rest, unless every change sits in a dated unit.
  const all = item.pairs?.length && item.pairs.every(pair => !sameDay.some(unit => unit.unclear || unitHolds(unit, pair)) && parts.some(unit => !unit.unclear && !unit.whole && unitHolds(unit, pair)));
  return all ? rows : [{ unit: '그 밖의 개정 부분', date: base }, ...rows];
}

const clip = (text, max = 400) => (text.length > max ? `${text.slice(0, max)}…` : text);
// Some part of this match takes effect on or after `day` (or its date is not known).
const effectiveFrom = (match, day) => match.effective.some(row => !row.date || row.date >= day);
// The rule itself was revised after the promulgation: it may already follow the new text.
function revisedAfter(rule, promulgatedAt) {
  const m = /(\d{4})\D(\d{1,2})\D(\d{1,2})/.exec(rule.revisedAt || '');
  const day = m && `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  return day && promulgatedAt && day >= promulgatedAt ? day : null;
}
// Changed lines only, the cited 항 first.
function snippets(item, cited) {
  const at = pair => (pair.after || pair.before).paragraph;
  const chosen = item.pairs.filter(pair => cited.includes(at(pair)));
  const pairs = chosen.length ? chosen : item.pairs;
  const join = side => clip(pairs.map(pair => pair[side]?.text).filter(Boolean).join('\n')) || null;
  return { before: join('before'), after: join('after') };
}
// Said from the two texts only; null when nothing plain can be said.
function checkPoint(item, cited) {
  if (item.change === 'moved') return `${item.article}(${item.oldTitle})의 내용이 ${item.movedTo}(으)로 옮겨짐${item.newTitle ? `. ${item.article}는 "${item.newTitle}"(으)로 바뀜` : ''}. 규정의 조문 번호 확인`;
  if (item.change === 'deleted') return '인용한 조문이 삭제됨. 규정의 인용 확인';
  if (item.change === 'added') return '이 조문 번호가 새로 생김. 규정이 가리키던 조문인지 확인';
  if (item.change === 'unread') return '바뀐 조문이지만 전후 문구를 받지 못함. 원문 확인';
  const at = pair => (pair.after || pair.before).paragraph;
  const chosen = item.pairs.filter(pair => cited.includes(at(pair)));
  const points = [], born = [];
  for (const pair of chosen.length ? chosen : item.pairs) {
    const place = describePlace(pair.after || pair.before);
    const prefix = place ? `${place}: ` : '';
    if (!pair.before) {
      // 제26호 is new: its 가목, 나목 need no line of their own.
      if (born.some(parent => place.startsWith(parent))) continue;
      if (place) born.push(place);
      points.push(`${prefix}새로 생김`);
    }
    else if (!pair.after) points.push(`${prefix}없어짐`);
    else {
      const old = pair.before.text.match(FIGURE) || [], fresh = pair.after.text.match(FIGURE) || [];
      const from = old.filter(x => !fresh.includes(x)), to = fresh.filter(x => !old.includes(x));
      if (!/다만,/.test(pair.before.text) && /다만,/.test(pair.after.text)) points.push(`${prefix}단서가 새로 생김`);
      else if (from.length === 1 && to.length === 1) points.push(`${prefix}${from[0]} → ${to[0]}`);
      else if (pointers(pair.before.text) !== pointers(pair.after.text)) points.push(`${prefix}가리키는 조항이 바뀜`);
    }
  }
  const unique = [...new Set(points)];
  return unique.length ? unique.slice(0, 4).join(', ') + (unique.length > 4 ? ` 외 ${unique.length - 4}곳` : '') : null;
}

/** Rule articles that cite an article changed by this amendment (from law-watch loadAmendment). */
function matchAmendment(links, amendment) {
  const changed = markMoves(amendment.articles.map(compareArticle));
  for (const article of amendment.unreadArticles || []) changed.push({ article, change: 'unread', pairs: [], paragraphs: [], text: { before: '', after: '' } });
  const matches = [];
  for (const item of changed) {
    if (!item.change) continue;
    for (const link of links.filter(x => x.lawArticle && citesArticle(x, item.article))) {
      const direct = link.lawArticle === item.article;
      const cited = direct ? link.lawParagraphs : [];
      const known = cited.length && item.numbered && !['moved', 'deleted', 'added', 'unread'].includes(item.change);
      matches.push({
        rule: link.rule, ruleArticle: link.ruleArticle, ruleParagraph: link.ruleParagraph, ...(link.supplementary ? { supplementary: true } : {}),
        lawArticle: item.article, ...(direct ? {} : { citedRange: link.lawArticleRange }), lawParagraphs: cited, changedParagraphs: item.paragraphs,
        sameParagraph: known ? cited.some(number => item.paragraphs.includes(number)) : null,
        effective: effectiveOf(item, amendment.info),
        excerpt: link.excerpt, ...snippets(item, cited), basis: link.basis, ...(link.topic ? { topic: link.topic } : {}), effect: link.effect,
        change: item.change, ...(item.movedTo ? { movedTo: item.movedTo } : {}), priority: PRIORITY[item.change],
        checkPoint: checkPoint(item, cited), ...(revisedAfter(link.rule, amendment.promulgatedAt) ? { revisedAfter: revisedAfter(link.rule, amendment.promulgatedAt) } : {}),
      });
    }
  }
  const key = match => [RANK[match.priority], match.sameParagraph === false ? 1 : 0, match.supplementary ? 1 : 0];
  matches.sort((a, b) => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return a.rule.title.localeCompare(b.rule.title, 'ko') || articleOrder(a.ruleArticle) - articleOrder(b.ruleArticle) || articleOrder(a.lawArticle) - articleOrder(b.lawArticle); });
  return matches;
}
// 재무회계규정 제48조 citing 제37조 twice is one article to look at again.
const countArticles = matches => new Set(matches.map(match => `${match.rule.lawId}|${match.ruleArticle}`)).size;
const countRules = matches => new Set(matches.map(match => match.rule.lawId)).size;

module.exports = { CHANGE_LABEL, PRIORITY_LABEL, EFFECT_LABEL, compareArticle, markMoves, onlyNames, effectiveOf, matchAmendment, effectiveFrom, countArticles, countRules };

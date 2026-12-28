'use strict';

// 교내 규정끼리의 인용이 지금도 맞는지 전문 색인 안에서 대조한다.
// 다시 볼 곳을 찾는 것이며 규정의 잘못이나 효력을 판정하지 않는다.
const { createResolver, extractReferences, normalizeName } = require('./references.js');
const { titleMatches, misprintedArticleLines, paragraphNumbersOf } = require('./citations.js');

const DATE = '(\\d{4})\\s*\\.\\s*(\\d{1,2})\\s*\\.\\s*(\\d{1,2})\\s*\\.?';
const ARTICLE = '제\\s*(\\d+)\\s*조(?:\\s*의\\s*(\\d+))?';
const MOVE = new RegExp(`${DATE}\\s*(?:본조\\s*)?${ARTICLE}\\s*에서\\s*${ARTICLE}\\s*(?:으)?로\\s*(?:[가-힣]{2}\\s*[ㆍ·,]?\\s*)?이동`, 'g');
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const label = (number, sub) => `제${Number(number)}조${sub ? `의${Number(sub)}` : ''}`;

function latestDate(text) {
  let latest = null;
  for (const match of String(text || '').matchAll(new RegExp(DATE, 'g'))) {
    if (+match[1] < 1945 || +match[1] > 2100 || +match[2] < 1 || +match[2] > 12 || +match[3] < 1 || +match[3] > 31) continue;
    const date = iso(match[1], match[2], match[3]);
    if (!latest || date > latest) latest = date;
  }
  return latest;
}

const toIso = value => latestDate(String(value || '').replace(/[-/]/g, '.'));

function headingTitle(content) {
  const first = String(content || '').split('\n')[0];
  return /제\s*\d+\s*조(?:\s*의\s*\d+)?\s*[(（]([^)）\n]*)[)）]/.exec(first)?.[1].trim() || '';
}

// 삭제된 조문은 제목 뒤에 삭제 표시만 남는다.
function isDeleted(content) {
  const body = String(content || '').replace(/^#+\s*/, '').replace(/제\s*\d+\s*조(?:\s*의\s*\d+)?/, '').replace(/^#{1,3}[^\n]*$/gm, '');
  return /삭\s*제/.test(body) && body.replace(/삭\s*제|\d|[\s.,<>()[\]〈〉（）]/g, '').length === 0;
}

// 조문 끝의 "[2026.3.18. 제94조에서 제93조로 개정ㆍ이동]" 표시. 마지막 이동의 도착지가 그 조문
// 자신이 아니면 원문 표시가 어긋난 것이라 근거로 쓰지 않는다.
function movesOf(block) {
  const moves = [...String(block.content || '').matchAll(MOVE)]
    .map(m => ({ date: iso(m[1], m[2], m[3]), from: label(m[4], m[5]), to: label(m[6], m[7]) }))
    .sort((a, b) => a.date.localeCompare(b.date));
  return moves.length && moves[moves.length - 1].to === block.article ? moves : [];
}

function targetIndex(rule) {
  const articles = new Map(), moved = new Map();
  for (const block of rule.blocks) {
    if (block.supplementary || !block.article) continue;
    if (!articles.has(block.article)) articles.set(block.article, { ...block, title: headingTitle(block.content), deleted: isDeleted(block.content) });
    for (const move of movesOf(block)) moved.set(move.from, [...(moved.get(move.from) || []), { ...move, now: block.article }]);
  }
  return { articles, moved };
}

function siblingOf(sourceTitle, targetTitle, titles) {
  const prefix = /^(WISE캠퍼스|산학협력단)\s*(산학협력단)?/.exec(sourceTitle)?.[0];
  if (!prefix || targetTitle.startsWith(prefix.trim())) return null;
  const wanted = normalizeName(prefix + targetTitle);
  return titles.find(title => normalizeName(title) === wanted) || null;
}

function citedTitleOf(item) {
  const text = item.citationText || '';
  const number = item.article.replace(/[제조]/g, ' ').trim().split(/\s*의\s*/).map(part => part.trim());
  const pattern = new RegExp(`제\\s*${number[0]}\\s*조${number[1] ? `\\s*의\\s*${number[1]}` : '(?!\\s*의\\s*\\d)'}\\s*[(（]([가-힣][^)）\\n]{1,40})[)）]`);
  const title = pattern.exec(text)?.[1].trim();
  return title && !/개정|신설|삭제|이하|이동|본조/.test(title) ? title : null;
}

// 인용한 문장이 그 조문 제목의 말을 쓰는가. '소속변경'은 "소속학과 변경"도 맞은 것으로 본다.
function speaksOf(text, title) {
  const said = String(text || '').replace(/\s+/g, ''), name = String(title || '').replace(/[^가-힣A-Za-z0-9]/g, '');
  if (name.length < 2) return false;
  return said.includes(name) || (name.length === 4 && said.includes(name.slice(0, 2)) && said.includes(name.slice(2)));
}

// 인용 한 건의 판정. 맞으면 null.
function judge({ item, source, block, target, index }) {
  const cited = index.articles.get(item.article);
  const writtenAt = latestDate(block.content);
  const sourceRevised = toIso(source.revisedAt);
  // 인용한 조문이 이동 뒤에 고쳐졌으면 새 번호로 적은 것으로 본다. 날짜 표시가 없으면 규정 개정일을 쓴다.
  const basis = writtenAt || sourceRevised;
  const move = basis ? (index.moved.get(item.article) || []).find(entry => entry.date > basis && entry.now !== item.article) : null;
  const seen = { citedAt: basis, citedAtBasis: writtenAt ? 'article' : 'rule' };
  if (move) {
    const now = index.articles.get(move.now);
    // "제51조 또는 제53조에 따라 휴학 또는 자퇴": 내용이 지금 조문과 맞으면 이미 새 번호로 적은 것이다.
    if (cited && !cited.deleted && !citedTitleOf(item) && speaksOf(item.citationText, cited.title) && !speaksOf(item.citationText, now?.title)) return null;
    return { status: 'ARTICLE_MOVED', certainty: sourceRevised && sourceRevised < move.date ? 'strong' : 'review', ...seen, movedAt: move.date,
      movedTo: move.now, movedToTitle: now?.title || null, currentTitle: cited?.title || null };
  }
  if (!cited) {
    if (misprintedArticleLines(target.blocks.map(entry => entry.content).join('\n'), Number(/\d+/.exec(item.article)[0]), Number(/의(\d+)/.exec(item.article)?.[1]) || null).length) return null;
    return { status: 'ARTICLE_MISSING', certainty: 'strong', ...seen };
  }
  if (cited.deleted) return { status: 'ARTICLE_DELETED', certainty: 'strong', ...seen };
  const title = citedTitleOf(item);
  if (title && cited.title && !titleMatches(title, cited.title)) return { status: 'TITLE_DIFFERENT', certainty: 'review', ...seen, citedTitle: title, currentTitle: cited.title };
  if (item.paragraph) {
    const numbers = paragraphNumbersOf(cited.content);
    const wanted = Number(/\d+/.exec(item.paragraph)[0]);
    if (numbers.length && !numbers.includes(wanted)) return { status: 'PARAGRAPH_MISSING', certainty: 'review', ...seen, currentTitle: cited.title, paragraphs: Math.max(...numbers) };
  }
  return null;
}

const memo = new WeakMap();
// 색인 전체의 교내 규정 인용을 한 번 대조해 둔다. 색인이 바뀌면 다시 만든다.
function scanCitationDrift(corpus) {
  if (memo.has(corpus)) return memo.get(corpus);
  const task = (async () => {
    const byId = new Map(corpus.rules.map(rule => [rule.lawId, rule]));
    const titles = corpus.rules.map(rule => rule.title);
    const indexes = new Map();
    const findings = [], perRule = new Map();
    let checked = 0;
    const bump = (lawId, key) => { const entry = perRule.get(lawId) || { outgoing: 0, incoming: 0 }; entry[key]++; perRule.set(lawId, entry); };
    for (const [position, source] of corpus.rules.entries()) {
      // 다른 요청이 기다리지 않게 사이사이 양보한다.
      if (position % 10 === 9) await new Promise(resolve => setImmediate(resolve));
      const resolver = createResolver(corpus.rules, { lawId: source.lawId, title: source.title });
      for (const block of source.blocks) {
        // 부칙은 그때의 조문 번호를 적어 둔 기록이라 대조하지 않는다.
        if (block.supplementary) continue;
        for (const item of extractReferences(block.content.replace(/^###.*$/m, ''), resolver)) {
          if (item.scope !== 'dongguk_rule' || !item.article) continue;
          const target = byId.get(item.target.lawId);
          if (!target) continue;
          checked++;
          bump(source.lawId, 'outgoing'); bump(target.lawId, 'incoming');
          if (!indexes.has(target.lawId)) indexes.set(target.lawId, targetIndex(target));
          const index = indexes.get(target.lawId);
          // 조문 제목이 없는 짧은 내규는 조문 번호로 대조할 수 없다.
          if (!index.articles.size) continue;
          const found = judge({ item, source, block, target, index });
          if (!found) continue;
          const sibling = siblingOf(source.title, target.title, titles);
          findings.push({
            ...found, ...(sibling ? { certainty: 'review', sameNameRule: sibling } : {}),
            source: { lawId: source.lawId, historyId: source.historyId, title: source.title, article: block.article, revisedAt: source.revisedAt },
            target: { lawId: target.lawId, historyId: target.historyId, title: target.title, article: item.article, ...(item.paragraph ? { paragraph: item.paragraph } : {}), revisedAt: target.revisedAt },
            citationText: item.citationText,
          });
        }
      }
    }
    const order = { ARTICLE_MISSING: 0, ARTICLE_DELETED: 1, ARTICLE_MOVED: 2, TITLE_DIFFERENT: 3, PARAGRAPH_MISSING: 4 };
    findings.sort((a, b) => (a.certainty === b.certainty ? 0 : a.certainty === 'strong' ? -1 : 1) || order[a.status] - order[b.status] || a.source.lawId - b.source.lawId);
    return { checked, findings, perRule };
  })();
  memo.set(corpus, task);
  task.catch(() => memo.delete(corpus));
  return task;
}

function selectDrift(scan, { lawId = null, direction = 'both', limit = 20, offset = 0 } = {}) {
  const chosen = scan.findings.filter(item => !lawId ||
    (direction !== 'incoming' && item.source.lawId === lawId) || (direction !== 'outgoing' && item.target.lawId === lawId));
  const rule = lawId ? scan.perRule.get(lawId) || { outgoing: 0, incoming: 0 } : null;
  const checked = rule ? (direction !== 'incoming' ? rule.outgoing : 0) + (direction !== 'outgoing' ? rule.incoming : 0) : scan.checked;
  const counts = {};
  for (const item of chosen) counts[item.status] = (counts[item.status] || 0) + 1;
  const page = chosen.slice(offset, offset + limit);
  const end = offset + page.length;
  return { ...(page.length && end < chosen.length && end > MAX_OFFSET ? { offsetLimitReached: true } : {}), checked, total: chosen.length, strong: chosen.filter(item => item.certainty === 'strong').length, counts, findings: page,
    // 도구가 받는 offset의 끝을 넘는 위치는 안내하지 않는다.
    nextOffset: offset + page.length < chosen.length && offset + page.length <= MAX_OFFSET ? offset + page.length : null };
}

const MAX_OFFSET = 500;
const STATUS_LABEL = { ARTICLE_MISSING: '인용한 조문이 지금 없음', ARTICLE_DELETED: '인용한 조문이 삭제됨', ARTICLE_MOVED: '조문 번호가 옮겨짐', TITLE_DIFFERENT: '조문 제목이 다름', PARAGRAPH_MISSING: '인용한 항이 지금 없음' };
const titled = (article, title) => `${article}${title ? `(${title})` : ''}`;
function explain(item) {
  if (item.status === 'ARTICLE_MOVED') return `${item.movedAt}에 ${item.target.article}가 ${titled(item.movedTo, item.movedToTitle)}로 옮겨짐. ${item.currentTitle ? `지금 ${titled(item.target.article, item.currentTitle)}는 다른 조문` : `지금은 ${item.target.article}가 없음`}`;
  if (item.status === 'TITLE_DIFFERENT') return `인용한 제목 (${item.citedTitle}), 지금 제목 (${item.currentTitle})`;
  if (item.status === 'PARAGRAPH_MISSING') return `${titled(item.target.article, item.currentTitle)}는 제${item.paragraphs}항까지 있음`;
  return STATUS_LABEL[item.status];
}

function formatDrift(result, { title = null, coverage }) {
  const cell = text => String(text || '').replace(/\|/g, '/').replace(/\s+/g, ' ');
  let out = `## 규정 간 인용 점검${title ? `: ${title}` : ' (전체 규정)'}\n- 조문 번호까지 적은 교내 규정 인용 ${result.checked}건을 현행 조문과 대조했습니다.\n- 다시 볼 곳 ${result.total}건${result.total ? ` (근거가 뚜렷한 것 ${result.strong}건)` : ''}\n`;
  if (result.total) out += `${Object.entries(result.counts).map(([status, count]) => `  - ${STATUS_LABEL[status]}: ${count}건`).join('\n')}\n`;
  if (result.findings.length) {
    out += `\n| 인용한 곳 | 인용된 조문 | 무엇이 다른가 | 정도 | 원문 |\n|---|---|---|---|---|\n${result.findings.map(item =>
      `| ${cell(item.source.title)} ${item.source.article || ''} (${item.source.revisedAt || '개정일 미상'} 개정) | ${cell(item.target.title)} ${item.target.article}${item.target.paragraph || ''} | ${cell(explain(item))}${item.sameNameRule ? `. 「${cell(item.sameNameRule)}」을 가리킨 것일 수 있음` : ''} | ${item.certainty === 'strong' ? '뚜렷함' : '확인 필요'} | ${cell(item.citationText)} |`).join('\n')}\n`;
  } else if (result.total) out += '\n이 위치부터는 더 보여 줄 건이 없습니다. offset을 줄이세요.\n';
  else if (result.checked) out += '\n점검한 인용에서는 어긋난 곳을 찾지 못했습니다.\n';
  else out += '\n조문 번호까지 적은 교내 규정 인용이 없어 대조한 것이 없습니다.\n';
  if (result.nextOffset !== null) out += `\n이어서 보려면 offset=${result.nextOffset}을 넣으세요.\n`;
  else if (result.offsetLimitReached) out += `\n뒤에 더 있지만 offset은 ${MAX_OFFSET}까지입니다. law_id로 좁히세요.\n`;
  out += `\n- 색인 기준: ${coverage.indexedAt}, ${coverage.indexedRules}/${coverage.totalRules}개 규정${coverage.stale ? ' (오래된 색인이라 최근 개정이 빠졌을 수 있습니다)' : ''}\n`;
  out += '\n조문 이동은 원문에 적힌 이동 표시와 인용한 조문의 마지막 개정일을 견주어 찾습니다. 이동 표시가 없는 개정, 규정 이름 없이 적은 인용, 별표 안의 인용, 부칙은 보지 않습니다. 규정의 잘못이나 효력을 판정한 것이 아니며, 고칠지는 소관 부서가 원문을 보고 정합니다.';
  return out;
}

module.exports = { speaksOf, scanCitationDrift, selectDrift, formatDrift, movesOf, isDeleted, latestDate };

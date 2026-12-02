'use strict';

const sensitive = globalThis.DonggukRules.sensitive;
const parse = globalThis.DonggukRules.parse;
const api = globalThis.DonggukRules.api;
const faq = globalThis.DonggukRules.faq;
const tables = globalThis.DonggukRules.table;
const compare = globalThis.DonggukRules.compare;
const copy = globalThis.DonggukRules.copy;
const summary = globalThis.DonggukRules.summary;
const intent = globalThis.DonggukRules.intent;
const cards = globalThis.DonggukRules.cards;

let faqPack = null;
let faqLoading = null;

const form = document.querySelector('#search-form');
const queryEl = document.querySelector('#query');
const statusEl = document.querySelector('#status');
const viewEl = document.querySelector('#view');

let requestSeq = 0;
let currentQuery = '';

// 규정 전문(별표 포함)은 규정마다 한 번만 받는다. 값은 조문·별표 블록 목록의 Promise.
const fullTextCache = new Map();
const FULL_TEXT_PAGES = 4;

function setStatus(message, warn) {
  statusEl.textContent = message || '';
  statusEl.classList.toggle('warn', Boolean(warn));
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const TABLE_NOTES = {
  gaps: '발췌에 없는 칸은 빈칸으로 두었습니다. 조문 전체 보기나 규정 원문으로 확인하세요.',
  truncated: '발췌가 표 중간에서 끝났습니다. 조문 전체 보기나 규정 원문으로 확인하세요.',
  rows: '칸 위치를 복원하지 못해 행 단위로 적었습니다.',
  empty: '표의 칸이 발췌에 없습니다. 조문 전체 보기나 규정 원문으로 확인하세요.',
};

function tableRow(cells) {
  const tr = document.createElement('tr');
  for (const cell of cells) {
    const td = document.createElement(cell.header ? 'th' : 'td');
    td.textContent = cell.text;
    if (cell.rowSpan > 1) td.rowSpan = cell.rowSpan;
    if (cell.colSpan > 1) td.colSpan = cell.colSpan;
    if (cell.filler) td.className = 'filler';
    tr.appendChild(td);
  }
  return tr;
}

// A run of "|" lines. The server sends a HWP table as a list of cells with
// their row, column and merges; lib/table.js rebuilds the table from it.
function renderTable(container, lines) {
  const model = tables.readTable(lines);
  if (model.kind === 'rows') {
    const list = el('ul', 'cell-rows');
    for (const line of model.lines) {
      const item = el('li');
      item.appendChild(el('b', '', `${line.label} `));
      item.appendChild(document.createTextNode(line.text));
      list.appendChild(item);
    }
    container.appendChild(list);
    container.appendChild(el('p', 'table-note', TABLE_NOTES.rows));
    return;
  }
  if (model.kind === 'empty') {
    container.appendChild(el('p', 'table-note', TABLE_NOTES.empty));
    return;
  }
  const rows = model.kind === 'grid'
    ? model.rows
    : model.rows.map((row, index) => row.map(text => ({ text, rowSpan: 1, colSpan: 1, header: index === 0, filler: false })));
  if (!rows.length) return;
  const wrap = el('div', 'table-wrap');
  const table = document.createElement('table');
  if (model.kind === 'grid') table.className = 'grid';
  for (const row of rows) table.appendChild(tableRow(row));
  wrap.appendChild(table);
  container.appendChild(wrap);
  if (model.truncated) container.appendChild(el('p', 'table-note', TABLE_NOTES.truncated));
  else if (model.gaps) container.appendChild(el('p', 'table-note', TABLE_NOTES.gaps));
}

function renderProse(container, text) {
  const prose = el('div', 'prose');
  for (const block of tables.blocks(text)) {
    if (block.type === 'table') renderTable(prose, block.lines);
    else prose.appendChild(el('p', '', block.text));
  }
  container.appendChild(prose);
}

function sourceLink(text, href) {
  const link = el('a', '', text);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

const ARTICLE_LABEL = /^제\d+조(?:의\d+)?$/;

function canExpand(rule, label) {
  if (!rule || !Number.isSafeInteger(Number(rule.lawId)) || Number(rule.lawId) <= 0) return false;
  return ARTICLE_LABEL.test(label || '') || parse.annexKey(label) !== null;
}

// The whole rule as article and appendix blocks. A long rule comes in pages;
// appendices are at the end, so the pages are read in order up to a limit.
function loadFullSections(rule) {
  const key = `${rule.lawId}_${rule.historyId || 0}`;
  if (!fullTextCache.has(key)) {
    const loading = (async () => {
      let args = api.fullTextArguments(rule);
      let markdown = '';
      let complete = false;
      let sourceUrl = '';
      for (let page = 0; page < FULL_TEXT_PAGES && args; page++) {
        const result = await fetchTool('get_rule_full_text', args);
        if (!result.parsed.ok || result.parsed.kind !== 'fulltext') throw new Error(describeError(result.status, result.parsed));
        markdown += result.parsed.fullText.markdown;
        sourceUrl = sourceUrl || result.parsed.fullText.sourceUrl;
        args = result.parsed.fullText.next;
        complete = !args;
      }
      return { sections: parse.splitExcerpt(markdown), complete, sourceUrl };
    })();
    loading.catch(() => fullTextCache.delete(key));
    fullTextCache.set(key, loading);
  }
  return fullTextCache.get(key);
}

function renderAnnex(container, section) {
  const block = el('section', 'annex');
  block.appendChild(el('h4', '', [section.label, section.title].filter(Boolean).join(' ')));
  renderProse(block, section.text);
  container.appendChild(block);
}

// The whole article and the appendices it points to; for an appendix block,
// that appendix in full. Kept as text so the copy button can use it too.
async function loadFull(rule, label) {
  const own = parse.annexKey(label);
  if (!ARTICLE_LABEL.test(label || '') && own !== null) {
    const { sections, complete } = await loadFullSections(rule);
    const found = parse.annexSections(sections, [own]);
    if (!found.length) throw new Error(complete ? '이 별표를 전문에서 찾지 못했습니다. 규정 원문 열기로 확인하세요.' : '규정이 길어 이 별표까지 읽지 못했습니다. 규정 원문 열기로 확인하세요.');
    return { title: '', body: found.map(section => section.text).join('\n\n'), extra: [], annexes: [], annexNote: '' };
  }
  const result = await fetchTool('get_rule_content', api.articleArguments(rule, label));
  if (!result.parsed.ok) throw new Error(describeError(result.status, result.parsed));
  const items = result.parsed.article?.articles || [];
  if (!items.length) throw new Error('조문 본문을 찾지 못했습니다.');
  const data = { title: items[0].title, body: items[0].text, extra: items.slice(1), annexes: [], annexNote: '' };
  const wanted = parse.annexRefs(items.map(item => item.text).join('\n'));
  if (wanted.length) {
    try {
      const { sections } = await loadFullSections(rule);
      data.annexes = parse.annexSections(sections, wanted).map(section => ({ label: section.label, title: section.title, text: section.text }));
    } catch {
      data.annexNote = '이 조문이 가리키는 별표를 불러오지 못했습니다. 규정 원문 열기로 확인하세요.';
    }
  }
  return data;
}

const itemHeading = item => [item.label, item.title ? `(${item.title})` : ''].filter(Boolean).join(' ');

function renderFull(full, data) {
  renderProse(full, data.body);
  data.extra.forEach(item => {
    full.appendChild(el('h4', '', itemHeading(item)));
    renderProse(full, item.text);
  });
  data.annexes.forEach(section => renderAnnex(full, section));
  if (data.annexNote) full.appendChild(el('p', 'table-note', data.annexNote));
}

// "조문 전체 보기": the whole text opens inside the same card, below the
// heading, and the same button folds it again. Nothing else on the panel moves.
// `state` tells the copy button what is on screen: the full text or the excerpt.
function expandButton(block, excerpt, rule, label, state) {
  const annexOnly = !ARTICLE_LABEL.test(label || '');
  const openText = annexOnly ? '별표 전체 보기' : '조문 전체 보기';
  const full = el('div', 'full');
  full.hidden = true;
  excerpt.after(full);
  const button = el('button', 'ghost', openText);
  button.type = 'button';
  button.setAttribute('aria-expanded', 'false');
  const show = open => {
    state.open = open;
    full.hidden = !open;
    excerpt.hidden = open;
    button.textContent = open ? '접기' : openText;
    button.setAttribute('aria-expanded', String(open));
    if (!open) block.scrollIntoView({ block: 'nearest' });
  };
  button.addEventListener('click', async () => {
    if (!full.hidden) { show(false); return; }
    if (state.full) { show(true); return; }
    block.querySelector('.expand-error')?.remove();
    button.disabled = true;
    button.textContent = '불러오는 중…';
    try {
      const data = await loadFull(rule, label);
      renderFull(full, data);
      state.full = data;
      show(true);
    } catch (error) {
      full.replaceChildren();
      button.textContent = openText;
      const note = el('p', 'table-note expand-error', error?.message || '네트워크에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.');
      full.after(note);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

// What an article block shows right now, for the copy button: the opened full
// text with its appendices, or the excerpt.
function shownPart(article, state) {
  if (!state.open || !state.full) return { label: article.label, title: article.title, text: article.text, annexes: [] };
  const extra = state.full.extra.map(item => `${itemHeading(item)}\n${item.text}`);
  return {
    label: article.label,
    title: state.full.title || article.title,
    text: [state.full.body, ...extra].filter(Boolean).join('\n\n'),
    annexes: state.full.annexes,
  };
}

// Puts the text on the clipboard, and with it the same content as HTML so a
// table pasted into a document keeps its merged cells.
async function writeClipboard(bundle) {
  if (!bundle || !bundle.text) return false;
  try {
    if (navigator.clipboard?.write && typeof ClipboardItem === 'function') {
      await navigator.clipboard.write([new ClipboardItem({
        'text/plain': new Blob([bundle.text], { type: 'text/plain' }),
        'text/html': new Blob([bundle.html], { type: 'text/html' }),
      })]);
      return true;
    }
  } catch { /* 표 서식 없이 글자만이라도 복사한다. */ }
  try {
    await navigator.clipboard.writeText(bundle.text);
    return true;
  } catch {
    return false;
  }
}

function copyButton(labelText, build, small) {
  const button = el('button', small ? 'ghost copy small' : 'ghost copy', labelText);
  button.type = 'button';
  button.setAttribute('aria-live', 'polite');
  let timer = 0;
  button.addEventListener('click', async () => {
    const ok = await writeClipboard(build());
    button.textContent = ok ? '복사됨' : '복사하지 못했습니다';
    button.classList.toggle('done', ok);
    clearTimeout(timer);
    timer = setTimeout(() => {
      button.textContent = labelText;
      button.classList.remove('done');
    }, 1800);
  });
  return button;
}

// An article's heading with its copy button at the top right of the article.
function articleHead(heading, build) {
  const head = el('div', 'article-head');
  head.appendChild(el('h3', '', heading));
  if (build) head.appendChild(copyButton('조문 복사', build, true));
  return head;
}

// Returns a function that gives the block's current content, so the card's
// own copy button can gather every article as it is shown.
function renderArticle(parent, article, rule, source) {
  const block = el('section', 'article');
  const heading = [article.label, article.title ? `(${article.title})` : ''].filter(Boolean).join(' ');
  const state = { full: null, open: false };
  const current = () => shownPart(article, state);
  block.appendChild(articleHead(heading || '일치 본문', () => copy.articleBundle(current(), source)));
  const excerpt = el('div', 'excerpt');
  renderProse(excerpt, article.text);
  block.appendChild(excerpt);
  if (canExpand(rule, article.label)) {
    const actions = el('div', 'actions');
    actions.appendChild(expandButton(block, excerpt, rule, article.label, state));
    block.appendChild(actions);
  }
  parent.appendChild(block);
  return current;
}

function ruleCard(rule) {
  const card = el('article', 'card');
  const title = el('h2', '', rule.title);
  if (rule.partial) title.appendChild(el('span', 'badge', '일부 확인'));
  card.appendChild(title);
  const bits = [];
  if (rule.revisedAt) bits.push(`개정 ${rule.revisedAt}`);
  card.appendChild(el('p', 'meta', bits.join(' · ') || '개정일 정보 없음'));
  if (!rule.articles.length) card.appendChild(el('p', '', '일치하는 조문 발췌가 없습니다.'));
  const source = { ruleName: rule.title, revisedAt: rule.revisedAt };
  const shown = rule.articles.map(article => renderArticle(card, article, rule, source));
  const actions = el('div', 'actions');
  if (rule.sourceUrl) actions.appendChild(sourceLink('규정 원문 열기', rule.sourceUrl));
  if (shown.length) {
    actions.appendChild(copyButton('카드 전체 복사', () => copy.cardBundle({ ...source, sameSource: true, parts: shown.map(current => current()) })));
  }
  if (actions.childElementCount) card.appendChild(actions);
  return card;
}

// The summary card: sentences cut out of the articles, each with its source.
// `named` shows the group names (universities); one group alone needs none.
function summaryCard(title, groups, named) {
  const card = el('article', 'card summary');
  card.appendChild(el('h2', '', '요약'));
  card.appendChild(el('p', 'meta', '조문 원문에서 그대로 옮긴 문장입니다. 패널이 지어낸 문장은 없습니다.'));
  for (const group of groups) {
    if (named && group.name) card.appendChild(el('h3', '', group.name));
    if (!group.lines.length) {
      card.appendChild(el('p', 'none', summary.NONE));
      continue;
    }
    const list = el('ul', 'summary-lines');
    for (const line of group.lines) {
      const item = el('li');
      item.appendChild(el('span', 'quote', line.text));
      item.appendChild(el('span', 'source', line.source));
      list.appendChild(item);
    }
    card.appendChild(list);
  }
  const actions = el('div', 'actions');
  actions.appendChild(copyButton('요약 복사', () => summary.bundle(title, named ? groups : groups.map(group => ({ ...group, name: '' })))));
  card.appendChild(actions);
  return card;
}

// Articles of Dongguk's rules as one source for the summary.
function ownItems(rules) {
  return rules.flatMap(rule => rule.articles.map(article => ({ ruleName: rule.title, label: article.label, text: article.text })));
}

function renderRules(rules, queryText) {
  viewEl.replaceChildren();
  if (!rules.length) {
    viewEl.appendChild(el('p', 'hint', '보여 줄 규정이 없습니다. 검색어를 더 짧게 바꿔 보세요.'));
    return;
  }
  if (queryText) {
    const known = compare.topicOf(queryText);
    const digest = summary.summarize([{ key: 'dongguk', name: '동국대학교', items: ownItems(rules) }], queryText, known ? known.words : []);
    viewEl.appendChild(summaryCard(`요약 — ${queryText}`, digest.groups, false));
  }
  viewEl.appendChild(toolsCard(rules, queryText, ''));
  rules.forEach(rule => viewEl.appendChild(ruleCard(rule)));
}

// ── Cards for the other server tools ─────────────────────────────────────
// lib/cards.js turns a tool's result into a card model; this draws it. Every
// text node is the model's string; nothing is read as HTML.

function badge(item) {
  return el('span', `badge${item.tone ? ` ${item.tone}` : ''}`, item.text);
}

function labelled(tag, className, label, body) {
  const node = el(tag, className);
  if (label) node.appendChild(el('span', 'label', label));
  node.appendChild(document.createTextNode(body));
  return node;
}

// A button on a card that asks the server for something more: another tool
// for the same rule, the next page, or the ordinary search of a rule.
function actionButton(action, env, small) {
  if (action.kind === 'link') {
    const link = sourceLink(action.label, action.url);
    if (small) link.className = 'small';
    return link;
  }
  const button = el('button', small ? 'ghost small' : 'ghost', action.label);
  button.type = 'button';
  button.addEventListener('click', () => {
    const rule = action.rule || env.rule;
    if (action.kind === 'lookup') runSearch(rule.title, rule.lawId, { plain: true });
    else if (action.kind === 'more') runTool({ ...env.ask, offset: action.offset }, env.rule);
    else runTool(intent.forRule(action.id, { text: env.ask?.text || '', rest: env.ask?.rest || '', ...(action.extra || {}) }), rule);
  });
  return button;
}

function renderItem(item, env) {
  const node = el('li', item.tone || '');
  const head = el('p', 'item-title');
  head.appendChild(el('b', '', item.title));
  item.badges.forEach(entry => head.appendChild(badge(entry)));
  node.appendChild(head);
  for (const line of item.lines) node.appendChild(labelled('p', 'item-line', line.label, line.text));
  for (const quote of item.quotes) node.appendChild(labelled('blockquote', 'quote-box', quote.label, quote.text));
  for (const signal of item.signals) {
    const row = el('p', 'signal');
    row.appendChild(el('span', `badge ${signal.level}`, signal.label));
    row.appendChild(document.createTextNode(signal.text));
    node.appendChild(row);
  }
  if (item.link || item.actions.length) {
    const row = el('div', 'actions');
    if (item.link) row.appendChild(actionButton({ kind: 'link', label: item.link.text, url: item.link.url }, env, true));
    item.actions.forEach(action => row.appendChild(actionButton(action, env, true)));
    node.appendChild(row);
  }
  return node;
}

function diffSide(className, label, body) {
  const side = el('div', `side ${className}`);
  side.appendChild(el('span', 'label', label));
  if (body) renderProse(side, body);
  else side.appendChild(el('p', 'none', '없음'));
  return side;
}

function renderSection(section, env) {
  const block = el('section', 'article');
  if (section.title) block.appendChild(el('h3', '', section.title));
  if (section.note) block.appendChild(el('p', 'table-note', section.note));
  if (section.kind === 'items') {
    if (section.items.length) {
      const items = el('ul', 'items');
      section.items.forEach(item => items.appendChild(renderItem(item, env)));
      block.appendChild(items);
    }
  } else if (section.kind === 'facts') {
    const facts = el('dl', 'facts');
    for (const item of section.items) {
      if (item.label) facts.appendChild(el('dt', '', item.label));
      facts.appendChild(el('dd', item.label ? '' : 'wide', item.text));
    }
    block.appendChild(facts);
  } else if (section.kind === 'outline') {
    const outline = el('ul', 'outline');
    for (const item of section.items) {
      const row = el('li', item.level <= 2 ? 'chapter' : 'entry');
      if (item.article && env.rule) {
        const button = el('button', '', item.text);
        button.type = 'button';
        button.addEventListener('click', () => runTool(intent.forRule('article', { article: item.article }), env.rule));
        row.appendChild(button);
      } else row.textContent = item.text;
      outline.appendChild(row);
    }
    block.appendChild(outline);
  } else if (section.kind === 'prose') {
    renderProse(block, section.text);
  } else if (section.kind === 'diff') {
    // Each change folds. A short list of short changes starts open.
    for (const item of section.items) {
      const change = document.createElement('details');
      change.className = 'diff';
      change.open = section.items.length <= 3 && item.before.length + item.after.length < 1500;
      change.appendChild(el('summary', '', item.title));
      change.appendChild(diffSide('before', '이전', item.before));
      change.appendChild(diffSide('after', '이후', item.after));
      if (item.truncated) change.appendChild(el('p', 'table-note', '길어서 일부만 받았습니다. 규정 원문으로 확인하세요.'));
      block.appendChild(change);
    }
  }
  return block;
}

function toolCard(model, env) {
  const card = el('article', 'card tool');
  const title = el('h2', '', model.heading);
  if (model.partial) title.appendChild(el('span', 'badge', '일부 확인'));
  card.appendChild(title);
  card.appendChild(el('p', 'meta', [...model.meta, `서버 도구 ${model.tool}`].join(' · ')));
  model.cautions.forEach(note => card.appendChild(el('p', 'caution', note)));
  if (model.empty) card.appendChild(el('p', 'none', model.empty));
  model.sections.forEach(section => card.appendChild(renderSection(section, env)));
  model.notes.forEach(note => card.appendChild(el('p', 'table-note', note)));
  const actions = el('div', 'actions');
  if (model.sourceUrl) actions.appendChild(sourceLink('규정 원문 열기', model.sourceUrl));
  model.actions.forEach(action => actions.appendChild(actionButton(action, env)));
  actions.appendChild(copyButton('카드 전체 복사', () => cards.bundle(model)));
  card.appendChild(actions);
  return card;
}

// The summary of a tool's result: the server's own names, counts and dates.
function factsSummaryCard(model) {
  const card = el('article', 'card summary');
  card.appendChild(el('h2', '', '요약'));
  card.appendChild(el('p', 'meta', '서버가 돌려준 값을 그대로 옮겼습니다. 패널이 지어낸 문장은 없습니다.'));
  const facts = el('dl', 'facts');
  for (const line of model.summary) {
    facts.appendChild(el('dt', '', line.label));
    facts.appendChild(el('dd', '', line.text));
  }
  card.appendChild(facts);
  const actions = el('div', 'actions');
  actions.appendChild(copyButton('요약 복사', () => cards.summaryBundle(model)));
  card.appendChild(actions);
  return card;
}

function showCard(model, env) {
  viewEl.replaceChildren();
  if (model.summary.length) viewEl.appendChild(factsSummaryCard(model));
  viewEl.appendChild(toolCard(model, env));
  const caution = model.cautions.length ? ' 카드 위쪽의 안내를 먼저 확인하세요.' : '';
  setStatus((model.empty ? `${model.heading}: ${model.empty}` : `${model.heading} 결과입니다.`) + caution, Boolean(caution));
}

// "다른 도구로 보기": the same rule or the same words through another tool.
// `active` is the tool whose result is on screen; it is left out.
function toolsCard(rules, queryText, active) {
  const card = el('article', 'card tools');
  card.appendChild(el('h2', '', '다른 도구로 보기'));
  let rule = rules[0] || null;
  const words = String(queryText || '').trim();
  if (rule) {
    const row = el('div', 'row');
    if (rules.length > 1) {
      const pick = document.createElement('select');
      pick.setAttribute('aria-label', '규정 선택');
      rules.forEach((entry, index) => {
        const option = el('option', '', entry.title);
        option.value = String(index);
        pick.appendChild(option);
      });
      pick.addEventListener('change', () => { rule = rules[Number(pick.value)] || rules[0]; });
      row.appendChild(pick);
    } else row.appendChild(el('span', 'label', `「${rule.title}」`));
    for (const id of intent.RULE_TOOLS) {
      if (id === active) continue;
      const button = el('button', 'ghost small', intent.byId(id).label);
      button.type = 'button';
      button.addEventListener('click', () => runTool(intent.forRule(id, { text: '', rest: '' }), rule));
      row.appendChild(button);
    }
    card.appendChild(row);
  }
  const row = el('div', 'row');
  if (words) row.appendChild(el('span', 'label', '이 검색어로'));
  if (words && active !== 'deep') {
    const button = el('button', 'ghost small', intent.byId('deep').label);
    button.type = 'button';
    button.addEventListener('click', () => runTool(intent.forRule('deep', { rest: words })));
    row.appendChild(button);
  }
  // A rule's name is searched by a short word, not by a sentence.
  if (words && active !== 'titles' && words.length <= 15 && words.split(' ').length <= 2) {
    const button = el('button', 'ghost small', intent.byId('titles').label);
    button.type = 'button';
    button.addEventListener('click', () => runTool(intent.forRule('titles', { rest: words })));
    row.appendChild(button);
  }
  if (active && (words || rule)) {
    const button = el('button', 'ghost small', '보통 검색');
    button.type = 'button';
    button.addEventListener('click', () => runSearch(words || rule.title, words ? null : rule.lawId, { plain: true }));
    row.appendChild(button);
  }
  if (row.querySelector('button')) card.appendChild(row);
  return card;
}

// Rules checked for a revision since the browser started, so the next check
// can say whether one was revised since: { lawId: { historyId, at } }. Kept in
// session memory only; nothing is written to disk.
const SEEN_KEY = 'seenRevisions';
const SEEN_MAX = 300;

async function readSeen() {
  try {
    const stored = await chrome.storage.session.get(SEEN_KEY);
    return stored[SEEN_KEY] && typeof stored[SEEN_KEY] === 'object' ? stored[SEEN_KEY] : {};
  } catch {
    return {};
  }
}

async function saveSeen(snapshot) {
  const entries = Object.entries(snapshot || {}).filter(([, historyId]) => Number.isSafeInteger(Number(historyId)));
  if (!entries.length) return;
  try {
    const seen = await readSeen();
    const at = new Date().toISOString();
    for (const [lawId, historyId] of entries) seen[lawId] = { historyId: Number(historyId), at };
    const keys = Object.keys(seen).sort((a, b) => String(seen[a].at).localeCompare(String(seen[b].at)));
    keys.slice(0, Math.max(0, keys.length - SEEN_MAX)).forEach(key => delete seen[key]);
    await chrome.storage.session.set({ [SEEN_KEY]: seen });
  } catch { /* 저장하지 못하면 다음 확인도 '첫 확인'으로 나온다. */ }
}

function daysAgo(days) {
  const date = new Date(Date.now() - days * 86400000);
  const two = n => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

// Finds the rule a request names by the server's search by name
// (api.resolveRule). When no rule has that name, the ordinary search reads
// the words more loosely, but what it lists is only offered as candidates:
// the rule it happens to list first is never taken for the rule asked about.
const NAME_SEARCH_LIMIT = 20;
async function findRule(name, seq) {
  const found = await api.resolveRule(name, async keyword => {
    const byName = await callTool('search_rule', { keyword, limit: NAME_SEARCH_LIMIT }, seq);
    if (!byName) return null;
    return byName.parsed.ok && byName.parsed.kind === 'search' ? byName.parsed.rules : [];
  });
  if (!found || found.kind !== 'none') return found;
  const loose = await callTool('lookup_dongguk_rule', { query: name, max_rules: 3, max_sections: 1, max_chars: 1000 }, seq);
  if (!loose) return null;
  const candidates = loose.parsed.ok && loose.parsed.kind === 'lookup' ? loose.parsed.rules : (loose.parsed.candidates || []);
  return { ...found, candidates };
}

// The final consonant of a word's last syllable, 0 when it has none.
function finalOf(word) {
  const code = String(word || '').trim().slice(-1).charCodeAt(0);
  return code >= 0xac00 && code <= 0xd7a3 ? (code - 0xac00) % 28 : 0;
}

// "「여비규정」으로", "「연구비 관리 내규」로".
function towards(title) {
  const final = finalOf(title);
  return `「${title}」${final !== 0 && final !== 8 ? '으로' : '로'}`;
}

// "‘타대학’을", "‘타교’를".
function quotedObject(word) {
  return `‘${word}’${finalOf(word) ? '을' : '를'}`;
}

// The ordinary search found no rule at all.
function foundNothing(parsed) {
  return parsed.ok ? !parsed.rules.length : parsed.code === 'NOT_FOUND' && !parsed.candidates.length;
}

function toolFailure(result, rule, ask) {
  const cut = ask.id === 'verify' ? cards.failureNote(ask.draft, result.parsed?.code) : '';
  setStatus([cut, describeError(result.status, result.parsed)].filter(Boolean).join(' '), true);
  viewEl.replaceChildren(toolsCard(rule ? [rule] : [], ask.text, ask.id));
}

// Calls the tool for a request and draws its result. Returns the rules the
// result is about, or null when nothing was drawn.
async function showTool(ask, rule, seq) {
  const env = { ask, rule };
  const context = { rule, offset: ask.offset, fromHistoryId: ask.fromHistoryId, toHistoryId: ask.toHistoryId, draft: ask.draft };
  if (ask.id === 'fulltext') {
    // Another revision than the one found has its own address and date.
    const target = ask.historyId ? { lawId: rule.lawId, title: rule.title, historyId: ask.historyId } : rule;
    const { sections, complete, sourceUrl } = await loadFullSections(target);
    if (seq !== requestSeq) return null;
    showCard(cards.fullText({ rule: { ...target, sourceUrl: target.sourceUrl || sourceUrl }, sections, complete, annexKeys: parse.annexRefs(ask.text) }), env);
    return [rule];
  }
  if (ask.id === 'versions' && !context.fromHistoryId) {
    const listed = await callTool('list_rule_history', { law_id: rule.lawId }, seq);
    if (!listed) return null;
    if (!listed.parsed.ok || listed.parsed.kind !== 'card') { toolFailure(listed, rule, ask); return null; }
    const { latest, previous } = cards.revisions(listed.parsed.data);
    if (!latest || !previous) {
      const model = cards.build('list_rule_history', listed.parsed.data, { rule });
      model.notes.push(cards.NOTICE.oneRevision);
      showCard(model, env);
      setStatus(cards.NOTICE.oneRevision);
      return [rule];
    }
    context.fromHistoryId = previous.historyId;
    context.toHistoryId = latest.historyId;
  }
  if (ask.id === 'updates') {
    if (rule) {
      const seen = (await readSeen())[rule.lawId];
      if (seen) {
        context.seenHistoryId = seen.historyId;
        context.seenAt = cards.when(seen.at);
      }
    } else context.since = daysAgo(90);
  }
  if (ask.id === 'references') context.incomingFirst = /[을를]\s*(?:인용|참조)|어디(?:서|에서)\s*(?:인용|참조)|(?:인용|참조)\s*(?:된|되는)/.test(ask.text);
  const step = api.toolArguments(ask, context);
  const result = await callTool(step.tool, step.args, seq);
  if (!result) return null;
  if (!result.parsed.ok) { toolFailure(result, rule, ask); return null; }
  const parsed = result.parsed;
  if (parsed.kind === 'article') {
    const found = parsed.article;
    const shown = {
      lawId: found.lawId || rule.lawId,
      historyId: found.historyId,
      title: found.title || rule.title,
      revisedAt: found.revisedAt,
      sourceUrl: found.sourceUrl || parse.ruleUrl(found.lawId || rule.lawId, found.historyId),
      partial: false,
      articles: found.articles,
    };
    viewEl.replaceChildren(ruleCard(shown));
    setStatus(found.articles.length ? `「${shown.title}」 ${ask.article} 조문입니다. 서버 도구 ${step.tool}의 결과입니다.` : '조문 본문을 찾지 못했습니다.', !found.articles.length);
    return [shown];
  }
  if (parsed.kind === 'search') {
    showCard(cards.build('search_rule', parsed.data, context), env);
    return [];
  }
  if (parsed.kind !== 'card') { toolFailure({ status: result.status, parsed: { message: '이 도구의 결과를 읽지 못했습니다.' } }, rule, ask); return null; }
  if (parsed.tool === 'search_rule_deep') {
    const { model, rules } = cards.deep(parsed.data);
    viewEl.replaceChildren();
    if (rules.length) {
      const known = compare.topicOf(ask.rest);
      const digest = summary.summarize([{ key: 'dongguk', name: '동국대학교', items: ownItems(rules) }], ask.rest, known ? known.words : []);
      viewEl.appendChild(summaryCard(`요약 — ${ask.rest}`, digest.groups, false));
    }
    viewEl.appendChild(toolCard(model, env));
    rules.forEach(entry => viewEl.appendChild(ruleCard(entry)));
    setStatus(model.empty || `규정 ${rules.length}건에서 찾았습니다. 서버 도구 ${model.tool}의 결과입니다.`);
    return rules;
  }
  const model = cards.build(parsed.tool, parsed.data, context);
  if (!model) { toolFailure({ status: result.status, parsed: { message: '이 도구의 결과를 읽지 못했습니다.' } }, rule, ask); return null; }
  if (model.snapshot && rule) saveSeen(model.snapshot);
  showCard(model, env);
  return rule ? [rule] : [];
}

// A question that asks for one of the server's other tools (lib/intent.js),
// or a button that does. `known` is the rule when the button already has it.
async function runTool(ask, known) {
  if (!ask) return;
  const seq = ++requestSeq;
  if (ask.text) {
    currentQuery = ask.text;
    queryEl.value = ask.text;
  }
  viewEl.replaceChildren();
  let rule = known || null;
  let others = [];
  let guessed = false;
  try {
    if (ask.needsRule && !rule) {
      if (!ask.ruleQuery) {
        setStatus(`어느 규정인지 이름을 함께 적어 주세요. 예: ${intent.byId(ask.id).example}`, true);
        return;
      }
      setStatus(`‘${ask.ruleQuery}’ 규정을 찾는 중입니다.`);
      const found = await findRule(ask.ruleQuery, seq);
      if (!found || seq !== requestSeq) return;
      if (!found.rule) {
        // No rule of that name: nothing is looked up in a rule the reader did
        // not name. The reader picks one, or searches the ordinary way.
        if (!found.candidates.length) {
          await runSearch(ask.text || ask.ruleQuery, null, { plain: true, note: `‘${ask.ruleQuery}’ 이름의 규정을 찾지 못해 보통 검색으로 찾았습니다.` });
          return;
        }
        const several = found.kind === 'candidates';
        setStatus(several
          ? `‘${ask.ruleQuery}’이(가) 이름에 든 규정이 여럿입니다. 볼 규정을 고르세요.`
          : `‘${ask.ruleQuery}’ 이름의 규정을 찾지 못했습니다. 비슷한 규정을 후보로 보여 드립니다.`, !several);
        renderCandidates(found.candidates, candidate => runTool({ ...ask, text: '' }, candidate),
          `${several ? '이름이 꼭 맞는 규정이 없습니다.' : '이 이름의 규정이 없어 어느 규정인지 정하지 않았습니다.'} 고르면 그 규정의 ${ask.label} 결과를 보여 줍니다.`);
        viewEl.appendChild(toolsCard([], ask.text || ask.ruleQuery, ask.id));
        return;
      }
      rule = found.rule;
      others = found.others;
      guessed = found.kind === 'guess';
    }
    setStatus(`${rule ? `「${rule.title}」 ` : ''}${ask.label} 결과를 불러오는 중입니다.`);
    const rules = await showTool(ask, rule, seq);
    if (!rules || seq !== requestSeq) return;
    // The rule was chosen for the reader: the status line says so.
    if (guessed) setStatus(`이름이 정확히 맞지 않아 ${towards(rule.title)} 찾았습니다. ${statusEl.textContent}`, true);
    if (others.length) {
      const hint = el('div', 'card tools');
      hint.appendChild(el('p', 'meta', `‘${ask.ruleQuery}’ 이름에 맞는 규정이 더 있습니다. 다른 규정으로 보려면 고르세요.`));
      const row = el('div', 'row');
      for (const other of others) {
        const button = el('button', 'ghost small', other.title);
        button.type = 'button';
        button.addEventListener('click', () => runTool({ ...ask, text: '' }, other));
        row.appendChild(button);
      }
      hint.appendChild(row);
      viewEl.appendChild(hint);
    }
    viewEl.appendChild(toolsCard(rules, ask.text, ask.id));
  } catch (error) {
    if (seq !== requestSeq) return;
    setStatus(error?.code === 'INVALID_ARGUMENT' ? error.message : (error?.message || '네트워크에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.'), true);
    viewEl.replaceChildren(toolsCard(rule ? [rule] : [], ask.text, ask.id));
  }
}

// Rules to pick from when one is not settled. `pick` is what a choice does;
// without it the ordinary search runs again within the chosen rule.
const CANDIDATE_MAX = 10;
function renderCandidates(candidates, pick, hint) {
  viewEl.replaceChildren();
  const card = el('article', 'card candidates');
  card.appendChild(el('h2', '', '규정 후보'));
  card.appendChild(el('p', 'meta', hint || '하나가 정해지지 않았습니다. 볼 규정을 고르면 그 규정의 조문을 다시 찾습니다.'));
  candidates.slice(0, CANDIDATE_MAX).forEach(candidate => {
    const row = el('div', 'actions');
    const button = el('button', 'ghost', `${candidate.title}${candidate.revisedAt ? ` · ${candidate.revisedAt}` : ''}`);
    button.type = 'button';
    button.addEventListener('click', () => (pick ? pick(candidate) : runSearch(currentQuery, candidate.lawId)));
    row.appendChild(button);
    card.appendChild(row);
  });
  if (candidates.length > CANDIDATE_MAX) card.appendChild(el('p', 'table-note', `후보가 많아 앞의 ${CANDIDATE_MAX}건만 보였습니다. 규정 이름을 더 정확히 적어 보세요.`));
  viewEl.appendChild(card);
}

// "타대학 학점 인정 기준" is about Dongguk's own rule, so the ordinary search
// answers it. The comparison is one press away for the reader who meant it.
// `missed` says the search of Dongguk's rules found nothing: the button is
// there all the same.
function offerComparison(queryText, wanted, missed) {
  const asked = { ...wanted, compare: true, offered: false };
  if (!compare.plan(asked)) return;
  const card = el('article', 'card tools offer');
  const lead = missed
    ? `동국대 규정을 묻는 말로 보고 찾았으나 찾지 못했습니다. 다른 대학의 「${asked.topic}」 규정을 보려면 누르세요.`
    : `동국대 규정을 묻는 말로 보고 동국대 규정에서 찾았습니다. 다른 대학의 「${asked.topic}」 규정과 견주어 보려면 누르세요.`;
  card.appendChild(el('p', 'meta', `${lead} 각 대학 사이트를 읽어 1분까지 걸릴 수 있습니다.`));
  const row = el('div', 'row');
  const button = el('button', 'ghost small', '타대학과 비교');
  button.type = 'button';
  button.addEventListener('click', () => runComparison(queryText, asked));
  row.appendChild(button);
  card.appendChild(row);
  viewEl.prepend(card);
}

const SCHOOL_BADGES = { none: '자료 없음', failed: '조회 실패', unsupported: '지원하지 않는 대학' };
const SCHOOL_MESSAGES = {
  none: '조회한 범위에서 이 주제의 규정을 찾지 못했습니다. 규정이 없다는 뜻은 아닙니다.',
  failed: '이 대학의 규정 사이트를 조회하지 못했습니다. 잠시 뒤 다시 검색해 보세요.',
  unsupported: '이 대학은 비교 대상에 등록되어 있지 않습니다.',
};

// One university of a comparison: its rule, the articles the server quoted,
// and for delegation tables the appendix rows. Text is the server's quote.
function schoolCard(school) {
  const card = el('article', 'card school');
  const title = el('h2', '', school.name);
  if (SCHOOL_BADGES[school.state]) title.appendChild(el('span', `badge ${school.state}`, SCHOOL_BADGES[school.state]));
  else if (school.partial) title.appendChild(el('span', 'badge', '일부 확인'));
  card.appendChild(title);
  // When every quoted article is from one rule, its dates and link are shown
  // once for the card instead of under each article.
  const datesOf = item => [item.revisedAt ? `개정 ${item.revisedAt}` : '', item.effectiveAt ? `시행 ${item.effectiveAt}` : ''].filter(Boolean).join(' · ');
  const same = pick => school.items.length > 0 && school.items.every(item => pick(item) === pick(school.items[0]));
  const oneRule = same(item => item.ruleName) && same(item => item.url) && same(datesOf);
  const meta = [school.ruleName, oneRule ? datesOf(school.items[0]) : ''].filter(Boolean).join(' · ');
  if (meta) card.appendChild(el('p', 'meta', meta));
  if (SCHOOL_MESSAGES[school.state]) {
    card.appendChild(el('p', '', SCHOOL_MESSAGES[school.state] + (school.code ? ` (${school.code})` : '')));
  }
  for (const item of school.items) {
    const block = el('section', 'article');
    const heading = [item.label, item.title ? `(${item.title})` : ''].filter(Boolean).join(' ');
    block.appendChild(articleHead(heading || '근거 조문', item.text ? () => copy.articleBundle(item, { school: school.name, ruleName: school.ruleName }) : null));
    if (item.ruleName && item.ruleName !== school.ruleName) block.appendChild(el('p', 'meta', item.ruleName));
    if (item.text) renderProse(block, item.text);
    if (!oneRule && datesOf(item)) block.appendChild(el('p', 'meta', datesOf(item)));
    if (!oneRule && item.url) {
      const actions = el('div', 'actions');
      actions.appendChild(sourceLink('원문 열기', item.url));
      block.appendChild(actions);
    }
    card.appendChild(block);
  }
  if (school.appendixRows.length) {
    const block = el('section', 'article');
    block.appendChild(el('h3', '', '별표에서 읽은 행'));
    const list = el('ul', 'cell-rows');
    for (const row of school.appendixRows) {
      const line = el('li');
      line.appendChild(el('b', '', row.matter));
      line.appendChild(document.createTextNode([row.mark, row.meaning].filter(Boolean).map(part => ` · ${part}`).join('')));
      list.appendChild(line);
    }
    block.appendChild(list);
    card.appendChild(block);
  } else if (school.amounts.length) {
    const block = el('section', 'article');
    block.appendChild(el('h3', '', '원문에 적힌 금액'));
    const list = el('ul', 'cell-rows');
    school.amounts.forEach(amount => list.appendChild(el('li', '', amount)));
    block.appendChild(list);
    card.appendChild(block);
  }
  if (school.note) card.appendChild(el('p', 'table-note', school.note));
  const actions = el('div', 'actions');
  if (oneRule && school.items[0].url) actions.appendChild(sourceLink('규정 원문 열기', school.items[0].url));
  if (school.items.length) {
    const first = school.items[0];
    actions.appendChild(copyButton('카드 전체 복사', () => copy.cardBundle({
      school: school.name,
      ruleName: school.ruleName,
      revisedAt: oneRule ? first.revisedAt : '',
      effectiveAt: oneRule ? first.effectiveAt : '',
      url: oneRule ? first.url : '',
      sameSource: oneRule,
      parts: school.items,
      appendixRows: school.appendixRows,
      amounts: school.amounts,
    })));
  }
  if (actions.childElementCount) card.appendChild(actions);
  return card;
}

// A comparison. The whole list shows every university and then what the
// ordinary search finds in Dongguk's rules. A tab shows one university alone.
// Every part stays on the page and is only hidden, so changing the tab needs
// no new search, and an opened article stays opened.
function renderComparison(comparison, own, queryText, rest) {
  viewEl.replaceChildren();
  viewEl.appendChild(el('p', 'hint', '대학마다 규정에서 주제에 맞는 조문을 그대로 옮겼습니다. 나란히 있다고 같은 기준이라는 뜻은 아닙니다. 금액과 별표는 각 대학 원문에서 확인하세요.'));
  const known = compare.TOPICS.find(entry => entry.topic === comparison.topic);
  const digest = summary.summarize(
    comparison.schools.map(school => ({ key: school.key, name: school.name, items: school.items })),
    rest || comparison.topic,
    known ? known.words : [],
  );
  const parts = [];
  const add = (kind, key, node) => {
    parts.push({ kind, key, node });
    return node;
  };
  const tabs = el('nav', 'tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '대학 선택');
  viewEl.appendChild(tabs);
  viewEl.appendChild(add('summary-all', '', summaryCard(`요약 — ${queryText}`, digest.groups, true)));
  comparison.schools.forEach((school, index) => {
    const back = el('button', 'ghost back', '← 전체 목록으로');
    back.type = 'button';
    back.addEventListener('click', () => select('all'));
    const row = el('div', 'actions');
    row.appendChild(back);
    viewEl.appendChild(add('back', school.key, row));
    viewEl.appendChild(add('summary-school', school.key, summaryCard(`${school.name} 요약 — ${queryText}`, [digest.groups[index]], false)));
    viewEl.appendChild(add('school', school.key, schoolCard(school)));
  });
  viewEl.appendChild(add('own', 'dongguk', el('h2', 'section-title', '동국대 규정에서 찾은 조문')));
  if (own?.parsed?.ok && own.parsed.kind === 'lookup' && own.parsed.rules.length) {
    own.parsed.rules.forEach(rule => viewEl.appendChild(add('own', 'dongguk', ruleCard(rule))));
  } else {
    viewEl.appendChild(add('own', 'dongguk', el('p', 'hint', own?.parsed?.message || '동국대 규정 검색 결과를 함께 가져오지 못했습니다. 주제만 적어 다시 검색해 보세요.')));
  }

  let current = 'all';
  let listScroll = 0;
  const buttons = new Map();
  function select(key) {
    if (current === 'all' && key !== 'all') listScroll = window.scrollY;
    current = key;
    for (const part of parts) part.node.hidden = !compare.visibleIn(key, part);
    for (const [tabKey, button] of buttons) {
      button.classList.toggle('on', tabKey === key);
      button.setAttribute('aria-selected', String(tabKey === key));
    }
    // Back in the list: where the reader was. In one university: its top.
    if (key === 'all') window.scrollTo(0, listScroll);
    else tabs.scrollIntoView({ block: 'start' });
  }
  for (const tab of compare.tabsFor(comparison.schools)) {
    const button = el('button', `ghost tab${tab.state && tab.state !== 'found' ? ' muted' : ''}`, tab.label);
    button.type = 'button';
    button.setAttribute('role', 'tab');
    button.addEventListener('click', () => select(tab.key));
    buttons.set(tab.key, button);
    tabs.appendChild(button);
  }
  select('all');
}

function describeError(status, parsed) {
  if (status === 429) return '호출이 많아 잠시 뒤 다시 검색해 주세요. 공용 서버는 접속 주소마다 분당 횟수 제한이 있습니다.';
  if (status === 403 || /origin is not allowed/i.test(parsed?.message || '')) {
    return '공용 규정 서버가 브라우저 확장의 접속을 아직 허용하지 않습니다. 서버에 확장 출처 허용이 반영된 뒤 다시 검색하세요.';
  }
  if (parsed?.code === 'SENSITIVE_INPUT') return parsed.message || sensitive.MESSAGE;
  if (parsed && parsed.message) return parsed.hint ? `${parsed.message} ${parsed.hint}` : parsed.message;
  if (status) return `서버 응답 ${status}으로 검색하지 못했습니다.`;
  return '네트워크에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.';
}

async function fetchTool(name, args) {
  const request = api.buildRequest(name, args);
  const response = await fetch(request.url, request.init);
  const text = await response.text();
  let payload;
  try { payload = parse.parseRpcPayload(text); }
  catch { return { status: response.status, parsed: { ok: false, code: 'BAD_RESPONSE', message: '응답을 읽지 못했습니다.' } }; }
  return { status: response.status, parsed: parse.parseToolResult(payload) };
}

// A search result is dropped when a newer search has started meanwhile.
async function callTool(name, args, seq) {
  const result = await fetchTool(name, args);
  return seq === requestSeq ? result : null;
}

function renderFaqList() {
  viewEl.replaceChildren();
  const card = el('article', 'card');
  card.appendChild(el('h2', '', '자주 묻는 질문'));
  card.appendChild(el('p', 'meta', faqPack?.notice || '미리 적어 둔 답입니다. 금액이 발췌에 없으면 확인 필요라고 표시합니다.'));
  const list = el('ul', 'faq-list');
  for (const entry of faqPack?.entries || []) {
    const item = el('li');
    const button = el('button', '', entry.question);
    button.type = 'button';
    button.addEventListener('click', () => showFaq([entry], entry.question));
    item.appendChild(button);
    list.appendChild(item);
  }
  card.appendChild(list);
  viewEl.appendChild(card);
  viewEl.appendChild(examplesCard());
}

// What can be asked: one example for each server tool. A press runs it.
function examplesCard() {
  const card = el('article', 'card tools');
  card.appendChild(el('h2', '', '이렇게도 물을 수 있습니다'));
  card.appendChild(el('p', 'meta', '질문에 든 말에 따라 규정 서버의 도구 16개 가운데 맞는 것을 부릅니다. 누르면 예시 질문으로 찾습니다.'));
  const row = el('div', 'row');
  for (const entry of intent.TOOL_MAP) {
    const button = el('button', 'ghost small', entry.label);
    button.type = 'button';
    button.title = entry.example;
    button.addEventListener('click', () => runSearch(entry.example, null, { skipFaq: true }));
    row.appendChild(button);
  }
  card.appendChild(row);
  return card;
}

function showFaq(entries, queryText) {
  currentQuery = queryText;
  queryEl.value = queryText;
  viewEl.replaceChildren();
  setStatus('자주 묻는 질문에서 찾았습니다. 저장된 발췌이며, 최신 원문은 조문 전체 보기나 규정 검색으로 확인하세요.');
  for (const entry of entries) {
    const card = el('article', 'card');
    card.appendChild(el('h2', '', entry.question));
    if (entry.status === 'needs_check') card.appendChild(el('p', 'meta', '확인 필요'));
    card.appendChild(el('p', '', entry.answer));
    const source = entry.source || {};
    const where = [source.ruleName, source.article, source.articleTitle ? `(${source.articleTitle})` : ''].filter(Boolean).join(' ');
    card.appendChild(el('p', 'meta', where + (source.revisedAt ? ` · 개정 ${source.revisedAt}` : '')));
    const excerpt = el('div', 'excerpt');
    if (source.excerpt) renderProse(excerpt, source.excerpt);
    card.appendChild(excerpt);
    const actions = el('div', 'actions');
    const rule = { title: source.ruleName, lawId: source.lawId, historyId: source.historyId };
    const state = { full: null, open: false };
    if (ARTICLE_LABEL.test(source.article || '') && canExpand(rule, source.article)) {
      actions.appendChild(expandButton(card, excerpt, rule, source.article, state));
    }
    if (source.sourceUrl) actions.appendChild(sourceLink('규정 원문 열기', source.sourceUrl));
    if (source.excerpt) {
      const article = { label: source.article || '', title: source.articleTitle || '', text: source.excerpt };
      actions.appendChild(copyButton('조문 복사', () => copy.articleBundle(shownPart(article, state), { ruleName: source.ruleName, revisedAt: source.revisedAt })));
    }
    const more = el('button', 'ghost', '이 말로 규정 검색');
    more.type = 'button';
    more.addEventListener('click', () => runSearch(queryText, null, { skipFaq: true }));
    actions.appendChild(more);
    card.appendChild(actions);
    viewEl.appendChild(card);
  }
}

function ensureFaq() {
  if (!faqLoading) faqLoading = loadFaq().then(pack => { faqPack = pack; return pack; });
  return faqLoading;
}

async function loadFaq() {
  try {
    const response = await fetch(api.FAQ_URL, { credentials: 'omit', headers: { Accept: 'application/json' } });
    if (response.ok) {
      const remote = faq.validate(await response.json());
      if (remote) return remote;
    }
  } catch { /* 서버에 아직 없을 때는 확장에 포함한 파일을 쓴다. */ }
  try {
    const bundled = await fetch(chrome.runtime.getURL('faq.json'));
    return faq.validate(await bundled.json());
  } catch {
    return null;
  }
}

async function runSearch(rawQuery, lawId, options = {}) {
  // A draft to check for citations may be longer than a search, and it keeps
  // its line breaks: the server reads citations paragraph by paragraph.
  const routed = !lawId && !options.plain;
  const kept = api.normalizeDraft(rawQuery);
  // Whether it is a draft is read from the whole text: one whose citations
  // all come after the limit is still a draft, and the card says it was cut.
  const draft = routed ? intent.detect(rawQuery) : null;
  const normalized = draft?.id === 'verify' ? kept : api.normalizeQuery(rawQuery, api.QUERY_MAX);
  if (!normalized.text) {
    setStatus('검색어를 입력하세요.', true);
    return;
  }
  // The same text on one line as well: a number must not pass by standing on two lines.
  if (sensitive.hasSensitiveInput(normalized.text) || sensitive.hasSensitiveInput(normalized.text.replace(/\s+/g, ' '))) {
    queryEl.value = '';
    viewEl.replaceChildren();
    setStatus(sensitive.MESSAGE, true);
    return;
  }
  let wanted = null;
  if (routed) {
    if (draft?.id === 'verify') {
      // A selection from a page arrives on one line: the browser gives no line breaks.
      const state = { total: kept.total, sent: kept.text.length, truncated: kept.truncated, paragraphs: kept.paragraphs, oneSentence: kept.oneSentence, selection: Boolean(options.selection) };
      await runTool({ ...draft, text: kept.text, rest: kept.text, draft: state });
      return;
    }
    wanted = compare.detect(normalized.text);
    if (wanted.compare) {
      await runComparison(normalized.text, wanted);
      return;
    }
    // One of the server's other tools, when the question asks for it.
    const ask = intent.detect(normalized.text);
    if (ask) {
      const before = requestSeq;
      await runTool(ask);
      // Only while this request's result is still the one on screen.
      if (wanted.offered && requestSeq === before + 1) offerComparison(normalized.text, wanted);
      return;
    }
  }
  if (routed && !options.skipFaq) {
    if (!faqPack) await ensureFaq();
    const hits = faq.matchFaq(faqPack, normalized.text);
    if (hits.length) {
      showFaq(hits, normalized.text);
      if (wanted?.offered) offerComparison(normalized.text, wanted);
      return;
    }
  }
  currentQuery = normalized.text;
  queryEl.value = normalized.text;
  const seq = ++requestSeq;
  setStatus(normalized.truncated ? '검색어가 길어 앞부분만 찾아 보는 중입니다.' : '규정을 찾는 중입니다.');
  viewEl.replaceChildren();
  const args = api.lookupArguments(normalized.text);
  if (lawId) args.law_id = lawId;
  let result;
  // "타대학 교류학생 등록금 납부": Dongguk's rules seldom say 타대학, so the
  // question as written may find nothing. Then it is searched once more
  // without that word, and the status line says so.
  let again = null;
  try {
    result = await callTool('lookup_dongguk_rule', args, seq);
    const retry = result && seq === requestSeq && foundNothing(result.parsed) ? compare.withoutOthers(wanted, normalized.text) : null;
    if (retry) {
      setStatus(`${quotedObject(retry.word)} 빼고 다시 찾는 중입니다.`);
      const second = await callTool('lookup_dongguk_rule', api.lookupArguments(retry.query), seq);
      if (!second) return;
      // The second answer stands unless it found nothing either.
      again = { ...retry, used: !foundNothing(second.parsed) };
      if (again.used) result = second;
    }
  } catch {
    if (seq === requestSeq) setStatus('네트워크에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.', true);
    return;
  }
  if (!result || seq !== requestSeq) return;
  const without = again?.used ? `${quotedObject(again.word)} 빼고 찾았습니다.` : '';
  if (!result.parsed.ok) {
    if (result.parsed.candidates?.length) {
      setStatus([without, result.parsed.message || '여러 규정 후보가 있습니다.'].filter(Boolean).join(' '), Boolean(without));
      renderCandidates(result.parsed.candidates, again?.used ? candidate => runSearch(again.query, candidate.lawId) : undefined);
      if (wanted?.offered) offerComparison(normalized.text, wanted);
      return;
    }
    const tried = again && !again.used ? `${quotedObject(again.word)} 빼고 다시 찾아도 없었습니다.` : '';
    setStatus([describeError(result.status, result.parsed), tried].filter(Boolean).join(' '), true);
    // Nothing found in Dongguk's rules: the comparison is still one press
    // away. Not after another failure, such as too many calls.
    if (wanted?.offered && foundNothing(result.parsed)) offerComparison(normalized.text, wanted, true);
    return;
  }
  const count = result.parsed.rules.reduce((sum, rule) => sum + rule.articles.length, 0);
  const found = count ? `조문 ${count}곳을 찾았습니다.` : '규정은 찾았으나 일치하는 조문 발췌가 없습니다. 아래 ‘다른 도구로 보기’로 목차나 전문을 볼 수 있습니다.';
  setStatus([options.note, without, found].filter(Boolean).join(' '), Boolean(without));
  renderRules(result.parsed.rules, again?.used ? again.query : normalized.text);
  if (wanted?.offered) offerComparison(normalized.text, wanted, !result.parsed.rules.length);
}

// A question that names other universities, or asks about "other
// universities": the comparison tool and the ordinary Dongguk search run
// together, and both results are shown.
async function runComparison(queryText, wanted) {
  currentQuery = queryText;
  queryEl.value = queryText;
  viewEl.replaceChildren();
  const step = compare.plan(wanted);
  if (!step) {
    setStatus('무엇을 비교할지 함께 적어 주세요. 예: 서울대 연세대와 여비 기준 비교', true);
    return;
  }
  const seq = ++requestSeq;
  const who = wanted.names.length ? wanted.names.join('·') : '등록된 타대학';
  setStatus(`${who}와 동국대의 「${step.args.topic}」 규정을 찾는 중입니다. 각 대학 사이트를 직접 읽어 1분까지 걸릴 수 있습니다.`);
  const settle = promise => promise.catch(() => undefined);
  const [result, own] = await Promise.all([
    settle(callTool(step.tool, step.args, seq)),
    settle(callTool('lookup_dongguk_rule', api.lookupArguments(wanted.rest || step.args.topic), seq)),
  ]);
  if (seq !== requestSeq) return;
  if (!result || !result.parsed.ok || result.parsed.kind !== 'comparison') {
    setStatus(result ? describeError(result.status, result.parsed) : '타대학 규정을 불러오지 못했습니다. 네트워크를 확인하고 다시 검색하세요.', true);
    if (own?.parsed?.ok && own.parsed.kind === 'lookup') renderRules(own.parsed.rules, wanted.rest || step.args.topic);
    return;
  }
  const schools = result.parsed.comparison.schools;
  const found = schools.filter(school => school.state === 'found').length;
  setStatus(`대학 ${schools.length}곳 가운데 ${found}곳에서 「${step.args.topic}」 규정을 찾았습니다.`);
  renderComparison(result.parsed.comparison, own, queryText, wanted.rest);
}

form.addEventListener('submit', event => {
  event.preventDefault();
  runSearch(queryEl.value);
});

let takingPending = false;
async function consumePending() {
  if (takingPending || !globalThis.chrome?.storage?.session) return;
  takingPending = true;
  try {
    const stored = await chrome.storage.session.get('pendingQuery');
    const pending = stored.pendingQuery;
    if (!pending) return;
    await chrome.storage.session.remove('pendingQuery');
    if (pending.blocked) {
      queryEl.value = '';
      viewEl.replaceChildren();
      setStatus(sensitive.MESSAGE, true);
      return;
    }
    if (pending.text) runSearch(pending.text, null, { selection: true });
  } finally {
    takingPending = false;
  }
}

if (globalThis.chrome?.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'session' && changes.pendingQuery?.newValue) consumePending();
  });
}
ensureFaq().then(pack => {
  if (pack && !viewEl.childElementCount && !queryEl.value) renderFaqList();
});
consumePending();

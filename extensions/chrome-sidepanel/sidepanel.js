'use strict';

const sensitive = globalThis.DonggukRules.sensitive;
const parse = globalThis.DonggukRules.parse;
const api = globalThis.DonggukRules.api;
const faq = globalThis.DonggukRules.faq;
const tables = globalThis.DonggukRules.table;
const compare = globalThis.DonggukRules.compare;
const copy = globalThis.DonggukRules.copy;
const summary = globalThis.DonggukRules.summary;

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
      for (let page = 0; page < FULL_TEXT_PAGES && args; page++) {
        const result = await fetchTool('get_rule_full_text', args);
        if (!result.parsed.ok || result.parsed.kind !== 'fulltext') throw new Error(describeError(result.status, result.parsed));
        markdown += result.parsed.fullText.markdown;
        args = result.parsed.fullText.next;
        complete = !args;
      }
      return { sections: parse.splitExcerpt(markdown), complete };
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
  rules.forEach(rule => viewEl.appendChild(ruleCard(rule)));
}

function renderCandidates(candidates) {
  viewEl.replaceChildren();
  const card = el('article', 'card');
  card.appendChild(el('h2', '', '규정 후보'));
  card.appendChild(el('p', 'meta', '하나가 정해지지 않았습니다. 볼 규정을 고르면 그 규정의 조문을 다시 찾습니다.'));
  candidates.forEach(candidate => {
    const row = el('div', 'actions');
    const button = el('button', 'ghost', `${candidate.title}${candidate.revisedAt ? ` · ${candidate.revisedAt}` : ''}`);
    button.type = 'button';
    button.addEventListener('click', () => runSearch(currentQuery, candidate.lawId));
    row.appendChild(button);
    card.appendChild(row);
  });
  viewEl.appendChild(card);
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
  const normalized = api.normalizeQuery(rawQuery);
  if (!normalized.text) {
    setStatus('검색어를 입력하세요.', true);
    return;
  }
  if (sensitive.hasSensitiveInput(normalized.text)) {
    queryEl.value = '';
    viewEl.replaceChildren();
    setStatus(sensitive.MESSAGE, true);
    return;
  }
  if (!lawId) {
    const wanted = compare.detect(normalized.text);
    if (wanted.compare) {
      await runComparison(normalized.text, wanted);
      return;
    }
  }
  if (!lawId && !options.skipFaq) {
    if (!faqPack) await ensureFaq();
    const hits = faq.matchFaq(faqPack, normalized.text);
    if (hits.length) {
      showFaq(hits, normalized.text);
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
  try { result = await callTool('lookup_dongguk_rule', args, seq); }
  catch {
    if (seq === requestSeq) setStatus('네트워크에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.', true);
    return;
  }
  if (!result || seq !== requestSeq) return;
  if (!result.parsed.ok) {
    if (result.parsed.candidates?.length) {
      setStatus(result.parsed.message || '여러 규정 후보가 있습니다.');
      renderCandidates(result.parsed.candidates);
      return;
    }
    setStatus(describeError(result.status, result.parsed), true);
    return;
  }
  const count = result.parsed.rules.reduce((sum, rule) => sum + rule.articles.length, 0);
  setStatus(count ? `조문 ${count}곳을 찾았습니다.` : '규정은 찾았으나 일치하는 조문 발췌가 없습니다.');
  renderRules(result.parsed.rules, normalized.text);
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
    if (pending.text) runSearch(pending.text);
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

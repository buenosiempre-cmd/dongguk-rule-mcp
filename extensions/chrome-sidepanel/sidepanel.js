'use strict';

const sensitive = globalThis.DonggukRules.sensitive;
const parse = globalThis.DonggukRules.parse;
const api = globalThis.DonggukRules.api;
const faq = globalThis.DonggukRules.faq;
const tables = globalThis.DonggukRules.table;

let faqPack = null;
let faqLoading = null;

const form = document.querySelector('#search-form');
const queryEl = document.querySelector('#query');
const statusEl = document.querySelector('#status');
const viewEl = document.querySelector('#view');

let requestSeq = 0;
let currentQuery = '';
let restoreResults = null;
let restoreStatus = '';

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

function renderArticle(parent, article, rule) {
  const block = el('section', 'article');
  const heading = [article.label, article.title ? `(${article.title})` : ''].filter(Boolean).join(' ');
  block.appendChild(el('h3', '', heading || '일치 본문'));
  renderProse(block, article.text);
  if (rule && /^제\d+조(?:의\d+)?$/.test(article.label || '')) {
    const actions = el('div', 'actions');
    const button = el('button', 'ghost', '조문 전체 보기');
    button.type = 'button';
    button.addEventListener('click', () => openArticle(rule, article.label));
    actions.appendChild(button);
    block.appendChild(actions);
  }
  parent.appendChild(block);
}

function renderRules(rules) {
  viewEl.replaceChildren();
  if (!rules.length) {
    viewEl.appendChild(el('p', 'hint', '보여 줄 규정이 없습니다. 검색어를 더 짧게 바꿔 보세요.'));
    return;
  }
  for (const rule of rules) {
    const card = el('article', 'card');
    const title = el('h2', '', rule.title);
    if (rule.partial) title.appendChild(el('span', 'badge', '일부 확인'));
    card.appendChild(title);
    const bits = [];
    if (rule.revisedAt) bits.push(`개정 ${rule.revisedAt}`);
    card.appendChild(el('p', 'meta', bits.join(' · ') || '개정일 정보 없음'));
    if (!rule.articles.length) card.appendChild(el('p', '', '일치하는 조문 발췌가 없습니다.'));
    rule.articles.forEach(article => renderArticle(card, article, rule));
    if (rule.sourceUrl) {
      const actions = el('div', 'actions');
      const link = el('a', '', '규정 원문 열기');
      link.href = rule.sourceUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      actions.appendChild(link);
      card.appendChild(actions);
    }
    viewEl.appendChild(card);
  }
  restoreResults = () => {
    setStatus(restoreStatus);
    renderRules(rules);
  };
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
  restoreResults = () => {
    setStatus(restoreStatus);
    renderCandidates(candidates);
  };
}

function renderArticleView(ruleTitle, article) {
  viewEl.replaceChildren();
  const card = el('article', 'card');
  const back = el('button', 'back', '검색 결과로');
  back.type = 'button';
  const previous = restoreResults;
  back.addEventListener('click', () => {
    if (previous) previous();
    else if (currentQuery) runSearch(currentQuery);
  });
  card.appendChild(back);
  card.appendChild(el('h2', '', ruleTitle || article.title || '조문'));
  if (article.revisedAt) card.appendChild(el('p', 'meta', `개정 ${article.revisedAt}`));
  (article.articles || []).forEach(item => renderArticle(card, item, null));
  if (!article.articles?.length) card.appendChild(el('p', '', '조문 본문을 찾지 못했습니다.'));
  if (article.sourceUrl) {
    const actions = el('div', 'actions');
    const link = el('a', '', '규정 원문 열기');
    link.href = article.sourceUrl;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    actions.appendChild(link);
    card.appendChild(actions);
  }
  viewEl.appendChild(card);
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

async function callTool(name, args, seq) {
  const request = api.buildRequest(name, args);
  const response = await fetch(request.url, request.init);
  const text = await response.text();
  if (seq !== requestSeq) return null;
  let payload;
  try { payload = parse.parseRpcPayload(text); }
  catch { return { status: response.status, parsed: { ok: false, code: 'BAD_RESPONSE', message: '응답을 읽지 못했습니다.' } }; }
  return { status: response.status, parsed: parse.parseToolResult(payload) };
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
  restoreStatus = '자주 묻는 질문에서 찾았습니다. 저장된 발췌이며, 최신 원문은 조문 전체 보기나 규정 검색으로 확인하세요.';
  setStatus(restoreStatus);
  for (const entry of entries) {
    const card = el('article', 'card');
    card.appendChild(el('h2', '', entry.question));
    if (entry.status === 'needs_check') card.appendChild(el('p', 'meta', '확인 필요'));
    card.appendChild(el('p', '', entry.answer));
    const source = entry.source || {};
    const where = [source.ruleName, source.article, source.articleTitle ? `(${source.articleTitle})` : ''].filter(Boolean).join(' ');
    card.appendChild(el('p', 'meta', where + (source.revisedAt ? ` · 개정 ${source.revisedAt}` : '')));
    if (source.excerpt) renderProse(card, source.excerpt);
    const actions = el('div', 'actions');
    if (source.lawId && /^제\d+조(?:의\d+)?$/.test(source.article || '')) {
      const button = el('button', 'ghost', '조문 전체 보기');
      button.type = 'button';
      button.addEventListener('click', () => openArticle({
        title: source.ruleName,
        lawId: source.lawId,
        historyId: source.historyId,
      }, source.article));
      actions.appendChild(button);
    }
    if (source.sourceUrl) {
      const link = el('a', '', '규정 원문 열기');
      link.href = source.sourceUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      actions.appendChild(link);
    }
    const more = el('button', 'ghost', '이 말로 규정 검색');
    more.type = 'button';
    more.addEventListener('click', () => runSearch(queryText, null, { skipFaq: true }));
    actions.appendChild(more);
    card.appendChild(actions);
    viewEl.appendChild(card);
  }
  restoreResults = () => showFaq(entries, queryText);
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
      restoreStatus = result.parsed.message || '여러 규정 후보가 있습니다.';
      setStatus(restoreStatus);
      renderCandidates(result.parsed.candidates);
      return;
    }
    setStatus(describeError(result.status, result.parsed), true);
    return;
  }
  const count = result.parsed.rules.reduce((sum, rule) => sum + rule.articles.length, 0);
  restoreStatus = count ? `조문 ${count}곳을 찾았습니다.` : '규정은 찾았으나 일치하는 조문 발췌가 없습니다.';
  setStatus(restoreStatus);
  renderRules(result.parsed.rules);
}

async function openArticle(rule, label) {
  if (sensitive.hasSensitiveInput(label)) {
    setStatus(sensitive.MESSAGE, true);
    return;
  }
  const seq = ++requestSeq;
  setStatus('조문 전체를 불러오는 중입니다.');
  let result;
  try { result = await callTool('get_rule_content', api.articleArguments(rule, label), seq); }
  catch {
    if (seq === requestSeq) setStatus('네트워크에 연결하지 못했습니다. 잠시 뒤 다시 시도하세요.', true);
    return;
  }
  if (!result || seq !== requestSeq) return;
  if (!result.parsed.ok) {
    setStatus(describeError(result.status, result.parsed), true);
    return;
  }
  setStatus('');
  renderArticleView(rule.title, result.parsed.article);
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

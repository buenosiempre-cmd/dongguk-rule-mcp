'use strict';
// 지난 판 보관소(시제품). 한 번 나온 판(HISTORY_ID)의 본문은 바뀌지 않으므로 만료 없이 둔다.
// 현행 색인(corpus-v1.json)과 의미 벡터는 그대로 두고, 날짜를 묻는 질문에만 이 보관소를 읽는다.
const fs = require('fs');
const path = require('path');

function archiveDir(root) { return path.join(root, 'archive-v1'); }

function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } }

function writeAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(temp, file);
}

// 판 본문: {lawId, historyId, revisedAt, source, markdown, archivedAt}
function getEdition(root, lawId, historyId) {
  return readJson(path.join(archiveDir(root), 'editions', `${lawId}_${historyId}.json`));
}
function putEdition(root, edition) {
  const file = path.join(archiveDir(root), 'editions', `${edition.lawId}_${edition.historyId}.json`);
  if (fs.existsSync(file)) return false; // 지난 판은 덮어쓰지 않는다.
  writeAtomic(file, { ...edition, archivedAt: edition.archivedAt || new Date().toISOString() });
  return true;
}
// 연혁 목록 사본: 마지막으로 확인한 연혁. 새 판이 나오면 앞에 붙기만 하므로 갱신 때 교체한다.
function getHistory(root, lawId) {
  return readJson(path.join(archiveDir(root), 'history', `${lawId}.json`));
}
function putHistory(root, lawId, entries, checkedAt = new Date().toISOString()) {
  writeAtomic(path.join(archiveDir(root), 'history', `${lawId}.json`), { lawId, checkedAt, entries });
}

// 질문 속 날짜 읽기. 반환 {asOf:'YYYY-MM-DD'|null, basis, monthRange?, beforeLatest?, unmarked?} 또는 null.
// 날짜는 '그때 규정'을 묻는 말(기준·당시·이맘때·무렵·그때 규정·적용되던·시행되던)이 함께 있을 때만 판을 바꾼다.
// "작년에 휴학했는데 복학하려면?"처럼 지난 일을 말할 뿐인 질문은 현행판으로 답하고 as_of 사용을 안내한다.
// 정하는 방식: 연월일은 그날, 연월은 그 달 1일(그 달 안에 개정이 있으면 응답에서 알림),
// 연도만이면 그해 12월 31일, '작년'·'재작년'은 오늘에서 1·2년 전 같은 날, '개정 전'은 현행판 바로 앞 판.
const pad = n => String(n).padStart(2, '0');
function lastDay(y, m) { return new Date(Date.UTC(y, m, 0)).getUTCDate(); }
const RULE_TIME = /기준|당시|이맘때|무렵|때\s*(?:의\s*)?(?:규정|기준|조문)|적용되던|시행되던|시행\s*중이던/;
function readDate(q, today) {
  let m = /(\d{4})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})\s*일?/.exec(q);
  if (m) {
    const y = +m[1], mo = +m[2], d = +m[3];
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= lastDay(y, mo)) return { asOf: `${y}-${pad(mo)}-${pad(d)}`, basis: `질문의 날짜 ${y}년 ${mo}월 ${d}일` };
  }
  m = /(\d{4})\s*년\s*(\d{1,2})\s*월/.exec(q);
  if (m) {
    const y = +m[1], mo = +m[2];
    if (mo >= 1 && mo <= 12) return { asOf: `${y}-${pad(mo)}-01`, basis: `질문의 ${y}년 ${mo}월(그 달 1일 기준)`, monthRange: [`${y}-${pad(mo)}-01`, `${y}-${pad(mo)}-${pad(lastDay(y, mo))}`] };
  }
  const yNow = today.getFullYear();
  const shift = (/재작년/.test(q) && 2) || (/작년|지난\s*해/.test(q) && 1) || 0;
  if (shift) {
    const y = yNow - shift, mo = today.getMonth() + 1;
    return { asOf: `${y}-${pad(mo)}-${pad(Math.min(today.getDate(), lastDay(y, mo)))}`, basis: `'${shift === 2 ? '재작년' : '작년'}'을 오늘에서 ${shift}년 전 같은 날로 읽음` };
  }
  m = /(?<!\d)((?:19|20)\d{2})\s*년(?!\s*\d)/.exec(q);
  if (m && +m[1] < yNow) return { asOf: `${m[1]}-12-31`, basis: `질문의 ${m[1]}년(그해 12월 31일 기준)` };
  return null;
}
function parseQuestionDate(question, today = new Date()) {
  const q = String(question || '');
  // '규정 개정 전에 거칠 절차'처럼 개정 절차를 묻는 말과 구별해, 지난 판을 가리키는 말만 받는다.
  if (/개정\s*(?:전|이전|되기\s*전)\s*(?:에는|엔|의?\s*(?:규정|조문|내용|기준))|직전\s*(?:판|규정)|바뀌기\s*전\s*(?:에는|규정|조문)/.test(q)) return { asOf: null, beforeLatest: true, basis: "'개정 전'을 현행판 바로 앞 판으로 읽음" };
  const found = readDate(q, today);
  if (!found) return null;
  if (found.asOf > today.toISOString().slice(0, 10)) return null; // 앞으로의 날짜는 현행판으로 답한다.
  return RULE_TIME.test(q) ? found : { ...found, asOf: null, unmarked: true };
}

// 판 고르기와 같은 기준(개정일 ≤ 기준일 중 가장 늦은 판)에 맞춰, 그 판이 언제까지 쓰였는지 붙인다.
function editionWindow(entries, historyId) {
  const i = entries.findIndex(e => e.historyId === historyId);
  if (i < 0) return null;
  return { from: entries[i].revisedAt, until: i > 0 ? entries[i - 1].revisedAt : null, isLatest: i === 0, later: i };
}

module.exports = { archiveDir, getEdition, putEdition, getHistory, putHistory, parseQuestionDate, editionWindow };

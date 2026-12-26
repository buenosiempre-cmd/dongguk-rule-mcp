'use strict';

// A table such as 위임전결규정 [별표1] is far longer than one answer. Cutting it at the
// length limit always keeps its first rows and drops the asked ones, so the rows that
// carry the question's words are chosen instead. Every kept line is an original line.
const CELL = /^\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s?(.*?)\s?\|\s*$/;
const TABLE_HEAD = /^\|\s*행\s*\|\s*열\s*\|\s*행 병합\s*\|/;
const RULE_LINE = /^\|\s*---/;
const compact = value => String(value || '').replace(/<br>/g, '').replace(/\s+/g, '').toLowerCase();
// Words that ask for a table rather than name a row in it.
const GENERIC = /^(?:별표.*|기준.*|보여.*|알려.*|얼마.*|금액|규정|전결|위임전결|결재|구분|내용|업무|사항)$/;

function parseTables(text) {
  const lines = String(text || '').split('\n');
  const parts = [];
  let plain = [];
  const flush = () => { if (plain.length) parts.push({ type: 'text', lines: plain }); plain = []; };
  for (let i = 0; i < lines.length; i++) {
    if (!TABLE_HEAD.test(lines[i]) || !RULE_LINE.test(lines[i + 1] || '')) { plain.push(lines[i]); continue; }
    flush();
    const table = { type: 'table', head: [lines[i], lines[i + 1]], rows: [] };
    i += 2;
    for (; i < lines.length; i++) {
      const cell = CELL.exec(lines[i]);
      if (!cell) break;
      const [, row, col, rowSpan, , content] = cell;
      let current = table.rows.at(-1);
      if (!current || current.row !== +row) { current = { row: +row, cells: [], lines: [] }; table.rows.push(current); }
      current.cells.push({ col: +col, rowSpan: +rowSpan, content });
      current.lines.push(lines[i]);
    }
    i--;
    parts.push(table);
  }
  flush();
  return parts;
}

// Rows that belong together: a label in the first column covers the blank rows below it,
// and a merged cell covers every row it spans.
function groupRows(table) {
  const first = table.rows[0];
  const headEnd = first ? first.row + Math.max(1, ...first.cells.map(cell => cell.rowSpan)) - 1 : 0;
  const header = table.rows.filter(row => row.row <= headEnd);
  const groups = [];
  let coveredTo = 0;
  for (const row of table.rows.filter(item => item.row > headEnd)) {
    const label = row.cells.find(cell => cell.col === 1);
    const starts = label && compact(label.content);
    if (!groups.length || (starts && row.row > coveredTo)) groups.push([]);
    groups.at(-1).push(row);
    coveredTo = Math.max(coveredTo, ...row.cells.map(cell => row.row + cell.rowSpan - 1));
  }
  return { header, groups };
}

// "기관 운영" may cover twenty matters of which one is asked. When its label is not what was
// asked, only the matching matters are kept, with the row that carries the label.
// A matter keeps all its rows: "교내장학금 지급 | 1천만원 이하 | 팀장" without the blank-matter
// rows below it ("5천만원 이하 | 처장") would name the wrong approver.
const SAME_AS_ABOVE = /^(?:〃|″|"|상동|위와같음)?$/;
const AMOUNT_STEP = /^[①-⑳\d.)\-]*(?:추정금액|금액|건당)?[\d,.천백십만억]+원?(?:이하|초과|미만|이상)/;
function matchingRows(rows, wanted) {
  const has = text => wanted.some(token => compact(text).includes(token));
  const text = (row, col) => compact(row.cells.find(cell => cell.col === col)?.content);
  if (rows.length < 4 || has(text(rows[0], 1)) || rows.some(row => row.cells.some(cell => cell.rowSpan > 1))) return [rows];
  const matters = [];
  for (const row of rows) {
    const matter = text(row, 2);
    if (!matters.length || !(SAME_AS_ABOVE.test(matter) || AMOUNT_STEP.test(matter))) matters.push([]);
    matters.at(-1).push(row);
  }
  const kept = matters.filter(list => list.some(row => row.cells.some(cell => has(cell.content)))).flat();
  if (!kept.length) return [rows];
  if (!kept.includes(rows[0])) kept.unshift(...matters[0]);
  const rest = rows.filter(row => !kept.includes(row));
  return [kept, ...(rest.length ? [rest] : [])];
}

function focusAppendix(text, tokens, budget) {
  const wanted = [...new Set((tokens || []).map(compact))].filter(token => token.length >= 2 && !GENERIC.test(token));
  if (!wanted.length) return null;
  const parts = parseTables(text);
  const units = [];
  let caption = [];
  parts.forEach((part, index) => {
    if (part.type === 'text') { caption = part.lines.filter(line => line.trim()); return; }
    const { header, groups } = groupRows(part);
    part.header = header;
    // The heading directly above a table names its department ("3. 구매팀").
    const title = compact(caption.at(-1));
    caption = [];
    groups.flatMap(rows => matchingRows(rows, wanted)).forEach((rows, order) => units.push({
      part: index, order, rows,
      text: compact(rows.flatMap(row => row.cells.map(cell => cell.content)).join(' ')),
      title,
      size: rows.reduce((sum, row) => sum + row.lines.join('\n').length + 1, 0),
    }));
  });
  if (!units.length) return null;
  // A word found in most groups says nothing about which one is asked.
  const weight = new Map(wanted.map(token => [token,
    Math.log((units.length + 1) / (units.filter(unit => unit.text.includes(token)).length + 0.5))]));
  for (const unit of units) {
    unit.score = wanted.reduce((sum, token) => sum + Math.max(0, weight.get(token)) *
      (unit.text.includes(token) ? 1 : unit.title.includes(token) ? 0.5 : 0), 0);
  }
  const ranked = units.filter(unit => unit.score > 0).sort((a, b) => b.score - a.score || a.part - b.part || a.order - b.order);
  if (!ranked.length) return null;

  const titleLines = parts[0]?.type === 'text' ? parts[0].lines.filter(line => line.trim()).slice(0, 1) : [];
  const captionOf = index => parts[index - 1]?.type === 'text'
    ? parts[index - 1].lines.filter(line => line.trim()).slice(-1).filter(line => !titleLines.includes(line)) : [];
  const frameSize = index => [...captionOf(index), ...parts[index].head, ...parts[index].header.flatMap(row => row.lines)].join('\n').length + 80;
  const chosen = new Set(), tables = new Set();
  let used = titleLines.join('\n').length + 160;
  for (const unit of ranked) {
    const cost = unit.size + (tables.has(unit.part) ? 0 : frameSize(unit.part));
    if (used + cost > budget) continue;
    used += cost; chosen.add(unit); tables.add(unit.part);
  }
  if (!chosen.size) return null;

  const rowsOf = list => list.reduce((sum, unit) => sum + unit.rows.length, 0);
  const out = [...titleLines];
  for (const index of [...tables].sort((a, b) => a - b)) {
    const all = units.filter(unit => unit.part === index), kept = all.filter(unit => chosen.has(unit));
    out.push('', ...captionOf(index), '', ...parts[index].head, ...parts[index].header.flatMap(row => row.lines),
      ...kept.flatMap(unit => unit.rows.flatMap(row => row.lines)));
    if (kept.length < all.length) out.push('', `...(이 표의 다른 행 ${rowsOf(all) - rowsOf(kept)}개 생략)`);
  }
  const shownRows = rowsOf([...chosen]), totalRows = rowsOf(units);
  const omittedTables = parts.filter(part => part.type === 'table').length - tables.size;
  out.push('', `> 별표가 길어 질문 낱말이 든 행만 골랐습니다(전체 ${totalRows}행 중 ${shownRows}행${omittedTables ? `, 표 ${omittedTables}개 생략` : ''}). 생략한 행과 별표의 주석은 원문에서 확인하세요.`);
  return {
    text: out.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    shownRows, totalRows, omittedTables,
    omittedMatches: ranked.length - chosen.size,
  };
}

module.exports = { focusAppendix };

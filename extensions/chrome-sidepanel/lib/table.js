'use strict';

// The server writes a HWP table as a list of anchor cells so that merges are
// not lost:
//
//   | 행 | 열 | 행 병합 | 열 병합 | 내용 |
//   | --- | --- | --- | --- | --- |
//   | 1 | 2 | 1 | 4 | 운 임 |
//
// One line is one cell: its row, its column, how many rows and columns it
// spans, and its text ("|" written as "\|", a line break as "<br>"). This
// module turns that list back into the rows of the table. It returns plain
// data only; sidepanel.js builds the DOM nodes.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.table = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const CELL_LIST_HEADER = ['행', '열', '행 병합', '열 병합', '내용'];
  const MAX_SPAN = 500;
  const MAX_SLOTS = 20000;

  function isTableLine(line) {
    return String(line || '').trim().startsWith('|');
  }

  // Fields between unescaped "|". `closed` is false when the line stops before
  // its last "|", which is how an excerpt cut in the middle of a row looks.
  function splitRow(line) {
    const text = String(line || '').trim();
    const fields = [];
    let current = '';
    let closed = false;
    for (let i = 1; i < text.length; i++) {
      const ch = text[i];
      if (ch === '\\' && text[i + 1] === '|') { current += '|'; i++; continue; }
      if (ch === '|') {
        fields.push(current);
        current = '';
        closed = i === text.length - 1;
        continue;
      }
      current += ch;
    }
    if (!closed) fields.push(current);
    return { fields, closed };
  }

  function isSeparator(line) {
    const { fields } = splitRow(line);
    return fields.length > 0 && fields.every(field => /^\s*:?-{3,}:?\s*$/.test(field));
  }

  function cellText(raw) {
    return String(raw || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .split('\n').map(part => part.trim()).join('\n')
      .replace(/\n{2,}/g, '\n')
      .trim();
  }

  function isCellListHeader(line) {
    const { fields } = splitRow(line);
    return fields.length === CELL_LIST_HEADER.length
      && fields.every((field, index) => field.trim() === CELL_LIST_HEADER[index]);
  }

  function count(field) {
    const text = String(field || '').trim();
    if (!/^\d{1,4}$/.test(text)) return null;
    const n = Number(text);
    return n >= 1 && n <= MAX_SPAN ? n : null;
  }

  // `unplaced` holds the text of cells whose position the server could not
  // read ("?"). `truncated` is true when the last line stops mid-row.
  function parseCellList(lines) {
    const list = Array.isArray(lines) ? lines : [];
    if (!list.length || !isCellListHeader(list[0])) return null;
    const cells = [];
    const unplaced = [];
    let truncated = false;
    for (const line of list.slice(1)) {
      if (isSeparator(line)) continue;
      const { fields, closed } = splitRow(line);
      if (fields.length < 5) { truncated = true; continue; }
      if (!closed) truncated = true;
      const text = cellText(fields.slice(4).join('|'));
      const row = count(fields[0]);
      const col = count(fields[1]);
      const rowSpan = count(fields[2]);
      const colSpan = count(fields[3]);
      if (!row || !col || !rowSpan || !colSpan) { unplaced.push(text); continue; }
      cells.push({ row, col, rowSpan, colSpan, text });
    }
    return { cells, unplaced, truncated };
  }

  // Rows of a table as an HTML table needs them: each row lists only the cells
  // that start in it. A slot that no cell covers becomes an empty `filler`
  // cell so the columns still line up. Returns null when two cells claim the
  // same slot, because the positions cannot be trusted then.
  function layout(cells) {
    const list = (Array.isArray(cells) ? cells : []).slice().sort((a, b) => a.row - b.row || a.col - b.col);
    if (!list.length) return null;
    const rowCount = Math.max(...list.map(cell => cell.row));
    const colCount = Math.max(...list.map(cell => cell.col + cell.colSpan - 1));
    if (rowCount * colCount > MAX_SLOTS) return null;
    const slot = (row, col) => (row - 1) * colCount + (col - 1);
    const owner = new Map();
    for (const cell of list) {
      // A span may run past the last row an excerpt contains. Keep what fits.
      cell.rows = Math.min(cell.rowSpan, rowCount - cell.row + 1);
      for (let r = cell.row; r < cell.row + cell.rows; r++) {
        for (let c = cell.col; c < cell.col + cell.colSpan; c++) {
          if (owner.has(slot(r, c))) return null;
          owner.set(slot(r, c), cell);
        }
      }
    }
    const firstRowSpan = Math.max(0, ...list.filter(cell => cell.row === 1).map(cell => cell.rows));
    const headerRows = rowCount < 2 ? 0 : (firstRowSpan >= 1 && firstRowSpan < rowCount ? firstRowSpan : 1);
    const rows = [];
    let gaps = 0;
    for (let r = 1; r <= rowCount; r++) {
      const row = [];
      for (let c = 1; c <= colCount; c++) {
        const cell = owner.get(slot(r, c));
        if (!cell) {
          gaps++;
          row.push({ text: '', rowSpan: 1, colSpan: 1, header: r <= headerRows, filler: true });
        } else if (cell.row === r && cell.col === c) {
          row.push({ text: cell.text, rowSpan: cell.rows, colSpan: cell.colSpan, header: r <= headerRows, filler: false });
        }
      }
      rows.push(row);
    }
    return { rows, rowCount, colCount, headerRows, gaps };
  }

  // Fallback when the grid cannot be rebuilt: one line of text per table row.
  function rowsAsText(cells, unplaced) {
    const byRow = new Map();
    for (const cell of (cells || []).slice().sort((a, b) => a.row - b.row || a.col - b.col)) {
      if (!byRow.has(cell.row)) byRow.set(cell.row, []);
      byRow.get(cell.row).push(cell.text.replace(/\n/g, ' '));
    }
    const lines = [...byRow.entries()].map(([row, texts]) => ({ label: `${row}행`, text: texts.join(' / ') }));
    const loose = (unplaced || []).map(text => text.replace(/\n/g, ' ')).filter(Boolean);
    if (loose.length) lines.push({ label: '자리 미상', text: loose.join(' / ') });
    return lines;
  }

  // What to draw for one run of "|" lines.
  //   grid : the table with its merges        (cell list, positions consistent)
  //   rows : one line of text per table row   (cell list, positions unusable)
  //   plain: an ordinary Markdown table, first row as the header
  function readTable(lines) {
    const list = (Array.isArray(lines) ? lines : []).filter(isTableLine);
    const parsed = parseCellList(list);
    if (!parsed) {
      const rows = list.filter(line => !isSeparator(line))
        .map(line => splitRow(line).fields.map(cellText))
        .filter(row => row.length);
      return { kind: 'plain', rows };
    }
    if (!parsed.cells.length && !parsed.unplaced.length) return { kind: 'empty', truncated: parsed.truncated };
    const grid = parsed.unplaced.length ? null : layout(parsed.cells);
    if (grid) return { kind: 'grid', ...grid, truncated: parsed.truncated };
    return { kind: 'rows', lines: rowsAsText(parsed.cells, parsed.unplaced), truncated: parsed.truncated };
  }

  // Split an excerpt into runs of prose and runs of table lines. A "<br>"
  // inside a table line belongs to its cell, so it is left alone here.
  function blocks(text) {
    const lines = String(text || '').split('\n');
    const out = [];
    let i = 0;
    while (i < lines.length) {
      const table = isTableLine(lines[i]);
      const run = [];
      while (i < lines.length && isTableLine(lines[i]) === table) run.push(lines[i++]);
      if (table) out.push({ type: 'table', lines: run });
      else {
        const prose = run.join('\n').replace(/<br\s*\/?>/gi, '\n').trim();
        if (prose) out.push({ type: 'text', text: prose });
      }
    }
    return out;
  }

  return { CELL_LIST_HEADER, isTableLine, splitRow, isSeparator, isCellListHeader, cellText, parseCellList, layout, rowsAsText, readTable, blocks };
});

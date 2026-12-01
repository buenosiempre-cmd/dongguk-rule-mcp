'use strict';

// 타대학 별표·별지. 동국대와 같이 원문 파일의 표 셀을 읽고, 금액은 그 셀에 적힌 문자열만 인용한다.
const zlib = require('node:zlib');
const { SOURCES } = require('./university-rules');
const { extractAppendices } = require('./appendices');

const OCR_NEEDED = 'OCR needed';
const LEGEND_UNKNOWN = 'legend 미확인';
// 금액은 칸에 적힌 글자 그대로만 인용한다. "500만원", "3백만 원", "1억5천만원", "50,000,000원"을 같은 식으로 찾는다.
const AMOUNT_NUMBER = '[0-9０-９][0-9０-９,，]{0,14}';
const AMOUNT_SOURCE = `${AMOUNT_NUMBER}(?:\\s*[십백천])?(?:\\s*(?:만|억))?(?:\\s*${AMOUNT_NUMBER}(?:\\s*[십백천])?\\s*만)?\\s*원`;
// 전결 표에 표시로 쓰이는 기호. 동그라미는 ○·◯·〇와 로마자 O를 같은 표시로 본다(경희대·가천대 원문이 섞어 쓴다).
const MARK_CHARS = '●○◎△▲□■◉◯〇•◦◻◼◇◆';
const CIRCLES = new Set(['○', '◯', '〇', 'O', 'o', 'Ｏ']);
const TEAM_HEADER = /^(?:실[·․・.])?팀(?:\([^)]{1,12}\))?장$/;
const OTHER_ROLE = /^(?:담당자|과장|부서장|부처장|처장|실장|센터장|학장|원장|관장|부장|부총장|총장|전결권자|기안|협조)$/;
// 역할 열 묶음의 상위 머리칸. 어느 열이 역할 열인지와 원문 표기를 얻는다.
const GROUP_HEADER = /^(?:기안자?및)?(?:전결권자|결재권자|전결권)$/;
// 머리칸이 정확히 '전결권자'일 때만 그 아래 팀장 열의 표시를 전결로 센다(대표 결정 2026-12-01). 결재권자·'기안 및 전결권자'는 원문 표기만 남긴다.
const DECISION_HEADER = /^전결권자$/;
const BASIS_LEGEND = 'legend';
const BASIS_HEADER = 'headerGroup';
const DECISION = new Set(['전결', '결재', '승인']);
const MEANING = '(전결|결재|승인|기안|협조|협의|합의|사후보고|보고|통보|참조|확인|검토)(?!권)';
const MAX_GRID = 400000;

const APPENDIX_CATALOG = Object.freeze([
  { key: 'korea', name: '고려대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: false, note: '로그인 없이 열리는 분류 목록에는 위임전결 원문 첨부가 없다.' },
  { key: 'uos', name: '서울시립대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.srv FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true },
  { key: 'konkuk', name: '건국대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true, note: '규정 검색은 세션으로 넘어가고, 공개 트리에서 고른 규정의 첨부만 받는다.' },
  { key: 'kookmin', name: '국민대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true },
  { key: 'ssu', name: '숭실대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true },
  { key: 'khu', name: '경희대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true },
  { key: 'sookmyung', name: '숙명여자대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true, note: '같은 경로이나 이 환경에서는 검색이 시간 초과됐다.' },
  { key: 'kw', name: '광운대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true, note: '공개 트리의 규정 본문에 있는 fileDown만 받는다.' },
  { key: 'mju', name: '명지대학교', system: 'lawmaster', pattern: 'POST /lmxsrv/fileDown.do FILE_SEQ FILE_TYPE=attach|ori', formats: ['hwp'], public: true, note: '공개 트리의 규정 본문에 있는 fileDown만 받는다.' },
  { key: 'sogang', name: '서강대학교', system: 'sogang-json', pattern: 'GET /api/api/v1/mainEn/rule/searchRuleData title= → GET /file-en/ruledata/{pkid}_{n}.hwp', formats: ['html', 'hwp'], public: true, note: '검색 JSON의 본문 HTML과, 같은 응답의 fileValue에 적힌 규정 전문 파일.' },
  { key: 'ewha', name: '이화여자대학교', system: 'ewha-html', pattern: 'GET /ewha/intro/rules.do', formats: ['html'], public: true, note: '공개 HTML 본문. 별도 파일 링크가 없으면 그 본문만 읽는다.' },
  { key: 'snu', name: '서울대학교', system: 'lawgo', pattern: 'GET https://www.law.go.kr/DRF/lawService.do target=school → GET /LSW/flDownload.do?flSeq=', formats: ['xml', 'hwp'], public: false, note: '규정 본문 응답의 별표서식파일링크로 별표 파일을 받는다. OC 키가 없으면 본문 조회부터 되지 않는다.' },
  { key: 'yonsei', name: '연세대학교', system: 'yonsei-rsc', pattern: 'GET /regulations', formats: ['html'], public: true, note: '공개 규정 본문. 별도 첨부 URL은 확인하지 못했다.' },
  { key: 'cau', name: '중앙대학교', system: 'cau-pdf', pattern: 'GET /ajaxFile/FR_SVC/CampusRulePDFDownload2.do?FILE_PATH=&FILE_NM=', formats: ['pdf'], public: true },
  { key: 'hongik', name: '홍익대학교', system: 'hongik-html', pattern: 'GET /kr/introduction/regulations-book.do?mode=list&srCategoryId=', formats: ['html', 'image'], public: true, note: 'HTML 별표 글자. 그림만 있으면 OCR needed.' },
  { key: 'hanyang', name: '한양대학교', system: 'hanyang-xlsx', pattern: 'GET /huas/iycy/findGyujeongFile.do?strFileMasterNo=&strFileNo=', formats: ['xlsx'], public: true },
  { key: 'skku', name: '성균관대학교', system: 'pdf', pattern: 'GET /state/current/current_rulebook.do?mode=download&articleNo=&attachNo=', formats: ['pdf'], public: true },
  { key: 'sejong', name: '세종대학교', system: 'pdf', pattern: 'GET /app/board/regulations/pdf/{id}_M.do', formats: ['pdf'], public: true },
  { key: 'gachon', name: '가천대학교', system: 'gachon-file', pattern: 'GET /regltn/kor/2/{seq}/download', formats: ['pdf', 'hwp'], public: true },
].map(Object.freeze));

function sniffAppendix(buffer) {
  if (!buffer || buffer.length < 8) return 'unknown';
  if (buffer.subarray(0, 5).toString('ascii') === '%PDF-') return 'pdf';
  if (buffer.subarray(0, 8).equals(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]))) return 'hwp';
  if (buffer[0] === 0xff && buffer[1] === 0xd8) return 'jpeg';
  if (buffer.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'png';
  if (buffer.subarray(0, 2).toString('ascii') === 'PK') {
    const sample = buffer.subarray(0, Math.min(buffer.length, 8000)).toString('utf8');
    if (sample.includes('xl/workbook') || sample.includes('xl/worksheets')) return 'xlsx';
    if (sample.includes('mimetype') || sample.includes('Contents/content.hpf') || sample.includes('application/hwp+zip')) return 'hwpx';
    return 'zip';
  }
  return 'unknown';
}

function cellText(value) {
  return String(value || '').replace(/\s+/g, ' ').trim();
}

function compactText(value) {
  return cellText(value).replace(/ /g, '');
}

function amountTokens(text) {
  const compact = cellText(text);
  return [...compact.matchAll(new RegExp(AMOUNT_SOURCE, 'g'))].map(match => match[0]).filter(token => compact.includes(token));
}

function amountConditions(text) {
  const compact = cellText(text);
  return [...compact.matchAll(new RegExp(`${AMOUNT_SOURCE}(?:\\s*(?:이하|이상|초과|미만|부터|까지))?`, 'g'))]
    .map(match => match[0]).filter(token => compact.includes(token));
}

function isTeamHeader(text) {
  const compact = compactText(text);
  if (!compact || compact.length > 16 || new RegExp(AMOUNT_SOURCE).test(compact)) return false;
  if (TEAM_HEADER.test(compact)) return true;
  // 여러 직위를 한 칸에 묶은 머리(서울대 "과·팀·센터장"): 가운뎃점으로 나눈 조각에 '팀'이 있으면 팀장이 드는 열이다.
  // 머리칸 글자는 그대로 인용하므로 어떤 직위가 함께 묶였는지는 답에 보인다.
  if (!compact.endsWith('장')) return false;
  const parts = compact.split(/[·․・ㆍ.,/]/).filter(Boolean);
  return parts.length >= 2 && parts.length <= 5 && parts.every(part => /^[가-힣]{1,6}$/.test(part)) && parts.some(part => part === '팀' || part === '팀장');
}

function isRoleHeader(text) {
  const compact = compactText(text);
  if (!compact || compact.length > 16 || new RegExp(AMOUNT_SOURCE).test(compact)) return false;
  return isTeamHeader(text) || OTHER_ROLE.test(compact);
}

function namesOtherRole(text) {
  const compact = compactText(text);
  return /^(?:담당자|과장|부서장|부처장|처장|실장|센터장|학장|원장|관장|부장|부총장|총장|기안|협조)/.test(compact) && !compact.includes('팀장');
}

// 한 문장에 '팀장'과 금액이 함께 적힌 경우. "예산팀장 협조결재"처럼 다른 직위 이름의 일부이거나 협조·합의 대상을 적은 문장은
// 팀장이 결정하는 금액이 아니므로 받지 않는다.
function statesTeamAmount(text) {
  const value = cellText(text);
  if (/협조|합의|경유/.test(value)) return false;
  return /(?<![가-힣])(?:실[·․・.]\s*)?팀\s*(?:\([^)]{1,12}\)\s*)?장/.test(value);
}

// 한 칸에 표시 하나만 있을 때만 표시로 본다. 여러 줄이 한 칸에 눌린 "○ ○ ○"은 어느 줄의 표시인지 알 수 없어 짝짓지 않는다.
function symbolMark(text) {
  const compact = compactText(text);
  if (compact.length !== 1) return null;
  if (CIRCLES.has(compact)) return '○';
  return MARK_CHARS.includes(compact) ? compact : null;
}

function isApprovalMark(text) {
  const compact = compactText(text);
  if (!compact || isTeamHeader(text) || isRoleHeader(text) || namesOtherRole(text)) return false;
  if (symbolMark(text)) return true;
  if (/^(?:전결|기안|협조)$/.test(compact)) return true;
  const amounts = amountTokens(text);
  if (!amounts.length || compact.length > 30) return false;
  const residue = compact.replace(new RegExp(AMOUNT_SOURCE, 'g'), '').replace(/이하|이상|초과|미만|부터|까지|원/g, '');
  return residue.length <= 4;
}

// 기호와 뜻을 잇는 원문 문구만 범례로 삼는다: "● : 전결", "△ - 보고, ○ - 결재", "전결(●)", "● 전결 / ○ 협조".
// 표 칸뿐 아니라 표 주변 본문·각주 줄에서도 찾는다. 같은 기호에 다른 뜻이 적혀 있으면 그 기호는 미확인으로 둔다.
function legendFromTexts(texts) {
  const found = new Map();
  const conflict = new Set();
  const symbol = `[${MARK_CHARS}OoＯ]`;
  const forward = new RegExp(`(?<![A-Za-z0-9가-힣])(${symbol})\\s*(표시)?\\s*([:：=\\-–—~(（]|은|는)?\\s*${MEANING}`, 'g');
  const backward = new RegExp(`${MEANING}\\s*(?:[:：=\\-–—]|[（(]|은|는)\\s*(${symbol})(?![A-Za-z0-9가-힣])`, 'g');
  for (const raw of texts || []) {
    const text = cellText(raw);
    if (!text || text.length > 400 || !/전결|결재|승인|기안|협조|협의|합의|보고|통보|참조|확인|검토/.test(text)) continue;
    const labelled = text.includes('범례');
    const pairs = [];
    for (const match of text.matchAll(forward)) pairs.push({ symbol: match[1], meaning: match[4], separated: Boolean(match[2] || match[3]) });
    for (const match of text.matchAll(backward)) pairs.push({ symbol: match[2], meaning: match[1], separated: true });
    // 구분 기호 없이 붙어 있는 "● 전결"은 범례라고 적힌 줄이거나, 짧은 줄이거나, 한 줄에 두 쌍 이상일 때만 받는다.
    const loose = labelled || text.length <= 40 || pairs.length >= 2;
    for (const pair of pairs) {
      if (!pair.separated && !loose) continue;
      if (/^[OoＯ]$/.test(pair.symbol) && !labelled && !pair.separated) continue;
      const kind = CIRCLES.has(pair.symbol) ? '○' : pair.symbol;
      const before = found.get(kind);
      if (before && before.meaning !== pair.meaning) { conflict.add(kind); continue; }
      if (!before) found.set(kind, { meaning: pair.meaning, quote: legendQuote(text) });
    }
  }
  for (const kind of conflict) found.delete(kind);
  return found;
}

// 범례로 읽은 원문 문구. "범례"라는 말이 있으면 거기서부터, 없으면 그 줄 그대로(160자까지) 남긴다.
function legendQuote(text) {
  const plain = text.replace(/\*+/g, '').trim();
  const at = plain.indexOf('범례');
  return (at >= 0 ? plain.slice(at) : plain).slice(0, 160).replace(/^[\[［]\s*/, '').replace(/\s*[\]］]$/, '').trim();
}

function legendMap(cells) {
  const map = new Map();
  for (const [kind, value] of legendFromTexts((cells || []).map(cell => cell.text).filter(text => cellText(text).length <= 120))) map.set(kind, value.meaning);
  return map;
}

function classifyMark(mark, legends) {
  const compact = compactText(mark);
  if (compact === '기안' || compact === '협조') return { meaning: '기안', quote: null };
  if (compact === '전결') return { meaning: '전결', quote: null };
  const kind = symbolMark(mark);
  if (!kind) return null;
  for (const legend of legends) { const hit = legend?.get(kind); if (hit) return hit; }
  return null;
}

// 표의 칸을 자리(행·열)로 편다. 병합된 칸은 덮는 자리 모두에서 같은 칸으로 읽힌다.
function gridOf(table) {
  const cells = [];
  for (const cell of table?.cells || []) {
    const text = cellText(cell.text);
    if (!text || !Number.isInteger(cell.row) || !Number.isInteger(cell.col)) continue;
    const rowSpan = Number.isInteger(cell.rowSpan) && cell.rowSpan > 0 ? cell.rowSpan : 1;
    const colSpan = Number.isInteger(cell.colSpan) && cell.colSpan > 0 ? cell.colSpan : 1;
    cells.push({ row: cell.row, col: cell.col, rowSpan, colSpan, text });
  }
  cells.sort((a, b) => a.row - b.row || a.col - b.col);
  const at = new Map();
  let filled = 0;
  for (const cell of cells) {
    for (let r = cell.row; r < cell.row + cell.rowSpan; r++) {
      for (let c = cell.col; c < cell.col + cell.colSpan; c++) {
        if (++filled > MAX_GRID) return { cells, at, rows: [...new Set(cells.map(item => item.row))].sort((a, b) => a - b), truncated: true };
        const key = r + ',' + c;
        if (!at.has(key)) at.set(key, cell);
      }
    }
  }
  const rows = new Set();
  for (const key of at.keys()) rows.add(Number(key.slice(0, key.indexOf(','))));
  return { cells, at, rows: [...rows].sort((a, b) => a - b), truncated: false };
}

// 상위 머리칸("전결권자")이 덮는 열. 병합 정보가 없는 표는 같은 행의 다음 머리칸 앞까지로 본다.
function groupColumns(group, cells) {
  if (group.colSpan > 1) return [group.col, group.col + group.colSpan - 1];
  const next = cells.filter(cell => cell.row === group.row && cell.col > group.col).sort((a, b) => a.col - b.col)[0];
  const below = cells.filter(cell => cell.row === group.row + group.rowSpan && cell.col >= group.col && (!next || cell.col < next.col));
  const last = below.length ? Math.max(...below.map(cell => cell.col + cell.colSpan - 1)) : group.col;
  return [group.col, Math.max(group.col, last)];
}

function analyzeTable(table) {
  const grid = gridOf(table);
  const groups = grid.cells.filter(cell => GROUP_HEADER.test(compactText(cell.text))).map(cell => {
    const [from, to] = groupColumns(cell, grid.cells);
    return { cell, from, to };
  });
  const teamCells = grid.cells.filter(cell => isTeamHeader(cell.text));
  // 머리 행은 상위 머리칸(전결권자) 바로 아래 행까지다. 상위 머리칸이 없는 표는 '팀장'이 처음 나오는 행까지로 본다.
  // 본문 칸에 적힌 "팀장"·"부서장" 같은 글자를 열의 머리로 읽으면 사항 열이 역할 열로 잘못 빠진다.
  const headerEnd = groups.length ? Math.max(...groups.map(group => group.cell.row + group.cell.rowSpan))
    : (teamCells.length ? Math.min(...teamCells.map(cell => cell.row + cell.rowSpan - 1)) : -1);
  const roleCols = new Set();
  for (const group of groups) if (group.to > group.from) for (let c = group.from; c <= group.to; c++) roleCols.add(c);
  for (const cell of grid.cells) if (cell.row <= headerEnd && isRoleHeader(cell.text)) for (let c = cell.col; c < cell.col + cell.colSpan; c++) roleCols.add(c);
  const teams = [];
  for (const cell of teamCells) {
    const group = groups.find(item => item.cell !== cell && item.cell.row <= cell.row && item.from <= cell.col && cell.col <= item.to) || null;
    // 역할이 행 머리에 놓인 표(결재권자 | 구분…): 상위 머리칸이 그 한 열 위에 있고, 같은 열 아래위로 다른 역할 이름이 이어진다.
    const sameColumnRoles = grid.cells.filter(other => other !== cell && other.col === cell.col && other.row !== cell.row && isRoleHeader(other.text)).length;
    const rowHeader = Boolean(group && group.to === group.from && group.cell.col === cell.col && sameColumnRoles > 0);
    if (!rowHeader && cell.row > headerEnd) continue;
    teams.push({ cell, group, rowHeader });
  }
  return { grid, groups, roleCols, teams, headerEnd };
}

function headersAbove(grid, firstRow, col) {
  const texts = [];
  for (const row of grid.rows) {
    if (row >= firstRow) break;
    const cell = grid.at.get(row + ',' + col);
    if (cell && !texts.includes(cell.text)) texts.push(cell.text);
  }
  return texts;
}

function rowCells(grid, row, skip) {
  const seen = new Set();
  const list = [];
  for (const [key, cell] of grid.at) {
    if (Number(key.slice(0, key.indexOf(','))) !== row || seen.has(cell)) continue;
    seen.add(cell);
    let inRole = false;
    for (let c = cell.col; c < cell.col + cell.colSpan; c++) if (skip.has(c)) inRole = true;
    if (!inRole) list.push(cell);
  }
  return list.sort((a, b) => a.col - b.col);
}

// 위임전결 매트릭스: 팀장 열의 칸이 표시일 때 같은 행 사항 칸의 금액 문장과 짝짓는다.
// 금액이 병합된 위 칸에만 있으면 그 칸을 그대로 인용하고, 같은 행의 다른 사항 칸은 context로 함께 남긴다.
// 표시의 뜻은 원문 범례 문구가 있을 때만 적는다. 상위 머리칸(전결권자)은 판단 없이 원문 표기만 headerGroup에 남긴다.
function delegationAmountsFromTables(tables, options = {}) {
  const found = [];
  const documentLegend = legendFromTexts(String(options.text || '').split(/\n/));
  const seen = new Set();
  const analyses = (tables || []).map(table => analyzeTable(table));
  // 머리칸 기준은 '전결권자' 아래 역할 열에 쓰인 기호가 범례에 없는 것 한 종류뿐일 때만 기호 표시에 적용한다.
  // 범례 없이 두 종류가 섞여 있으면 어느 것이 전결인지 알 수 없다.
  const openKinds = new Set();
  for (const analysis of analyses) {
    const tableLegend = legendFromTexts(analysis.grid.cells.filter(cell => cell.text.length <= 120).map(cell => cell.text));
    const columns = new Set();
    for (const group of analysis.groups) if (DECISION_HEADER.test(compactText(group.cell.text))) for (let c = group.from; c <= group.to; c++) columns.add(c);
    for (const cell of analysis.grid.cells) {
      const kind = columns.has(cell.col) && cell.row > analysis.headerEnd ? symbolMark(cell.text) : null;
      if (kind && !tableLegend.has(kind) && !documentLegend.has(kind)) openKinds.add(kind);
    }
  }
  for (const [tableIndex, table] of (tables || []).entries()) {
    const page = Number.isInteger(table?.page) ? table.page : null;
    const analysis = analyses[tableIndex];
    const { grid, roleCols } = analysis;
    // 열이 어긋난 표(PDF에서 열을 맞추지 못한 표)는 팀장 열로 짝짓지 않는다. 사항 칸을 표시로 잘못 읽게 된다.
    const teams = table?.ragged ? [] : analysis.teams;
    const tableLegend = legendFromTexts(grid.cells.filter(cell => cell.text.length <= 120).map(cell => cell.text));
    const legends = [tableLegend, documentLegend];
    for (const team of teams) {
      const roleHeader = team.cell.text;
      const headerGroup = team.group ? team.group.cell.text : null;
      const decisionHeader = Boolean(headerGroup && DECISION_HEADER.test(compactText(headerGroup)));
      if (team.rowHeader) {
        const firstData = team.group.cell.row + team.group.cell.rowSpan;
        for (let row = team.cell.row; row < team.cell.row + team.cell.rowSpan; row++) {
          const inRow = rowCells(grid, row, new Set([team.cell.col]));
          for (const cell of inRow) {
            if (cell.row !== row) continue;
            const amounts = amountTokens(cell.text);
            if (!amounts.length) continue;
            // 같은 행의 금액 아닌 칸(구분 이름)과 그 금액 칸 위의 머리칸을 문맥으로 남긴다.
            const context = [...inRow.filter(other => other !== cell && !amountTokens(other.text).length).map(other => other.text), ...headersAbove(grid, firstData, cell.col).filter(text => text !== headerGroup)];
            // 전결권자 칸에 팀장이라고 적힌 행의 금액: 머리칸 기준으로 전결이다. 결재권자 표는 원문 표기만 남긴다.
            push(found, seen, `${tableIndex}:${cell.row}:${cell.col}`, matrixRow(cell.text, amounts, cell.text, roleHeader, null, { headerGroup, context: context.join(' > '), page, byHeader: decisionHeader }));
          }
        }
        continue;
      }
      const lastHeaderRow = team.cell.row + team.cell.rowSpan - 1;
      for (const row of grid.rows) {
        if (row <= lastHeaderRow) continue;
        const marked = grid.at.get(row + ',' + team.cell.col);
        if (!marked || marked === team.cell || !isApprovalMark(marked.text)) continue;
        const others = rowCells(grid, row, roleCols).filter(cell => cell !== marked && !namesOtherRole(cell.text));
        const withAmount = others.filter(cell => amountTokens(cell.text).length);
        const own = withAmount.filter(cell => cell.row === row).sort((a, b) => b.text.length - a.text.length)[0];
        const inherited = withAmount.filter(cell => cell.row !== row).sort((a, b) => b.row - a.row || b.text.length - a.text.length)[0];
        const matter = own || inherited || null;
        const selfAmounts = amountTokens(marked.text);
        const amounts = matter ? amountTokens(matter.text) : selfAmounts;
        const matterText = matter ? matter.text : (selfAmounts.length ? marked.text : '');
        if (!amounts.length || !matterText || !amounts.every(token => matterText.includes(token))) continue;
        const legend = classifyMark(marked.text, legends);
        if (legend && !DECISION.has(legend.meaning)) continue;
        const context = others.filter(cell => cell !== matter).map(cell => cell.text);
        // 범례가 있으면 범례가 먼저다. 범례가 없고 머리칸이 '전결권자'이면 머리칸 기준으로 전결이다.
        const kind = symbolMark(marked.text);
        const byHeader = !legend && decisionHeader && (kind ? openKinds.size === 1 && openKinds.has(kind) : selfAmounts.length > 0);
        push(found, seen, `${tableIndex}:${row}:${team.cell.col}`, matrixRow(matterText, amounts, marked.text, roleHeader, legend, {
          headerGroup, context: context.join(' > '), matterMerged: Boolean(matter && matter.row !== row), page, byHeader,
        }));
      }
    }
    for (const cell of grid.cells) {
      const amounts = amountTokens(cell.text);
      if (!amounts.length || !statesTeamAmount(cell.text) || isTeamHeader(cell.text) || isRoleHeader(cell.text)) continue;
      if (found.some(item => item.matter === cell.text || item.mark === cell.text)) continue;
      push(found, seen, `text:${cell.text}`, matrixRow(cell.text, amounts, cell.text, '팀장', null, { page }));
    }
  }
  return found;
}

// 같은 표의 같은 칸을 두 번 세지 않는다. 사항·같은 행 문맥·표시·머리칸이 모두 같은 행은 한 줄로 묶고 되풀이 횟수를 남긴다
// (부서별 표에 같은 문장이 되풀이된다). 문맥이 다르면 금액 글자가 같아도 다른 행이다.
function push(found, seen, at, item) {
  if (seen.has(at)) return;
  seen.add(at);
  const same = found.find(other => other.matter === item.matter && other.mark === item.mark && other.roleHeader === item.roleHeader
    && other.amountCondition === item.amountCondition && (other.context || '') === (item.context || '') && (other.headerGroup || '') === (item.headerGroup || '') && other.legend === item.legend);
  if (!same) { found.push(item); return; }
  same.occurrences = (same.occurrences || 1) + 1;
  for (const page of item.pages || []) if (!same.pages?.includes(page)) same.pages = [...(same.pages || []), page];
}

function matrixRow(matter, amounts, mark, roleHeader, legend, extra) {
  const tokens = (amounts || []).filter(token => matter.includes(token));
  const conditions = amountConditions(matter).filter(token => tokens.some(amount => token.includes(amount)));
  const fromLegend = legend && DECISION.has(legend.meaning) ? legend.meaning : null;
  const meaning = fromLegend || (extra?.byHeader ? '전결' : null);
  return {
    matter,
    amountCondition: (conditions.length ? conditions : tokens).join(', '),
    mark,
    roleHeader,
    legend: meaning || LEGEND_UNKNOWN,
    // 무엇으로 확인했는지: 범례 문구(legend) 또는 상위 머리칸 '전결권자'(headerGroup). 둘 다 아니면 적지 않는다.
    ...(meaning ? { confirmBasis: fromLegend ? BASIS_LEGEND : BASIS_HEADER } : {}),
    ...(fromLegend && legend.quote ? { legendQuote: legend.quote } : {}),
    ...(extra?.headerGroup ? { headerGroup: extra.headerGroup } : {}),
    ...(extra?.context ? { context: extra.context.slice(0, 400) } : {}),
    ...(extra?.matterMerged ? { matterMerged: true } : {}),
    ...(extra?.page ? { pages: [extra.page] } : {}),
    amountQuote: tokens[0],
    amountQuotes: tokens,
    quote: matter,
    citation: '별표',
    teamLeader: Boolean(meaning),
    article: '별표',
  };
}

function delegationAmountsFromLines(text) {
  const lines = String(text || '').split(/\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const found = [];
  for (const line of lines) {
    const amounts = amountTokens(line);
    if (!amounts.length || !statesTeamAmount(line) || !amounts.every(token => line.includes(token))) continue;
    found.push(matrixRow(line, amounts, line, '팀장', null, {}));
  }
  return found;
}

// PDF 표는 병합된 칸이 빠진 채 행마다 칸 수가 다르게 나온다. 역할 열은 표의 오른쪽 끝에 모여 있으므로
// 머리 두 행(…전결권자 | 총장 / 팀장 | 부서장 | 부총장)을 찾아 오른쪽 끝을 기준으로 열을 맞춘다.
// 머리 행이 없는 이어지는 쪽의 표는 바로 앞 표와 칸 수 범위가 맞을 때만 그 머리를 이어 쓴다.
function alignPdfTables(pdfTables) {
  const tables = [];
  let carried = null;
  for (const source of pdfTables || []) {
    const rows = (source?.rows || []).map(row => (row || []).map(cellText));
    if (!rows.length) continue;
    let layout = null;
    for (let i = 0; i + 1 < rows.length && i < 6; i++) {
      const groupAt = rows[i].findIndex(text => GROUP_HEADER.test(compactText(text)));
      const sub = rows[i + 1].filter(Boolean);
      if (groupAt < 0 || !sub.length || !sub.every(text => compactText(text).length <= 16) || !sub.some(isTeamHeader)) continue;
      layout = { headerRow: i, lead: rows[i].slice(0, groupAt), group: rows[i][groupAt], sub, tail: rows[i].slice(groupAt + 1) };
      break;
    }
    const inherited = !layout && carried ? carried : null;
    const use = layout || inherited;
    if (!use) { tables.push(leftAligned(rows, source.page)); carried = null; continue; }
    const roleCount = use.sub.length + use.tail.length;
    const dataRows = layout ? rows.slice(layout.headerRow + 2) : rows;
    const width = Math.max(use.lead.length + roleCount, ...dataRows.map(row => row.length));
    if (dataRows.some(row => row.length <= roleCount)) { tables.push(leftAligned(rows, source.page)); carried = null; continue; }
    const cells = [];
    const base = width - roleCount;
    use.lead.forEach((text, i) => cells.push({ row: 0, col: i, rowSpan: 2, colSpan: i === use.lead.length - 1 ? Math.max(1, base - i) : 1, text }));
    cells.push({ row: 0, col: base, rowSpan: 1, colSpan: use.sub.length, text: use.group });
    use.sub.forEach((text, i) => cells.push({ row: 1, col: base + i, rowSpan: 1, colSpan: 1, text }));
    use.tail.forEach((text, i) => cells.push({ row: 0, col: base + use.sub.length + i, rowSpan: 2, colSpan: 1, text }));
    dataRows.forEach((row, index) => row.forEach((text, i) => { if (text) cells.push({ row: index + 2, col: width - row.length + i, rowSpan: 1, colSpan: 1, text }); }));
    tables.push({ page: source.page, rows: dataRows.length + 2, columns: width, cells: cells.filter(cell => cell.text), ...(inherited ? { headerCarried: true } : {}) });
    carried = use;
  }
  return tables;
}

function leftAligned(rows, page) {
  const cells = [];
  rows.forEach((row, r) => row.forEach((text, c) => { if (text) cells.push({ row: r, col: c, rowSpan: 1, colSpan: 1, text }); }));
  // 행마다 칸 수가 다르면 왼쪽부터 센 열 번호가 실제 열과 어긋난다. 그런 표는 열로 짝짓지 않도록 표시해 둔다.
  const ragged = rows.some(row => row.length !== rows[0].length);
  return { page, rows: rows.length, columns: Math.max(0, ...rows.map(row => row.length)), cells, ...(ragged ? { ragged: true } : {}) };
}

function columnIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n;
}

// ZIP 중앙 디렉터리를 읽는다. 크기를 뒤에 적는 방식(data descriptor)으로 저장된 파일도 읽는다.
function readZipEntries(buffer, wanted) {
  const files = new Map();
  const want = name => (typeof wanted === 'function' ? wanted(name) : wanted.includes(name));
  let end = -1;
  for (let i = buffer.length - 22; i >= 0 && i >= buffer.length - 66000; i--) if (buffer.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) return readZipLocal(buffer, want);
  const total = buffer.readUInt16LE(end + 10);
  let p = buffer.readUInt32LE(end + 16);
  for (let n = 0; n < total && p + 46 <= buffer.length && buffer.readUInt32LE(p) === 0x02014b50; n++) {
    const method = buffer.readUInt16LE(p + 10);
    const compressed = buffer.readUInt32LE(p + 20);
    const size = buffer.readUInt32LE(p + 24);
    const nameLen = buffer.readUInt16LE(p + 28), extraLen = buffer.readUInt16LE(p + 30), commentLen = buffer.readUInt16LE(p + 32);
    const local = buffer.readUInt32LE(p + 42);
    const name = buffer.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extraLen + commentLen;
    if (!want(name) || size > 64 * 1024 * 1024 || local + 30 > buffer.length || buffer.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const data = buffer.subarray(start, start + compressed);
    if (method === 0) files.set(name, data.toString('utf8'));
    else if (method === 8) files.set(name, zlib.inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8'));
  }
  return files;
}

function readZipLocal(buffer, want) {
  const files = new Map();
  let i = 0;
  while (i + 30 < buffer.length && buffer.readUInt32LE(i) === 0x04034b50) {
    const method = buffer.readUInt16LE(i + 8);
    const compressed = buffer.readUInt32LE(i + 18);
    const nameLen = buffer.readUInt16LE(i + 26);
    const extra = buffer.readUInt16LE(i + 28);
    const name = buffer.subarray(i + 30, i + 30 + nameLen).toString('utf8');
    const start = i + 30 + nameLen + extra;
    const data = buffer.subarray(start, start + compressed);
    if (want(name)) {
      if (method === 0) files.set(name, data.toString('utf8'));
      else if (method === 8) files.set(name, zlib.inflateRawSync(data, { maxOutputLength: 64 * 1024 * 1024 }).toString('utf8'));
    }
    i = start + compressed;
  }
  return files;
}

const xmlText = value => String(value || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCodePoint(parseInt(n, 16))).replace(/&amp;/g, '&');
// 한 <si> 또는 <is> 안의 글자. 후리가나(rPh)는 본문이 아니므로 뺀다.
const stringItem = xml => [...String(xml || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map(part => xmlText(part[1])).join('');

// 통합 문서의 모든 시트를 시트 순서대로 읽는다. 칸 위치는 r="B10"의 실제 행·열이고, 병합 범위는 rowSpan·colSpan으로 남긴다.
function readXlsxGrid(buffer) {
  const files = readZipEntries(buffer, name => name === 'xl/sharedStrings.xml' || name === 'xl/workbook.xml' || name === 'xl/_rels/workbook.xml.rels' || /^xl\/worksheets\/[^/]+\.xml$/.test(name));
  const shared = [];
  for (const item of (files.get('xl/sharedStrings.xml') || '').matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) shared.push(stringItem(item[1]));
  const targets = new Map();
  for (const rel of (files.get('xl/_rels/workbook.xml.rels') || '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = (/\bId="([^"]+)"/.exec(rel[0]) || [])[1];
    const target = (/\bTarget="([^"]+)"/.exec(rel[0]) || [])[1];
    if (id && target) targets.set(id, target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, ''));
  }
  const order = [];
  for (const sheet of (files.get('xl/workbook.xml') || '').matchAll(/<sheet\b[^>]*>/g)) {
    const name = xmlText((/\bname="([^"]*)"/.exec(sheet[0]) || [])[1] || '');
    const path = targets.get((/\br:id="([^"]+)"/.exec(sheet[0]) || [])[1]);
    if (path && files.has(path)) order.push({ name, path });
  }
  const listed = new Set(order.map(item => item.path));
  for (const path of [...files.keys()].filter(name => name.startsWith('xl/worksheets/') && !listed.has(name)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))) order.push({ name: '', path });
  const tables = [];
  for (const sheet of order) {
    const xml = files.get(sheet.path) || '';
    const cells = [];
    const byRef = new Map();
    for (const cell of xml.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+)(\d+)"/.exec(cell[1]);
      if (!ref || cell[2] === undefined) continue;
      const kind = (/\bt="([^"]+)"/.exec(cell[1]) || [])[1];
      const raw = (/<v\b[^>]*>([\s\S]*?)<\/v>/.exec(cell[2]) || [])[1];
      const value = kind === 's' ? (shared[+raw] ?? '') : kind === 'inlineStr' ? stringItem(cell[2]) : xmlText(raw || '');
      const text = value.replace(/\s+/g, ' ').trim();
      if (!text) continue;
      const item = { row: +ref[2] - 1, col: columnIndex(ref[1]), rowSpan: 1, colSpan: 1, text };
      cells.push(item);
      byRef.set(ref[1] + ref[2], item);
    }
    let merged = 0;
    for (const range of xml.matchAll(/<mergeCell\b[^>]*\bref="([A-Z]+)(\d+):([A-Z]+)(\d+)"/g)) {
      const anchor = byRef.get(range[1] + range[2]);
      if (!anchor) continue;
      anchor.rowSpan = Math.max(1, +range[4] - +range[2] + 1);
      anchor.colSpan = Math.max(1, columnIndex(range[3]) - columnIndex(range[1]) + 1);
      merged += 1;
    }
    if (cells.length) tables.push({ sheet: sheet.name, cells, mergedCells: merged });
  }
  return tables;
}

function fileDownIds(html) {
  const found = [];
  const seen = new Set();
  for (const match of String(html || '').matchAll(/fileDown\(\s*['"](\d{1,12})['"]\s*,\s*['"](attach|ori|pdf|hwp)['"]\s*\)/g)) {
    const key = match[1] + ':' + match[2];
    if (seen.has(key)) continue;
    seen.add(key);
    found.push({ fileSeq: match[1], fileType: match[2] });
  }
  return found.slice(0, 4);
}

function fileDownPath(source, file) {
  return { path: `/lmxsrv/fileDown.${source.ext}`, body: new URLSearchParams({ FILE_SEQ: file.fileSeq, FILE_TYPE: file.fileType }).toString() };
}

// PDF에서 읽은 글자와 표로 팀장 금액 행을 만든다. 표가 없으면 '팀장'과 금액이 한 줄에 있는 문장만 쓴다.
function delegationAmountsFromPdf(extracted) {
  const text = String(extracted?.text || '');
  const tables = alignPdfTables(extracted?.tables);
  const fromTables = tables.length ? delegationAmountsFromTables(tables, { text }) : [];
  return { tables, amounts: fromTables.length ? fromTables : delegationAmountsFromLines(text) };
}

async function parseAppendixBuffer(buffer, { parseHwp, extractPdf } = {}) {
  const format = sniffAppendix(buffer);
  if (format === 'jpeg' || format === 'png') return { format, text: '', amounts: [], status: OCR_NEEDED };
  if (format === 'xlsx') {
    const tables = readXlsxGrid(buffer);
    return { format, text: '', amounts: delegationAmountsFromTables(tables), tables: tables.length, status: 'parsed' };
  }
  if (format === 'hwp' || format === 'hwpx') {
    if (!parseHwp) throw Object.assign(new Error('HWP_PARSE_FAILED'), { code: 'HWP_PARSE_FAILED' });
    const evidence = await parseHwp(buffer);
    const tables = evidence?.structure?.tables || [];
    const amounts = delegationAmountsFromTables(tables, { text: evidence?.markdown || '' });
    const appendices = extractAppendices(evidence?.markdown || '').filter(item => item.key.startsWith('별표') || item.key.startsWith('별지'));
    return { format, text: appendices.map(item => item.text).join('\n').slice(0, 20000), amounts, tables: tables.length, status: 'parsed' };
  }
  if (format === 'pdf') {
    if (!extractPdf) throw Object.assign(new Error('PDF_PARSE_FAILED'), { code: 'PDF_PARSE_FAILED' });
    let extracted;
    try { extracted = await extractPdf(buffer, { tables: true }); }
    catch (error) { if (error?.code === 'PDF_NO_TEXT') return { format, text: '', amounts: [], status: OCR_NEEDED }; throw error; }
    const text = String(extracted?.text || '');
    // 글자층이 없는 PDF는 그림이다. 유료·외부 OCR은 쓰지 않고 OCR needed로 남긴다.
    if (text.replace(/\s/g, '').length < 40) return { format, text: '', amounts: [], status: OCR_NEEDED };
    const { tables, amounts } = delegationAmountsFromPdf(extracted);
    return { format, text: text.slice(0, 20000), amounts, tables: tables.length, status: 'parsed' };
  }
  return { format, text: '', amounts: [], status: 'parsed' };
}

async function readLawmasterAppendices(source, html, client, signal) {
  const files = fileDownIds(html);
  const results = [];
  for (const file of files) {
    const request = fileDownPath(source, file);
    try {
      const buffer = await client.request(source, request.path, request.body, 20000, signal, { binary: true, formats: ['appendix'] });
      const parsed = await parseAppendixBuffer(buffer, {
        parseHwp: bytes => require('./hwp-evidence.js').parseOriginalEvidence(bytes),
        extractPdf: (bytes, opts) => require('./pdf-text.js').extractPdfText(bytes, { ...(opts || {}), signal }),
      });
      results.push({ ...parsed, fileSeq: file.fileSeq, fileType: file.fileType, url: `${source.origin}${request.path}` });
    } catch (error) {
      results.push({ status: '조회 실패', code: error?.code || 'UPSTREAM_UNAVAILABLE', amounts: [], fileSeq: file.fileSeq, fileType: file.fileType, url: `${source.origin}${request.path}` });
    }
  }
  return results;
}

function hanyangAppendixFiles(rows) {
  const files = [];
  const seen = new Set();
  for (const row of rows || []) {
    const master = String(row?.cheombuFileNo || '');
    const seq = String(row?.cheombuFileSeq || '');
    const name = String(row?.cheombuFileNm || '');
    if (!/^\d{8,80}$/.test(master) || !/^\d{1,6}$/.test(seq)) continue;
    const key = master + ':' + seq;
    if (seen.has(key)) continue;
    seen.add(key);
    files.push({ master, seq, name: name.slice(0, 200) });
  }
  return files.slice(0, 4);
}

function hanyangAppendixPath(file) {
  return `/huas/iycy/findGyujeongFile.do?strFileMasterNo=${file.master}&strFileNo=${file.seq}`;
}

// The portal answers with one short-lived HTTPS redirect to its own object store.
// Only that host and an .xlsx object are followed. The signed query is not stored.
async function downloadHanyangAppendix(url) {
  const fetch = require('node-fetch');
  const headers = { 'User-Agent': 'dongguk-rule-mcp university comparison' };
  const first = await fetch(url, { redirect: 'manual', headers });
  let response = first;
  if (first.status >= 300 && first.status < 400) {
    const next = new URL(first.headers.get('location') || '', url);
    if (next.protocol !== 'https:' || next.hostname !== 'portal.s3.hanyang.ac.kr' || !next.pathname.endsWith('.xlsx')) {
      throw Object.assign(new Error('REDIRECT_NOT_FOLLOWED'), { code: 'REDIRECT_NOT_FOLLOWED' });
    }
    response = await fetch(next, { redirect: 'manual', headers });
    if (response.status >= 300 && response.status < 400) throw Object.assign(new Error('REDIRECT_NOT_FOLLOWED'), { code: 'REDIRECT_NOT_FOLLOWED' });
  }
  if (!response.ok) throw Object.assign(new Error('UPSTREAM_UNAVAILABLE'), { code: 'UPSTREAM_UNAVAILABLE' });
  return response.buffer();
}

module.exports = {
  OCR_NEEDED, LEGEND_UNKNOWN, BASIS_LEGEND, BASIS_HEADER, APPENDIX_CATALOG, sniffAppendix, delegationAmountsFromTables, delegationAmountsFromLines, delegationAmountsFromPdf,
  legendMap, legendFromTexts, alignPdfTables, gridOf, readXlsxGrid, fileDownIds, parseAppendixBuffer, readLawmasterAppendices, hanyangAppendixFiles, hanyangAppendixPath, downloadHanyangAppendix,
  sourceByKey: key => SOURCES.find(source => source.key === key),
};

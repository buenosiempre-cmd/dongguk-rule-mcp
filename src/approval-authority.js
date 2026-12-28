'use strict';

// 위임전결규정 별표의 표(업무 | 세부내용 | 전결권자 열 | 총장)를 한 줄짜리 결재 기준으로 읽는다.
// 표에 적힌 표시와 문구만 옮기며, 사안에 적용되는지는 판정하지 않는다.
const TABLE_HEADER = /^\|\s*행\s*\|\s*열\s*\|\s*행 병합\s*\|\s*열 병합\s*\|\s*내용\s*\|$/;
const CELL_LINE = /^\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s?(.*?)\s*\|$/;
const MARK = /^[●○◎◯⚫⬤■□◆◇★☆√✓✔∨Vv]$/;
const DECISION_GROUP = /^전결권?자?$|^전결권자|^결재권자/;
const NUMBERED = /^[①-⑳㉑-㉟㊱-㊿]/;
const MAX_TABLES = 200;

const compact = value => String(value || '').replace(/\s+/g, '');
const tidy = value => String(value || '').replace(/<br\s*\/?>/g, ' ').replace(/\\\|/g, '|').replace(/\s+/g, ' ').trim();
const plain = value => compact(value).toLowerCase().replace(/[·․‧・ㆍ•.,()（）「」『』\-–~※<>[\]:/]/g, '');

// ---- 금액 ----
const UNIT = { 천: 1000, 백: 100, 십: 10 };
function smallNumber(text) {
  if (!text) return 0;
  if (/^\d+(?:\.\d+)?$/.test(text)) return Number(text);
  let total = 0, rest = text;
  for (const unit of ['천', '백', '십']) {
    const match = new RegExp(`^(\\d+(?:\\.\\d+)?)?${unit}`).exec(rest);
    if (match) { total += (match[1] ? Number(match[1]) : 1) * UNIT[unit]; rest = rest.slice(match[0].length); }
  }
  if (rest && !/^\d+$/.test(rest)) return NaN;
  return total + Number(rest || 0);
}

// "3천만원", "1억 5,000만원", 30000000 → 원 단위 정수. 읽지 못하면 null.
function parseWon(value) {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value > 0 ? value : null;
  if (typeof value !== 'string') return null;
  const written = value.replace(/[\s,]/g, '');
  let rest = written.replace(/원(?:정)?$/, '');
  if (!/^[\d천백십][\d.억만천백십]*$/.test(rest)) return null;
  // "5천"만 적으면 5천원인지 5천만원인지 알 수 없다.
  if (/[천백십]$/.test(rest) && rest === written) return null;
  let total = 0;
  for (const [unit, scale] of [['억', 1e8], ['만', 1e4]]) {
    const at = rest.indexOf(unit);
    if (at < 0) continue;
    total += smallNumber(rest.slice(0, at)) * scale;
    rest = rest.slice(at + 1);
  }
  total += smallNumber(rest);
  return Number.isSafeInteger(total) && total > 0 ? total : null;
}

const AMOUNT = /(\d[\d,.]*(?:\s*[억만천백십]+(?:\s*\d[\d,.]*)?)*)\s*(원)?\s*(?:을|를)?\s*(이하|미만|이상|초과|까지|부터)?/g;
// 줄에 적힌 금액 구간. 단서(※, 다만) 뒤의 금액은 구간이 아니라 예외라서 읽지 않는다.
function amountRange(text) {
  const source = tidy(text).split(/※|다만/)[0];
  const range = { min: null, minInclusive: true, max: null, maxInclusive: true };
  const quotes = [];
  for (const match of source.matchAll(AMOUNT)) {
    if (!match[3] || !(match[2] || /[억만]/.test(match[1]))) continue;
    const won = parseWon(match[1]);
    if (!won) continue;
    if (match[3] === '이하' || match[3] === '까지' || match[3] === '미만') { range.max = won; range.maxInclusive = match[3] !== '미만'; }
    else { range.min = won; range.minInclusive = match[3] !== '초과'; }
    quotes.push(match[0].trim());
  }
  return quotes.length ? { ...range, text: quotes.join(' ') } : null;
}
const withinRange = (won, range) =>
  (range.max === null || (range.maxInclusive ? won <= range.max : won < range.max)) &&
  (range.min === null || (range.minInclusive ? won >= range.min : won > range.min));

// ---- 표 읽기 ----
// 원문 markdown에서 표와 바로 앞 제목 줄을 순서대로 뽑는다.
function readTables(markdown) {
  const lines = String(markdown || '').split('\n');
  const tables = [];
  let numbered = null, sub = null, appendix = null, current = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (TABLE_HEADER.test(line)) {
      current = { section: numbered, sub, appendix, cells: [], notes: [] };
      tables.push(current);
      if (tables.length > MAX_TABLES) break;
      while (i + 1 < lines.length && lines[i + 1].startsWith('|')) {
        const cell = CELL_LINE.exec(lines[++i].trim());
        if (cell) current.cells.push({ row: +cell[1], col: +cell[2], rowSpan: +cell[3], colSpan: +cell[4], text: tidy(cell[5]) });
      }
      continue;
    }
    if (!line) continue;
    if (/^#{1,3}\s/.test(line)) { numbered = sub = appendix = current = null; continue; }
    if (/^[[<〈【]?\s*별\s*표/.test(line)) { appendix = line.slice(0, 80); numbered = sub = current = null; continue; }
    if (/^[※*]\s*\S/.test(line)) { if (current) current.notes.push(line.slice(0, 500)); continue; }
    // "9. 총무처 (2013.08.27. … 개정)": 개정일이 길게 붙은 제목도 제목이다.
    const heading = tidy(line.replace(/\([^()]*\d{4}\s*\.[^()]*\)/g, ' '));
    if (!heading || heading.length > 80) continue;
    if (/^\d+(?:-\d+)?\s*\.\s*\S/.test(heading)) { numbered = heading; sub = null; current = null; }
    else if (/^[<〈【[].+[>〉】\]]$/.test(heading)) { sub = heading.replace(/^[<〈【[]\s*|\s*[>〉】\]]$/g, ''); current = null; }
  }
  return tables;
}

function gridOf(cells) {
  const at = new Map();
  let rows = 0, columns = 0;
  for (const cell of cells) {
    rows = Math.max(rows, cell.row + cell.rowSpan - 1);
    columns = Math.max(columns, cell.col + cell.colSpan - 1);
    for (let r = cell.row; r < cell.row + cell.rowSpan; r++) for (let c = cell.col; c < cell.col + cell.colSpan; c++) at.set(`${r},${c}`, cell);
  }
  return { rows, columns, get: (r, c) => at.get(`${r},${c}`) };
}

// 전결권자 머리칸 아래의 직위 열과, 그 오른쪽의 총장 열.
function roleColumns(cells) {
  const group = cells.find(cell => cell.row <= 3 && DECISION_GROUP.test(compact(cell.text)));
  if (!group) return null;
  const headerEnd = Math.max(...cells.filter(cell => cell.row <= group.row).map(cell => cell.row + cell.rowSpan - 1), group.row + 1);
  const roles = [];
  for (const cell of cells) {
    if (cell.row > headerEnd || !cell.text || cell === group) continue;
    const under = cell.row > group.row && cell.col >= group.col && cell.col < group.col + group.colSpan;
    const beside = cell.row === group.row && cell.col >= group.col + group.colSpan && /(?:총장|이사장|의료원장|단장|부총장)$/.test(compact(cell.text));
    if (under || beside) roles.push({ col: cell.col, to: cell.col + cell.colSpan - 1, role: cell.text.replace(/\s+/g, compact(cell.text).length <= 4 ? '' : ' '), delegated: under });
  }
  return roles.length ? { headerEnd, first: group.col, roles: roles.sort((a, b) => a.col - b.col) } : null;
}

// 별표 전체 → [{ section, work, path, detail, approvers, amount, notes, … }]
function readApprovalRows(markdown) {
  const rows = [];
  let decisionTables = 0, unread = 0;
  readTables(markdown).forEach((table, tableIndex) => {
    const columns = roleColumns(table.cells);
    if (!columns) return;
    decisionTables++;
    const grid = gridOf(table.cells);
    const isRole = col => columns.roles.some(role => col >= role.col && col <= role.to);
    const matterCols = [];
    for (let c = 1; c < columns.first; c++) if (!isRole(c)) matterCols.push(c);
    if (!matterCols.length) { unread++; return; }
    const remarkCols = [];
    for (let c = columns.first; c <= grid.columns; c++) if (!isRole(c)) remarkCols.push(c);
    const section = [table.section, table.sub].filter(Boolean).join(' > ') || table.appendix || null;
    let carried = [], parent = null, before = rows.length;
    for (let r = columns.headerEnd + 1; r <= grid.rows; r++) {
      const texts = matterCols.map(c => grid.get(r, c)?.text || '');
      if (!texts.some(Boolean)) continue;
      // 빈 업무명 칸은 위 줄의 업무가 이어진다는 뜻이다.
      const firstOwn = texts.findIndex(Boolean);
      const chain = texts.map((text, i) => text || (i < firstOwn ? carried[i] || '' : ''));
      carried = chain;
      const parts = chain.filter((text, i) => text && text !== chain[i - 1]);
      const detail = parts[parts.length - 1];
      const work = parts.length > 1 ? parts[0] : null;
      const marks = columns.roles.map(role => ({ role, text: compact(grid.get(r, role.col)?.text) })).filter(item => item.text);
      const approvers = marks.filter(item => MARK.test(item.text) || item.text === '전결');
      const middle = parts.slice(1, -1);
      const isChild = !NUMBERED.test(detail) && parent && parent.work === work && (/^[-–ㆍ·∙•○▪]|^[가-하]\s*[.)]|^\d+\s*[.)]/.test(detail) || amountRange(detail));
      const path = isChild && !middle.some(text => NUMBERED.test(text)) ? [...middle, parent.detail].filter((text, i, all) => all.indexOf(text) === i) : middle;
      if (NUMBERED.test(detail) || !parent || parent.work !== work) parent = { work, detail: NUMBERED.test(detail) ? detail : '' };
      // "<삭제>(2021.02.23. 개정)", "<이관>"은 자리만 남은 줄이다.
      if (!marks.length || /^[<〈【[][\d.]*(?:삭제|이관)[>〉】\]]/.test(compact(detail))) continue;
      rows.push({
        table: tableIndex + 1, row: r, section, work, path: path.filter(Boolean), detail,
        approvers: approvers.map(item => ({ role: item.role.role, delegated: item.role.delegated })),
        // 표시가 하나가 아니거나 표시 대신 글자가 적힌 줄은 읽은 그대로 보여 주고 확인을 요청한다.
        ...(approvers.length !== 1 || marks.length !== approvers.length ? { cells: marks.map(item => ({ role: item.role.role, text: item.text.slice(0, 80) })), needsReview: true } : {}),
        amount: amountRange(detail) || amountRange(middle[middle.length - 1]),
        remark: remarkCols.map(c => grid.get(r, c)?.text).filter(Boolean).join(' ') || null,
        notes: table.notes,
      });
    }
    if (rows.length === before) unread++;
  });
  return { rows, decisionTables, unreadTables: unread };
}

// ---- 찾기 ----
// 규정 표가 다르게 부르는 말. 원래 낱말이 맞은 줄보다 낮게 본다.
const RELATED = {
  구매: ['계약', '입찰'], 구입: ['구매', '계약'], 계약: ['구매', '입찰'], 수의계약: ['계약', '구매'], 입찰: ['계약', '구매'],
  강사료: ['강의료'], 지출: ['집행'], 집행: ['지출'], 채용: ['임용', '임면'], 임용: ['임면'], 휴가: ['근태'], 출장: ['근태'],
  초과근무: ['시간외'], 야근: ['시간외'], 검수: ['검사'], 공사: ['시설', '계약'], 용역: ['계약'], 물품: ['비품', '기자재'],
};
const STOP = new Set(['전결', '전결권자', '결재', '결재권자', '누구', '누가', '승인', '얼마', '금액', '이하', '이상', '초과', '미만', '위임전결', '규정', '기준', '경우', '우리', '업무']);
// 어느 업무에나 붙는 말. 이 말만 맞은 줄("강의실 사용", "급여 지급")은 물은 업무가 아니다.
const GENERIC = new Set(['사용', '지급', '처리', '관리', '신청', '진행', '운영', '변경', '발급', '등록', '작성', '제출', '요청', '결정', '확정', '실시', '시행', '필요', '절차']);

// 끝 글자가 조사처럼 보이지만 낱말의 일부인 말: 지출결의, 휴가, 평가, 근로.
const WHOLE = /^(?:동의|문의|건의|편의|논의|인가|원가|대가|물가|국가|진로|도로|경로|차이|높이)$|(?:결의|협의|(?<!중)심의|강의|(?<![조연통])합의|휴가|평가|허가|추가|증가|단가|근로)$|(?<!위원|학생|동창|협의|이사|평의원|교수)회의$/;
const TASK_JOSA = /(?:하려면|할때|하면|하는|에서|으로|부터|까지|이야|인가요|은|는|이|가|을|를|의|에|로)$/;
// 기관 이름은 읽을 규정을 고르는 말이지 업무가 아니다.
const ORGANIZATION = /산학협력단|(?:WISE|와이즈|경주|서울)\s*캠퍼스|WISE|와이즈/gi;
const ASKING = /^(?:승인|결재|전결)(?:해|하|받|권자|자|나|인|이)|^(?:어떻게|어디|언제|무엇|뭐|얼마나|알려줘?|받아|받나|해야|되나|하나)|(?:려면|나요|까요|니까|아야|어야|해야|되면|이면|으면|려고|는지|을까|할까|는데|주세요|해줘)$/;

function taskWords(task) {
  const words = [];
  for (const raw of String(task || '').replace(ORGANIZATION, ' ').split(/[\s,;|/·․ㆍ?!.()（）"'「」]+/)) {
    const whole = plain(raw), stem = WHOLE.test(whole) ? whole : whole.replace(TASK_JOSA, '');
    const word = stem.length < 2 ? whole : stem;
    if (word.length < 2 || /^\d/.test(word) || STOP.has(word) || ASKING.test(word) || words.includes(word)) continue;
    words.push(word);
  }
  return words.slice(0, 8);
}

const familyKey = row => JSON.stringify([row.table, row.work, row.path, plain(row.detail.split(/※|다만/)[0].replace(AMOUNT, '')).replace(/^[①-⑳㉑-㉟㊱-㊿]/, '')]);

// 같은 업무 안에서 금액 구간만 다른 줄 중 이 금액이 드는 줄.
// "1천만원 이하 / 5천만원 이하"처럼 위 구간이 겹쳐 적힌 표는 가장 좁은 상한을 고른다.
function pickTier(family, won) {
  const open = family.filter(row => withinRange(won, row.amount));
  if (!open.length) return [];
  const capped = open.filter(row => row.amount.max !== null);
  if (!capped.length) {
    const floor = Math.max(...open.map(row => row.amount.min));
    return open.filter(row => row.amount.min === floor);
  }
  const cap = Math.min(...capped.map(row => row.amount.max));
  return capped.filter(row => row.amount.max === cap);
}

function findApprovalAuthority(markdown, { task, amount = null, department = null, limit = 10 } = {}) {
  const read = readApprovalRows(markdown);
  const words = taskWords(task);
  const specific = words.filter(word => !GENERIC.has(word));
  const isCommon = row => /공통/.test(row.section || '');
  let pool = read.rows, departmentMatched = null;
  if (department) {
    const wanted = plain(department);
    const inDepartment = pool.filter(row => plain(row.section).includes(wanted));
    departmentMatched = inDepartment.length > 0;
    if (departmentMatched) pool = inDepartment;
  }
  const scoreRows = list => {
  const scored = [];
  for (const row of list) {
    const own = plain([row.work, ...row.path, row.detail, row.remark].join(' ')), heading = plain(row.section);
    let score = 0;
    const matched = [], related = [];
    // '계약'을 물었을 때 '한시계약직원 임면' 줄이 맞은 것으로 보이지 않게 한다.
    const forWord = word => word === '계약' ? own.replace(/계약직/g, ' ') : own;
    for (const word of words) {
      if (forWord(word).includes(word)) { score += 3; matched.push(word); }
      else if (heading.includes(word)) { score += 1; matched.push(word); }
      else {
        const other = (RELATED[word] || []).find(item => forWord(item).includes(item));
        if (other) { score += 1.5; related.push(`${word}→${other}`); }
      }
    }
    // 부서 이름만 맞은 줄은 업무가 맞은 것이 아니다.
    const onTopic = !specific.length || related.length || matched.some(word => specific.includes(word));
    if (onTopic && (score > 1 || (words.length === 1 && score === 1))) scored.push({ ...row, score, matched, related });
  }
  // 물은 낱말이 그대로 나오는 줄이 있으면 비슷한 말로만 맞은 줄은 뺀다.
  const exact = row => row.matched.some(word => !specific.length || specific.includes(word));
  const exactRows = scored.filter(exact);
  if (!exactRows.length) return scored;
  // 다만 그 줄들에 없는 낱말을 비슷한 말로 맞힌 줄은 남긴다: "외부 강사료"에서 '외부'만 든 줄이 '강의료' 줄을 밀어내지 않게 한다.
  const found = new Set(exactRows.flatMap(row => row.matched));
  return scored.filter(row => exact(row) || row.related.some(item => !GENERIC.has(item.split('→')[0]) && !found.has(item.split('→')[0])));
  };
  const direct = scoreRows(pool);
  const families = new Map();
  for (const row of read.rows) if (row.amount) { const key = familyKey(row); families.set(key, [...(families.get(key) || []), row]); }
  const at = row => `${row.table}:${row.row}`;
  const uncovered = [];
  const inTier = row => {
    if (amount === null || !row.amount) return true;
    const family = families.get(familyKey(row));
    const picked = pickTier(family, amount);
    if (!picked.length) {
      const label = [row.section, row.work, ...row.path].filter(Boolean).join(' > ');
      if (!uncovered.some(item => item.label === label)) uncovered.push({ label, tiers: family.map(item => item.amount.text) });
    }
    return picked.some(item => at(item) === at(row));
  };
  // 금액을 물었으면 금액 구간이 맞은 줄이 답이고, 구간이 없는 줄은 참고다.
  const tiered = row => Number(amount !== null && !!row.amount);
  const specificCount = row => row.matched.filter(word => specific.includes(word)).length;
  const inAmount = direct.filter(inTier);
  // 참고 줄은 답이 된 줄만큼은 맞아야 한다. "학생 장학금"에서 '학생'만 맞은 줄은 뺀다.
  const needed = Math.max(0, ...inAmount.filter(tiered).map(specificCount));
  const answered = new Set(inAmount.filter(tiered).flatMap(row => row.matched));
  const adds = row => row.matched.some(word => specific.includes(word) && !answered.has(word));
  const hits = inAmount.filter(row => tiered(row) || specificCount(row) >= needed || adds(row)).sort((a, b) => tiered(b) - tiered(a) || (answered.size ? adds(b) - adds(a) : 0) || b.score - a.score || a.table - b.table || a.row - b.row);
  // 금액 구간이 맞은 줄이 있으면 참고 줄은 몇 개만 붙인다.
  const answers = hits.filter(tiered).length;
  const listed = hits.slice(0, answers ? Math.min(limit, answers + 5) : limit);
  // 금액이 있으면 모든 부서에 공통인 금액 구간도 함께 보여 준다.
  const shown = new Set(hits.map(at));
  const tiers = amount === null ? [] : read.rows.filter(row => isCommon(row) && row.amount && !shown.has(at(row)) && inTier(row));
  // 부서로 좁혀도 공통사항은 그 부서에 함께 적용된다. 업무가 맞은 공통 줄을 빠뜨리지 않는다.
  const commonMatches = departmentMatched ? scoreRows(read.rows.filter(row => isCommon(row) && !shown.has(at(row)))).filter(inTier)
    .filter(row => !tiers.some(item => at(item) === at(row))).sort((a, b) => b.score - a.score) : [];
  const common = [...commonMatches.slice(0, 5), ...tiers];
  const covered = [...direct, ...commonMatches];
  const unmatched = covered.length ? specific.filter(word => !covered.some(row => row.matched.includes(word) || row.related.some(item => item.startsWith(`${word}→`)))) : [];
  return {
    words, amount, departmentMatched, totalRows: read.rows.length, decisionTables: read.decisionTables, unreadTables: read.unreadTables,
    matches: listed, omitted: hits.length - listed.length, common: common.slice(0, 8), commonMatched: commonMatches.length, unmatchedWords: unmatched,
    uncovered: uncovered.filter(item => hits.length === 0 || direct.some(row => [row.section, row.work, ...row.path].filter(Boolean).join(' > ') === item.label)).slice(0, 5),
    sections: [...new Set(read.rows.map(row => row.section).filter(Boolean))],
  };
}

const wonText = won => `${won.toLocaleString('ko-KR')}원`;
const escape = text => String(text || '').replace(/\|/g, '/');
const approverText = row => row.approvers.length
  ? row.approvers.map(item => item.role + (item.delegated ? ' 전결' : ' 결재')).join(', ') + (row.needsReview ? ' (표시 확인 필요)' : '')
  : row.cells.map(cell => `${cell.role}: ${cell.text}`).join(', ') + ' (표시 확인 필요)';

function formatApprovalAuthority(result, { ruleTitle, revisedAt, task, department }) {
  const line = row => `| ${escape(row.section)} | ${escape([row.work, ...row.path].filter(Boolean).join(' > '))} | ${escape(row.detail)} | **${escape(approverText(row))}** | ${row.table}번째 표 ${row.row}행 |`;
  const head = '| 구분 | 업무 | 세부 내용 | 결재 | 위치 |\n|---|---|---|---|---|\n';
  let out = `## 전결권자 찾기: ${task}${result.amount ? ` / ${wonText(result.amount)}` : ''}\n- 근거: 「${ruleTitle}」 별표 (${revisedAt || '개정일 미상'} 개정판)\n`;
  if (department && result.departmentMatched === false) out += `- '${department}' 이름의 구분이 별표에 없어 모든 구분에서 찾았습니다.\n`;
  const tiered = result.amount ? result.matches.filter(row => row.amount) : [];
  const others = result.matches.filter(row => !tiered.includes(row));
  if (tiered.length) {
    out += `\n### 금액 구간이 맞는 줄\n\n${head}${tiered.map(line).join('\n')}\n`;
    if (others.length) out += `\n### 금액 구간이 없는 비슷한 업무\n\n${head}${others.map(line).join('\n')}\n`;
  } else if (others.length) out += `\n${head}${others.map(line).join('\n')}\n`;
  else if (result.commonMatched) out += `\n'${department}' 구분에는 맞는 줄이 없고, 모든 부서에 적용되는 아래 공통 기준에 있습니다.\n`;
  else out += '\n업무 낱말이 맞는 줄을 별표에서 찾지 못했습니다. 별표에 쓰인 말(예: 계약체결, 예산 조정, 근태관리)로 바꾸거나 department를 넣어 다시 찾으세요. 찾지 못한 것이 전결 기준이 없다는 뜻은 아닙니다.\n';
  if (result.unmatchedWords?.length) out += `\n'${result.unmatchedWords.join("', '")}'이(가) 든 줄은 찾지 못했습니다. 위 줄은 나머지 낱말로만 맞은 것이라 물은 업무의 기준이 아닐 수 있습니다.\n`;
  if (result.omitted) out += `\n비슷한 줄이 ${result.omitted}개 더 있습니다. department나 더 구체적인 업무명으로 좁히세요.\n`;
  if (result.common.length) out += `\n### 모든 부서 공통 ${result.common.every(row => row.amount) ? '금액 구간' : '기준'}\n\n${head}${result.common.map(line).join('\n')}\n`;
  if (result.uncovered.length) out += `\n### 이 금액이 드는 구간이 표에 없는 업무\n${result.uncovered.map(item => `- ${item.label}: ${item.tiers.join(' / ')}`).join('\n')}\n`;
  const notes = [...new Set([...result.matches, ...result.common].flatMap(row => row.notes))];
  if (notes.length) out += `\n표 아래 주석:\n${notes.map(note => `- ${note}`).join('\n')}\n`;
  if (result.unreadTables) out += `\n전결권자 표 ${result.unreadTables}개는 줄을 읽지 못했습니다. 원문 별표를 확인하세요.\n`;
  out += '\n별표에 적힌 표시를 옮긴 것입니다. 위임에서 제외되는 사항, 협조·합의 부서, 부칙의 시행일, 부가세 포함 여부는 규정 본문과 소관 부서에서 확인하세요.';
  return out;
}

module.exports = { parseWon, amountRange, readTables, readApprovalRows, findApprovalAuthority, formatApprovalAuthority, taskWords };

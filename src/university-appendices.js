'use strict';

// 타대학 별표·별지. 동국대와 같이 원문 파일의 표 셀을 읽고, 금액은 그 셀에 적힌 문자열만 인용한다.
const zlib = require('node:zlib');
const { SOURCES } = require('./university-rules');
const { extractAppendices } = require('./appendices');

const OCR_NEEDED = 'OCR needed';
const LEGEND_UNKNOWN = 'legend 미확인';
const AMOUNT_SOURCE = '[0-9０-９][0-9０-９,，]{0,14}\\s*(?:만\\s*|억\\s*)?원';
const MARK_SYMBOL = /[●○◎△▲□■◉]/;
const TEAM_HEADER = /^(?:실[·․・.])?팀(?:\([^)]{1,12}\))?장$/;
const OTHER_ROLE = /^(?:담당자|과장|부서장|부처장|처장|실장|센터장|학장|원장|관장|부장|부총장|총장|전결권자|기안|협조)$/;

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
  { key: 'sogang', name: '서강대학교', system: 'sogang-json', pattern: 'GET /api/api/v1/mainEn/rule/searchRuleData title=', formats: ['html'], public: true, note: '검색 JSON의 본문 HTML. 별도 첨부 URL은 그 응답에 없다.' },
  { key: 'ewha', name: '이화여자대학교', system: 'ewha-html', pattern: 'GET /ewha/intro/rules.do', formats: ['html'], public: true, note: '공개 HTML 본문. 별도 파일 링크가 없으면 그 본문만 읽는다.' },
  { key: 'snu', name: '서울대학교', system: 'lawgo', pattern: 'GET https://www.law.go.kr/DRF/', formats: ['xml'], public: false, note: 'OC 키가 없으면 원문 첨부를 받지 않는다.' },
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
  return compact.length > 0 && compact.length <= 16 && TEAM_HEADER.test(compact) && !new RegExp(AMOUNT_SOURCE).test(compact);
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

function isApprovalMark(text) {
  const compact = compactText(text);
  if (!compact || isTeamHeader(text) || isRoleHeader(text) || namesOtherRole(text)) return false;
  if (compact.length <= 4 && /^[●○◎△▲□■◉]+$/.test(compact)) return true;
  if (/^(?:전결|기안|협조)$/.test(compact)) return true;
  const amounts = amountTokens(text);
  if (!amounts.length || compact.length > 30) return false;
  const residue = compact.replace(new RegExp(AMOUNT_SOURCE, 'g'), '').replace(/이하|이상|초과|미만|부터|까지|원/g, '');
  return residue.length <= 4;
}

function classifyMark(mark, legend) {
  const compact = compactText(mark);
  if (compact === '기안' || compact === '협조') return '기안';
  if (compact === '전결') return '전결';
  return legend.get(compact) || legend.get(cellText(mark)) || null;
}

// 표 안 짧은 칸에서만 기호와 전결·기안·협조를 대응시킨다. 대응이 없으면 기호를 전결로 단정하지 않는다.
function legendMap(cells) {
  const map = new Map();
  const symbol = '[●○◎△▲□■◉]';
  const meaning = '(전결|기안|협조)(?!권)';
  for (const cell of cells || []) {
    const text = cellText(cell.text);
    if (!text || text.length > 120) continue;
    const patterns = [
      new RegExp(`(${symbol})\\s*[:：은는]\\s*${meaning}`),
      new RegExp(`${meaning}\\s*[:：]\\s*(${symbol})`),
      new RegExp(`${meaning}\\s*[（(]\\s*(${symbol})\\s*[)）]`),
    ];
    for (const pattern of patterns) {
      const match = pattern.exec(text);
      if (!match) continue;
      if (MARK_SYMBOL.test(match[1])) map.set(match[1], match[2]);
      else map.set(match[2], match[1]);
    }
  }
  return map;
}

function rowsOf(table) {
  const by = new Map();
  for (const cell of table?.cells || []) {
    const text = cellText(cell.text);
    if (!text || !Number.isInteger(cell.row) || !Number.isInteger(cell.col)) continue;
    const list = by.get(cell.row) || [];
    list.push({ row: cell.row, col: cell.col, text });
    by.set(cell.row, list);
  }
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, cells]) => cells.sort((a, b) => a.col - b.col));
}

// 위임전결 매트릭스: 팀장 열의 칸이 그 표의 전결 표시일 때, 같은 행 사항 칸의 금액 문장을 짝짓는다.
function delegationAmountsFromTables(tables) {
  const found = [];
  for (const table of tables || []) {
    const rows = rowsOf(table);
    const legend = legendMap(table.cells);
    const teamHeader = new Map();
    const roleCols = new Set();
    for (const cells of rows) {
      for (const cell of cells) {
        if (isTeamHeader(cell.text)) teamHeader.set(cell.col, cell.text);
        if (isRoleHeader(cell.text)) roleCols.add(cell.col);
      }
    }
    for (const cells of rows) {
      for (const [col, roleHeader] of teamHeader) {
        const marked = cells.find(cell => cell.col === col && cell.text !== roleHeader && isApprovalMark(cell.text));
        if (!marked) continue;
        const matter = cells
          .filter(cell => cell.col !== col && !roleCols.has(cell.col) && !namesOtherRole(cell.text) && amountTokens(cell.text).length)
          .sort((a, b) => b.text.length - a.text.length)[0];
        const selfAmounts = amountTokens(marked.text);
        const amounts = matter ? amountTokens(matter.text) : selfAmounts;
        const matterText = matter ? matter.text : (selfAmounts.length ? marked.text : '');
        if (!amounts.length || !matterText || !amounts.every(token => matterText.includes(token))) continue;
        const meaning = classifyMark(marked.text, legend);
        if (meaning === '기안' || meaning === '협조') continue;
        if (found.some(item => item.matter === matterText && item.mark === marked.text && item.roleHeader === roleHeader)) continue;
        found.push(matrixRow(matterText, amounts, marked.text, roleHeader, meaning));
      }
      for (const cell of cells) {
        const amounts = amountTokens(cell.text);
        if (!amounts.length || !cell.text.includes('팀장') || isTeamHeader(cell.text) || isRoleHeader(cell.text)) continue;
        if (found.some(item => item.matter === cell.text || item.mark === cell.text)) continue;
        found.push(matrixRow(cell.text, amounts, cell.text, '팀장', null));
      }
    }
  }
  return found.filter((item, index) => found.findIndex(other => other.matter === item.matter && other.mark === item.mark && other.roleHeader === item.roleHeader && other.amountCondition === item.amountCondition) === index);
}

function matrixRow(matter, amounts, mark, roleHeader, meaning) {
  const tokens = (amounts || []).filter(token => matter.includes(token));
  const conditions = amountConditions(matter).filter(token => tokens.some(amount => token.includes(amount)));
  return {
    matter,
    amountCondition: (conditions.length ? conditions : tokens).join(', '),
    mark,
    roleHeader,
    legend: meaning === '전결' ? '전결' : LEGEND_UNKNOWN,
    amountQuote: tokens[0],
    amountQuotes: tokens,
    quote: matter,
    citation: '별표',
    teamLeader: meaning === '전결',
    article: '별표',
  };
}

function delegationAmountsFromLines(text) {
  const lines = String(text || '').split(/\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const found = [];
  for (const line of lines) {
    const amounts = amountTokens(line);
    if (!amounts.length || !line.includes('팀장') || !amounts.every(token => line.includes(token))) continue;
    found.push(matrixRow(line, amounts, line, '팀장', null));
  }
  return found;
}

function columnIndex(letters) {
  let n = 0;
  for (const ch of letters) n = n * 26 + ch.charCodeAt(0) - 64;
  return n;
}

function readZipEntries(buffer, names) {
  const wanted = new Set(names);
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
    if (wanted.has(name)) {
      if (method === 0) files.set(name, data.toString('utf8'));
      else if (method === 8) files.set(name, zlib.inflateRawSync(data).toString('utf8'));
    }
    i = start + compressed;
    if (files.size === wanted.size) break;
  }
  return files;
}

function readXlsxGrid(buffer) {
  const files = readZipEntries(buffer, ['xl/sharedStrings.xml', 'xl/worksheets/sheet1.xml']);
  const shared = [];
  const sharedXml = files.get('xl/sharedStrings.xml') || '';
  for (const item of sharedXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
    shared.push([...item[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(part => part[1]).join(''));
  }
  const sheet = files.get('xl/worksheets/sheet1.xml') || '';
  const cells = [];
  let index = 0;
  for (const row of sheet.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
    let any = false;
    for (const cell of row[1].matchAll(/<c\b([^>]*)>(?:[\s\S]*?<v>([\s\S]*?)<\/v>)?/g)) {
      const ref = (/r="([A-Z]+)\d+"/.exec(cell[1]) || [])[1];
      if (!ref) continue;
      const kind = (/t="([^"]+)"/.exec(cell[1]) || [])[1];
      const raw = cell[2] || '';
      const text = (kind === 's' ? shared[+raw] || '' : raw).replace(/\s+/g, ' ').trim();
      if (!text) continue;
      any = true;
      cells.push({ row: index, col: columnIndex(ref), text });
    }
    if (any) index += 1;
  }
  return [{ cells }];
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

async function parseAppendixBuffer(buffer, { parseHwp, extractPdf } = {}) {
  const format = sniffAppendix(buffer);
  if (format === 'jpeg' || format === 'png') return { format, text: '', amounts: [], status: OCR_NEEDED };
  if (format === 'xlsx') {
    const tables = readXlsxGrid(buffer).map(row => ({ cells: row.cells }));
    return { format, text: '', amounts: delegationAmountsFromTables(tables), status: 'parsed' };
  }
  if (format === 'hwp' || format === 'hwpx') {
    if (!parseHwp) throw Object.assign(new Error('HWP_PARSE_FAILED'), { code: 'HWP_PARSE_FAILED' });
    const evidence = await parseHwp(buffer);
    const tables = evidence?.structure?.tables || [];
    const amounts = delegationAmountsFromTables(tables);
    const appendices = extractAppendices(evidence?.markdown || '').filter(item => item.key.startsWith('별표') || item.key.startsWith('별지'));
    return { format, text: appendices.map(item => item.text).join('\n').slice(0, 20000), amounts, status: 'parsed' };
  }
  if (format === 'pdf') {
    if (!extractPdf) throw Object.assign(new Error('PDF_PARSE_FAILED'), { code: 'PDF_PARSE_FAILED' });
    const extracted = await extractPdf(buffer);
    const text = String(extracted?.text || '');
    if (text.replace(/\s/g, '').length < 40) return { format, text: '', amounts: [], status: OCR_NEEDED };
    return { format, text: text.slice(0, 20000), amounts: delegationAmountsFromLines(text), status: 'parsed' };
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
        extractPdf: (bytes, opts) => require('./pdf-text.js').extractPdfText(bytes, opts || {}),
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
  OCR_NEEDED, LEGEND_UNKNOWN, APPENDIX_CATALOG, sniffAppendix, delegationAmountsFromTables, delegationAmountsFromLines, legendMap,
  readXlsxGrid, fileDownIds, parseAppendixBuffer, readLawmasterAppendices, hanyangAppendixFiles, hanyangAppendixPath, downloadHanyangAppendix,
  sourceByKey: key => SOURCES.find(source => source.key === key),
};

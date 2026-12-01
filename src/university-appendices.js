'use strict';

// 타대학 별표·별지. 동국대와 같이 원문 파일의 표 셀을 읽고, 금액은 그 셀에 적힌 문자열만 인용한다.
const zlib = require('node:zlib');
const { SOURCES } = require('./university-rules');
const { extractAppendices } = require('./appendices');

const OCR_NEEDED = 'OCR needed';
const TEAM_CELL = /^팀(?:\([^)]{0,12}\))?장$/;
const AMOUNT = /[0-9０-９][0-9０-９,，]{0,14}\s*(?:만\s*|억\s*)?원/;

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

function amountIn(text) {
  const match = AMOUNT.exec(String(text || ''));
  AMOUNT.lastIndex = 0;
  return match ? match[0] : null;
}

function isTeamLabel(text) {
  return TEAM_CELL.test(String(text || '').replace(/\s+/g, ''));
}

// 팀장 금액은 그 칸에 금액이 있거나, 팀장 열의 칸 자체가 금액일 때만. 옆 칸의 금액을 팀장 금액으로 옮기지 않는다.
function delegationAmountsFromTables(tables) {
  const found = [];
  for (const table of tables || []) {
    const headerByCol = new Map();
    for (const cell of table.cells || []) {
      const label = String(cell.text || '').replace(/\s+/g, ' ').trim();
      if (isTeamLabel(label)) headerByCol.set(cell.col, label);
    }
    for (const cell of table.cells || []) {
      const text = String(cell.text || '').replace(/\s+/g, ' ').trim();
      const amount = amountIn(text);
      if (!amount || !text.includes(amount)) continue;
      const header = headerByCol.get(cell.col);
      const sameCell = isTeamLabel(text) || (/팀장/.test(text) && text.length <= 80);
      if (!sameCell && !header) continue;
      if (header && header === text) continue;
      const quote = sameCell ? text : `${header} | ${text}`;
      if (!quote.includes(amount) || (header && !quote.includes(header))) continue;
      found.push({ quote, amountQuote: amount, teamLeader: true, article: '별표' });
    }
  }
  return found;
}

function delegationAmountsFromLines(text) {
  const lines = String(text || '').split(/\n/).map(line => line.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const found = [];
  for (const line of lines) {
    const amount = amountIn(line);
    if (!amount || !/팀장/.test(line) || !line.includes(amount)) continue;
    found.push({ quote: line, amountQuote: amount, teamLeader: true, article: '별표' });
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
  OCR_NEEDED, APPENDIX_CATALOG, sniffAppendix, delegationAmountsFromTables, delegationAmountsFromLines,
  readXlsxGrid, fileDownIds, parseAppendixBuffer, readLawmasterAppendices, hanyangAppendixFiles, hanyangAppendixPath, downloadHanyangAppendix,
  sourceByKey: key => SOURCES.find(source => source.key === key),
};

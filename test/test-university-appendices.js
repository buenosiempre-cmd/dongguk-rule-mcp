'use strict';
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const {
  sniffAppendix, delegationAmountsFromTables, delegationAmountsFromLines, readXlsxGrid, fileDownIds, parseAppendixBuffer, OCR_NEEDED, APPENDIX_CATALOG,
} = require('../src/university-appendices');
const { compareUniversityTopic } = require('../src/university-topic-compare');

let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log('  ✅ ' + name); }

function storedZip(name, text) {
  const data = Buffer.from(text);
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(nameBuf.length, 26);
  local.writeUInt32LE(data.length, 18);
  return Buffer.concat([local, nameBuf, data]);
}

(async () => {
  await check('별표 칸의 팀장 금액만 인용하고 옆 칸 금액은 옮기지 않음', async () => {
    const tables = [{ cells: [
      { row: 0, col: 1, text: '팀장' },
      { row: 0, col: 2, text: '처장' },
      { row: 1, col: 0, text: '물품구매' },
      { row: 1, col: 1, text: '500만원 이하' },
      { row: 1, col: 2, text: '2,000만원 이하' },
      { row: 2, col: 1, text: '○' },
      { row: 3, col: 0, text: '팀장 300만원' },
    ] }];
    const found = delegationAmountsFromTables(tables);
    assert.deepEqual(found.map(item => item.amountQuote), ['500만원', '300만원']);
    assert.equal(found[0].roleHeader, '팀장');
    assert.equal(found[0].mark, '500만원 이하');
    assert.equal(found[0].legend, 'legend 미확인');
    assert.equal(found[1].matter, '팀장 300만원');
    assert.ok(found.every(item => item.quote.includes(item.amountQuote)));
    assert.ok(found.every(item => !item.quote.includes('2,000만원')));
  });

  await check('동국대 별표는 실·팀장 칸의 표시와 같은 행 금액만 짝짓고 범례가 없으면 단정하지 않음', async () => {
    const cells = require('./fixtures/delegation-matrix-cells.json').dongguk;
    const found = delegationAmountsFromTables([{ cells }]);
    assert.equal(found.length, 1);
    assert.equal(found[0].matter, '② 예산 협의․조정(2,000만원 이하) ※ 다만, 300만원 미만인 경우 기획예산실 예산 협의 생략(부서 자체 집행)');
    assert.equal(found[0].amountCondition, '2,000만원 이하, 300만원 미만');
    assert.equal(found[0].mark, '●');
    assert.equal(found[0].roleHeader, '실·팀장');
    assert.equal(found[0].legend, 'legend 미확인');
    assert.equal(found[0].citation, '별표');
    assert.equal(found[0].quote.includes('2,000만원 초과'), false);
    const confirmed = delegationAmountsFromTables([{ cells: [...cells, { row: 2, col: 0, text: '● : 전결' }] }]);
    assert.equal(confirmed[0].legend, '전결');
    assert.equal(confirmed[0].matter, found[0].matter);
  });

  await check('한양대 별표는 팀(센터)장 열의 전결 표시만 금액과 짝지음', async () => {
    const cells = require('./fixtures/delegation-matrix-cells.json').hanyang;
    assert.deepEqual(delegationAmountsFromTables([{ cells }]), []);
    const teamRow = cells.concat([
      { row: 3, col: 2, text: '나. 100만원 미만' },
      { row: 3, col: 7, text: '○' },
    ]);
    const unknown = delegationAmountsFromTables([{ cells: teamRow }]);
    assert.equal(unknown.length, 1);
    assert.equal(unknown[0].matter, '나. 100만원 미만');
    assert.equal(unknown[0].amountCondition, '100만원 미만');
    assert.equal(unknown[0].mark, '○');
    assert.equal(unknown[0].roleHeader, '팀(센터)장');
    assert.equal(unknown[0].legend, 'legend 미확인');
    const drafted = delegationAmountsFromTables([{ cells: [...teamRow, { row: 4, col: 2, text: '○ : 기안' }] }]);
    assert.deepEqual(drafted, []);
    const decided = delegationAmountsFromTables([{ cells: [...teamRow, { row: 4, col: 2, text: '○ : 전결' }] }]);
    assert.equal(decided.length, 1);
    assert.equal(decided[0].legend, '전결');
    assert.equal(decided[0].mark, '○');
  });

  await check('같은 줄에 팀장이 없으면 금액만으로 팀장 금액을 만들지 않음', async () => {
    assert.deepEqual(delegationAmountsFromLines('처장 1,000만원\n팀장은 별표를 본다'), []);
    assert.equal(delegationAmountsFromLines('팀장 100만원 이하')[0].amountQuote, '100만원');
  });

  await check('스프레드시트 별표는 셀 원문이고 그림은 OCR needed', async () => {
    const shared = '<?xml version="1.0"?><sst><si><t>팀장</t></si><si><t>500만원</t></si><si><t>처장 9억원</t></si></sst>';
    const sheet = '<?xml version="1.0"?><worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c></row><row><c r="A2" t="s"><v>1</v></c><c r="B2" t="s"><v>2</v></c></row></sheetData></worksheet>';
    const buffer = Buffer.concat([
      storedZip('xl/sharedStrings.xml', shared),
      storedZip('xl/worksheets/sheet1.xml', sheet),
    ]);
    assert.equal(sniffAppendix(Buffer.concat([Buffer.from('PK'), Buffer.from('xl/worksheets')])), 'xlsx');
    const grid = readXlsxGrid(buffer);
    const amounts = delegationAmountsFromTables(grid);
    assert.deepEqual(amounts.map(item => item.amountQuote), ['500만원']);
    const image = await parseAppendixBuffer(Buffer.from([0xff, 0xd8, 0xff, 0xd9, 0, 0, 0, 0, 0]));
    assert.equal(image.status, OCR_NEEDED);
    assert.deepEqual(image.amounts, []);
  });

  await check('fileDown 첨부와 19개 대학 출처를 구분', async () => {
    assert.deepEqual(fileDownIds(`<a onclick="fileDown('12', 'attach')"></a> fileDown('12', 'attach')`), [{ fileSeq: '12', fileType: 'attach' }]);
    assert.equal(APPENDIX_CATALOG.length, 19);
    assert.ok(APPENDIX_CATALOG.find(item => item.key === 'hanyang').pattern.includes('findGyujeongFile.do'));
    assert.equal(APPENDIX_CATALOG.find(item => item.key === 'snu').public, false);
  });

  await check('비교 응답은 별표에서 읽은 팀장 금액만 팀장으로 표시', async () => {
    const rule = {
      title: '위임전결규정', lawId: 1, historyId: 2, url: 'https://example.test/rule',
      markdown: '### 제2조(위임전결)\n별표와 같다. 처장 2,000만원.',
      appendixFiles: [{ status: 'parsed', url: 'https://example.test/fileDown', amounts: [{ quote: '팀장 | 500만원 이하', amountQuote: '500만원', teamLeader: true, article: '별표' }] }],
    };
    const data = await compareUniversityTopic({ topic: '위임전결', universities: ['korea'] }, {
      index: { topics: [] }, cache: new Map(),
      loadDongguk: async () => ({ rules: [], failures: [], coverage: { complete: true } }),
      loadExternalImpl: async () => ({ rules: [rule], failures: [], coverage: { complete: true } }),
    });
    const row = data.rows.find(item => item.university === 'korea');
    assert.equal(row.amountQuote, '500만원');
    assert.equal(row.teamLeader, true);
    assert.equal(row.quote.includes('2,000만원'), false);
    assert.equal(row.url, 'https://example.test/fileDown');
  });

  await check('수집한 별표 범위는 20개 학교이고 팀장 금액은 칸 원문만', async () => {
    const coverage = require('../src/data/university-appendix-coverage.json');
    assert.equal(coverage.schools.length, 20);
    assert.equal(coverage.teamLeaderSchools, coverage.schools.filter(school => school.teamLeaderAmounts > 0).length);
    assert.match(coverage.teamLeaderRule, /legend 미확인/);
    for (const school of coverage.schools) {
      if (!school.sample) continue;
      const text = school.sample.matter || school.sample.quote;
      const role = (school.sample.roleHeader || '').replace(/ /g, '');
      const mark = (school.sample.mark || '').replace(/ /g, '');
      assert.equal(text.includes(school.sample.amountQuote), true);
      assert.match(role, /^(?:실[·․・.])?팀(?:\([^)]{1,12}\))?장$/);
      assert.ok(/^[●○◎△▲□■◉]+$/.test(mark) || /^(?:전결|기안|협조)$/.test(mark) || mark.includes(String(school.sample.amountQuote).replace(/ /g, '')));
      assert.ok(school.sample.legend === '전결' || school.sample.legend === 'legend 미확인');
      assert.equal(String(school.sample.citation || '').includes('별표'), true);
    }
  });

  console.log(`University appendices: ${passed} cases passed`);
})().catch(error => { console.error(error); process.exit(1); });

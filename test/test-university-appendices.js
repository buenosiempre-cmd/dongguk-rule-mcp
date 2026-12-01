'use strict';
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const {
  sniffAppendix, delegationAmountsFromTables, delegationAmountsFromLines, delegationAmountsFromPdf, legendFromTexts, alignPdfTables,
  readXlsxGrid, fileDownIds, parseAppendixBuffer, OCR_NEEDED, APPENDIX_CATALOG,
} = require('../src/university-appendices');
const { compareUniversityTopic, formatTopicComparison, indexRowIsGrounded } = require('../src/university-topic-compare');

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

// 실제 통합 문서처럼 압축하고 중앙 디렉터리를 붙인다. descriptor=true면 크기를 파일 뒤에 적는 방식으로 쓴다.
function zipFile(entries, { descriptor = false } = {}) {
  const locals = [], central = [];
  let offset = 0;
  for (const [name, text] of entries) {
    const raw = Buffer.from(text), data = zlib.deflateRawSync(raw), nameBuf = Buffer.from(name), crc = zlib.crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(descriptor ? 8 : 0, 6); local.writeUInt16LE(8, 8);
    if (!descriptor) { local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18); local.writeUInt32LE(raw.length, 22); }
    local.writeUInt16LE(nameBuf.length, 26);
    const tail = Buffer.alloc(descriptor ? 16 : 0);
    if (descriptor) { tail.writeUInt32LE(0x08074b50, 0); tail.writeUInt32LE(crc, 4); tail.writeUInt32LE(data.length, 8); tail.writeUInt32LE(raw.length, 12); }
    const head = Buffer.alloc(46);
    head.writeUInt32LE(0x02014b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(20, 6); head.writeUInt16LE(descriptor ? 8 : 0, 8); head.writeUInt16LE(8, 10);
    head.writeUInt32LE(crc, 16); head.writeUInt32LE(data.length, 20); head.writeUInt32LE(raw.length, 24); head.writeUInt16LE(nameBuf.length, 28); head.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, data, tail); central.push(head, nameBuf);
    offset += 30 + nameBuf.length + data.length + tail.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

const cell = (row, col, text, rowSpan, colSpan) => ({ row, col, text, ...(rowSpan ? { rowSpan } : {}), ...(colSpan ? { colSpan } : {}) });
// 여러 학교 별표가 쓰는 머리 모양: 업무명 | 세부내용 | 총장 | 전결권자(부총장·부서장·팀장)
const delegationHead = (team = '팀장', group = '전결권자') => [
  cell(0, 0, '업무명', 2, 1), cell(0, 1, '세부내용', 2, 1), cell(0, 2, '총장', 2, 1), cell(0, 3, group, 1, 3),
  cell(1, 3, '부총장'), cell(1, 4, '부서장'), cell(1, 5, team),
];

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

  await check('동국대 별표는 실·팀장 칸의 표시와 같은 행 금액만 짝짓고, 범례가 없으면 머리칸 전결권자 기준으로 세며 범례가 있으면 범례가 먼저', async () => {
    const cells = require('./fixtures/delegation-matrix-cells.json').dongguk;
    const found = delegationAmountsFromTables([{ cells }]);
    assert.equal(found.length, 1);
    assert.equal(found[0].matter, '② 예산 협의․조정(2,000만원 이하) ※ 다만, 300만원 미만인 경우 기획예산실 예산 협의 생략(부서 자체 집행)');
    assert.equal(found[0].amountCondition, '2,000만원 이하, 300만원 미만');
    assert.equal(found[0].mark, '●');
    assert.equal(found[0].roleHeader, '실·팀장');
    assert.deepEqual([found[0].legend, found[0].confirmBasis, found[0].headerGroup, found[0].legendQuote, found[0].teamLeader], ['전결', 'headerGroup', '전 결 권 자', undefined, true]);
    assert.equal(found[0].citation, '별표');
    assert.equal(found[0].quote.includes('2,000만원 초과'), false);
    const confirmed = delegationAmountsFromTables([{ cells: [...cells, { row: 2, col: 0, text: '● : 전결' }] }]);
    assert.deepEqual([confirmed[0].legend, confirmed[0].confirmBasis, confirmed[0].legendQuote], ['전결', 'legend', '● : 전결']);
    assert.equal(confirmed[0].matter, found[0].matter);
    // 범례가 그 표시를 협조라고 하면 머리칸이 전결권자여도 세지 않는다.
    assert.deepEqual(delegationAmountsFromTables([{ cells: [...cells, { row: 2, col: 0, text: '● : 협조' }] }]), []);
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
    assert.deepEqual([unknown[0].legend, unknown[0].confirmBasis, unknown[0].headerGroup], ['전결', 'headerGroup', '전결권자']);
    const drafted = delegationAmountsFromTables([{ cells: [...teamRow, { row: 4, col: 2, text: '○ : 기안' }] }]);
    assert.deepEqual(drafted, []);
    const decided = delegationAmountsFromTables([{ cells: [...teamRow, { row: 4, col: 2, text: '○ : 전결' }] }]);
    assert.equal(decided.length, 1);
    assert.deepEqual([decided[0].legend, decided[0].confirmBasis], ['전결', 'legend']);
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

  await check('스프레드시트는 모든 시트를 읽고 빈 칸이 옆 칸 값을 가져가지 않으며 병합 범위를 남김', async () => {
    const strings = ['소관부서', '업 무 내 용', '총장', '전결권자', '부총장', '부서장', '부처장', '팀(센터)장', '시설팀', '가. 3,000만원 이상', '○', null, '다. 50만원 이하 수리'];
    const shared = `<?xml version="1.0"?><sst>${strings.map(text => (text === null
      ? '<si><r><t>나. </t></r><r><t xml:space="preserve">100만원 미만</t></r><rPh sb="0" eb="1"><t>나</t></rPh><phoneticPr fontId="1"/></si>'
      : `<si><t>${text}</t></si>`)).join('')}</sst>`;
    const head = '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c><c r="E1" s="2"/><c r="F1" s="2"/><c r="G1" s="2"/></row>'
      + '<row r="2"><c r="A2" s="2"/><c r="B2" s="2"/><c r="C2" s="2"/><c r="D2" t="s"><v>4</v></c><c r="E2" t="s"><v>5</v></c><c r="F2" t="s"><v>6</v></c><c r="G2" t="s"><v>7</v></c></row>';
    const headMerges = '<mergeCell ref="A1:A2"/><mergeCell ref="B1:B2"/><mergeCell ref="C1:C2"/><mergeCell ref="D1:G1"/>';
    const sheet1 = `<?xml version="1.0"?><worksheet><sheetData>${head}`
      + '<row r="4"><c r="A4" t="s"><v>8</v></c><c r="B4" t="s"><v>9</v></c><c r="C4" s="2"/><c r="D4" t="s"><v>10</v></c><c r="E4" s="2"/><c r="F4" s="2"/><c r="G4" s="2"/></row>'
      + '<row r="5"><c r="A5" s="2"/><c r="B5" t="s"><v>11</v></c><c r="C5" s="2"/><c r="D5" s="2"/><c r="E5" s="2"/><c r="F5" s="2"/><c r="G5" t="s"><v>10</v></c></row>'
      + `</sheetData><mergeCells count="5">${headMerges}<mergeCell ref="A4:A5"/></mergeCells></worksheet>`;
    const sheet2 = `<?xml version="1.0"?><worksheet><sheetData>${head}`
      + '<row r="3"><c r="A3" t="inlineStr"><is><t>관재팀</t></is></c><c r="B3" t="s"><v>12</v></c><c r="C3"/><c r="D3"/><c r="E3"/><c r="F3"/><c r="G3" t="s"><v>10</v></c></row>'
      + `</sheetData><mergeCells count="4">${headMerges}</mergeCells></worksheet>`;
    const entries = [
      ['xl/workbook.xml', '<?xml version="1.0"?><workbook><sheets><sheet name="본부" sheetId="1" r:id="rId1"/><sheet name="부속기관" sheetId="2" r:id="rId2"/></sheets></workbook>'],
      ['xl/_rels/workbook.xml.rels', '<?xml version="1.0"?><Relationships><Relationship Id="rId2" Type="worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>'],
      ['xl/worksheets/sheet1.xml', sheet1], ['xl/worksheets/sheet2.xml', sheet2], ['xl/sharedStrings.xml', shared],
    ];
    for (const descriptor of [false, true]) {
      const buffer = zipFile(entries, { descriptor });
      assert.equal(sniffAppendix(buffer), 'xlsx');
      const tables = readXlsxGrid(buffer);
      assert.deepEqual(tables.map(table => table.sheet), ['본부', '부속기관']);
      const first = tables[0].cells;
      assert.deepEqual(first.find(item => item.text === '전결권자'), { row: 0, col: 4, rowSpan: 1, colSpan: 4, text: '전결권자' });
      assert.deepEqual(first.find(item => item.text === '시설팀'), { row: 3, col: 1, rowSpan: 2, colSpan: 1, text: '시설팀' });
      // 빈 칸(C5~F5) 뒤의 ○는 G열(팀(센터)장)에 그대로 있어야 한다.
      assert.deepEqual(first.filter(item => item.row === 4).map(item => [item.col, item.text]), [[2, '나. 100만원 미만'], [7, '○']]);
      const parsed = await parseAppendixBuffer(buffer);
      assert.equal(parsed.tables, 2);
      assert.deepEqual(parsed.amounts.map(item => [item.matter, item.mark, item.roleHeader, item.headerGroup, item.legend, item.confirmBasis, item.context || null]), [
        ['나. 100만원 미만', '○', '팀(센터)장', '전결권자', '전결', 'headerGroup', '시설팀'],
        ['다. 50만원 이하 수리', '○', '팀(센터)장', '전결권자', '전결', 'headerGroup', '관재팀'],
      ]);
    }
  });

  await check('표 주변 본문의 범례 문구로 표시의 뜻을 적고 원문 문구를 함께 남김', async () => {
    const cells = [...delegationHead(), cell(2, 0, '구매', 3, 1), cell(2, 1, '300만원 이하'), cell(2, 5, '○'), cell(3, 1, '500만원 이하'), cell(3, 5, '△'), cell(4, 1, '5,000만원 초과'), cell(4, 3, '○')];
    const plain = delegationAmountsFromTables([{ cells }]);
    assert.deepEqual(plain.map(item => [item.matter, item.mark, item.legend, item.teamLeader]), [['300만원 이하', '○', 'legend 미확인', false], ['500만원 이하', '△', 'legend 미확인', false]]);
    const text = '■ 부서명 : 시설팀(1/2) (변경 2013.9.1.)        **범례 : △ - 보고, ○ - 결재**\n이 표는 예시다.';
    const found = delegationAmountsFromTables([{ cells }], { text });
    assert.equal(found.length, 1);
    assert.deepEqual([found[0].matter, found[0].mark, found[0].legend, found[0].legendQuote, found[0].teamLeader, found[0].context], ['300만원 이하', '○', '결재', '범례 : △ - 보고, ○ - 결재', true, '구매']);
    assert.equal(found[0].confirmBasis, 'legend');
    // 범례 없이 두 종류 기호가 섞여 있으면 머리칸이 전결권자여도 어느 것이 전결인지 알 수 없다.
    assert.ok(plain.every(item => item.confirmBasis === undefined && item.headerGroup === '전결권자'));
    // 중앙대 PDF의 범례 꼴: 기호(뜻). 승인은 범례 낱말 그대로 적고, 협의 표시는 세지 않는다.
    const approved = delegationAmountsFromTables([{ cells: [...delegationHead('팀장', '전 결 권 자'), cell(2, 1, '- 3백만 원 미만'), cell(2, 5, '•'), cell(3, 1, '- 5백만 원 미만'), cell(3, 5, '◻')] }], { text: '위임전결사항\n[범례 \t: \t•(승인), \t◻(협의)]' });
    assert.deepEqual(approved.map(item => [item.matter, item.mark, item.legend, item.confirmBasis, item.legendQuote]), [['- 3백만 원 미만', '•', '승인', 'legend', '범례 : •(승인), ◻(협의)']]);
    const slash = delegationAmountsFromTables([{ cells: [...delegationHead(), cell(2, 1, '100만원 이하 집행'), cell(2, 5, '●'), cell(3, 1, '200만원 이하 집행'), cell(3, 5, '○')] }], { text: '※ ● 전결 / ○ 협조' });
    assert.deepEqual(slash.map(item => [item.matter, item.legend, item.legendQuote]), [['100만원 이하 집행', '전결', '※ ● 전결 / ○ 협조']]);
    assert.deepEqual([...legendFromTexts(['전결(●)', '협조 : ○'])].map(([kind, value]) => [kind, value.meaning]), [['●', '전결'], ['○', '협조']]);
    // 같은 기호에 다른 뜻이 적혀 있으면 어느 쪽도 고르지 않는다. 문장 속 기호는 범례가 아니다.
    assert.equal(legendFromTexts(['● : 전결', '● : 협조']).size, 0);
    assert.equal(legendFromTexts(['담당자는 결과를 보고 ○○팀에 통보한다', '참석 여부 확인 후 OO팀 결재를 받는다', '제5조(전결) ① 전결권자는 별표와 같다.']).size, 0);
  });

  await check('동그라미 변형(O·◯)과 •도 표시로 읽고, 한 칸에 표시가 여럿이면 짝짓지 않음', async () => {
    const rows = [cell(2, 1, '수입목표 1억원 미만'), cell(2, 5, 'O'), cell(3, 1, '계약 2천만 원 미만'), cell(3, 5, '◯'), cell(4, 1, '- 3백만 원 미만'), cell(4, 5, '•'),
      cell(5, 1, '100만원 이하\n500만원 이하\n2,000만원 이하'), cell(5, 5, '○ ○ ○'), cell(6, 1, '9억원 이상'), cell(6, 5, '부서장')];
    const found = delegationAmountsFromTables([{ cells: [...delegationHead('팀(실)장', '전 결 권 자'), ...rows] }]);
    assert.deepEqual(found.map(item => [item.amountQuote, item.mark, item.roleHeader, item.headerGroup]), [
      ['1억원', 'O', '팀(실)장', '전 결 권 자'], ['2천만 원', '◯', '팀(실)장', '전 결 권 자'], ['3백만 원', '•', '팀(실)장', '전 결 권 자'],
    ]);
    // 이 표는 범례 없이 ○ 계열과 •를 함께 쓰므로 머리칸 기준을 적용하지 않는다.
    assert.ok(found.every(item => item.matter.includes(item.amountQuote) && item.legend === 'legend 미확인' && item.confirmBasis === undefined));
    // O·◯·○는 같은 표시다. 한 종류뿐이면 머리칸 전결권자 기준으로 전결이다.
    const sameKind = delegationAmountsFromTables([{ cells: [...delegationHead('팀(실)장'), cell(2, 1, '1억원 미만'), cell(2, 5, 'O'), cell(3, 1, '2천만 원 미만'), cell(3, 5, '◯'), cell(4, 1, '3백만 원 미만'), cell(4, 4, '○')] }]);
    assert.deepEqual(sameKind.map(item => [item.mark, item.legend, item.confirmBasis]), [['O', '전결', 'headerGroup'], ['◯', '전결', 'headerGroup']]);
    // '기안 및 전결권자'처럼 기안이 섞인 머리칸은 원문 표기만 남긴다.
    const mixed = delegationAmountsFromTables([{ cells: [...delegationHead('팀장', '기안 및 전결권자'), cell(2, 1, '3억원 미만'), cell(2, 5, '○')] }]);
    assert.deepEqual(mixed.map(item => [item.legend, item.confirmBasis, item.headerGroup]), [['legend 미확인', undefined, '기안 및 전결권자']]);
    const circle = delegationAmountsFromTables([{ cells: [...delegationHead(), cell(2, 1, '50만원 이하'), cell(2, 5, 'O')] }], { text: '범례: ○ 전결' });
    assert.deepEqual([circle[0].legend, circle[0].confirmBasis, circle[0].mark], ['전결', 'legend', 'O']);
  });

  await check('금액이 병합된 위 칸에만 있으면 그 칸을 인용하고, 본문 칸의 역할 이름은 열 머리로 읽지 않음', async () => {
    const cells = [...delegationHead(), cell(2, 0, '물품구매(500만원 이하)', 2, 1), cell(2, 1, '① 구매 결정'), cell(2, 4, '●'), cell(3, 1, '② 검수'), cell(3, 5, '●'),
      cell(4, 0, '출장', 2, 1), cell(4, 1, '팀장'), cell(4, 4, '●'), cell(5, 1, '부서장'), cell(5, 3, '●'), cell(6, 1, '여비 30만원 이하'), cell(6, 5, '●')];
    const found = delegationAmountsFromTables([{ cells }]);
    assert.deepEqual(found.map(item => [item.matter, item.context, item.matterMerged === true, item.mark]), [
      ['물품구매(500만원 이하)', '② 검수', true, '●'], ['여비 30만원 이하', undefined, false, '●'],
    ]);
  });

  await check('여러 직위를 묶은 머리칸(과·팀·센터장)도 팀장 열로 읽고 머리칸 글자를 그대로 남김', async () => {
    const head = [cell(0, 0, '단위업무명', 2, 1), cell(0, 1, '세부사업명', 2, 1), cell(0, 2, '전결권자', 1, 3), cell(1, 2, '과·팀·센터장'), cell(1, 3, '실·부처·부본부장'), cell(1, 4, '처·국·본부·단장')];
    const found = delegationAmountsFromTables([{ cells: [...head, cell(2, 0, '지출 품의', 3, 1), cell(2, 1, '◦1억원 이하'), cell(2, 3, '◦'), cell(3, 1, '◦2천만원 이하'), cell(3, 2, '◦'), cell(4, 1, '◦3억원 초과'), cell(4, 4, '◦')] }]);
    assert.deepEqual(found.map(item => [item.matter, item.mark, item.roleHeader, item.headerGroup, item.legend, item.confirmBasis, item.context]), [['◦2천만원 이하', '◦', '과·팀·센터장', '전결권자', '전결', 'headerGroup', '지출 품의']]);
    // 팀이 들지 않은 묶음(실·부처·부본부장)이나 과장 열은 팀장 열이 아니다.
    const noTeam = [cell(0, 0, '세부사업명', 2, 1), cell(0, 1, '전결권자', 1, 2), cell(1, 1, '과장'), cell(1, 2, '실·부처·부본부장'), cell(2, 0, '◦2천만원 이하'), cell(2, 1, '◦'), cell(3, 0, '◦1억원 이하'), cell(3, 2, '◦')];
    assert.deepEqual(delegationAmountsFromTables([{ cells: noTeam }]), []);
    // 「기안자 및 전결권자」는 기안이 섞인 머리칸이라 원문 표기만 남긴다.
    const mixed = [cell(0, 0, '세부사업명', 2, 1), cell(0, 1, '기안자 및 전결권자', 1, 2), cell(1, 1, '담당자'), cell(1, 2, '팀장'), cell(2, 0, '◦5천만원 이하 예산'), cell(2, 1, '기안'), cell(2, 2, '◦')];
    assert.deepEqual(delegationAmountsFromTables([{ cells: mixed }]).map(item => [item.matter, item.roleHeader, item.headerGroup, item.legend, item.confirmBasis]), [['◦5천만원 이하 예산', '팀장', '기안자 및 전결권자', 'legend 미확인', undefined]]);
  });

  await check('역할이 행 머리에 놓인 금액표는 팀장 행의 금액 칸만 인용', async () => {
    const cells = [cell(0, 0, '결재권자', 2, 1), cell(0, 1, '구분', 1, 2), cell(1, 1, '본부'), cell(1, 2, '부속기관'),
      cell(2, 0, '총장'), cell(2, 1, '50,000,000원 이상', 1, 2), cell(3, 0, '부서장'), cell(3, 1, '~ 50,000,000원 미만'), cell(3, 2, '~ 10,000,000원 미만'),
      cell(4, 0, '팀장'), cell(4, 1, '~ 1,000,000원 이하'), cell(4, 2, '해당 없음')];
    const found = delegationAmountsFromTables([{ cells }]);
    assert.deepEqual(found.map(item => [item.matter, item.roleHeader, item.headerGroup, item.context, item.legend, item.confirmBasis]), [['~ 1,000,000원 이하', '팀장', '결재권자', '해당 없음 > 구분 > 본부', 'legend 미확인', undefined]]);
    // 구분 | 전결권자 | 금액 꼴: 전결권자 칸에 팀장이라고 적힌 행의 금액과 그 행의 구분 이름
    const listed = delegationAmountsFromTables([{ cells: [cell(0, 0, '구분'), cell(0, 1, '전결권자'), cell(0, 2, '금 액'), cell(1, 0, '품의'), cell(1, 1, '단장'), cell(1, 2, '500,000원 이상'),
      cell(2, 0, '지출결의'), cell(2, 1, '팀 장'), cell(2, 2, '500,000원 미만'), cell(3, 0, '수입결의'), cell(3, 1, '팀 장'), cell(3, 2, '500,000원 미만')] }]);
    assert.deepEqual(listed.map(item => [item.matter, item.roleHeader, item.context, item.legend, item.confirmBasis]), [['500,000원 미만', '팀 장', '지출결의 > 금 액', '전결', 'headerGroup'], ['500,000원 미만', '팀 장', '수입결의 > 금 액', '전결', 'headerGroup']]);
  });

  await check('다른 직위 이름 속 팀장이나 협조 대상은 팀장 금액으로 세지 않음', async () => {
    const cells = [cell(0, 0, '- 5천만 원 이상 (품의 시 예산팀장, 기획처장 협조결재)'), cell(1, 0, '교육혁신팀장 100만원'), cell(2, 0, '팀장 전결: 1억5천만원 미만'), cell(3, 0, '실·팀장 5,000 만원 미만')];
    assert.deepEqual(delegationAmountsFromTables([{ cells }]).map(item => [item.matter, item.amountQuote]), [['팀장 전결: 1억5천만원 미만', '1억5천만원'], ['실·팀장 5,000 만원 미만', '5,000 만원']]);
    assert.deepEqual(delegationAmountsFromLines('예산팀장 협조 100만원\n팀장과 합의 후 200만원\n팀(센터)장 300만원 이하').map(item => item.amountQuote), ['300만원']);
  });

  await check('PDF 표는 오른쪽 역할 열을 기준으로 맞추고, 머리 없는 다음 쪽 표는 앞 표의 머리를 이어 씀', async () => {
    const head = [['업무범위', '위 임 전 결 사 항', '전 결 권 자', '총장', '법인/ 이사회'], ['팀장', '부서장', '부총장']];
    const pageOne = { page: 8, rows: [...head, ['예산 집행', '시행계획 품의에 의한 예산의 집행', '', '', '', '', ''], ['- 3백만 원 이상', '', '•', '', '', ''], ['- 3백만 원 미만', '•', '', '', '', '']] };
    const pageTwo = { page: 9, rows: [['계약', '·1천만 원 미만', '•', '', '', '', ''], ['·1천만 원 이상', '', '•', '', '', '']] };
    const tables = alignPdfTables([pageOne, pageTwo]);
    assert.equal(tables.length, 2);
    assert.equal(tables[0].headerCarried, undefined);
    assert.equal(tables[1].headerCarried, true);
    assert.deepEqual(tables[0].cells.find(item => item.text === '팀장'), { row: 1, col: 2, rowSpan: 1, colSpan: 1, text: '팀장' });
    const text = '위임전결 규정\n별표 위임전결사항';
    const { amounts } = delegationAmountsFromPdf({ text, tables: [pageOne, pageTwo] });
    assert.deepEqual(amounts.map(item => [item.matter, item.mark, item.roleHeader, item.headerGroup, item.legend]), [
      ['- 3백만 원 미만', '•', '팀장', '전 결 권 자', '전결'], ['·1천만 원 미만', '•', '팀장', '전 결 권 자', '전결'],
    ]);
    assert.ok(amounts.every(item => item.confirmBasis === 'headerGroup'));
    const withLegend = delegationAmountsFromPdf({ text: text + '\n[범례 \t: \t•(승인), \t◻(협의)]', tables: [pageOne, pageTwo] });
    assert.deepEqual(withLegend.amounts.map(item => [item.legend, item.confirmBasis, item.legendQuote]), Array(2).fill(['승인', 'legend', '범례 : •(승인), ◻(협의)']));
    // 역할 열보다 칸이 적은 행이 섞인 표는 열을 맞출 수 없으므로 짝짓지 않는다.
    const broken = delegationAmountsFromPdf({ text, tables: [{ page: 1, rows: [...head, ['- 3백만 원 미만', '•'], ['합계']] }] });
    assert.deepEqual(broken.amounts, []);
    const pdf = Buffer.from('%PDF-1.4\nfixture');
    const parsed = await parseAppendixBuffer(pdf, { extractPdf: async (bytes, options) => { assert.equal(options.tables, true); return { text: text + '\n' + '가'.repeat(60), tables: [pageOne] }; } });
    assert.deepEqual([parsed.format, parsed.status, parsed.tables, parsed.amounts.length], ['pdf', 'parsed', 1, 1]);
    const scanned = await parseAppendixBuffer(pdf, { extractPdf: async () => { throw Object.assign(new Error('PDF_NO_TEXT'), { code: 'PDF_NO_TEXT' }); } });
    assert.deepEqual([scanned.status, scanned.amounts], [OCR_NEEDED, []]);
    const noTables = await parseAppendixBuffer(pdf, { extractPdf: async () => ({ text: '팀장 100만원 이하 전결\n' + '가'.repeat(60) }) });
    assert.deepEqual(noTables.amounts.map(item => item.amountQuote), ['100만원']);
  });

  await check('글자가 같은 금액 구간도 행이 다르면 따로 세고 PDF는 쪽 번호를 남김', async () => {
    const head = [['업무범위', '위 임 전 결 사 항', '전 결 권 자', '총장', '법인/ 이사회'], ['팀장', '부서장', '부총장']];
    const table = { page: 12, rows: [...head, ['사업 가', '- 3백만 원 미만', '•', '', '', '', ''], ['사업 나', '- 3백만 원 미만', '•', '', '', '', ''], ['- 3백만 원 미만', '•', '', '', '', '']] };
    const { amounts } = delegationAmountsFromPdf({ text: '', tables: [table] });
    assert.deepEqual(amounts.map(item => [item.matter, item.context, item.pages, item.occurrences]), [['- 3백만 원 미만', '사업 가', [12], undefined], ['- 3백만 원 미만', '사업 나', [12], undefined], ['- 3백만 원 미만', undefined, [12], undefined]]);
    // 사항·문맥·표시가 모두 같은 행은 한 줄로 묶고 몇 곳에 있는지 남긴다.
    const cells = [...delegationHead(), cell(2, 1, '100만원 이하'), cell(2, 5, '●'), cell(3, 1, '100만원 이하'), cell(3, 5, '●'), cell(4, 0, '수리'), cell(4, 1, '100만원 이하'), cell(4, 5, '●')];
    const merged = delegationAmountsFromTables([{ cells, page: 3 }, { cells, page: 4 }]);
    assert.deepEqual(merged.map(item => [item.matter, item.context, item.occurrences, item.pages]), [['100만원 이하', undefined, 4, [3, 4]], ['100만원 이하', '수리', 2, [3, 4]]]);
    assert.equal(delegationAmountsFromTables([{ cells }])[0].pages, undefined);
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

  await check('비교 응답과 답변 문장은 범례 확인 행·머리칸 기준 행·미확인 행을 구분해 보임', async () => {
    const tables = [
      { cells: [...delegationHead(), cell(2, 1, '① 100만원 이하 집행'), cell(2, 5, '●')] },
      { cells: [...delegationHead(), cell(2, 1, '② 200만원 이하 구매'), cell(2, 5, '○'), cell(9, 0, '○ : 전결')] },
      { cells: [cell(0, 0, '결재권자', 2, 1), cell(0, 1, '구분', 1, 2), cell(1, 1, '본부'), cell(2, 0, '총장'), cell(2, 1, '5,000만원 이상'), cell(3, 0, '팀장'), cell(3, 1, '~ 300만원 이하')] },
    ];
    const amounts = delegationAmountsFromTables(tables);
    assert.deepEqual(amounts.map(item => [item.matter, item.legend, item.confirmBasis]), [['① 100만원 이하 집행', '전결', 'headerGroup'], ['② 200만원 이하 구매', '전결', 'legend'], ['~ 300만원 이하', 'legend 미확인', undefined]]);
    const rule = { title: '위임전결규정', lawId: 1, historyId: 2, url: 'https://example.test/rule', markdown: '### 제2조(위임전결)\n별표와 같다.', appendixFiles: [{ status: 'parsed', url: 'https://example.test/fileDown', amounts }] };
    const data = await compareUniversityTopic({ topic: '위임전결', universities: ['korea'] }, {
      index: { topics: [] }, cache: new Map(),
      loadDongguk: async () => ({ rules: [], failures: [], coverage: { complete: true } }),
      loadExternalImpl: async () => ({ rules: [rule], failures: [], coverage: { complete: true } }),
    });
    const row = data.rows.find(item => item.university === 'korea');
    assert.deepEqual(row.delegationRows.map(item => [item.confirmBasis, item.legend, item.legendQuote, item.headerGroup]), [
      ['headerGroup', '전결', undefined, '전결권자'], ['legend', '전결', '○ : 전결', '전결권자'], [undefined, 'legend 미확인', undefined, '결재권자'],
    ]);
    assert.equal(row.teamLeader, true);
    assert.match(row.note, /범례 확인 1행, 머리칸 기준\(전결권자\) 1행, legend 미확인 1행/);
    const text = formatTopicComparison(data);
    assert.match(text, /① 100만원 이하 집행.*전결 \(머리칸 기준: 전결권자\)/);
    assert.match(text, /② 200만원 이하 구매.*전결 \(범례 확인: ○ : 전결\)/);
    assert.match(text, /~ 300만원 이하.*\(결재권자 > 팀장\) legend 미확인/);
    // 저장 색인 행: 근거 표시가 뜻이나 머리칸과 맞지 않으면 쓰지 않는다.
    const stored = { status: 'quoted', quote: amounts[0].matter, amountQuote: '100만원', original: amounts.flatMap(item => [item.matter, item.mark]).join('\n'), delegationRows: row.delegationRows };
    assert.equal(indexRowIsGrounded(stored), true);
    const wrongHeader = { ...stored, delegationRows: stored.delegationRows.map((item, i) => (i === 2 ? { ...item, legend: '전결', confirmBasis: 'headerGroup' } : item)) };
    assert.equal(indexRowIsGrounded(wrongHeader), false);
    const noBasis = { ...stored, delegationRows: stored.delegationRows.map((item, i) => (i === 0 ? { ...item, confirmBasis: undefined } : item)) };
    assert.equal(indexRowIsGrounded(noBasis), false);
  });

  await check('수집한 별표 범위는 20개 학교이고 팀장 금액은 칸 원문만', async () => {
    const coverage = require('../src/data/university-appendix-coverage.json');
    assert.equal(coverage.schools.length, 20);
    assert.equal(coverage.teamLeaderSchools, coverage.schools.filter(school => school.teamLeaderAmounts > 0).length);
    assert.match(coverage.teamLeaderRule, /legend 미확인/);
    assert.match(coverage.teamLeaderRule, /confirmBasis=headerGroup/);
    // 확인 근거별 수는 행에 적힌 근거와 맞고, 머리칸 기준 행은 머리칸이 전결권자이며 범례 인용이 없다.
    for (const school of coverage.schools) {
      const rows = school.rows || [];
      if (!rows.length) continue;
      assert.equal(school.confirmed, (school.confirmedByLegend || 0) + (school.confirmedByHeader || 0));
      if (school.teamLeaderAmounts <= 20) {
        assert.equal(rows.filter(row => row.confirmBasis === 'legend').length, school.confirmedByLegend);
        assert.equal(rows.filter(row => row.confirmBasis === 'headerGroup').length, school.confirmedByHeader);
      }
      for (const row of rows) {
        if (row.confirmBasis === 'headerGroup') { assert.equal(row.legend, '전결'); assert.equal(String(row.headerGroup).replace(/\s/g, ''), '전결권자'); assert.equal(row.legendQuote, undefined); }
        if (row.confirmBasis === 'legend') { assert.ok(['전결', '결재', '승인'].includes(row.legend)); assert.ok(row.legendQuote.includes(row.legend)); }
        if (!row.confirmBasis) assert.equal(row.legend, 'legend 미확인');
      }
    }
    assert.equal(coverage.totals.rows, coverage.totals.confirmedByLegend + coverage.totals.confirmedByHeader + coverage.totals.unconfirmed);
    for (const school of coverage.schools) {
      if (!school.sample) continue;
      const text = school.sample.matter || school.sample.quote;
      const role = (school.sample.roleHeader || '').replace(/ /g, '');
      const mark = (school.sample.mark || '').replace(/ /g, '');
      assert.equal(text.includes(school.sample.amountQuote), true);
      // 팀장, 실·팀장, 팀(센터)장, 그리고 팀이 든 묶음 머리칸(과·팀·센터장)
      assert.ok(/^(?:실[·․・.])?팀(?:\([^)]{1,12}\))?장$/.test(role) || (role.endsWith('장') && role.split(/[·․・ㆍ.,/]/).some(part => part === '팀' || part === '팀장')), role);
      assert.ok(/^[●○◎△▲□■◉◯〇•◦◻◼◇◆OoＯ]$/.test(mark) || /^(?:전결|기안|협조)$/.test(mark) || mark.includes(String(school.sample.amountQuote).replace(/ /g, '')));
      assert.ok(['전결', '결재', '승인', 'legend 미확인'].includes(school.sample.legend));
      assert.equal(String(school.sample.citation || '').includes('별표'), true);
    }
  });

  console.log(`University appendices: ${passed} cases passed`);
})().catch(error => { console.error(error); process.exit(1); });

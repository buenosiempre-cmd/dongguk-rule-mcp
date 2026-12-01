'use strict';
// Reads each school's 위임전결 별표 once and records whether a 팀장 amount cell was actually present.
const fs = require('node:fs');
const path = require('node:path');
const { SOURCES, loadExternal, publicClient } = require('../src/university-rules');
const { APPENDIX_CATALOG, delegationAmountsFromLines } = require('../src/university-appendices');
const { loadDonggukTopic } = require('../src/index');

const OUT = path.join(__dirname, '../src/data/university-appendix-coverage.json');

function summarize(source, result, error) {
  const catalog = APPENDIX_CATALOG.find(item => item.key === source.key) || {};
  if (error) return { key: source.key, name: source.name, system: catalog.system, pattern: catalog.pattern, formats: catalog.formats, public: catalog.public, status: '조회 실패', code: error.code || 'UPSTREAM_UNAVAILABLE', teamLeaderAmounts: 0, note: catalog.note || null };
  const files = (result?.rules || []).flatMap(rule => rule.appendixFiles || []);
  const lineAmounts = (result?.rules || []).flatMap(rule => delegationAmountsFromLines([rule.sourceText, rule.markdown].filter(Boolean).join('\n')));
  const amounts = [...files.flatMap(file => file.amounts || []), ...lineAmounts];
  const formats = [...new Set([...files.map(file => file.format), ...(result?.rules || []).map(rule => rule.sourceType)].filter(Boolean))];
  const failed = files.filter(file => file.status === '조회 실패');
  const ocr = files.some(file => file.status === 'OCR needed');
  let status = 'parsed';
  if (!result?.rules?.length && result?.failures?.length) status = '조회 실패';
  else if (!files.length) status = !result?.rules?.length ? '자료 없음' : result.rules.some(rule => rule.sourceType || rule.sourceText) ? 'parsed' : '첨부 없음';
  else if (ocr && !amounts.length) status = 'OCR needed';
  else if (failed.length && !amounts.length && failed.length === files.length) status = '조회 실패';
  return {
    key: source.key, name: source.name, system: catalog.system, pattern: catalog.pattern,
    formats: formats.length ? formats : catalog.formats, public: catalog.public,
    status, code: failed[0]?.code || result?.failures?.[0]?.code || null,
    files: files.length, teamLeaderAmounts: amounts.length,
    sample: amounts[0] ? { quote: amounts[0].quote, amountQuote: amounts[0].amountQuote, article: amounts[0].article, url: amounts[0].url || files[0]?.url || null } : null,
    note: catalog.note || null,
  };
}

(async () => {
  const schools = [];
  try {
    const dongguk = await loadDonggukTopic('위임전결', ['위임전결'], { retainAppendixText: true, searchTerms: ['위임전결'], titleHints: ['위임전결'] });
    schools.push(summarize(SOURCES.find(source => source.key === 'dongguk'), dongguk));
  } catch (error) {
    schools.push(summarize(SOURCES.find(source => source.key === 'dongguk'), null, error));
  }
  console.error(schools[0].key, schools[0].status, schools[0].teamLeaderAmounts, schools[0].code || '');
  for (const source of SOURCES.filter(item => item.key !== 'dongguk')) {
    try {
      const result = await loadExternal(source, '위임전결', ['위임전결'], publicClient, undefined, { retainAppendixText: true, searchTerms: ['위임전결'], titleHints: ['위임전결'], maxRules: 1 });
      const row = summarize(source, result);
      schools.push(row);
      console.error(row.key, row.status, 'files', row.files || 0, 'team', row.teamLeaderAmounts, row.code || '');
    } catch (error) {
      const row = summarize(source, null, error);
      schools.push(row);
      console.error(row.key, row.status, row.code);
    }
  }
  const document = {
    builtAt: new Date().toISOString(),
    topic: '위임전결',
    teamLeaderRule: '금액 칸이 팀장 열이거나 그 칸 안에 팀장과 금액이 함께 있을 때만 팀장 금액이다. 옆 칸 금액을 옮기지 않는다.',
    schools,
    teamLeaderSchools: schools.filter(row => row.teamLeaderAmounts > 0).length,
  };
  fs.writeFileSync(OUT, JSON.stringify(document, null, 2) + '\n');
  console.log(OUT);
})().catch(error => { console.error(error); process.exit(1); });

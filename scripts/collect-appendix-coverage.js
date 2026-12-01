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
  const fileAmounts = files.flatMap(file => (file.amounts || []).map(item => ({
    ...item,
    url: item.url || file.url || null,
    citation: file.fileName && /별표|별지/.test(file.fileName)
      ? `${file.fileName} ${file.url || ''}${file.fileSeq ? ` FILE_SEQ=${file.fileSeq}` : ''}`.trim()
      : (file.url ? `별표 ${file.url}${file.fileSeq ? ` FILE_SEQ=${file.fileSeq}` : ''}` : (item.citation || '별표')),
  })));
  const amounts = fileAmounts.length ? fileAmounts : lineAmounts;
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
    // teamLeaderAmounts는 서로 다른 행(사항·문맥·표시가 같은 것은 한 줄), tableRows는 표에서 센 행 수(되풀이 포함).
    files: files.length, teamLeaderAmounts: amounts.length, tableRows: amounts.reduce((n, item) => n + (item.occurrences || 1), 0),
    confirmed: amounts.filter(item => item.legend === '전결' || item.legend === '결재').length,
    unconfirmed: amounts.filter(item => item.legend === 'legend 미확인').length,
    // 범례 문구는 없지만 팀장 열의 상위 머리칸이 전결권자·결재권자라고 적힌 행 수(뜻을 단정하지 않고 원문 표기만 남긴 것).
    underDecisionHeader: amounts.filter(item => item.legend === 'legend 미확인' && /전결권자|결재권자|전결권/.test(String(item.headerGroup || '').replace(/\s/g, ''))).length,
    rows: amounts.slice(0, 20).map(item => ({
      matter: item.matter, amountCondition: item.amountCondition, mark: item.mark,
      roleHeader: item.roleHeader, legend: item.legend,
      ...(item.legendQuote ? { legendQuote: item.legendQuote } : {}),
      ...(item.headerGroup ? { headerGroup: item.headerGroup } : {}),
      ...(item.context ? { context: item.context } : {}),
      ...(item.occurrences > 1 ? { occurrences: item.occurrences } : {}),
      ...(item.pages?.length ? { pages: item.pages } : {}),
      citation: item.citation || '별표',
    })),
    sample: amounts[0] ? {
      matter: amounts[0].matter, quote: amounts[0].quote, amountQuote: amounts[0].amountQuote,
      amountCondition: amounts[0].amountCondition, mark: amounts[0].mark, roleHeader: amounts[0].roleHeader,
      legend: amounts[0].legend, citation: amounts[0].citation || '별표', article: amounts[0].article,
      url: amounts[0].url || files[0]?.url || null,
    } : null,
    note: catalog.note || null,
  };
}

function applyCoverageToIndex(coverage) {
  const indexPath = path.join(__dirname, '../src/data/university-topic-index.json');
  const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'));
  const topic = index.topics.find(item => item.id === 'delegation_amount');
  if (!topic) return;
  for (const school of coverage.schools) {
    const row = topic.schools[school.key];
    if (!row) continue;
    row.appendix = { ...(row.appendix || {}), status: school.status, teamLeaderAmounts: school.teamLeaderAmounts, confirmed: school.confirmed || 0, unconfirmed: school.unconfirmed || 0 };
    if (school.rows?.length) {
      row.delegationRows = school.rows;
      row.quote = school.rows[0].matter;
      row.quotes = school.rows.map(item => item.matter);
      row.original = [...row.quotes, ...school.rows.map(item => item.mark)].join('\n');
      row.amountQuote = school.rows[0].amountCondition.split(', ')[0];
      row.amountQuotes = [...new Set(school.rows.flatMap(item => item.amountCondition.split(', ').filter(Boolean)))];
      row.article = '별표';
      row.status = 'quoted';
      row.teamLeader = school.rows.some(item => item.legend === '전결' || item.legend === '결재');
      row.note = school.rows.every(item => item.legend === 'legend 미확인')
        ? '팀장 열의 표시를 같은 행 금액과 짝지었습니다. legend 미확인'
        : '팀장 열의 표시를 같은 행 금액과 짝지었습니다. 표시의 뜻은 원문 범례 문구를 따랐습니다.';
      const url = String(school.rows[0].citation || '').split(' ').find(part => part.startsWith('http'));
      if (url) row.url = url;
    } else if (typeof row.note === 'string' && row.note.includes('팀장 칸에는 금액이 없습니다')) {
      row.note = '별표를 읽었습니다. 팀장 열에 전결 표시와 같은 행의 금액 문장이 없습니다.';
    }
  }
  index.builtAt = new Date().toISOString();
  fs.writeFileSync(indexPath, JSON.stringify(index, null, 2) + '\n');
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
    teamLeaderRule: '팀장·실·팀장·팀(센터)장 열의 칸이 표시일 때, 같은 행 사항 칸의 금액 문장과 짝짓는다. 금액이 병합된 위 칸에만 있으면 그 칸을 그대로 인용한다. 표시의 뜻은 표 칸이나 표 주변 본문의 범례 문구(예: ○ - 결재)가 있을 때만 적고, 없으면 표시를 그대로 적어 legend 미확인으로 둔다. 상위 머리칸(전결권자)은 원문 표기만 headerGroup에 남기고 뜻을 단정하지 않는다. 범례가 기안·협조·보고 등이라고 한 표시는 세지 않는다.',
    schools,
    teamLeaderSchools: schools.filter(row => row.teamLeaderAmounts > 0).length,
  };
  fs.writeFileSync(OUT, JSON.stringify(document, null, 2) + '\n');
  applyCoverageToIndex(document);
  console.log(OUT);
})().catch(error => { console.error(error); process.exit(1); });

'use strict';
// One live pass that stores grounded quotes for the common comparison topics.
// Amount text is copied from text the loaders already returned. Nothing is calculated.
const fs = require('node:fs');
const path = require('node:path');
const { compareUniversityTopic, PROFILES } = require('../src/university-topic-compare');
const { loadDonggukTopic } = require('../src/index');

const OUT = path.join(__dirname, '../src/data/university-topic-index.json');
const TOPICS = [
  ['위임전결', 'delegation_amount'],
  ['결재권한', 'approval_authority'],
  ['계약 금액', 'contract_amount'],
];

function schoolsOf(data, profile) {
  const schools = {};
  for (const row of data.rows) {
    // 조회 실패는 저장하지 않는다. 색인에 없는 학교는 서버가 호출 시점에 다시 조회한다.
    if (row.status !== 'quoted' && row.status !== '자료 없음') continue;
    const original = row.original || row.quote;
    if (row.status === 'quoted' && (!row.quote || !String(original).includes(row.quote))) throw new Error(`ungrounded quote: ${profile.id} ${row.university}`);
    if (row.amountQuote && !row.quote.includes(row.amountQuote)) throw new Error(`ungrounded amount: ${profile.id} ${row.university}`);
    schools[row.university] = {
      status: row.status, name: row.name, ruleName: row.ruleName, article: row.article,
      quote: row.quote, quotes: row.quotes || (row.quote ? [row.quote] : []), amountQuote: row.amountQuote, amountQuotes: row.amountQuotes || [],
      teamLeader: Boolean(row.teamLeader), revisedAt: row.revisedAt, effectiveAt: row.effectiveAt, url: row.url,
      ...(row.note ? { note: row.note } : {}),
      ...(row.code ? { code: row.code } : {}),
      ...(row.status === 'quoted' ? { original } : {}),
    };
  }
  return schools;
}

(async () => {
  const topics = [];
  for (const [topic, id] of TOPICS) {
    const started = Date.now();
    const data = await compareUniversityTopic({ topic, refresh: true }, {
      index: { topics: [] }, cache: new Map(), keepOriginal: true,
      loadDongguk: loadDonggukTopic, concurrency: 4, schoolTimeoutMs: 20000, totalTimeoutMs: 120000,
    });
    const profile = PROFILES.find(item => item.id === id);
    const schools = schoolsOf(data, profile);
    topics.push({ id, label: profile.label, queries: [...profile.queries], schools });
    const rows = Object.values(schools);
    console.error(`${topic} ${Date.now() - started}ms quoted=${rows.filter(row => row.status === 'quoted').length} amounts=${rows.filter(row => row.amountQuote).length} missing=${rows.filter(row => row.status === '자료 없음').length} stored=${rows.length} live=${data.limits.liveLookups}`);
  }
  const document = {
    version: 1,
    builtAt: new Date().toISOString(),
    notice: '인용문은 수집 시점의 공개 원문에서 그대로 잘라 저장한 문자열입니다. 금액은 계산하거나 바꾸지 않습니다. 자료 없음은 그 조회에서 규정을 찾지 못했다는 뜻입니다.',
    topics,
  };
  fs.writeFileSync(OUT, JSON.stringify(document, null, 2) + '\n');
  console.log(OUT);
})().catch(error => { console.error(error); process.exit(1); });

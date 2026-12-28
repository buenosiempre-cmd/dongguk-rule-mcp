#!/usr/bin/env node
'use strict';

// 규정이 인용한 국가 법령의 개정을 찾아, 다시 볼 규정 조문을 화면에 출력합니다. 게시 기능은 없습니다.
//
//   node scripts/law-updates.js                      지난 점검 뒤의 새 개정과 30일 안에 시행될 개정
//   node scripts/law-updates.js --since 2026-01-01   첫 점검에서 그날 이후 공포·시행된 개정도 포함
//   node scripts/law-updates.js --law 고등교육법     한 법령만 (여러 번 적을 수 있음)
//   node scripts/law-updates.js --format json
//   node scripts/law-updates.js --dry-run            기록을 남기지 않음
//
// 먼저 --build-index로 전문 색인을 만들고, 법령 서버 연결 설정이 있어야 합니다.
// 기록은 캐시 폴더의 corpus/law-watch-v1.json에 남으며 --state로 바꿀 수 있습니다.
const path = require('node:path');

function parse(argv) {
  const options = { since: null, format: 'markdown', dryRun: false, state: null, laws: [] };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--since') options.since = argv[++i];
    else if (arg === '--format') options.format = argv[++i];
    else if (arg === '--state') options.state = argv[++i];
    else if (arg === '--law') options.laws.push(argv[++i]);
    else if (arg === '--dry-run') options.dryRun = true;
    else throw new Error(`알 수 없는 옵션: ${arg}`);
  }
  if (options.since !== null && !/^\d{4}-\d{2}-\d{2}$/.test(options.since || '')) throw new Error('--since는 YYYY-MM-DD 형식이어야 합니다.');
  if (!['markdown', 'json'].includes(options.format)) throw new Error('--format은 markdown, json 중 하나여야 합니다.');
  if (options.laws.some(law => !law) || options.state === undefined) throw new Error('--law와 --state에는 값이 필요합니다.');
  return options;
}

async function main() {
  const options = parse(process.argv.slice(2));
  const { publicCacheDir } = require('../src/index.js');
  const { loadCorpus } = require('../src/corpus.js');
  const { lawLinksFor, citedLaws } = require('../src/law-links.js');
  const { legalTools, legalServerState, legalSetupGuide, closeLegalClient } = require('../src/legal-client.js');
  const { loadState, saveState, checkLawUpdates, formatLawUpdates } = require('../src/law-updates.js');
  const server = legalServerState();
  if (server.state !== 'ready') throw new Error(legalSetupGuide(server.state).message);
  const directory = publicCacheDir(), corpus = loadCorpus(directory);
  if (!corpus) throw new Error('전문 색인이 없습니다. 먼저 dongguk-rule-mcp --build-index를 실행하세요.');
  const index = await lawLinksFor(directory, corpus);
  if (!index.links.length) throw new Error('법령 번호가 확인된 인용이 없습니다. 법령 서버를 연결한 상태에서 dongguk-rule-mcp --build-index를 다시 실행하세요.');
  const known = new Set(citedLaws(index).map(law => law.name));
  for (const law of options.laws) if (!known.has(law)) throw new Error(`규정이 인용한 법령 목록에 「${law}」이(가) 없습니다. 공식 법령명으로 입력하세요.`);
  const filename = options.state ? path.resolve(options.state) : path.join(directory, 'corpus', 'law-watch-v1.json');
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' });
  try {
    const { report, state } = await checkLawUpdates({
      index, state: loadState(filename), today, since: options.since, laws: options.laws.length ? options.laws : null,
      catalog: corpus.rules, tools: legalTools({ totalTimeoutMs: 30 * 60000 }),
      onProgress: ({ done, total, law }) => console.error(`개정 ${done + 1}/${total}: ${law}`),
    });
    console.log(options.format === 'json' ? JSON.stringify(report, null, 2) : formatLawUpdates(report));
    // The record moves only after the report is out.
    if (options.dryRun) console.error('기록을 남기지 않았습니다(--dry-run).');
    else saveState(filename, state);
  } finally { await closeLegalClient(); }
}

main().then(() => process.exit(0), error => { console.error(`실패: ${error.message}`); process.exit(1); });

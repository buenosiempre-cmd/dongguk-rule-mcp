'use strict';
// 인용 점검: '및'·'또는'이 든 현행 제목을 낫표 없이 써도 정식 제목으로 읽고,
// 두 규정을 나열한 문장은 합치지 않으며, 기존 경계어 동작은 그대로인지 — 네트워크 없이 확인한다.
// 현행 목록은 2026-12-08 rule.dongguk.edu 목록(513건)의 제목·LAW_ID 고정본이다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { extractRuleCitations, verifyRuleCitations } = require('../src/citations.js');
const { resetAliasCacheForTest } = require('../src/aliases.js');

let pass = 0, fail = 0;
function check(name, cond, detail = '') {
  if (cond) { console.log(`  ✅ ${name}`); pass++; }
  else { console.log(`  ❌ ${name} ${detail}`); fail++; }
}

const catalog = require('./fixtures/catalog-titles-20261208.json');
const titles = catalog.rules.map(rule => rule.title);
const lawIdOf = new Map(catalog.rules.map(rule => [rule.title, rule.lawId]));
const connectorTitles = titles.filter(title => title.includes('및'));
const withCatalog = { knownTitles: titles };
const names = result => result.citations.map(c => c.ruleName);
const mentionNames = result => result.mentions.map(m => m.resolved || m.name);
const stable = result => JSON.stringify(result);

// The official title search is literal (spaces as typed), ten rows a page.
function catalogDeps({ listRuleTitles = async () => titles } = {}) {
  return {
    searchRule: async q => ({ hits: catalog.rules.filter(rule => rule.title.includes(q)).slice(0, 10)
      .map(rule => ({ ...rule, historyId: rule.lawId * 10, revisedAt: '2026.12.08' })) }),
    resolveLatest: async lawId => ({ historyId: lawId * 10, revisedAt: '2026.12.08' }),
    getRuleMarkdown: async lawId => `# 규정 ${lawId}\n\n### 제1조(목적)\n이 규정은 목적을 정한다.\n\n### 제3조(적용)\n① 첫째 항\n② 둘째 항\n\n### 제5조(위임)\n본문\n\n### 제9조(일비 등의 지급)\n본문\n\n### 제13조(출장목적경비)\n본문`,
    ...(listRuleTitles ? { listRuleTitles } : {}),
  };
}

(async () => {
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
  console.log("🛡 인용 점검 — '및'·'또는'이 든 현행 제목");
  console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

  console.log('\n[1] 고정 목록');
  check('현행 513건 중 제목에 \'및\'이 든 것 32건', catalog.count === 513 && titles.length === 513 && connectorTitles.length === 32,
    `${titles.length}/${connectorTitles.length}`);
  check('현행 제목에 \'또는\'은 없음(아래 \'또는\'은 합성 제목으로 확인)', !titles.some(title => title.includes('또는')));

  console.log('\n[2] 32개 제목 추출: 낫표 없음·있음 모두 정식 제목');
  const bareMiss = [], attachedMiss = [], bracketMiss = [], oldCut = [];
  for (const title of connectorTitles) {
    const bare = extractRuleCitations(`${title} 제3조에 따라 처리한다.`, withCatalog);
    if (!(bare.citations.length === 1 && bare.citations[0].ruleName === title && bare.citations[0].exactName
      && bare.citations[0].article?.canonical === '제3조' && bare.citations[0].raw === `${title} 제3조`)) bareMiss.push([title, names(bare)]);
    const attached = extractRuleCitations(`${title}제3조 및 ${title}에 따른 제5조를 적용한다.`, withCatalog);
    if (!(attached.citations.length === 2 && attached.citations.every(c => c.ruleName === title && c.exactName))) attachedMiss.push([title, names(attached)]);
    const bracket = extractRuleCitations(`「${title}」 제3조에 따라 처리한다.`, withCatalog);
    if (!(bracket.citations.length === 1 && bracket.citations[0].ruleName === title)) bracketMiss.push([title, names(bracket)]);
    const old = extractRuleCitations(`${title} 제3조에 따라 처리한다.`);
    if (!old.citations.some(c => c.ruleName === title)) oldCut.push(title);
  }
  check('낫표 없음 32/32 정식 제목·정확 대조', bareMiss.length === 0, JSON.stringify(bareMiss));
  check('조문을 붙여 쓰거나 조사가 붙어도 32/32', attachedMiss.length === 0, JSON.stringify(attachedMiss));
  check('낫표 있음 32/32 정식 제목', bracketMiss.length === 0, JSON.stringify(bracketMiss));
  check('목록이 없으면 지금처럼 \'및\'에서 끊음(32/32)', oldCut.length === 32, `${oldCut.length}`);

  const spacing = [
    ['연구윤리및진실성규정 제3조', '연구윤리 및 진실성 규정'],
    ['연구기관 설립 및 운영 규정 제3조', '연구기관 설립 및 운영규정'],
    ['교원인사 및 업적평가내규（인문ㆍ사회계열） 제3조', '교원인사 및 업적평가내규(인문·사회계열)'],
    ['wise캠퍼스 기술 및 경영지도 내규 제2조', 'WISE캠퍼스 기술 및 경영지도 내규'],
  ];
  for (const [text, title] of spacing) {
    const r = extractRuleCitations(text, withCatalog);
    check(`띄어쓰기·괄호·가운뎃점·대소문자 차이: ${text}`, r.citations.length === 1 && r.citations[0].ruleName === title && r.citations[0].exactName, JSON.stringify(names(r)));
  }

  console.log('\n[3] 32개 제목 판정: 해당 규정의 조문으로 확인');
  const deps = catalogDeps();
  const verifyMiss = [];
  for (const title of connectorTitles) {
    for (const text of [`${title} 제3조에 따라 처리한다.`, `「${title}」 제3조에 따라 처리한다.`]) {
      const r = await verifyRuleCitations(text, deps);
      const c = r.citations[0];
      if (!(r.citations.length === 1 && c.status === 'EXISTS' && c.rule?.title === title && c.rule?.lawId === lawIdOf.get(title)
        && r.summary.verified === 1 && r.summary.needsReview === 0)) verifyMiss.push([text, c?.status, c?.rule?.title]);
    }
  }
  check('낫표 없음·있음 64건 모두 EXISTS·정확한 LAW_ID', verifyMiss.length === 0, JSON.stringify(verifyMiss));

  const noList = catalogDeps({ listRuleTitles: null });
  const failingList = catalogDeps({ listRuleTitles: async () => { throw new Error('offline'); } });
  const fallbackPassed = [];
  for (const title of connectorTitles) {
    for (const fallbackDeps of [noList, failingList]) {
      const r = await verifyRuleCitations(`${title} 제3조에 따라 처리한다.`, fallbackDeps);
      if (r.summary.verified !== 0 || !r.citations.every(c => c.symbol === '⚠')) fallbackPassed.push(title);
    }
  }
  check('목록이 없거나 못 받으면 예전처럼 확인필요(⚠)로 남고 통과로 올리지 않음', fallbackPassed.length === 0, JSON.stringify(fallbackPassed));
  let listCalls = 0;
  await verifyRuleCitations('여비규정 제9조에 따른다.', catalogDeps({ listRuleTitles: async () => { listCalls++; return titles; } }));
  check('\'및\'·\'또는\'이 없는 글에는 목록을 부르지 않음', listCalls === 0);

  console.log('\n[4] 두 규정을 나열한 문장은 합치지 않음');
  const listed = [
    ['여비규정 및 보수규정 제3조', '보수규정', ['여비규정', '보수규정']],
    ['여비규정 또는 보수규정 제3조', '보수규정', ['여비규정', '보수규정']],
    ['연구윤리 규정 및 진실성 규정 제3조', '진실성 규정', ['연구윤리 규정', '진실성 규정']],
    ['직원 출장에 관한 규칙 및 학교법인 동국대학교 정관 제9조', '학교법인 동국대학교 정관', ['직원 출장에 관한 규칙', '학교법인 동국대학교 정관']],
    ['여비규정 및 연구윤리 및 진실성 규정 제3조', '연구윤리 및 진실성 규정', ['여비규정', '연구윤리 및 진실성 규정']],
    ['학칙과 연구윤리 및 진실성 규정 제3조', '연구윤리 및 진실성 규정', ['연구윤리 및 진실성 규정']],
    ['법인카드 관리 및 사용에 관한 규정 및 연구노트 작성 및 관리에 관한 규정 제5조', '연구노트 작성 및 관리에 관한 규정',
      ['법인카드 관리 및 사용에 관한 규정', '연구노트 작성 및 관리에 관한 규정']],
    ['대학 및 학과 운영내규 및 정보공시 및 통계관리규정 제5조', '정보공시 및 통계관리규정', ['대학 및 학과 운영내규', '정보공시 및 통계관리규정']],
  ];
  for (const [text, owner, mentioned] of listed) {
    const r = extractRuleCitations(text, withCatalog);
    const seen = mentionNames(r);
    check(`나열 유지: ${text}`, r.citations.length === 1 && r.citations[0].ruleName === owner
      && mentioned.every(name => seen.includes(name)) && !seen.some(name => name.length > owner.length && name.includes(owner)),
    JSON.stringify({ citations: names(r), mentions: seen }));
  }
  const pair = extractRuleCitations('연구윤리 및 진실성 규정 제3조 및 정보공시 및 통계관리규정 제5조를 적용한다.', withCatalog);
  check('제목마다 제 조문: 두 제목 각각', pair.citations.map(c => `${c.ruleName} ${c.article.canonical}`).join('|')
    === '연구윤리 및 진실성 규정 제3조|정보공시 및 통계관리규정 제5조', JSON.stringify(names(pair)));
  const pairVerified = await verifyRuleCitations('여비규정 제9조 및 연구윤리 및 진실성 규정 제3조에 따라 지급한다.', deps);
  check('판정: 여비규정 제9조와 연구윤리 및 진실성 규정 제3조를 따로 확인', pairVerified.citations.map(c => `${c.rule?.lawId}:${c.article}:${c.status}`).join('|')
    === `${lawIdOf.get('여비규정')}:제9조:EXISTS|${lawIdOf.get('연구윤리 및 진실성 규정')}:제3조:EXISTS` && pairVerified.summary.verified === 2,
  JSON.stringify(pairVerified.citations.map(c => [c.ruleName, c.status])));

  console.log('\n[5] 제목 전체가 이름일 때만 — 앞말·뒷말이 붙으면 예전 방식');
  const kept = [
    ['본교 연구윤리 및 진실성 규정 제3조', '진실성 규정'],
    ['본교연구윤리 및 진실성 규정 제3조', '진실성 규정'],
    ['WISE캠퍼스 연구윤리 및 진실성 규정 제3조', '진실성 규정'],
    ['WISE캠퍼스 교원인사 및 업적평가내규(의학계열) 제3조', '업적평가내규'],
    ['연구윤리 및 진실성 규정 시행세칙 제3조', '진실성 규정'],
  ];
  for (const [text, before] of kept) {
    const r = extractRuleCitations(text, withCatalog);
    check(`정식 제목으로 올리지 않음: ${text}`, stable(r) === stable(extractRuleCitations(text)) && names(r).join() === before, JSON.stringify(names(r)));
    const v = await verifyRuleCitations(text, deps);
    check(`판정도 통과 아님: ${text}`, v.summary.verified === 0 && v.citations.every(c => c.symbol === '⚠'), JSON.stringify(v.citations.map(c => c.status)));
  }
  const longest = extractRuleCitations('WISE캠퍼스 연구기관 설립 및 운영 규정 제3조 및 연구기관 설립 및 운영규정 제5조', withCatalog);
  check('긴 제목 우선: WISE캠퍼스 제목과 서울 제목을 구분', longest.citations.map(c => c.ruleName).join('|')
    === 'WISE캠퍼스 연구기관 설립 및 운영 규정|연구기관 설립 및 운영규정', JSON.stringify(names(longest)));
  for (const prefix of ['현행 ', '확인한 ', '적용할 ', '이에 따라 ', '다만, ', '「여비규정」 ']) {
    const r = extractRuleCitations(`${prefix}연구윤리 및 진실성 규정 제3조`, withCatalog);
    // 조문 없이 낫표로만 쓴 「여비규정」은 원래대로 규정 실존 확인 대상(article null)으로 따로 남는다.
    const articles = r.citations.filter(c => c.article);
    check(`서술·다른 출처 뒤 제목: ${prefix.trim()}`, articles.length === 1 && articles[0].ruleName === '연구윤리 및 진실성 규정'
      && r.citations.every(c => c.article || c.ruleName === '여비규정'), JSON.stringify(names(r)));
  }
  const paragraph = extractRuleCitations('연구윤리 및 진실성 규정 제3조를 따른다.\n\n같은 규정 제5조도 참조한다.', withCatalog);
  check('문단 경계·조응 규칙은 그대로', paragraph.citations.length === 1 && paragraph.floating.length === 1);
  const anaphora = extractRuleCitations('연구윤리 및 진실성 규정 제3조 및 같은 규정 제5조', withCatalog);
  check('같은 규정은 앞 정식 제목을 승계', anaphora.citations.map(c => c.ruleName).join('|') === '연구윤리 및 진실성 규정|연구윤리 및 진실성 규정'
    && anaphora.citations[1].anaphora === true && anaphora.citations[1].exactName === true);

  console.log('\n[6] \'또는\'(합성 제목)');
  const synthetic = '휴학 또는 복학 신청에 관한 규정';
  const either = extractRuleCitations(`${synthetic} 제2조`, { knownTitles: [...titles, synthetic] });
  check('목록에 있으면 \'또는\'을 넘어 정식 제목', either.citations[0]?.ruleName === synthetic && either.citations[0]?.exactName, JSON.stringify(names(either)));
  check('목록에 없으면 지금처럼 \'또는\'에서 끊음', extractRuleCitations(`${synthetic} 제2조`, withCatalog).citations[0]?.ruleName === '복학 신청에 관한 규정');

  console.log('\n[7] 알려진 별칭(DONGGUK_RULE_ALIASES)');
  const aliasDir = fs.mkdtempSync(path.join(os.tmpdir(), 'citation-alias-'));
  const aliasFile = path.join(aliasDir, 'aliases.json');
  fs.writeFileSync(aliasFile, JSON.stringify({ '연구윤리 및 진실성 지침': ['연구윤리 및 진실성 규정'] }));
  const previousAliases = process.env.DONGGUK_RULE_ALIASES;
  process.env.DONGGUK_RULE_ALIASES = aliasFile;
  resetAliasCacheForTest();
  try {
    const alias = extractRuleCitations('연구윤리 및 진실성 지침 제3조', withCatalog);
    check('별칭 전체를 이름으로(정확 대조 아님)', alias.citations[0]?.ruleName === '연구윤리 및 진실성 지침' && alias.citations[0]?.exactName === false, JSON.stringify(alias.citations));
    const aliasVerified = await verifyRuleCitations('연구윤리 및 진실성 지침 제3조', deps);
    check('별칭은 대상 규정으로 확인', aliasVerified.citations[0]?.status === 'EXISTS' && aliasVerified.citations[0]?.rule?.title === '연구윤리 및 진실성 규정',
      JSON.stringify(aliasVerified.citations.map(c => [c.ruleName, c.status])));
  } finally {
    if (previousAliases === undefined) delete process.env.DONGGUK_RULE_ALIASES; else process.env.DONGGUK_RULE_ALIASES = previousAliases;
    resetAliasCacheForTest();
    fs.rmSync(aliasDir, { recursive: true, force: true });
  }
  check('별칭 설정이 없으면 별칭으로 읽지 않음', !names(extractRuleCitations('연구윤리 및 진실성 지침 제3조', withCatalog)).includes('연구윤리 및 진실성 지침'));

  console.log('\n[8] 기존 경계어 회귀: 목록이 있어도 결과가 같음');
  const boundaryWords = ['같은', '해당', '당해', '우리', '이', '그', '본', '동', '위', '아래', '및', '또는', '다만', '또한', '관련', '관계', '경우', '때'];
  const boundaryEndings = ['이에 따라', '이를 따른', '법령에 의하여', '법령에 의한', '법령에 의거', '협의하여', '정하며', '정하고', '정한다', '경우에는', '학교에서는', '기관으로서', '주체로서', '서면이나', '있거나'];
  const drift = [], cut = [];
  for (const phrase of [...boundaryWords, ...boundaryEndings]) {
    const text = `여비규정 제9조. ${phrase} 직원 출장에 관한 규칙 제13조`;
    const r = extractRuleCitations(text, withCatalog);
    if (stable(r) !== stable(extractRuleCitations(text))) drift.push(phrase);
    if (names(r).join('|') !== '여비규정|직원 출장에 관한 규칙') cut.push([phrase, names(r)]);
  }
  check('경계어 33개: 목록 유무와 무관하게 같은 결과', drift.length === 0, JSON.stringify(drift));
  check('경계어 33개: 이름은 경계어 다음부터', cut.length === 0, JSON.stringify(cut));
  const legacy = [
    '「보수규정」 제15조제1항에 따라 지급한다.',
    '여비규정 제6조(운임의 구분)에 따라 정산한다.',
    '「보수규정」 제15조 및 같은 규정 제16조에 따른다.',
    '「학칙」 제3조와 같은 학칙 시행세칙 제5조를 따른다.',
    '「검수규정」 제1조제1항 및 제2항 및 제3항',
    '「검수규정」 부칙(2020.1.1.) 제1조 및 부칙(2099.1.1.) 제1조',
    '여비규정 제9조에 따라 사학기관 재무·회계 규칙 제13조에 의함.',
    '여비규정 제9조. 소득세법 시행령 제13조. 제9조를 따른다.',
    '여비규정 제9조. 행정업무 운영에 관한 규정(이하 「법」이라 한다) 제13조',
    '사립학교법 제29조. 같은 법 시행령 제13조',
    '임의수식어 학교법인 동국대학교 정관 제9조',
    '현행 학교법인 동국대학교 정관 제9조 및 확인한 직원 출장에 관한 규칙 제9조',
    '여비규정 제9조의 방법을 검토하고 제13조를 적용한다.',
    '이 규정 제5조에 따른다.',
  ];
  const legacyDrift = legacy.filter(text => stable(extractRuleCitations(text, withCatalog)) !== stable(extractRuleCitations(text)));
  check(`기존 시험 문장 ${legacy.length}개: 목록 유무와 무관하게 같은 결과`, legacyDrift.length === 0, JSON.stringify(legacyDrift));

  console.log(`\n📊 \'및\'·\'또는\' 제목 인용 점검: ${pass}개 통과, ${fail}개 실패`);
  if (fail) process.exitCode = 1;
})().catch(error => { console.error(error); process.exitCode = 1; });

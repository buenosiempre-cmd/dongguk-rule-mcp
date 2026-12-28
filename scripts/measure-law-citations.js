#!/usr/bin/env node
'use strict';

// 전문 색인 사본으로 국가 법령을 인용하는 규정이 몇 개인지 셉니다. 인터넷에 접속하지 않습니다.
//
//   node scripts/measure-law-citations.js --corpus <corpus-v1.json 사본> --out <폴더>
//     --references <references.js>   셀 때 쓸 추출기 (기본: src/references.js)
//     --before <references.js>       고치기 전 추출기. 주면 전후를 나란히 적음
//     --names <확인한 names.csv>     '확인 결과'를 채운 표. 주면 이름 확인 후 숫자도 적음.
//                                    '정식 이름'이 같으면 한 법령으로 묶고, 법령이 아닌 이름은 빼고 셈
//
// 결과: summary.md, rules.csv, laws.csv, names.csv, gaps.csv, samples.csv
// 색인 원본은 읽기만 합니다. 같은 입력이면 결과 파일도 같습니다.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const CLASSES = ['조문까지 인용', '법령명만 인용', '확인 안 된 이름만', '못 읽은 인용만', '이름 없는 언급만', '없음', '읽지 못함'];
const [ARTICLE, NAME, UNVERIFIED, GAP, UNNAMED, NONE, UNREADABLE] = CLASSES;
const UNNAMED_MENTION = /(?:관계|관련|해당|상위)\s?(?:법령|법규|법률)|법령(?:에|이|의|을|상)/;
const ADDENDUM = /^(?:#{1,3}[ \t]*)?부[ \t]*칙(?=[ \t(（<〈[]|$)/m;
const NATIONAL = new Set(['법령', '옛 법령명']);
const DROPPED = new Set(['행정규칙', '교내·법인 규정', '법령 아님']);
const FINANCE_LAWS = ['국가를 당사자로 하는 계약에 관한 법률', '국가를 당사자로 하는 계약에 관한 법률 시행령', '국가를 당사자로 하는 계약에 관한 법률 시행규칙',
  '사학기관 재무ㆍ회계 규칙', '사학기관 재무ㆍ회계 규칙에 대한 특례규칙', '사립학교법', '사립학교법 시행령', '소득세법', '소득세법 시행령', '법인세법', '부가가치세법',
  '근로기준법', '근로자퇴직급여 보장법', '국가연구개발혁신법', '국가연구개발혁신법 시행령'];
const SAMPLE = { references: 30, rules: 20 };

const sha = value => crypto.createHash('sha256').update(value).digest('hex');
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const cell = value => { const text = String(value ?? ''); return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text; };
// The mark at the start lets Excel read the Korean text as UTF-8.
const toCsv = (header, rows) => `\ufeff${[header, ...rows].map(row => row.map(cell).join(',')).join('\r\n')}\r\n`;

function parseCsv(text) {
  const rows = [[]];
  const source = String(text).replace(/^\ufeff/, '');
  const pattern = /("(?:[^"]|"")*"|[^,\r\n]*)(,|\r?\n|$)/g;
  let match;
  while (pattern.lastIndex < source.length && (match = pattern.exec(source)) !== null) {
    rows[rows.length - 1].push(match[1].startsWith('"') ? match[1].slice(1, -1).replace(/""/g, '"') : match[1]);
    if (match[2] && match[2] !== ',') rows.push([]);
  }
  return rows.filter(row => row.length > 1 || row[0]);
}

const cutAddendum = text => {
  const at = String(text || '').search(ADDENDUM);
  return at < 0 ? [String(text || ''), ''] : [text.slice(0, at), text.slice(at)];
};

// The index keeps addenda without 조 headings in `outside`, next to the preamble and the
// chapter titles, and a short rule without 조 as one block that includes its addenda.
function splitRule(rule) {
  const body = [], addenda = [];
  const add = (list, article, content) => { if (content.trim()) list.push({ article, content, supplementary: list === addenda }); };
  const [preamble, looseAddenda] = cutAddendum(rule.outside);
  add(body, '조문 밖', preamble);
  let unsplit = false;
  for (const block of rule.blocks || []) {
    if (block.supplementary) add(addenda, block.article ? `부칙 ${block.article}` : '부칙', block.content);
    else if (block.article) add(body, block.article, block.content);
    else {
      const [main, rest] = cutAddendum(block.content);
      add(body, '본문', main); add(addenda, '부칙', rest);
      unsplit = unsplit || (!rest && /부\s*칙/.test(main));
    }
  }
  add(addenda, '부칙', looseAddenda);
  return { body, addenda, unsplit };
}

// The extractor reads a whole rule when it can; the older one reads article by article.
function readCitations(extractor, blocks, resolver) {
  const options = { includeUnnumberedLaws: true };
  if (extractor.extractRuleReferences) return extractor.extractRuleReferences(blocks, resolver, options);
  return blocks.map(block => ({ block, references: extractor.extractReferences(block.content.replace(/^###.*$/m, ''), resolver, options), gaps: [] }));
}

function lawCitations(read, normalizeName) {
  const citations = [];
  for (const { block, references } of read) for (const item of references) {
    const verified = item.scope === 'external_law' && !item.nameExtended;
    if (!verified && item.scope !== 'external_law' && !item.externalCandidate && !item.nameVerificationRequired && item.resolutionStatus !== 'ambiguous_title') continue;
    citations.push({ name: item.name, key: normalizeName(item.name), candidate: item.nameCandidate || '', article: item.article || '', ruleArticle: block.article, shaped: verified, text: item.citationText });
  }
  return citations;
}

// known(citation): true 국가 법령, false 아님, null 확인 안 됨
function classify(citations, gaps, text, known) {
  const laws = citations.filter(x => known(x) === true);
  if (laws.some(x => x.article)) return ARTICLE;
  if (laws.length) return NAME;
  if (citations.some(x => known(x) === null)) return UNVERIFIED;
  if (gaps.length) return GAP;
  return UNNAMED_MENTION.test(text) ? UNNAMED : NONE;
}

const nameKey = (normalizeName, name, candidate) => `${normalizeName(name)}|${normalizeName(candidate)}`;
const pairKey = x => `${x.ruleArticle}|${x.key}|${x.article}`;

function measureRules(corpus, extractor, verdicts = null) {
  const { createResolver, normalizeName } = extractor;
  const catalog = corpus.rules.map(({ lawId, historyId, title }) => ({ lawId, historyId, title }));
  const byShape = x => (x.shaped ? true : null);
  const byVerdict = x => {
    const verdict = verdicts.get(nameKey(normalizeName, x.name, x.candidate))?.verdict;
    return NATIONAL.has(verdict) ? true : DROPPED.has(verdict) ? false : null;
  };
  const part = (read, blocks) => {
    const citations = lawCitations(read, normalizeName);
    const gaps = read.flatMap(({ block, gaps: items }) => items.map(item => ({ ...item, ruleArticle: block.article })));
    const text = blocks.map(x => x.content).join('\n');
    return { citations, gaps, class: classify(citations, gaps, text, byShape), checkedClass: verdicts ? classify(citations, gaps, text, byVerdict) : '' };
  };
  const rules = corpus.rules.map(rule => {
    const { body, addenda, unsplit } = splitRule(rule);
    const read = readCitations(extractor, [...body, ...addenda], createResolver(catalog, { lawId: rule.lawId, title: rule.title }));
    return { lawId: rule.lawId, title: rule.title, revisedAt: rule.revisedAt || '', unsplit,
      body: part(read.slice(0, body.length), body), addenda: part(read.slice(body.length), addenda) };
  });
  for (const failed of corpus.failed || []) rules.push({ lawId: failed.lawId, title: failed.title, revisedAt: '', unreadable: true });
  return { rules: rules.sort((a, b) => a.lawId - b.lawId), byVerdict: verdicts ? byVerdict : null };
}

const classOf = (rule, part, field) => (rule.unreadable ? UNREADABLE : rule[part][field]);
const tally = (rules, field) => Object.fromEntries(CLASSES.map(name => [name, rules.filter(rule => classOf(rule, 'body', field) === name).length]));

function loadVerdicts(file, normalizeName) {
  const [header, ...rows] = parseCsv(fs.readFileSync(file, 'utf8'));
  const at = name => { const index = header.indexOf(name); if (index < 0) throw new Error(`names.csv에 '${name}' 칸이 없습니다.`); return index; };
  const [name, candidate, verdict, official] = ['이름', '넓혀 본 이름', '확인 결과', '정식 이름'].map(at);
  const allowed = [...NATIONAL, ...DROPPED, '확인 못 함', ''];
  return new Map(rows.map(row => {
    const value = (row[verdict] || '').trim();
    if (!allowed.includes(value)) throw new Error(`'확인 결과' 값을 알 수 없습니다: ${value} (${row[name]}). 쓸 수 있는 값: ${allowed.filter(Boolean).join(', ')}`);
    return [nameKey(normalizeName, row[name], row[candidate] || ''), { verdict: value, official: (row[official] || '').trim() }];
  }));
}

function buildOutputs({ corpus, corpusHash, extractor, before = null, verdicts = null }) {
  const { normalizeName } = extractor;
  const after = measureRules(corpus, extractor, verdicts);
  const old = before ? measureRules(corpus, before) : null;
  const oldById = new Map((old?.rules || []).map(rule => [rule.lawId, rule]));
  const readable = after.rules.filter(rule => !rule.unreadable);
  const checkedName = x => verdicts?.get(nameKey(normalizeName, x.name, x.candidate)) || { verdict: '', official: '' };
  const lawKey = x => normalizeName(checkedName(x).official || x.name);
  const lawPair = x => `${x.ruleArticle}|${lawKey(x)}|${x.article}`;
  // 국가 법령이 아니라고 확인된 이름은 법령별 숫자에서 뺍니다.
  const countable = rule => rule.body.citations.filter(x => !DROPPED.has(checkedName(x).verdict));

  const rulesCsv = toCsv(['규정 번호', '규정명', '개정일', '구분(고치기 전)', '구분(고친 뒤)', '구분(이름 확인 후)', '부칙 구분(고친 뒤)', '인용 법령 수', '인용 조문 수', '못 읽은 인용 수', '부칙 못 나눔'],
    after.rules.map(rule => {
      const head = [rule.lawId, rule.title, rule.revisedAt, old ? classOf(oldById.get(rule.lawId), 'body', 'class') : '', classOf(rule, 'body', 'class'), verdicts ? classOf(rule, 'body', 'checkedClass') : ''];
      if (rule.unreadable) return [...head, UNREADABLE, '', '', '', ''];
      const citations = countable(rule);
      return [...head, rule.addenda.class, new Set(citations.map(lawKey)).size, new Set(citations.filter(x => x.article).map(lawPair)).size, rule.body.gaps.length, rule.unsplit ? '예' : ''];
    }));

  const laws = new Map(), names = new Map();
  for (const rule of readable) {
    for (const x of countable(rule)) {
      const { verdict, official } = checkedName(x);
      const law = laws.get(lawKey(x)) || { official: new Set(), spellings: new Set(), rules: new Set(), articleRules: new Set(), pairs: new Set(), verdicts: new Set() };
      law.spellings.add(x.name); law.rules.add(rule.lawId); law.verdicts.add(verdict || (x.shaped ? '' : '확인 필요'));
      if (official) law.official.add(official);
      if (x.article) { law.articleRules.add(rule.lawId); law.pairs.add(`${rule.lawId}|${lawPair(x)}`); }
      laws.set(lawKey(x), law);
    }
    for (const x of [...rule.body.citations, ...rule.addenda.citations]) {
      const key = nameKey(normalizeName, x.name, x.candidate);
      const entry = names.get(key) || { spellings: new Set(), candidate: x.candidate, rules: new Set(), ...checkedName(x) };
      entry.spellings.add(x.name); entry.rules.add(rule.lawId);
      names.set(key, entry);
    }
  }
  const first = set => [...set].sort(byText)[0];
  const lawRows = [...laws.values()].map(x => ({ name: first(x.official) || first(x.spellings), rules: x.rules.size, articleRules: x.articleRules.size, pairs: x.pairs.size, verdict: [...x.verdicts].filter(Boolean).sort(byText).join('/') }))
    .sort((a, b) => b.rules - a.rules || b.pairs - a.pairs || byText(a.name, b.name));
  const lawsCsv = toCsv(['법령명', '인용 규정 수', '조문까지 적은 규정 수', '인용 조문 수', '이름 확인'], lawRows.map(x => [x.name, x.rules, x.articleRules, x.pairs, x.verdict]));
  const namesCsv = toCsv(['이름', '넓혀 본 이름', '나온 규정 수', '나온 규정 번호', '확인 결과', '정식 이름'],
    [...names.values()].map(x => [first(x.spellings), x.candidate, x.rules.size, [...x.rules].sort((a, b) => a - b).join(' '), x.verdict, x.official]).sort((a, b) => byText(a[0], b[0]) || byText(a[1], b[1])));

  const gapRows = readable.flatMap(rule => ['body', 'addenda'].flatMap(part => rule[part].gaps.map(x => [rule.lawId, rule.title, x.ruleArticle, x.text, x.reason, x.citationText])));
  const gapsCsv = toCsv(['규정 번호', '규정명', '규정 조문', '못 읽은 표현', '이유', '원문'], gapRows);

  const field = verdicts ? 'checkedClass' : 'class';
  const accepted = after.byVerdict || (x => x.shaped);
  const cited = new Map();
  for (const rule of readable) for (const x of rule.body.citations) {
    if (!x.article || accepted(x) !== true) continue;
    const id = `${rule.lawId}|${x.ruleArticle}|${x.name}|${x.article}`;
    if (!cited.has(id)) cited.set(id, ['인용', rule.lawId, rule.title, x.ruleArticle, x.name, x.article, x.text, '']);
  }
  const pick = (entries, size) => entries.map(([id, row]) => [sha(id), row]).sort((a, b) => byText(a[0], b[0])).slice(0, size).map(x => x[1]);
  const quiet = readable.filter(rule => [UNNAMED, NONE].includes(rule.body[field])).map(rule => [String(rule.lawId), ['인용 없는 규정', rule.lawId, rule.title, '', '', '', rule.body[field], '']]);
  const samplesCsv = toCsv(['표본', '규정 번호', '규정명', '규정 조문', '법령명', '법령 조문', '원문 또는 구분', '눈으로 확인한 결과'], [...pick([...cited], SAMPLE.references), ...pick(quiet, SAMPLE.rules)]);

  const total = after.rules.length;
  const counts = { before: old ? tally(old.rules, 'class') : null, after: tally(after.rules, 'class'), checked: verdicts ? tally(after.rules, 'checkedClass') : null };
  for (const count of Object.values(counts)) if (count && Object.values(count).reduce((a, b) => a + b, 0) !== total) throw new Error('구분별 합계가 전체 규정 수와 다릅니다.');
  const head = counts.checked || counts.after;
  const pairs = (rules, counted = x => x.shaped, key = pairKey) => rules.filter(rule => !rule.unreadable).reduce((sum, rule) => sum + new Set(rule.body.citations.filter(x => x.article && counted(x) === true).map(key)).size, 0);
  const show = (count, name) => (!count ? '-' : name === GAP && count === counts.before ? '해당 없음' : count[name]);
  const finance = FINANCE_LAWS.map(name => { const row = lawRows.find(x => normalizeName(x.name) === normalizeName(name)); return `| ${name} | ${row?.rules || 0} | ${row?.articleRules || 0} | ${row?.pairs || 0} |`; });
  const unsplit = readable.filter(rule => rule.unsplit);
  const unchecked = [...names.values()].filter(x => !x.verdict || x.verdict === '확인 못 함').length;
  const table = title => `| ${title} | 인용 규정 | 조문까지 적은 규정 | 인용 조문 |\n|---|---:|---:|---:|`;
  const summary = `# 동국규정 법령 인용 측정 결과

결론: ${total}개 중 **${head[ARTICLE]}개(${(head[ARTICLE] / total * 100).toFixed(1)}%)**가 국가 법령을 조문까지 인용한다. (본문 기준, 고친 뒤, ${counts.checked ? '이름 확인 후' : '이름 확인 전'})

| 구분 | 고치기 전 | 고친 뒤 | 이름 확인 후 |
|---|---:|---:|---:|
${CLASSES.map(name => `| ${name} | ${show(counts.before, name)} | ${show(counts.after, name)} | ${show(counts.checked, name)} |`).join('\n')}

- 규정 조문과 법령 조문의 연결: ${old ? `${pairs(old.rules)}개 → ` : ''}${pairs(after.rules)}개 (이름 확인 전)${verdicts ? `, 이름 확인 후 ${pairs(after.rules, after.byVerdict, lawPair)}개` : ''}
- 못 읽었거나 확인이 덜 된 인용: ${gapRows.length}건 (\`gaps.csv\`)

${table('많이 인용된 법령')}
${lawRows.slice(0, 10).map(x => `| ${x.name} | ${x.rules} | ${x.articleRules} | ${x.pairs} |`).join('\n') || '| 없음 | 0 | 0 | 0 |'}

${table('재무 업무 법령')}
${finance.join('\n')}

## 세지 못한 것

- 별표·서식: 색인에 없음
- 읽지 못한 규정: ${head[UNREADABLE]}개
- 이름을 확인하지 않은 법령명: ${unchecked}개 (\`names.csv\`의 '확인 결과'가 비었거나 '확인 못 함')
- 부칙을 나누지 못한 규정: ${unsplit.length}개${unsplit.length ? ` (${unsplit.map(x => `${x.title} ${x.lawId}`).join(', ')})` : ''}

## 자료

- 색인 생성: ${corpus.builtAt || '미상'} / 규정 ${corpus.rules.length}개 / 실패 ${(corpus.failed || []).length}개 / contentVersion ${corpus.contentVersion ?? '미상'}
- 색인 sha256: \`${corpusHash}\`
- 표본: \`samples.csv\`의 인용 ${Math.min(cited.size, SAMPLE.references)}건과 인용 없는 규정 ${Math.min(quiet.length, SAMPLE.rules)}개를 원문과 대조한다. 표본으로 전체 오류율을 단정하지 않는다.
`;
  return { counts, total, files: { 'summary.md': summary, 'rules.csv': rulesCsv, 'laws.csv': lawsCsv, 'names.csv': namesCsv, 'gaps.csv': gapsCsv, 'samples.csv': samplesCsv } };
}

function parseArgs(argv) {
  const options = { references: path.join(__dirname, '..', 'src', 'references.js') };
  for (let i = 0; i < argv.length; i++) {
    const key = /^--(corpus|references|before|names|out)$/.exec(argv[i])?.[1];
    if (!key || argv[i + 1] === undefined) throw new Error(`알 수 없거나 값이 없는 옵션: ${argv[i]}`);
    options[key] = argv[++i];
  }
  if (!options.corpus || !options.out) throw new Error('--corpus와 --out이 필요합니다.');
  return options;
}

function main(argv) {
  const options = parseArgs(argv);
  const raw = fs.readFileSync(options.corpus);
  const corpus = JSON.parse(raw);
  if (corpus?.version !== 1 || !Array.isArray(corpus.rules)) throw new Error('전문 색인 파일(corpus-v1.json)이 아닙니다.');
  const extractor = require(path.resolve(options.references));
  const before = options.before ? require(path.resolve(options.before)) : null;
  const verdicts = options.names ? loadVerdicts(options.names, extractor.normalizeName) : null;
  const { files } = buildOutputs({ corpus, corpusHash: sha(raw), extractor, before, verdicts });
  const existing = Object.keys(files).filter(name => fs.existsSync(path.join(options.out, name)));
  if (existing.length) throw new Error(`이미 있는 파일은 덮어쓰지 않습니다: ${existing.join(', ')}. 새 폴더를 지정하세요.`);
  fs.mkdirSync(options.out, { recursive: true });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(options.out, name), text);
  console.log(files['summary.md'].split('\n').slice(2, 13).join('\n'));
}

if (require.main === module) {
  try { main(process.argv.slice(2)); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { CLASSES, buildOutputs, loadVerdicts, parseCsv, splitRule };

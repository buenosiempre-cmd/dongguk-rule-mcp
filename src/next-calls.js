'use strict';

// 한 도구의 결과에서 다음에 부를 만한 도구를, 그대로 넣을 수 있는 인수와 함께 고른다.
// 이 답에 없는 근거가 다른 도구에 있을 때만 적는다. 같은 조회를 되풀이하는 제안은 하지 않는다.
const { taskWords, parseWon } = require('./approval-authority.js');

const MAX_CALLS = 2;
const APPROVAL_QUESTION = /전결|결재\s*권|결재선|(?:누가|누구|어디까지|어느\s*선)[^.?!\n]{0,20}(?:승인|결재|허가)|(?:승인|결재)[^.?!\n]{0,12}(?:누가|누구)/;
const LAW_QUESTION = /상위\s*법|근거\s*법|국가\s*법|법령|법률/;
const MONEY = /\d[\d,.]*(?:\s*[억만천백십]+\s*(?:\d[\d,.]*\s*[만천백십]*)?)?\s*원|\d[\d,.]*\s*(?:억|[천백십]?만)(?=\s|$)/g;
const clean = args => Object.fromEntries(Object.entries(args).filter(([, value]) => value !== undefined && value !== null && value !== ''));
const next = (tool, args, reason) => ({ tool, arguments: clean(args), reason });
const text = value => typeof value === 'string' ? value.trim() : '';

// 규정 자체의 조문이나 대결을 묻는 말은 별표의 전결권자를 묻는 것이 아니다.
const ABOUT_RULE = /제\s*\d+\s*조|위임전결\s*규정|대결|부재/;

function approvalArguments(question) {
  if (ABOUT_RULE.test(question)) return null;
  const amounts = question.match(MONEY) || [];
  const task = taskWords(question.replace(MONEY, ' ')).join(' ');
  if (!task) return null;
  // 금액이 둘 이상이면 어느 것이 결재 금액인지 고르지 않는다.
  // '2천만원 초과'를 2천만원으로 넣으면 아래 구간이 나온다. 인원수도 금액이 아니다.
  const after = amounts.length === 1 ? question.slice(question.indexOf(amounts[0]) + amounts[0].length) : '';
  const exact = !/^\s*(?:원\s*)?[을를이]?\s*(?:초과|넘|이상|미만|명|개|건|부|점)/.test(after);
  const amount = amounts.length === 1 && exact && parseWon(amounts[0].trim()) ? amounts[0].trim() : undefined;
  const organization = /산학협력단/.test(question) ? 'iacf' : /WISE|와이즈|경주\s*캠퍼스/i.test(question) ? 'wise' : undefined;
  return { task, amount, organization };
}

const RULES = {
  lookup_dongguk_rule(args, data) {
    const question = text(args.query), rule = data.rules?.[0], out = [];
    const past = rule && rule.latestHistoryId && rule.latestHistoryId !== rule.historyId;
    if (!past && APPROVAL_QUESTION.test(question)) {
      const wanted = approvalArguments(question);
      if (wanted) out.push(next('find_approval_authority', wanted, '전결권자는 위임전결규정 별표의 금액 구간에서 정해집니다.'));
    }
    if (past) out.push(next('compare_rule_versions', { law_id: rule.lawId, from_history_id: rule.historyId }, '지난 판을 조회했습니다. 그 뒤 현행까지 바뀐 조문·별표를 봅니다.'));
    if (rule && LAW_QUESTION.test(question)) out.push(next('get_rule_upper_laws', { law_id: rule.lawId }, '이 규정이 인용한 국가 법령이 지금도 맞는지 대조합니다.'));
    return out;
  },
  find_approval_authority(args, data) {
    if (args.history_id) return [];
    const words = taskWords(text(args.task).slice(0, 200));
    if (!words.length) return [];
    const place = { wise: 'WISE캠퍼스 ', iacf: '산학협력단 ' }[data.query?.organization] || '';
    return [next('lookup_dongguk_rule', { query: `${place}${words.join(' ')} 절차와 제출 서류`, keywords: words.join(', ') },
      data.matches?.length || data.commonMatched ? '전결표에는 절차·증빙·한도가 없습니다. 해당 업무의 규정 조문을 봅니다.' : '전결표에 이 업무가 없습니다. 업무를 정한 규정을 먼저 찾습니다.')];
  },
  search_rule(args, data) {
    if (data.rules?.length !== 1 || data.nextOffset) return [];
    return [next('get_rule_toc', { law_id: data.rules[0].lawId }, '제목이 맞는 규정이 하나입니다. 목차에서 볼 조문을 고릅니다.')];
  },
  list_rule_history(args, data) {
    const [latest, previous] = data.history || [];
    return latest && previous ? [next('compare_rule_versions', { law_id: data.lawId, from_history_id: previous.historyId, to_history_id: latest.historyId }, '가장 최근 개정에서 바뀐 내용을 봅니다.')] : [];
  },
  check_rule_updates(args, data) {
    const changed = (data.results || []).filter(item => item.status === 'changed').map(item =>
      next('compare_rule_versions', { law_id: item.lawId, from_history_id: item.previousHistoryId, to_history_id: item.currentHistoryId }, `${item.title}에서 바뀐 내용을 봅니다.`));
    const recent = data.results?.length ? [] : (data.recent?.rules || []).slice(0, 1).map(rule =>
      next('compare_rule_versions', { law_id: rule.lawId }, `${rule.title}의 최근 개정 내용입니다. 다른 규정은 law_id만 바꾸면 직전 판과 비교합니다.`));
    return [...changed, ...recent];
  },
  compare_rule_versions(args, data) {
    // 번호가 옮겨졌을 때 다른 규정의 인용이 어긋난다.
    const moved = (data.changes || []).some(change => !/^부칙/.test(change.key || '') && (change.status !== 'changed' || change.headingChanged));
    return moved ? [next('check_citation_drift', { law_id: data.lawId, direction: 'incoming' }, '조문이 생기거나 없어지거나 제목이 바뀌었습니다. 이 규정을 번호로 인용한 다른 규정을 점검합니다.')] : [];
  },
  check_citation_drift(args, data) {
    const found = data.findings?.[0];
    return found ? [next('get_rule_content', { law_id: found.target.lawId, article: found.movedTo || (found.currentTitle ? found.target.article : undefined) }, '인용된 규정의 지금 조문을 확인합니다.')].filter(call => call.arguments.article) : [];
  },
  get_rule_references(args, data) {
    const out = [], lawId = data.source?.lawId;
    if (data.externalLaws?.length && !args.include_law_text && !args.history_id) out.push(next('get_rule_upper_laws', { law_id: lawId, article: args.article, include_text: true }, '인용한 국가 법령의 현행 조문과 나란히 봅니다.'));
    if (data.counts?.incoming > 0) out.push(next('check_citation_drift', { law_id: lawId, direction: 'incoming' }, '이 규정을 인용한 곳의 조문 번호가 지금도 맞는지 봅니다.'));
    return out;
  },
  verify_rule_citations(args, data) {
    const out = [];
    const missing = (data.citations || []).find(item => ['NOT_FOUND', 'HANG_NOT_FOUND'].includes(item.status) && item.rule?.lawId);
    if (missing) out.push(next('get_rule_toc', { law_id: missing.rule.lawId }, '없는 조문을 인용했습니다. 목차에서 맞는 조문을 찾습니다.'));
    const sentence = String(args.text || '').split(/(?<=[.。!?])\s+|\n/).find(line => line.match(MONEY));
    if (sentence) out.push(next('lookup_dongguk_rule', { query: sentence.trim().slice(0, 200) }, '이 점검은 조문이 있는지만 봅니다. 본문에 적은 금액이 맞는지는 따로 확인합니다.'));
    return out;
  },
  compare_university_topic(args, data) {
    const schools = (data.rows || []).filter(row => row.status === 'quoted' && row.university !== 'dongguk').slice(0, 3).map(row => row.university);
    return schools.length && data.source !== 'precomputed_index' ? [next('compare_university_rules', { topic: data.topic, universities: schools }, '조문 전문을 나란히 봅니다. 대학은 바꿔 넣을 수 있습니다.')] : [];
  },
};

// 실패했을 때 이어 갈 길. 규정 번호를 몰라 막힌 경우만 다룬다.
function afterFailure(tool, args, error) {
  if (error?.code !== 'NOT_FOUND') return [];
  if (tool === 'search_rule' && text(args.keyword) && !args.offset) return [next('lookup_dongguk_rule', { query: `${text(args.keyword)} 기준은?` }, '제목에 없는 말도 규정 본문에서 찾습니다.')];
  if (tool === 'get_rule_content' && args.law_id && args.article) return [next('get_rule_toc', { law_id: args.law_id, history_id: args.history_id }, '이 규정에 있는 조문을 확인합니다.')];
  return [];
}

function nextCalls(tool, args = {}, content = {}) {
  let calls;
  try { calls = content.ok ? RULES[tool]?.(args, content.data || {}) || [] : afterFailure(tool, args, content.error); }
  // 제안을 만들지 못해도 답은 그대로 내보낸다.
  catch { return []; }
  const seen = new Set();
  return calls.filter(call => { const key = JSON.stringify([call.tool, call.arguments]); return !seen.has(key) && seen.add(key); }).slice(0, MAX_CALLS);
}

function formatNextCalls(calls) {
  return calls.length ? `\n\n### 이어서 확인할 것\n${calls.map(call => `- ${call.tool} ${JSON.stringify(call.arguments)} — ${call.reason}`).join('\n')}` : '';
}

const ROUTING_GUIDE = [
  '도구 고르는 순서:',
  '- 규정 내용 질문은 lookup_dongguk_rule부터 부른다. query에 질문을 그대로, keywords에 규정 용어를 넣는다.',
  '- 누가 전결·승인하는지는 find_approval_authority. 절차·증빙까지 물으면 lookup_dongguk_rule을 이어서 부른다.',
  '- 지난 날짜 기준은 lookup_dongguk_rule의 as_of. 그때와 지금의 차이는 applicable_rule이나 compare_rule_versions.',
  '- 최근 무엇이 바뀌었는지는 check_rule_updates → compare_rule_versions(law_id만 넣으면 직전 판과 비교) → check_citation_drift(그 규정을 인용한 다른 규정).',
  '- 기안문 점검은 verify_rule_citations로 조문을 확인하고, 금액과 조건은 lookup_dongguk_rule, 전결권자는 find_approval_authority로 확인한다.',
  '- 국가 법령과의 대조는 get_rule_upper_laws. 타대학은 전체를 훑을 때 compare_university_topic, 몇 곳의 조문을 볼 때 compare_university_rules.',
  '- 응답에 nextCalls가 있고 질문에 아직 답하지 못한 부분이 있으면 그 인수를 그대로 쓴다. 이미 답이 됐으면 부르지 않는다.',
  '- 답에는 규정명·조문·개정일을 적는다. partial은 확인을 마치지 못했다는 뜻이고, 찾지 못한 것은 규정이 없다는 뜻이 아니다.',
].join('\n');

module.exports = { nextCalls, formatNextCalls, approvalArguments, ROUTING_GUIDE };

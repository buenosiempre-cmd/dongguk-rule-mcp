'use strict';

const { extractEnforcementDates, parseDateLoose } = require('./timeline');
const { appendixHeading } = require('./appendices');
const kstDate = (now = new Date()) => new Date(now.getTime() + 9 * 3600000).toISOString().slice(0, 10);

// Date extraction stays in timeline.js. Attribution is intentionally narrower:
// only an unqualified, whole-rule declaration in this revision's last addendum.
function editionEnforcement(markdown, revisedAt) {
  const lines = String(markdown || '').split('\n');
  const annex = lines.findIndex(line=>appendixHeading(line));
  const source = (annex<0?lines:lines.slice(0,annex)).join('\n');
  const heads = [...source.matchAll(/^(?:#{1,3}[ \t]*)?부[ \t]*칙(?:[ \t]*[(（<〈\[][^\n)）>〉\]]*[)）>〉\]])?[ \t]*$/gm)];
  if (!heads.length) return null;
  const head = heads.at(-1);
  const section = source.slice(head.index);
  const dates = extractEnforcementDates(section).map(d => d.iso);
  if (!dates.length) return null;
  const label = head[0].match(/[(（<〈\[]\s*([^\n)）>〉\]]+)[)）>〉\]]/);
  const revision = label && parseDateLoose(label[1].replace(/\s*(?:개정|제정)\s*$/, ''));
  const body = section.slice(head[0].length).trim();
  // Remove only the commencement heading and a paragraph label. Any other
  // text (exceptions, article-specific dates, quotations, transitions) is review.
  const declaration = body.replace(/^\s*(?:#{1,3}\s*)?(?:제\s*1\s*조\s*)?[（(]시행일[）)]\s*/, '')
    .replace(/^[①]\s*/, '').replace(/\s+/g, '');
  const general = /^(?:이|본)?(?:개정|제정)?(?:규정|지침|규칙|시행세칙|세칙|내규|학칙|정관|규약|요령|기준)(?:은|는)\d{4}[년.\-/]\d{1,2}[월.\-/]\d{1,2}일?\.?(?:부터|에)?시행(?:한다|함)[.。]?$/.test(declaration);
  const certain = !!revision && dates.length === 1 && general && revision.iso === parseDateLoose(revisedAt)?.iso;
  return { dates, effectiveAt: certain ? dates[0] : null, evidence: section.trim(), certain };
}

function enforcementTextComplete(original) {
  const coverage = original?.structure?.coverage;
  return !!(coverage?.status === 'covered' && coverage.rawAudit === 'checked'
    && !coverage.diagnosticsTotal && !coverage.diagnostics?.length
    && !coverage.counts?.images && !original.structure.images?.length
    && !/\[그림(?: SHA-256|:)/.test(original.markdown || ''));
}

function futureEditionNotice({ markdown, lawId, historyId, revisedAt, textComplete = false, now = new Date() }) {
  const assessment = editionEnforcement(markdown, revisedAt);
  const checkedAt = kstDate(now);
  if (!assessment || !assessment.dates.some(d => d > checkedAt)) return null;
  const certain = assessment.certain && textComplete;
  return {
    textComplete,
    status: certain ? 'not_yet_effective' : 'requires_review',
    lawId, historyId, revisedAt: revisedAt || '', checkedAt, timeZone: 'Asia/Seoul',
    effectiveAt: certain ? assessment.effectiveAt : null, dates: assessment.dates,
    evidence: assessment.evidence.slice(0,2000),
    previousEdition: null,
    historyLookup: { tool: 'list_rule_history', arguments: { law_id: lawId } },
    message: certain
      ? `추출된 부칙에 적힌 이 판본의 시행일은 ${assessment.effectiveAt}로, 조회일(${checkedAt}, KST) 뒤입니다.`
      : `추출된 부칙에 조회일(${checkedAt}, KST) 뒤의 시행일이 있습니다. 본문 완전성·판본 전체 시행일·조문별 예외는 확인 필요합니다.`,
  };
}

function formatFutureEditionNotices(notices) {
  return notices.length ? notices.map(n => {
    const previous = n.previousEdition;
    const next = previous
      ? `직전 판본은 HISTORY_ID ${previous.historyId}입니다. 시행 여부는 확인 필요합니다. ${JSON.stringify(previous.lookup)}`
      : `지금 시행 중인 판본은 연혁과 부칙에서 확인하세요. ${JSON.stringify(n.historyLookup)}`;
    return `> ⚠ [${n.status === 'not_yet_effective' ? '시행 전 판본' : '시행일 확인 필요'}: LAW_ID ${n.lawId} / HISTORY_ID ${n.historyId}] ${n.message} ${next}`;
  }).join('\n') + '\n\n' : '';
}

module.exports = { enforcementTextComplete, kstDate, editionEnforcement, futureEditionNotice, formatFutureEditionNotices };

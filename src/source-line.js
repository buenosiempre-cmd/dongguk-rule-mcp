'use strict';
// Answers that carry the original page only in structuredContent lose it in clients
// that show the model the text alone. Add the link to the text when it is missing.
const FULLVIEW_URL = 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv';

const MAX_LINES = 10;
const ruleUrl = (lawId, historyId) => `${FULLVIEW_URL}?SEQ=${lawId}${historyId ? `&SEQ_HISTORY=${historyId}` : ''}`;
const isRulePage = url => typeof url === 'string' && url.startsWith(FULLVIEW_URL);

function candidates(data) {
  const source = data?.source || {};
  const out = [];
  if (isRulePage(source.fromUrl)) out.push(['원문(비교 시작)', source.fromUrl]);
  if (isRulePage(source.toUrl)) out.push(['원문(비교 종료)', source.toUrl]);
  const direct = [source.sourceUrl, source.url, data?.sourceUrl].find(isRulePage);
  if (direct) out.push(['원문', direct]);
  // A citation check covers several rules; each confirmed one gets its own page.
  if (Array.isArray(data?.citations) && Array.isArray(data?.rules)) {
    for (const rule of data.rules) if (rule?.status === 'ok' && rule.lawId) out.push([`원문(${rule.title})`, ruleUrl(rule.lawId, rule.historyId)]);
  }
  return out;
}

function sourceLines(data, text) {
  const body = String(text || '');
  // A link that is only the start of a longer one already in the text is not the same page.
  const shown = url => body.split(url).slice(1).some(rest => !/^[0-9&]/.test(rest));
  const seen = new Set();
  return candidates(data)
    .filter(([, url]) => !shown(url) && !seen.has(url) && seen.add(url))
    .slice(0, MAX_LINES)
    .map(([label, url]) => `${label}: ${url}`);
}

module.exports = { sourceLines };

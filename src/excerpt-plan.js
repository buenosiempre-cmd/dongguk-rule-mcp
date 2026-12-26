'use strict';

// How much of each candidate rule a question is answered with. One policy for all candidates:
// show little where the evidence agrees and more where it does not.
//
// Evidence comes from two independent readings of the question, its words and its meaning
// (corpus.js). Without the meaning (no model, a past revision) nothing is shortened: every
// candidate keeps the fixed number of articles it had before.

// [least, most] articles of the first, second and third candidate.
const RANGE = [[4, 6], [1, 4], [1, 3]];
// An article scoring at least this share of the rule's best article is still a possible answer.
const ARTICLE_SHARE = 0.65;
// Without the meaning: the first candidate gets one article more than the others.
const FIXED = [4, 3, 3];
// The whole main body instead of a choice of articles, when it is no longer than this.
const WHOLE_BODY = [2000, 1200, 800];
// The second and third candidate are read only when they score at least this share of the first.
const CANDIDATE_SHARE = [1, 0.4, 0.5];

const at = (list, position) => list[Math.min(position, list.length - 1)];

// Articles of one candidate, best first. `limit` is a number the caller asked for: it is then
// exact, whatever the evidence says, so a larger number never shows less than a smaller one.
function planArticles(hit, position, { limit = null } = {}) {
  const articles = hit.priorityArticles || [];
  if (limit) return articles.slice(0, limit);
  const shares = hit.articleShares;
  if (!shares) return articles.slice(0, at(FIXED, position));
  const [least, most] = at(RANGE, position);
  return articles.slice(0, most).filter((article, i) => i < least || (shares[article] ?? 0) >= ARTICLE_SHARE);
}

// How many of the leading candidates to read. The rest stay in the answer by name.
function planCandidates(hits, { most, keep = () => false }) {
  const read = hits.slice(0, most);
  while (read.length > 1) {
    const last = read.at(-1), position = read.length - 1;
    if (keep(last) || last.order >= read[0].order * at(CANDIDATE_SHARE, position)) break;
    read.pop();
  }
  return read.length;
}

const wholeBodyChars = (position, shortened) => shortened ? at(WHOLE_BODY, position) : WHOLE_BODY[0];

// An annex is shown with the first candidate only: further down it is long and seldom the answer.
// A delegation rule (위임전결규정) is the exception when the question asks who decides. Its articles
// only say that the table applies, so without the table that candidate answers nothing.
const ASKS_WHO_DECIDES = /전결|결재/;
const annexPlan = (position, question, title) =>
  !position || (ASKS_WHO_DECIDES.test(question || '') && /전결/.test(title || '')) ? 'extra' : 'none';

module.exports = { planArticles, planCandidates, annexPlan, wholeBodyChars, ARTICLE_SHARE, CANDIDATE_SHARE, RANGE, FIXED };

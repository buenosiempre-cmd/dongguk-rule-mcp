'use strict';

// Reads a typed question for a request to compare universities: which
// universities it names, whether it asks about "other universities" in
// general, and what the subject is. From that it picks the comparison tool and
// its arguments. It only reads the question. It never calls the server.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.compare = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  // The keys are the server's (src/university-rules.js SOURCES). Two-letter
  // nicknames such as 연대, 고대, 이대 are left out on purpose: they also occur
  // inside ordinary words (연대책임, 이대로).
  const UNIVERSITIES = Object.freeze([
    { key: 'korea', name: '고려대학교', aliases: ['고려대학교', '고려대'] },
    { key: 'uos', name: '서울시립대학교', aliases: ['서울시립대학교', '서울시립대', '시립대학교', '시립대'] },
    { key: 'konkuk', name: '건국대학교', aliases: ['건국대학교', '건국대'] },
    { key: 'kookmin', name: '국민대학교', aliases: ['국민대학교', '국민대'] },
    { key: 'ssu', name: '숭실대학교', aliases: ['숭실대학교', '숭실대'] },
    { key: 'khu', name: '경희대학교', aliases: ['경희대학교', '경희대'] },
    { key: 'sookmyung', name: '숙명여자대학교', aliases: ['숙명여자대학교', '숙명여대', '숙명대'] },
    { key: 'kw', name: '광운대학교', aliases: ['광운대학교', '광운대'] },
    { key: 'mju', name: '명지대학교', aliases: ['명지대학교', '명지대'] },
    { key: 'sogang', name: '서강대학교', aliases: ['서강대학교', '서강대'] },
    { key: 'ewha', name: '이화여자대학교', aliases: ['이화여자대학교', '이화여대', '이화대'] },
    { key: 'snu', name: '서울대학교', aliases: ['서울대학교', '서울대'] },
    { key: 'yonsei', name: '연세대학교', aliases: ['연세대학교', '연세대'] },
    { key: 'cau', name: '중앙대학교', aliases: ['중앙대학교', '중앙대'] },
    { key: 'hongik', name: '홍익대학교', aliases: ['홍익대학교', '홍익대'] },
    { key: 'hanyang', name: '한양대학교', aliases: ['한양대학교', '한양대'] },
    { key: 'skku', name: '성균관대학교', aliases: ['성균관대학교', '성균관대'] },
    { key: 'sejong', name: '세종대학교', aliases: ['세종대학교', '세종대'] },
    { key: 'gachon', name: '가천대학교', aliases: ['가천대학교', '가천대'] },
  ]);
  const HOME = ['동국대학교', '동국대'];

  // "Other universities" without naming one.
  const ALL_OTHERS = /타\s?대학|타\s?학교|타교|다른\s*(?:대학|학교)|대학\s*별|학교\s*별|대학들|여러\s*대학/;

  // Subjects the server knows by a short name. `indexed` ones are answered
  // from the stored index of compare_university_topic, with amounts and
  // appendix rows; the rest have an article frame in compare_university_rules.
  const TOPICS = Object.freeze([
    { topic: '위임전결', words: ['위임전결', '전결'], indexed: true },
    { topic: '결재권한', words: ['결재권한', '결재권', '전결권'], indexed: true },
    { topic: '계약 금액', words: ['계약금액', '수의계약'], indexed: true },
    { topic: '여비', words: ['여비', '출장', '숙박비', '일비'] },
    { topic: '겸직', words: ['겸직'] },
    { topic: '연구비', words: ['연구비'] },
    { topic: '등록금 반환', words: ['등록금반환', '등록금환불'] },
    { topic: '퇴직급여', words: ['퇴직급여', '퇴직금'] },
    { topic: '근로장학', words: ['근로장학'] },
    { topic: '장학금', words: ['장학금', '장학'] },
    { topic: '법인카드', words: ['법인카드'] },
    { topic: '회의비', words: ['회의비'] },
    { topic: '구매', words: ['구매'] },
    { topic: '예산 전용', words: ['예산전용'] },
    { topic: '증빙', words: ['증빙'] },
  ]);

  const TOPIC_MAX = 100;
  const ARTICLE_TOOL_MAX = 5;

  const compact = text => String(text || '').replace(/\s+/g, '');

  function removeAll(text, words) {
    let out = text;
    for (const word of words) out = out.split(word).join(' ');
    return out;
  }

  // What is left of the question once the university names and the words that
  // only ask for a comparison are taken out.
  function restOf(text) {
    return String(text || '')
      .replace(ALL_OTHERS, ' ')
      .replace(/(?:을|를|과|와|랑|하고|이랑)?\s*(?:서로\s*)?비교\s*(?:해\s*줘요?|해\s*주세요|해\s*봐|해\s*줄래|해서|하면|해)?/g, ' ')
      .replace(/(?:^|\s)(?:와|과|랑|하고|이랑|및|그리고|,)(?=\s|$)/g, ' ')
      .replace(/[.?!,·]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      // A particle left behind by a removed name: "(연세대)의 전결 금액".
      .replace(/^(?:의|은|는|이|가|도|에서|에서는)\s+/, '');
  }

  function topicOf(text) {
    const squeezed = compact(text);
    let best = null;
    let length = 0;
    for (const entry of TOPICS) {
      for (const word of entry.words) {
        if (word.length > length && squeezed.includes(word)) { best = entry; length = word.length; }
      }
    }
    return best;
  }

  function detect(query) {
    const text = String(query || '').replace(/\s+/g, ' ').trim();
    let remaining = text;
    const found = [];
    // Longest names first, so 서울시립대 is not read as 서울… + 시립대.
    const all = UNIVERSITIES.flatMap(university => university.aliases.map(alias => ({ alias, university })))
      .sort((a, b) => b.alias.length - a.alias.length);
    for (const { alias, university } of all) {
      const at = remaining.indexOf(alias);
      if (at < 0) continue;
      if (!found.some(item => item.university.key === university.key)) found.push({ university, at: text.indexOf(alias) });
      remaining = remaining.split(alias).join(' ');
    }
    found.sort((a, b) => a.at - b.at);
    const others = ALL_OTHERS.test(text);
    const wanted = found.length > 0 || others;
    const rest = restOf(removeAll(remaining, HOME));
    const known = topicOf(rest);
    const topic = known ? known.topic : rest.slice(0, TOPIC_MAX);
    return {
      compare: wanted,
      universities: found.map(item => item.university.key),
      names: found.map(item => item.university.name),
      others,
      rest,
      topic,
      indexed: Boolean(known && known.indexed),
    };
  }

  // compare_university_rules lines up several articles per university, for up
  // to five named universities. compare_university_topic gives one grounded
  // row per university for any number of them, and amounts and appendix rows
  // for the indexed subjects.
  function plan(detection) {
    if (!detection || !detection.compare || !detection.topic) return null;
    const named = detection.universities;
    if (!detection.indexed && !detection.others && named.length >= 1 && named.length <= ARTICLE_TOOL_MAX) {
      return { tool: 'compare_university_rules', args: { topic: detection.topic, universities: named.slice(), max_articles: 3 } };
    }
    const args = { topic: detection.topic };
    if (named.length && !detection.others) args.universities = named.slice();
    return { tool: 'compare_university_topic', args };
  }

  // The tabs over a comparison: the whole list first, then one per university.
  function tabsFor(schools) {
    const list = Array.isArray(schools) ? schools : [];
    return [{ key: 'all', label: '전체 목록' }, ...list.map(school => ({ key: school.key, label: String(school.name || school.key).replace(/학교$/, ''), state: school.state }))];
  }

  // Whether a part of the result is shown under a tab. Parts are kept on the
  // page and only hidden, so an opened article stays opened when the tab
  // changes. `part` is { kind, key }:
  //   summary-all            the summary of every university
  //   summary-school, back   one university's summary and the way back
  //   school                 one university's card
  //   own                    the ordinary search in Dongguk's rules
  function visibleIn(tab, part) {
    if (tab === 'all') return part.kind === 'summary-all' || part.kind === 'school' || part.kind === 'own';
    if (part.kind === 'summary-all') return false;
    if (part.kind === 'own') return tab === 'dongguk';
    return part.key === tab;
  }

  return { UNIVERSITIES, TOPICS, ARTICLE_TOOL_MAX, detect, plan, topicOf, restOf, tabsFor, visibleIn };
});

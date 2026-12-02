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

  // "Other universities" without naming one. Not inside a longer word:
  // 단과대학별 and 기타대학 are about Dongguk's own colleges.
  const ALL_OTHERS = /(?<![가-힣])(?:타\s?대학|타\s?학교|타교|다른\s*(?:대학|학교)|대학\s*별|학교\s*별|대학들|여러\s*대학)/;
  // Those words also occur in questions about Dongguk's own rules ("타대학
  // 학점 인정", "대학별 학생회비"). Without a university's name they ask for a
  // comparison only together with a word that asks for one.
  //
  // 비교, 차이 and 대조 ask only as words of their own, with an ending such as
  // 해, 하면, 를, 가, 점 or 표, or with a word of asking written onto them:
  // 비교분석, 비교검토, 차이점알려줘, 비교바랍니다, 비교되나. Inside another word
  // they do not ask: 비교과, 비교법, 비교견적, 차이나는, 대조군. 로 follows only
  // 비교 ("비교로 보여줘"): "학점 차이로 인한" states a cause.
  const ASK_WORD = '(?:비교|차이|대조)(?:점?(?:분석|검토|조사|자료|현황|요청|부탁|바람|바랍|알려|좀|가능|되)[가-힣]*|(?:해|하|한|할|합|함|했)[가-힣]*|(?:요|까지|(?<=비교)로)(?![가-힣])|(?:점|표)?(?:을|를|이|가|은|는|도|만|의|와)?)(?![가-힣])';
  const ASKS_BY_WORD = new RegExp(`${ASK_WORD}|견주|견줘`);
  // "다른 대학은 회의비를 어떻게 정하나": the particle sets other universities
  // against Dongguk. A sentence that states something says so of its own
  // subject: "타대학은 학점교류 협정에 따라 인정한다" is a rule's text, not a question.
  const ASKS_BY_PARTICLE = new RegExp(`${ALL_OTHERS.source}(?:들)?(?:은|는|에서는|에선|도|의\\s*경우)(?![가-힣])`);
  const STATEMENT = /다[.!\s]*$/;

  // Particles that may follow a university's name, longer ones first. A name
  // followed by any other Hangul is part of another word: 고려대상, 세종대왕,
  // 서울대학교병원.
  const NAME_PARTICLES = ['에서는', '에서도', '에서', '에는', '이랑', '하고', '보다', '처럼', '와', '과', '랑', '의', '은', '는', '이', '가', '을', '를', '도', '만', '에', '및'];
  // Words that only ask and name no subject: "타대학은 어때?", "얼마야",
  // "그래?", "있어?". 몇 goes with the word it counts: "몇 학점이야".
  const ASKING = new RegExp('^(?:' + [
    '(?:어때|어떤|어떻|어떠|어떡|뭐|뭔|뭘|무엇|알려|보여|궁금|얼마)[가-힣]*',
    '좀|혹시|무슨|왜',
    '해|해요|하나|하나요|하니|하죠|하는지|하는가|하는가요|한다|합니다|합니까|할까|할까요|했어|했나|했나요|인가요|일까요',
    '돼|돼요|되나|되나요|되니|되는지|될까|될까요|됩니까',
    '그래|그래요|그런가|그런가요|그런지|그렇습니까',
    '있어|있어요|있나|있나요|있니|있는지|있을까|있을까요|있습니까',
    '없어|없어요|없나|없나요|없니|없는지|없을까|없을까요|없습니까',
    '줘|줘요|주나|주나요|줍니까',
  ].join('|') + ')$');
  const COUNTING = /^몇/;
  // Words that say how, not what: alone they name no subject either
  // ("타대학은 다르게 해?", "타대학도 마찬가지야?"). Beside a subject they stay
  // in it ("겸직 가능 여부").
  const NOT_A_NAME = /^(?:그렇게|이렇게|저렇게|마찬가지|똑같|같[아은나지]|다르|다른|달라|비슷|맞[아나는]|가능|아니|아닌|많이|조금)[가-힣]*$/;
  const TOPIC_MIN = 2;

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

  // What is left of the question once the university names and the words that
  // only ask for a comparison are taken out. 과 and 와 are taken as particles
  // only where a name was removed (a word left alone), never off the end of
  // a word: 전과, 학과, 연구성과 and 결과 stay whole.
  // 비교, 차이 and 대조 go out only where they are words of their own:
  // "비교과 프로그램" keeps its 비교.
  // The word about other universities with what hangs on it: 들, 생 (타교생:
  // students from elsewhere), a particle, 요. The first group is the word itself.
  const OTHERS_WORD = new RegExp(`(${ALL_OTHERS.source}(?:들|생(?=$|[^가-힣]|(?:은|는|이|가|을|를|의|도|만|에|과|와)(?:$|[^가-힣])))?)(?:(?:${NAME_PARTICLES.join('|')})요?(?![가-힣]))?`);
  const ASKED_WORD = new RegExp(`(?:(?<=[가-힣]{2})[을를])?\\s*(?:서로\\s*)?${ASK_WORD}(?:\\s*(?:해\\s*)?(?:줘요?|주세요|봐요?|줄래요?))?`, 'g');
  function restOf(text) {
    return String(text || '')
      .replace(OTHERS_WORD, ' ')
      .replace(ASKED_WORD, ' ')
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

  // Longest names first, so 서울시립대 is not read as 서울… + 시립대. Dongguk's
  // own name is found the same way and taken out, but it is no university to
  // compare with.
  const NAMES = [
    ...UNIVERSITIES.flatMap(university => university.aliases.map(alias => ({ alias, university }))),
    ...HOME.map(alias => ({ alias, university: null })),
  ].sort((a, b) => b.alias.length - a.alias.length);
  const isHangul = character => /[가-힣]/.test(character || '');

  // The names a question has, each with where it stands and where it ends
  // with its particle. A name is read only as a word of its own: nothing, a
  // particle, a character that is not Hangul, or another name next to it
  // ("서울대연세대"). 고려대상, 전국민대상 and 동서울대학교 name no listed university.
  function namesIn(text) {
    const taken = new Array(text.length).fill(false);
    let spots = [];
    for (const { alias, university } of NAMES) {
      for (let at = text.indexOf(alias); at >= 0; at = text.indexOf(alias, at + 1)) {
        const end = at + alias.length;
        if (taken.slice(at, end).some(Boolean)) continue;
        for (let index = at; index < end; index++) taken[index] = true;
        spots.push({ university, at, end, stop: end });
      }
    }
    // Names that lean on a name that turns out to be part of a word go with it.
    for (let before = -1; before !== spots.length;) {
      before = spots.length;
      const starts = new Set(spots.map(spot => spot.at));
      const free = index => index >= text.length || !isHangul(text[index]) || starts.has(index);
      for (const spot of spots) {
        const particle = NAME_PARTICLES.find(word => text.startsWith(word, spot.end) && free(spot.end + word.length));
        spot.stop = free(spot.end) ? spot.end : particle ? spot.end + particle.length : -1;
      }
      const stops = new Set(spots.map(spot => spot.stop));
      spots = spots.filter(spot => spot.stop >= 0 && (spot.at === 0 || !isHangul(text[spot.at - 1]) || stops.has(spot.at)));
    }
    // A particle is taken with the name: "서울대와 여비" leaves "여비".
    for (const spot of spots) {
      if (spot.stop !== spot.end) continue;
      const particle = NAME_PARTICLES.find(word => text.startsWith(word, spot.end) && !isHangul(text[spot.end + word.length]));
      if (particle) spot.stop = spot.end + particle.length;
    }
    return spots.sort((a, b) => a.at - b.at);
  }

  // The subject without the words that only ask: "여비 기준은 어때" → "여비
  // 기준은". What is left names a subject only when a word of two characters
  // or more is among it; otherwise there is none: "얼마 줘", "몇 학점이야".
  function subjectOf(rest) {
    const words = String(rest || '').split(' ').filter(Boolean);
    const kept = [];
    for (let index = 0; index < words.length; index++) {
      if (COUNTING.test(words[index])) {
        if (words[index] === '몇') index++;
        continue;
      }
      if (!ASKING.test(words[index])) kept.push(words[index]);
    }
    const names = word => !NOT_A_NAME.test(word) && word.replace(/[^가-힣A-Za-z0-9]/g, '').length >= TOPIC_MIN;
    return kept.some(names) ? kept.join(' ') : '';
  }

  // What to search Dongguk's rules for when the question as written finds
  // nothing: the same words without the one about other universities, which
  // Dongguk's rules seldom use ("타대학 교류학생 등록금 납부" → "교류학생 등록금
  // 납부"). Only where the rest names a subject, as for the button.
  function withoutOthers(detection, query) {
    if (!detection || !detection.offered || !detection.word) return null;
    if (compact(detection.topic).length < TOPIC_MIN || compact(detection.rest) === compact(query)) return null;
    return { query: detection.rest, word: detection.word };
  }

  // `compare` says the question asks for a comparison. `offered` says it only
  // mentions other universities ("타대학 학점 인정 기준"): the ordinary search
  // answers it, and the panel offers the comparison as a button.
  function detect(query) {
    const text = String(query || '').replace(/\s+/g, ' ').trim();
    const spans = namesIn(text);
    const found = [];
    for (const { university } of spans) if (university && !found.includes(university)) found.push(university);
    // Each name goes out together with its particle.
    let remaining = '';
    let from = 0;
    for (const span of spans) {
      remaining += `${text.slice(from, span.at)} `;
      from = span.stop;
    }
    remaining += text.slice(from);
    const word = OTHERS_WORD.exec(text);
    const others = Boolean(word);
    const asked = ASKS_BY_WORD.test(text) || (ASKS_BY_PARTICLE.test(text) && !STATEMENT.test(text));
    const rest = restOf(remaining);
    const known = topicOf(rest);
    const topic = known ? known.topic : subjectOf(rest).slice(0, TOPIC_MAX);
    return {
      compare: found.length > 0 || (others && asked),
      offered: found.length === 0 && others && !asked,
      universities: found.map(item => item.key),
      names: found.map(item => item.name),
      others,
      // The word about other universities as written, without its particle: "타대학", "타교생".
      word: word ? word[1].replace(/\s+/g, ' ') : '',
      rest,
      topic,
      indexed: Boolean(known && known.indexed),
    };
  }

  // compare_university_rules lines up several articles per university, for up
  // to five named universities. compare_university_topic gives one grounded
  // row per university for any number of them, and amounts and appendix rows
  // for the indexed subjects.
  // A subject shorter than two characters is no subject: the server is not called.
  function plan(detection) {
    if (!detection || !detection.compare || compact(detection.topic).length < TOPIC_MIN) return null;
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

  return { UNIVERSITIES, TOPICS, ARTICLE_TOOL_MAX, TOPIC_MIN, detect, plan, topicOf, restOf, withoutOthers, tabsFor, visibleIn };
});

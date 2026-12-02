'use strict';

// Reads a typed question for what it asks the rule server to do, and names
// the server tool for it. The public server has sixteen tools; INTENTS is the
// table that says which words lead to which tool. This file only reads the
// question. A comparison with other universities is read by lib/compare.js,
// and a question that matches nothing here goes to the ordinary search.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.intent = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const ARTICLE = /제\s*(\d+)\s*조(?:\s*의\s*(\d+))?/;
  const DATE = /(\d{4})\s*(?:[.\-/]|년)\s*(\d{1,2})\s*(?:[.\-/]|월)\s*(\d{1,2})\s*일?\.?/;
  // Endings of the rule titles in the catalogue (all but two research-institute names).
  const RULE_NAME = /(?:규정|세칙|규칙|정관|학칙|지침|내규|요령|요강|규약|준칙|회칙|수칙|강령)$/;
  const CITATION = /[「『][^」』]{2,40}[」』]\s*제\s*\d+\s*조/g;
  // A pasted sentence is not a request for a tool. Only a short question is
  // read for one; a longer text goes to the ordinary search.
  const MAX_QUESTION = 120;

  // Checked from the top; the first whose words occur wins.
  //   rule: true      the tool works on one rule, which is found first. It is
  //                   chosen only when what is left of the question is a rule's
  //                   name, or nothing ("상위법령 알려줘": the panel asks which rule).
  //                   Words such as 변경 사항, 관계 법령 and 연혁 are common in
  //                   ordinary sentences, so they alone do not choose a tool.
  //   rule: 'maybe'   it does when the question names a rule
  //   strict          only when a rule's name is left, never for nothing
  //   date            only when the question has a date
  //   rest            only when something is left to search for
  const INTENTS = Object.freeze([
    { id: 'verify', tool: 'verify_rule_citations', label: '인용 점검', rule: false,
      example: '인용 점검: 「여비규정」 제7조에 따라 지급한다',
      words: /인용\s*(?:을\s*|이\s*)?(?:점검|검증|확인|맞)[가-힣]*|(?:기안문|품의서?|공문)(?:을|를|의)?\s*(?:인용\s*)?(?:점검|검증|검토)[가-힣]*/ },
    { id: 'upper', tool: 'get_rule_upper_laws', label: '상위 법령', rule: true,
      example: '재무회계규정의 상위법령은 뭐야',
      words: /(?:상위|근거|위임|관련|관계)\s*(?:법령|법률|법규|법(?=[은는이가을를도]?(?:\s|[?.!]|$)))|근거가?\s*되는\s*(?:법령|법률|법)|모법/ },
    { id: 'references', tool: 'get_rule_references', label: '인용 관계', rule: true,
      example: '재무회계규정을 인용하는 규정',
      words: /인용\s*관계|(?:인용|참조)\s*(?:하는|한|된|되는|하고)[가-힣]*|어디(?:서|에서)\s*(?:인용|참조)[가-힣]*/ },
    { id: 'versions', tool: 'compare_rule_versions', label: '개정 전후 비교', rule: true,
      example: '여비규정 개정 전후 비교',
      words: /(?:(?:최근|이번|마지막|직전)\s*)?개정\s*(?:전\s*후|내용|사항|대비)[가-힣]*(?:\s*비교[가-힣]*)?|신\s*구\s*(?:조문\s*)?(?:대비|대조|비교)[가-힣]*|전\s*후\s*비교[가-힣]*|(?:뭐|무엇|뭣|어디)(?:가|이)?\s*(?:바뀌|바뀐|달라|변경|개정)[가-힣]*|(?:달라진|바뀐|변경된|개정된)\s*(?:점|내용|것|부분|조문)[가-힣]*|변경\s*(?:내용|사항)[가-힣]*/ },
    { id: 'history', tool: 'list_rule_history', label: '개정 연혁', rule: true,
      example: '여비규정 개정 연혁',
      words: /개정\s*(?:이력|연혁|내역|기록)[가-힣]*|연혁[가-힣]*|언제\s*(?:개정|바뀌|바뀐|제정)[가-힣]*|몇\s*(?:번|차례|회)\s*개정[가-힣]*/ },
    { id: 'applicable', tool: 'applicable_rule', label: '기준일 규정', rule: true, date: true,
      example: '2025년 3월 1일 당시 여비규정',
      words: /당시[가-힣]*|기준일[가-힣]*|시점[가-힣]*|그\s*때[가-힣]*|(?:적용|시행)\s*(?:되던|됐던|되었던|되는|하던|중이던|된)[가-힣]*|기준(?:으로)?(?=\s|$)|현재(?=\s|$)/ },
    { id: 'updates', tool: 'check_rule_updates', label: '개정 여부 점검', rule: 'maybe',
      example: '2026-11-01 이후 개정된 규정',
      words: /(?:최근|요즘|새로)\s*(?:에\s*)?(?:개정|바뀐|바뀌|변경)[가-힣]*|개정\s*(?:됐|되었|된|여부|됨)[가-힣]*|최신(?:본)?\s*(?:인지|이야|인가|맞)[가-힣]*|이후\s*(?:에\s*)?(?:개정|바뀐|변경)[가-힣]*/ },
    { id: 'toc', tool: 'get_rule_toc', label: '목차', rule: true,
      example: '여비규정 목차',
      words: /목차[가-힣]*|조문\s*(?:목록|구성)[가-힣]*|몇\s*조\s*까지[가-힣]*|(?<![가-힣])장\s*구성(?!원)[가-힣]*/ },
    { id: 'deep', tool: 'search_rule_deep', label: '여러 규정 본문 탐색', rule: false, rest: true,
      example: '법인카드 사용 제한 어느 규정에 있어',
      words: /(?:본문|전문)\s*(?:검색|탐색)[가-힣]*|(?:여러|모든|전체)\s*규정(?:들)?(?:에서|에|을)?(?![가-힣])|(?:어느|어떤|무슨)\s*규정(?:들)?(?:에서|에)(?:\s*(?:나오|나와|있|정하|다루)[가-힣]*)?/ },
    { id: 'fulltext', tool: 'get_rule_full_text', label: '전문·별표', rule: true, strict: true,
      example: '여비규정 전문 보여줘',
      words: /(?<![가-힣])전문(?=[을은이도]?(?:\s|[?.!]|$))|전체\s*(?:내용|보기|조문)[가-힣]*|통째[가-힣]*|별\s*표(?:\s*\d+(?:\s*의\s*\d+)?)?[가-힣]*|별\s*지[가-힣]*|서식[가-힣]*/ },
    { id: 'titles', tool: 'search_rule', label: '규정 이름 찾기', rule: false, rest: true,
      example: '여비 들어간 규정 이름 찾아줘',
      words: /규정\s*(?:목록|이름|명칭|제목)[가-힣]*|(?:어떤|무슨)\s*규정(?:이|들이|들)?\s*있[가-힣]*/ },
    { id: 'service', tool: 'get_service_info', label: '서비스 정보', rule: false,
      example: '서버 버전 알려줘',
      words: /서비스\s*정보|서버\s*(?:버전|상태|정보)|도구\s*(?:목록|종류|가\s*몇|몇\s*개)[가-힣]*|버전\s*(?:이|은)?\s*(?:뭐|몇|알려|정보)[가-힣]*/ },
    // A rule's name with an article number and nothing else: that article.
    { id: 'article', tool: 'get_rule_content', label: '조문 보기', rule: true, strict: true,
      example: '여비규정 제7조', words: ARTICLE },
  ]);

  // All sixteen tools, by what each is for. The two comparison tools are
  // chosen by lib/compare.js; the ordinary search is what is left.
  const TOOL_MAP = Object.freeze([
    { tool: 'lookup_dongguk_rule', label: '규정 검색', when: '아래 어느 것도 아닌 질문(기본)', example: '국내 출장 숙박비' },
    { tool: 'compare_university_rules', label: '타대학 조문 비교', when: '대학 이름 1~5곳과 주제', example: '서울대 연세대와 여비 기준 비교' },
    { tool: 'compare_university_topic', label: '타대학 일괄 비교', when: '타대학 전체나 6곳 이상, 전결·계약 금액', example: '타대학 위임전결 비교' },
    ...INTENTS.map(item => ({ tool: item.tool, label: item.label, when: '', example: item.example })),
  ]);

  const PARTICLE = /(?:에서는|에서|에는|으로|은|는|이|가|을|를|의|에|도|만|와|과|로)$/;
  const PARTICLE_ONLY = /^(?:에서는|에서|에는|으로|이란|란|은|는|이|가|을|를|의|에|도|만|와|과|로)$/;
  const HEAD = /^(?:혹시|그럼|그러면|저기|근데|그런데|확인|점검|조회)$/;
  // Words for "lately" say nothing about which rule: "여비규정 최근에 뭐가 개정됐어".
  const FILLER = /^(?:최근|요즘|요새|이번|지금)(?:에|에는|엔)?$/;
  const TAIL = /^(?:뭐|뭔|뭘|무엇|어디|어느|어떤|무슨|알려|보여|찾아|해줘|해주|줘|주세요|있어|있나|있니|있는지|인가|인지|일까|좀|확인|점검|조회|비교|어떻게|돼|되나|되어|궁금|부탁|봐|볼래|보기|들어간|들어가는|포함된|포함하는|관련된?|대해서?|관해서?|것|거|건)[가-힣]*$/;
  const GENERIC = /^(?:규정|규정들|조문|조항)$/;

  function pad(n) { return String(n).padStart(2, '0'); }

  function dateOf(text) {
    const match = DATE.exec(String(text || ''));
    if (!match) return '';
    const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
    if (month < 1 || month > 12 || day < 1 || day > 31) return '';
    return `${year}-${pad(month)}-${pad(day)}`;
  }

  function articleOf(text) {
    const match = ARTICLE.exec(String(text || ''));
    return match ? `제${Number(match[1])}조${match[2] ? `의${Number(match[2])}` : ''}` : '';
  }

  const everywhere = pattern => new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);

  // What is left when the words of the request, an article number and a date
  // are taken out: the rule's name, or the words to search for.
  function remainder(text, words) {
    const bare = String(text || '')
      .replace(everywhere(words), ' ')
      .replace(everywhere(ARTICLE), ' ')
      .replace(everywhere(DATE), ' ')
      .replace(/[?!.,:;·"'“”‘’「」『』()[\]~]+/g, ' ');
    let tokens = bare.split(/\s+/).filter(Boolean)
      // "재무회계규정의" → "재무회계규정". A word that is not a rule's name keeps
      // its ending, since "회의" and "평가" end like a particle.
      .map(token => (RULE_NAME.test(token.replace(PARTICLE, '')) ? token.replace(PARTICLE, '') : token))
      .filter(token => !PARTICLE_ONLY.test(token) && !FILLER.test(token));
    while (tokens.length && HEAD.test(tokens[0])) tokens = tokens.slice(1);
    while (tokens.length && TAIL.test(tokens[tokens.length - 1])) tokens = tokens.slice(0, -1);
    // "재무회계규정 규정", "규정 여비규정": the bare word says nothing more.
    const named = tokens.some(token => RULE_NAME.test(token) && !GENERIC.test(token));
    tokens = tokens.filter(token => !(named && GENERIC.test(token)));
    // "규정" alone names no rule.
    return tokens.every(token => GENERIC.test(token)) ? '' : tokens.join(' ');
  }

  // A draft that cites rules: asked for in words, or plain from its citations.
  // "기안문" or "품의" alone does not ask for a check: "지출품의 관련
  // 재무회계규정 제20조 보여줘" asks for the article.
  function wantsVerify(text) {
    const cites = (text.match(CITATION) || []).length;
    const asked = INTENTS[0].words.test(text) && ARTICLE.test(text);
    return asked || cites >= 2 || (cites >= 1 && text.length >= 80);
  }

  function answer(item, fields) {
    return {
      id: item.id, tool: item.tool, label: item.label,
      needsRule: false, ruleQuery: '', article: '', date: '', text: '', rest: '',
      ...fields,
    };
  }

  function detect(query) {
    // The words are read without line breaks. A draft to check keeps its own:
    // the server looks for a rule's name paragraph by paragraph.
    const given = String(query || '').trim();
    const text = given.replace(/\s+/g, ' ');
    if (!text) return null;
    if (wantsVerify(text)) return answer(INTENTS[0], { text: given, rest: given });
    if (text.length > MAX_QUESTION) return null;
    const date = dateOf(text);
    const article = articleOf(text);
    for (const item of INTENTS) {
      if (item.id === 'verify' || !item.words.test(text)) continue;
      if (item.date && !date) continue;
      const rest = remainder(text, item.words);
      const named = RULE_NAME.test(rest);
      if (item.strict && !named) continue;
      if (item.rule === true && rest && !named) continue;
      if (item.rest && !rest) continue;
      // "2026-11-01 이후 개정된 여비규정": one rule and a date. The list of all
      // rules revised since then would drop the rule; its history has the dates.
      if (item.id === 'updates' && named && date) {
        return answer(byId('history'), { needsRule: true, ruleQuery: rest, article, date, text, rest });
      }
      const needsRule = item.rule === true || (item.rule === 'maybe' && named);
      return answer(item, { needsRule, ruleQuery: needsRule ? rest : '', article, date, text, rest });
    }
    return null;
  }

  const byId = id => INTENTS.find(item => item.id === id) || null;

  // A request for one of the tools for a rule that is already known: a button
  // under a result. The words of the question are not read again.
  function forRule(id, extra = {}) {
    const item = byId(id);
    return item ? answer(item, { needsRule: item.rule === true, ...extra }) : null;
  }

  // Tools offered under a result: for the rule it found, and for the question.
  const RULE_TOOLS = Object.freeze(['upper', 'references', 'history', 'versions', 'toc', 'fulltext']);
  const QUERY_TOOLS = Object.freeze(['deep', 'titles']);

  return { INTENTS, TOOL_MAP, RULE_TOOLS, QUERY_TOOLS, MAX_QUESTION, detect, forRule, byId, dateOf, articleOf, remainder };
});

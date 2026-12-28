'use strict';

// Which part of a question word is a noun. Rules are written in nouns; people ask with inflected
// verbs ("허가받고", "신고했다가", "돌아왔는데"). Cutting such a word at a guess leaves fragments
// ("가받고", "는데") that are rare in the rule book and so outweigh the real topic words.
//
// Two sources only, neither about any particular question or rule:
// - the grammar of endings and particles below;
// - the rule book itself: a form is a noun when some rule writes it with a case particle
//   ("심의를", "제도의") or in front of two different nouns ("정기회의", "정기감사").

const HANGUL = /^[가-힣]+$/;
// Longer runs without a space are not one word.
const MAX_WORD = 30;
const coda = text => (text.charCodeAt(text.length - 1) - 0xac00) % 28;
const PAST = 20; // ㅆ under a syllable (했·됐·었·겠) is always verbal.

const lexicons = new WeakMap();
// Fewer nouns than this is no evidence that a word is not one (a partial index, a small collection).
const ENOUGH_NOUNS = 1000;
function nounLexicon(corpus) {
  let nouns = lexicons.get(corpus);
  if (nouns !== undefined) return nouns;
  nouns = new Map();
  // "학점까지의" is 학점 with two particles, not a noun 학점까지.
  const add = stem => { if (!/(?:에서|까지|부터|에게|으로|로서|로써)$/.test(stem)) nouns.set(stem, (nouns.get(stem) || 0) + 1); };
  const words = [];
  for (const rule of corpus.rules) for (const text of [rule.title, ...rule.blocks.map(block => block.content)]) {
    for (const word of text.match(/[가-힣]{3,}/g) || []) {
      words.push(word);
      const last = word.at(-1), stem = word.slice(0, -1), closed = coda(stem) !== 0;
      if (closed ? /[을과이의에]/.test(last) : /[를와가의에]/.test(last)) add(stem);
      const long = /^([가-힣]{2,})(?:에서|에게|에는|에도|으로|이나|이며|이다)$/.exec(word);
      if (long) add(long[1]);
    }
  }
  // "정기" never takes a particle, but heads 정기회의·정기감사.
  const heads = new Map();
  for (const word of words) {
    const head = word.slice(0, 2);
    if (word.length < 4 || nouns.has(head)) continue;
    for (let end = word.length; end >= 4; end--) {
      const tail = word.slice(2, end);
      if (nouns.get(tail) < 3 || !nouns.has(tail)) continue;
      if (!heads.has(head)) heads.set(head, new Set());
      heads.get(head).add(tail);
      break;
    }
  }
  for (const [head, tails] of heads) if (tails.size >= 2) nouns.set(head, tails.size);
  // "학과로의 편입" also leaves 학과로; 경로 and 진로 stay, because 경 and 진 are no nouns here.
  for (const noun of nouns.keys()) if (noun.length >= 3 && noun.endsWith('로') && nouns.has(noun.slice(0, -1))) nouns.delete(noun);
  if (nouns.size < ENOUGH_NOUNS) nouns = null;
  lexicons.set(corpus, nouns);
  return nouns;
}

// The endings of 하다·되다·시키다·당하다 as whole tails: nothing is cut unless all of the rest of
// the word is one of them, so 하도급 or 하자보수 inside a longer noun stays.
const OPEN_ENDING = '(?:고(?:서|자|도|는|요)?|거나|거든요?|든지?|던데?|지(?:만|도|는|요|를)?|죠|게(?:끔|도)?|도록|자(?:마자|고|는)?|는(?:데(?:요|도|서)?|지(?:요|도)?|가요?)?|나요?|네요?|기(?:도|는|로|만|에|가|를|까지|전에?)?|면(?:서|은|요)?|며|니까?|려(?:고(?:요|도)?|면|는(?:데요?)?|던|다가?)?|러|신|실|시(?:는|면|고|려면|나요|죠)|세요|십시오|라(?:고(?:요|도|는)?|는데?|며|면)?|다(?:가|고|는|면)?)';
const LIGHT_VERB = new RegExp('(?:'
  + `(?:하|되|시키|당하)${OPEN_ENDING}`
  + '|(?:한|된|시킨|당한)(?:다(?:고(?:요|도|는)?|는데?|면서?|며|지만)?|데요?|지|가요?)?'
  + '|(?:할|될|시킬|당할)(?:까요?|지(?:도|는)?|게요?|수록?|때(?:는|도|마다)?)?'
  + '|(?:함|됨|시킴)(?:을|은|이|에|으로)?'
  + '|(?:해|돼|되어|하여|시켜|당해)(?:서(?:는|도)?|도|요|라|(?:야|주|줘|달|두|둬|놓|보|봐|버)[가-힣]*)?'
  + '|받(?:(?:고|거|지|기|는|던|게|도록|자|나|네|다|죠|으|은|을|음|아|습)[가-힣]*)'
  + ')$');
// 입니다·이고·이어도·라서 after a noun; the noun itself has to be in the rule book.
const COPULA = /(?:이|인|일|임|입니|예|여|라)(?:다|까|까요|요|고|며|면|면서|지만|죠|야|야지|거나|니|니까|든|든지|가|가요|지|데|데요|라|라도|라면|라서|라고|라는|에요|어서|어야|어도|서|도)*$/;
// Endings of two or more syllables that no noun of the rule book carries.
const PREDICATE = /(?:는데[요도서]?|은데[요도]?|던데|려면|려고|려는|려던|거나|면서|으면|다면|지만|아서|어서|여서|워서|아야|어야|여야|워야|아도|어도|워도|나요|까요|어요|아요|여요|워요|세요|네요|습니다|습니까|니까|도록|자마자|다가|느라|다고|다는|냐고|는지|은지|을지|더니|더라|든지|으며|으니|을까|잖아|거든요?)$/;
// One syllable that may end a verb or a noun ("쓰고"·"신고"). Only the rule book can tell.
const AMBIGUOUS = /[고면며게지기는은을던자서야요아어여라니데든네러려]$/;
// Longest first. 들·님·짜리 and comparisons are not part of the topic either.
const PARTICLES = ['에서부터', '으로부터', '이라도', '에서는', '에서도', '에게는', '에게도', '한테는', '한테도', '으로는', '으로도', '으로만', '으로서', '으로써', '까지는', '까지도', '까지만', '부터는',
  '로부터', '이라', '에는', '에도', '에만', '에서', '에게', '한테', '께서', '으로', '로는', '로도', '로만', '로서', '로써', '와의', '과의', '만을', '만이', '만은', '까지', '부터', '이란', '이나', '이랑', '처럼', '보다', '만큼', '마다', '조차', '밖에', '대로', '짜리', '어치',
  '들', '님', '께', '씩', '뿐', '쯤', '랑', '나', '란', '은', '는', '이', '가', '을', '를', '의', '에', '로', '과', '와', '도', '만'];
// 이/가·을/를·은/는·과/와 follow the syllable before them; a mismatch means the letters belong to the word.
const agrees = (stem, particle) => {
  const closed = coda(stem) !== 0;
  if (/^(?:은|이|을|과|이나|이랑|이라|이란|과의)$/.test(particle)) return closed;
  if (/^(?:는|가|를|와|나|랑|란|와의)$/.test(particle)) return !closed;
  if (/^(?:으로|으로는|으로도|으로만|으로서|으로써|으로부터)$/.test(particle)) return closed;
  return true;
};

// Verdict on one question word, given the evidence of the loaded rule book:
//   isNoun(form)  the lexicon above;  seen(form)  the form occurs anywhere in it
// Returns { noun } for the noun inside the word, with ending 'verb' ("졸업|하려면") or 'copula'
// ("학생|이에요") when it was not a particle that followed; { predicate: 'certain' } when there is nothing
// to search for, { predicate: 'likely' } when it may still be a rare noun, or null when the word
// stands as written.
function readWord(word, { isNoun, seen = () => false }) {
  if (!HANGUL.test(word) || word.length < 2 || word.length > MAX_WORD || isNoun(word)) return null;
  // A compound whose last part is a noun of the rule book ("근무평가") is a noun.
  const nominal = form => isNoun(form) || (form.length >= 4 && [2, 3].some(n => form.length - n >= 2 && isNoun(form.slice(-n))));
  if (nominal(word)) return null;
  const light = LIGHT_VERB.exec(word);
  // One-syllable tails (한·할·해) are left to the caller, which knows the nouns ending in them.
  if (light && light[0].length >= 2) return light.index >= 2 ? { noun: word.slice(0, light.index), ending: 'verb' } : { predicate: 'certain' };
  for (let i = 1; i < word.length; i++) {
    if (coda(word.slice(0, i + 1)) !== PAST) continue;
    const before = word.slice(0, i);
    const stem = /[했됐]/.test(word[i]) ? before
      : word[i] === '았' && before.endsWith('받') || word[i] === '켰' && before.endsWith('시') ? before.slice(0, -1)
        : word[i] === '였' && seen(before) ? before
          : word[i] === '었' && before.endsWith('이') && nominal(before.slice(0, -1)) ? before.slice(0, -1) : '';
    return stem.length >= 2 ? { noun: stem, ending: /[였었]/.test(word[i]) ? 'copula' : 'verb' } : { predicate: 'certain' };
  }
  if (coda(word.slice(0, 1)) === PAST) return { predicate: 'certain' };
  // Particles come off one at a time, down to a form the rule book uses as a noun.
  let rest = word, long = false;
  for (let step = 0; step < 3; step++) {
    const particle = PARTICLES.find(item => rest.length > item.length && rest.endsWith(item) && agrees(rest.slice(0, -item.length), item));
    if (!particle) break;
    rest = rest.slice(0, -particle.length);
    long ||= particle.length >= 2 || /[들님께씩뿐쯤]/.test(particle);
    if (rest.length < 2) break;
    if (nominal(rest)) return { noun: rest, ...(particle === '들' ? { plural: true } : {}) };
  }
  const copula = COPULA.exec(word);
  if (copula) for (let cut = Math.max(2, copula.index); cut < word.length; cut++) {
    const stem = word.slice(0, cut);
    if (nominal(stem)) return { noun: stem, ending: 'copula' };
    const inner = PARTICLES.find(item => item.length >= 2 && stem.length - item.length >= 2 && stem.endsWith(item));
    if (inner && nominal(stem.slice(0, -inner.length))) return { noun: stem.slice(0, -inner.length), ending: 'copula' };
  }
  if (/니[다까]$/.test(word) && coda(word.slice(0, -2)) === 17) return { predicate: 'certain' };
  if (PREDICATE.test(word)) return { predicate: 'certain' };
  // "동료들과", "비상상황에서": the particle is beyond doubt even if the noun is rare.
  if (long) return rest.length >= 2 ? { noun: rest } : { predicate: 'certain' };
  // In a longer word 은·는 may as well follow a noun the rule book lacks ("공모전은").
  if (AMBIGUOUS.test(word) && !(word.length >= 4 && /[은는]$/.test(word))) return { predicate: 'likely' };
  // "방을", "위에": a one-syllable noun with its particle names no topic.
  if (word.length === 2 && /[이가을를과와에로도만]$/.test(word)) return { predicate: 'likely' };
  return null;
}

module.exports = { nounLexicon, readWord };

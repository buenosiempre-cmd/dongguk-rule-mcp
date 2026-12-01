'use strict';

// Public input gate, finance mode off. Same blocking patterns as
// src/sensitive-input.js hasSensitiveInput(). Mask-only patterns are omitted
// because they do not reject a public regulation query. The parity test
// compares this module with the server on the shared fixtures.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else {
    root.DonggukRules = root.DonggukRules || {};
    root.DonggukRules.sensitive = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const MESSAGE = '개인번호·연락처·계좌·카드·인증정보를 제거한 업무 질문만 입력하세요. 기관 연락처도 번호·주소를 빼고 문의하세요(예: 총무팀 연락처 안내 규정).';
  const normalize = value => String(value).normalize('NFKC')
    .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/[‐‑‒–—―−]/g, '-');

  function luhn(value) {
    let sum = 0, twice = false;
    for (let i = value.length - 1; i >= 0; i--) {
      let n = Number(value[i]);
      if (twice && (n *= 2) > 9) n -= 9;
      sum += n;
      twice = !twice;
    }
    return sum % 10 === 0;
  }

  const RULES = [
    { kind: 'email', re: /[A-Z0-9._%+-]{1,64}\s*@\s*[A-Z0-9.-]{1,253}\s*\.\s*[A-Z]{2,63}/gi, block: true },
    { kind: 'secret', re: /(?:비밀번호|패스워드|password|passwd|api[_ -]?key|인증토큰|access[_ -]?token|refresh[_ -]?token|인증번호|OTP)\s*[:=]\s*[^\s,;]+|\bBearer\s+[A-Z0-9._~+\/-]{4,}={0,2}/gi, block: true },
    { kind: 'rrn', re: /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\s*[-. ]?\s*[1-8]\d{6}(?!\d)/g, block: true },
    { kind: 'rrn', re: /(?:주민등록|외국인등록|주민)\s*(?:번호)?\s*[:=]?\s*\d[\d\s.-]{7,40}\d/g, block: true },
    { kind: 'phone', re: /(?<!\d)(?:\+82[-.\s]?0?1[016789]|01[016789]|\+82[-.\s]?0?(?:2|[3-6][1-5])|02|0[3-6][1-5]|070|050\d?)[-.\s)]?\d{3,4}[-.\s]?\d{4}(?!\d)|(?<!\d)1[568]\d\d[-.\s]+\d{4}(?!\d)/g, block: true },
    { kind: 'card', re: /(?<!\d)(?:(?:2[2-7]|5[1-5]|[46]\d)\d{2}[-\s.]\d{4}[-\s.]\d{4}[-\s.]\d{3,4}|3[47]\d{2}[-\s.]\d{6}[-\s.]\d{5})(?!\d)/g, block: true },
    { kind: 'card', re: /(?<!\d)(?:3[47]\d{13}|(?:2[2-7]|5[1-5]|[46]\d)\d{14})(?!\d)/g, block: m => luhn(m) },
    { kind: 'card', re: /카드\s*(?:번호)?\s*[:=]?\s*\d[\d\s.-]{7,40}\d/g, block: true },
    { kind: 'account', re: /계좌\s*(?:번호)?\s*[:=]?\s*\d[\d\s.-]{7,40}\d/g, block: true },
  ];

  function numericView(text) {
    const map = [], chars = [];
    for (let i = 0; i < text.length; i++) {
      if (/[\s.-]/.test(text[i]) && i > 0 && /\d/.test(text[i - 1])) {
        let j = i;
        while (j < text.length && /[\s.-]/.test(text[j])) j++;
        if (j < text.length && /\d/.test(text[j])) { i = j - 1; continue; }
      }
      map.push(i);
      chars.push(text[i]);
    }
    return { text: chars.join(''), map };
  }

  function matches(text, visit, original = null) {
    for (const rule of RULES) {
      const re = new RegExp(rule.re.source, rule.re.flags);
      let m;
      while ((m = re.exec(text))) {
        if (typeof rule.block === 'function' && !rule.block(m[0], m.index, text)) {
          const groups = original && rule.kind === 'card' ? original(m.index, m.index + m[0].length).match(/\d+/g) : null;
          if (!groups || !(groups.length >= 13 && groups.every(g => g.length === 1))) continue;
        }
        if (visit(rule, m.index, m.index + m[0].length)) return true;
      }
    }
    return false;
  }

  function sensitiveString(value) {
    const text = normalize(value);
    if (matches(text, () => true)) return true;
    if (/\d[\s.-]+\d/.test(text)) {
      const view = numericView(text);
      return matches(view.text, () => true, (a, b) => text.slice(view.map[a], view.map[b - 1] + 1));
    }
    return false;
  }

  const SECRET_KEY = /^(?:password|passwd|token|secret|client[_ -]?secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|authorization|인증토큰|비밀번호|인증번호|otp)$/i;
  const NUMBER_KEY = /^(?:account(?:[_ -]?number)?|card(?:[_ -]?number)?|rrn|ssn|계좌(?:번호)?|카드번호|주민등록번호|외국인등록번호)$/i;

  function hasSensitiveInput(value) {
    const pending = [value], seen = new Set();
    while (pending.length) {
      const item = pending.pop();
      if (typeof item === 'string') { if (sensitiveString(item)) return true; }
      else if (item && typeof item === 'object' && !seen.has(item)) {
        seen.add(item);
        for (const [key, v] of Object.entries(item)) {
          if (sensitiveString(key)) return true;
          const k = normalize(key);
          if (SECRET_KEY.test(k) && ((typeof v === 'string' && v.trim()) || typeof v === 'number' || (v && typeof v === 'object' && Object.keys(v).length))) return true;
          if (NUMBER_KEY.test(k) && typeof v !== 'object' && v != null && sensitiveString('계좌: ' + String(v))) return true;
          pending.push(v);
        }
      }
    }
    return false;
  }

  return { hasSensitiveInput, MESSAGE };
});

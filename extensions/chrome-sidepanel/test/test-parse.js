'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { parseRpcPayload, parseToolResult, splitExcerpt } = require('../lib/parse');
const { buildRequest, lookupArguments, articleArguments, ENDPOINT } = require('../lib/api');

const excerpt = [
  '### 제3조(여비의 종류) 여비는 운임과 숙박비로 구분한다.',
  '',
  '제3조에 따른 지급은 별표를 본다.',
  '',
  '[별표 1] 국내 여비',
  '',
  '| 구분 | 숙박비 |',
  '| --- | --- |',
  '| 팀원 | 120,000원 |',
].join('\n');

const lookup = {
  jsonrpc: '2.0',
  id: 1,
  result: {
    content: [{ type: 'text', text: '통합 규정 조회' }],
    structuredContent: {
      ok: true,
      tool: 'lookup_dongguk_rule',
      data: {
        rules: [{
          lawId: 184,
          historyId: 3856,
          title: '여비규정',
          revisedAt: '2026.03.13',
          sourceUrl: 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=184&SEQ_HISTORY=3856',
          evidenceStatus: 'partial',
          excerpt: { text: excerpt },
        }, {
          lawId: 0,
          title: '버려야 하는 항목',
        }],
      },
    },
  },
};

let passed = 0;
function check(label, fn) {
  fn();
  passed++;
  console.log('  ok ' + label);
}

check('excerpt splits article and annex without swallowing a mention', () => {
  const sections = splitExcerpt(excerpt);
  assert.equal(sections.length, 2);
  assert.deepEqual(sections[0], {
    label: '제3조',
    title: '여비의 종류',
    text: '여비는 운임과 숙박비로 구분한다.\n\n제3조에 따른 지급은 별표를 본다.',
  });
  assert.equal(sections[1].label, '[별표 1]');
  assert.equal(sections[1].title, '국내 여비');
  assert.match(sections[1].text, /120,000원/);
});

check('lookup response keeps rule, article, and official link', () => {
  const parsed = parseToolResult(lookup);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.kind, 'lookup');
  assert.equal(parsed.rules.length, 1);
  const rule = parsed.rules[0];
  assert.equal(rule.title, '여비규정');
  assert.equal(rule.lawId, 184);
  assert.equal(rule.historyId, 3856);
  assert.equal(rule.revisedAt, '2026.03.13');
  assert.equal(rule.partial, true);
  assert.equal(rule.articles[0].label, '제3조');
  assert.equal(rule.articles[0].title, '여비의 종류');
  assert.match(rule.articles[0].text, /숙박비/);
  assert.equal(rule.sourceUrl, 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=184&SEQ_HISTORY=3856');
});

check('letter-spaced title and article body from get_rule_content', () => {
  const parsed = parseToolResult({
    result: {
      structuredContent: {
        ok: true,
        tool: 'get_rule_content',
        data: {
          lawId: 184,
          historyId: 3856,
          title: '여 비 규 정',
          revisedAt: '2026.03.13',
          articles: [{ article: '제3조', supplementary: false, content: '### 제3조(여비의 종류)\n여비는 운임과 숙박비로 구분한다.' }],
          contentMarkdown: '### 제3조(여비의 종류)\n여비는 운임과 숙박비로 구분한다.',
          source: { url: 'https://rule.dongguk.edu/lmxsrv/law/lawFullView.srv?SEQ=184&SEQ_HISTORY=3856' },
        },
      },
    },
  });
  assert.equal(parsed.kind, 'article');
  assert.equal(parsed.article.title, '여비규정');
  assert.equal(parsed.article.articles[0].label, '제3조');
  assert.equal(parsed.article.articles[0].title, '여비의 종류');
  assert.equal(parsed.article.articles[0].text.startsWith('###'), false);
  assert.match(parsed.article.articles[0].text, /운임과 숙박비/);
});

check('SSE payload and ambiguous candidates', () => {
  const body = 'event: message\ndata: {"jsonrpc":"2.0","id":1,"result":{"structuredContent":{"ok":false,"tool":"lookup_dongguk_rule","error":{"code":"AMBIGUOUS_RULE","message":"여러 규정 후보가 있습니다.","hint":"law_id로 선택하세요.","details":{"candidates":[{"lawId":11,"title":"취업규칙","revisedAt":"2026.04.29"},{"title":"번호 없음"}]}}}}}\n';
  const parsed = parseToolResult(parseRpcPayload(body));
  assert.equal(parsed.ok, false);
  assert.equal(parsed.code, 'AMBIGUOUS_RULE');
  assert.equal(parsed.candidates.length, 1);
  assert.equal(parsed.candidates[0].title, '취업규칙');
});

check('finance tool payload is not treated as a rule result', () => {
  const parsed = parseToolResult({
    result: { structuredContent: { ok: true, tool: 'review_finance_case', data: { rules: [{ lawId: 1, title: '비밀' }] } } },
  });
  assert.equal(parsed.ok, false);
  assert.equal(parsed.code, 'UNEXPECTED_TOOL');
});

check('non-official links are dropped', () => {
  const parsed = parseToolResult({
    result: {
      structuredContent: {
        ok: true,
        tool: 'lookup_dongguk_rule',
        data: { rules: [{ lawId: 9, title: '예시규정', sourceUrl: 'https://evil.example/law?SEQ=9&SEQ_HISTORY=1', excerpt: { text: '### 제1조(목적) 예시' } }] },
      },
    },
  });
  assert.equal(parsed.rules[0].sourceUrl, '');
});

check('request builder stays on the public route and refuses finance tools', () => {
  const request = buildRequest('lookup_dongguk_rule', lookupArguments('  국내   출장 숙박비  '));
  assert.equal(request.url, ENDPOINT);
  assert.equal(request.url.endsWith('/mcp/rules'), true);
  assert.equal(request.init.credentials, 'omit');
  assert.equal(request.init.headers.Authorization, undefined);
  const body = JSON.parse(request.init.body);
  assert.equal(body.method, 'tools/call');
  assert.equal(body.params.name, 'lookup_dongguk_rule');
  assert.equal(body.params.arguments.query, '국내 출장 숙박비');
  assert.throws(() => buildRequest('get_finance_context', { query: '출장비' }), /공개 규정 조회만/);
  assert.throws(() => buildRequest('review_finance_case', { query: '기안' }), /공개 규정 조회만/);
  const article = articleArguments({ lawId: 184, historyId: 3856 }, '제3조');
  assert.deepEqual(article, { law_id: 184, history_id: 3856, article: '제3조' });
  assert.throws(() => articleArguments({ lawId: -1 }, '제3조'), /규정 번호/);
  const annexOnly = articleArguments({ lawId: 184, historyId: 3856 }, '[별표1]');
  assert.equal(annexOnly.article, undefined);
});

check('rpc error message is surfaced', () => {
  const parsed = parseToolResult({ jsonrpc: '2.0', error: { code: -32000, message: 'Origin is not allowed' }, id: null });
  assert.equal(parsed.ok, false);
  assert.equal(parsed.message, 'Origin is not allowed');
});

check('manifest stays on the public host and the three permissions', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8'));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['sidePanel', 'contextMenus', 'storage']);
  assert.deepEqual(manifest.host_permissions, ['https://dgu.kr-univ-rules.com/*']);
  assert.equal(manifest.content_security_policy.extension_pages.includes('https://dgu.kr-univ-rules.com'), true);
  const background = fs.readFileSync(path.join(__dirname, '..', 'background.js'), 'utf8');
  assert.equal(background.includes('Dongguk 규정에서 검색'), true);
  assert.equal(background.includes('chrome.tabs'), false);
  assert.equal(background.includes('fetch('), false);
  const panel = fs.readFileSync(path.join(__dirname, '..', 'sidepanel.js'), 'utf8');
  assert.equal(panel.includes('get_finance'), false);
  assert.equal(panel.includes('review_finance'), false);
  assert.equal(panel.includes('/mcp"'), false);
});

console.log(`Extension response parsing: ${passed} passed`);

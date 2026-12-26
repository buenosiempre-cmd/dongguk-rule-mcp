// search_rule pages: the site repeats a rule on several rows. Offline.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
process.env.XDG_CACHE_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dongguk-paging-'));
process.env.DONGGUK_RULE_COOKIE = '';
process.env.DONGGUK_MCP_NO_CACHE = '1';
delete process.env.DONGGUK_MCP_QUERY_LOG_DIR;
const fetchPath = require.resolve('node-fetch');
require(fetchPath);
let rows = [], cap = Infinity, requests = 0;
const row = ([id, title]) => `<tr><td class="tbody_txt"><a href="javascript:lawSearchFullViewSrv('${id}','${id + 1000}');"><span onclick='showSearchText("1-1-${id}")'></span><span onclick='showSearchText("${title}")'></span></a></td></tr>`;
require.cache[fetchPath].exports = async (url, options) => {
  requests++;
  const show = Math.min(cap, Number(new URLSearchParams(options.body).get('PAGE_SHOW')));
  const html = `<p class="infoLeft"><span>${rows.length}</span>건</p><table><tbody class="tbody">${rows.slice(0, show).map(row).join('')}</tbody></table>`;
  return { ok: true, status: 200, text: async () => html };
};
const { createServer } = require('../src/index.js');

async function main() {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createServer({ profile: 'rules' }).connect(a);
  const client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(b);
  const search = async args => (await client.callTool({ name: 'search_rule', arguments: { keyword: '규정', ...args } })).structuredContent;
  const walk = async limit => {
    const seen = [];
    for (let offset = 0, n = 0; offset !== null; n++) {
      assert.ok(n < 60, '끝나지 않는 쪽 넘김');
      const page = await search({ limit, offset });
      assert.ok(page.ok, JSON.stringify(page.error));
      seen.push(...page.data.rules.map(rule => rule.lawId));
      offset = page.data.nextOffset;
    }
    return seen;
  };
  const all = count => Array.from({ length: count }, (_, i) => i + 1);

  // Each rule on two rows, and rule 1 on 120 rows: no page may skip or repeat a rule.
  rows = [...Array(120).fill([1, '규정1']), ...all(130).slice(1).flatMap(id => [[id, `규정${id}`], [id, `규정${id}`]])];
  for (const limit of [50, 20, 7]) assert.deepEqual(await walk(limit), all(130));
  const past = await search({ limit: 50, offset: 130 });
  assert.equal(past.error.code, 'NOT_FOUND');
  assert.match(past.error.message, /130건이며 offset 130부터는 없습니다/);
  console.log('  ✅ 같은 규정이 여러 행이어도 쪽을 넘기며 빠지거나 겹치는 규정 없음');

  requests = 0;
  const first = await search({ limit: 10 });
  assert.equal(first.data.nextOffset, 1); assert.equal(requests, 1);
  console.log('  ✅ 첫 쪽은 요청 한 번으로 답함');

  rows = all(60).map(id => [id, `규정${id}`]);
  const page = await search({ limit: 50 });
  assert.equal(page.data.nextOffset, 50); assert.equal(page.data.rules.length, 50);
  const last = await search({ limit: 50, offset: 50 });
  assert.equal(last.data.rules.length, 10); assert.equal(last.data.nextOffset, null);
  console.log('  ✅ 겹치는 행이 없으면 기존과 같은 쪽 번호');

  // A site that serves at most 40 rows per request must not loop.
  cap = 40; requests = 0;
  const capped = await search({ limit: 50, offset: 45 });
  assert.equal(capped.ok, false); assert.ok(requests <= 2); assert.match(capped.error.message, /60행 중 40행만/);
  console.log('  ✅ 사이트가 행을 더 주지 않으면 멈춤');
  process.exit(0);
}
main().catch(error => { console.error(error); process.exit(1); });

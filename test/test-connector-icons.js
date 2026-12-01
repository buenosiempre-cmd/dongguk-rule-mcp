'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport } = require('@modelcontextprotocol/sdk/inMemory.js');
const { ImplementationSchema, InitializeResultSchema } = require('@modelcontextprotocol/sdk/types.js');
const { createServer } = require('../src/index');
const { createHttpServer } = require('../src/http-server');
const { publicBaseUrl, requestIconBase, serverIcons } = require('../src/connector-icons');
let passed = 0;
async function check(name, fn) { await fn(); passed++; console.log(`PASS ${name}`); }
const files = ['favicon.ico', 'icon.png', 'icon-192.png'];
const asset = name => fs.readFileSync(path.join(__dirname, '../assets/icons', name));
const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'icon-regression', version: '1' } } };
async function initialize(base, endpoint, extraHeaders = {}) {
  return fetch(base + endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...extraHeaders }, body: JSON.stringify(init) });
}
async function main() {
  await check('approved dimensions and ICO PNG entries', () => {
    for (const [name, size] of [['icon.png', 512], ['icon-192.png', 192]]) {
      const b = asset(name); assert.equal(b.subarray(1,4).toString(), 'PNG');
      assert.equal(b.readUInt32BE(16), size); assert.equal(b.readUInt32BE(20), size);
    }
    const b = asset('favicon.ico'); assert.equal(b.readUInt16LE(2), 1); assert.equal(b.readUInt16LE(4), 3);
    const sizes = [];
    for (let i=0; i<3; i++) {
      const entry=6+i*16, offset=b.readUInt32LE(entry+12); sizes.push(b[entry]);
      assert.equal(b[entry], b[entry+1]); assert.equal(b.subarray(offset+1,offset+4).toString(),'PNG');
    }
    assert.deepEqual(sizes.sort((a,b)=>a-b), [16,32,48]);
  });
  await check('SDK accepts icon metadata and array sizes', () => {
    const icons = serverIcons('https://dgu.kr-univ-rules.com');
    assert.deepEqual(ImplementationSchema.parse({name:'test',version:'1',icons}).icons, icons);
    assert.deepEqual(icons[0].sizes, ['16x16','32x32','48x48']);
  });
  await check('base URL validation and proxy-safe request origins', () => {
    assert.equal(publicBaseUrl('https://dgu.kr-univ-rules.com/'),'https://dgu.kr-univ-rules.com');
    for (const value of ['file:///tmp/icon','https://user:pass@example.test','https://example.test/path','https://example.test/?x=1']) assert.throws(()=>publicBaseUrl(value));
    const req={headers:{host:'dgu.kr-univ-rules.com','x-forwarded-host':'wrong.test','x-forwarded-proto':'http'},socket:{}};
    assert.equal(requestIconBase(req,null),'https://dgu.kr-univ-rules.com');
    assert.equal(requestIconBase({...req,headers:{host:'localhost:4321'}},null),'http://localhost:4321');
    assert.equal(requestIconBase({...req,headers:{host:'[::1]:4321'}},null),'http://[::1]:4321');
    assert.equal(requestIconBase({...req,headers:{host:'bad.test/path'}},null),null);
    assert.equal(requestIconBase({...req,headers:{host:'127.example.test'}},null),'https://127.example.test');
  });
  for (const profile of ['finance','rules']) {
    // Mirrors the two listeners: finance uses authentication, rules is public.
    const token = profile==='finance' ? require('node:crypto').randomBytes(24).toString('hex') : '';
    const server=createHttpServer({host:'127.0.0.1',token,publicBaseUrl:'',usageLogDir:'',queryLogDir:'',
      endpointFactories:{'/mcp':context=>createServer({profile,...context}),'/mcp/rules':context=>createServer({profile:'rules',...context})}});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base=`http://127.0.0.1:${server.address().port}`;
    try {
      for (const name of files) await check(`${profile}: anonymous ${name} bytes, MIME and cache`, async()=>{
        const r=await fetch(`${base}/${name}`);assert.equal(r.status,200);
        assert.equal(r.headers.get('content-type'),name.endsWith('.ico')?'image/x-icon':'image/png');
        assert.match(r.headers.get('cache-control'),/public.*max-age=86400/);assert(!r.headers.get('cache-control').includes('immutable'));
        assert.deepEqual(Buffer.from(await r.arrayBuffer()),asset(name));
        const head=await fetch(`${base}/${name}`,{method:'HEAD'});assert.equal(head.status,200);assert.equal((await head.arrayBuffer()).byteLength,0);
      });
      await check(`${profile}: authentication and routing unchanged`, async()=>{
        const r=await fetch(base+'/mcp');assert.equal(r.status,token?401:405);
        const denied=await initialize(base,'/mcp');assert.equal(denied.status,token?401:200);
        const publicRules=await initialize(base,'/mcp/rules');assert.equal(publicRules.status,token?401:200);
        assert.equal((await fetch(base+'/icon.png',{method:'POST'})).status,405);
        assert.equal((await fetch(base+'/assets/icons/icon.png')).status,404);
      });
      await check(`${profile}: initialize retains required fields and reachable icons`, async()=>{
        const headers=token?{Authorization:`Bearer ${token}`} : {};
        const r=await initialize(base,profile==='finance'?'/mcp':'/mcp/rules',headers);assert.equal(r.status,200);
        const result=InitializeResultSchema.parse((await r.json()).result);
        assert.equal(result.serverInfo.name,'dongguk-rule-mcp');assert.equal(result.serverInfo.version,require('../package.json').version);
        assert.deepEqual(result.serverInfo.icons,serverIcons(base));
        for(const icon of result.serverInfo.icons)assert.equal((await fetch(icon.src)).status,200);
      });
    } finally { await new Promise(resolve=>server.close(resolve)); }
  }
  await check('configured public origin reaches HTTP initialize metadata',async()=>{
    const server=createHttpServer({host:'127.0.0.1',publicBaseUrl:'https://dgu.kr-univ-rules.com',usageLogDir:'',queryLogDir:'',createServer:context=>createServer({profile:'rules',...context})});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try {const r=await initialize(`http://127.0.0.1:${server.address().port}`,'/mcp');assert.deepEqual((await r.json()).result.serverInfo.icons,serverIcons('https://dgu.kr-univ-rules.com'));}
    finally {await new Promise(resolve=>server.close(resolve));}
  });
  await check('stdio factory metadata remains unchanged',async()=>{
    const [a,b]=InMemoryTransport.createLinkedPair(),server=createServer({profile:'rules'}),client=new Client({name:'test',version:'1'});
    await server.connect(a);await client.connect(b);
    try {assert.equal(client.getServerVersion().icons,undefined);} finally {await client.close();await server.close();}
  });
  console.log(`Connector icons: ${passed} passed / 0 failed`);
}
main().catch(error=>{console.error(error);process.exitCode=1;});

'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const { Client }=require('@modelcontextprotocol/sdk/client/index.js');
const { InMemoryTransport }=require('@modelcontextprotocol/sdk/inMemory.js');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-rag-mcp-'));
process.env.XDG_CACHE_HOME=root;process.env.DONGGUK_RULE_COOKIE='';
process.env.DONGGUK_MCP_SEMANTIC='off';process.env.DONGGUK_LEGAL_MCP_ENABLED='0';
process.env.DONGGUK_MCP_NO_CACHE='0';
let fetches=0;
const fetchPath=require.resolve('node-fetch');require(fetchPath);
require.cache[fetchPath].exports=async()=>{fetches++;throw Error('test forbids network');};
const pub=path.join(root,'dongguk-rule-mcp/v2/public');
const source={lawId:90001,historyId:91001,title:'실험장비규정',revisedAt:'2026.01.01'};
const target={lawId:90002,historyId:91002,title:'실험변상규정',revisedAt:'2026.01.01'};
const body='### 제2조(장비 분실)\n장비 분실의 변상은 「실험변상규정」 제7조에 따른다.';
const targetBody='### 제7조(변상)\n장비 분실 시 현물로 변상한다.';
function save(category,key,value){const dir=path.join(pub,category);fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,key+'.json'),JSON.stringify(value));}
save('catalog','all',[source,target]);
for(const [r,markdown] of [[source,body],[target,targetBody]]){
 save('history',r.lawId,[{historyId:r.historyId,revisedAt:r.revisedAt}]);
 save('content-v4',`${r.lawId}_${r.historyId}`,{title:r.title,markdown});
 save('original-structure-v2',`${r.lawId}_${r.historyId}`,{markdown});
}
const {createServer}=require('../src/index');
const strip=r=>{r=JSON.parse(JSON.stringify(r));delete r.structuredContent.data.source.returnedAt;return r;};
(async()=>{
 const server=createServer({profile:'rules'}),client=new Client({name:'graph-synthetic',version:'1'});
 const [a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
 const call=extra=>client.callTool({name:'lookup_dongguk_rule',arguments:{law_id:source.lawId,query:'장비 분실 변상',...extra}});
 try{
  delete process.env.DONGGUK_MCP_GRAPH_RAG;const before=await call();
  process.env.DONGGUK_MCP_GRAPH_RAG='0';assert.deepEqual(strip(await call()),strip(before));
  process.env.DONGGUK_MCP_GRAPH_RAG='1';const after=await call();
  assert.deepEqual(after.structuredContent.data.rules,before.structuredContent.data.rules);
  assert.equal(after.structuredContent.data.graphEvidence.additionalRules[0].lawId,target.lawId);
  assert.equal(after.structuredContent.data.graphEvidence.additionalRules[0].excerpt.text,targetBody);
  assert.equal(after.structuredContent.data.search.graphRag.applied,true);
  assert(after.content[0].text.startsWith(before.content[0].text));
  for(const extra of [{max_chars:1000},{max_sections:1},{max_rules:1},{terms:'제2조'},{query:'장비 제2조'}]){
   const r=await call(extra);assert(!r.structuredContent.data.graphEvidence);
   assert.equal(r.structuredContent.data.search.graphRag.reason,'EXPLICIT_CONSTRAINT_OR_NON_LOOKUP');
  }
  fs.unlinkSync(path.join(pub,'original-structure-v2',`${target.lawId}_${target.historyId}.json`));
  const fallback=await call();assert.equal(fallback.structuredContent.data.graphEvidence.additionalRules[0].sourceType,'HTML 본문(캐시)');
  fs.unlinkSync(path.join(pub,'content-v4',`${target.lawId}_${target.historyId}.json`));
  const unavailable=await call();assert.equal(unavailable.structuredContent.data.graphEvidence.additionalRules.length,0);
  assert.deepEqual(unavailable.structuredContent.data.rules,before.structuredContent.data.rules);
  assert.equal(fetches,0);
  console.log('graph RAG MCP: off identity, add-only evidence, five explicit constraints, HTML/missing fallback, no network passed');
 }finally{await client.close();await server.close();fs.rmSync(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});

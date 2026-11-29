'use strict';
// All calls use invented inputs. No external source or configured private pack is read.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {EventEmitter}=require('node:events');
const {Client}=require('@modelcontextprotocol/sdk/client/index.js');
const {InMemoryTransport}=require('@modelcontextprotocol/sdk/inMemory.js');
const {phone}=require('./fixtures/sensitive-input-cases');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pii-gate-'));
process.env.XDG_CACHE_HOME=root;process.env.DONGGUK_RULE_COOKIE='';process.env.DONGGUK_MCP_SEMANTIC='off';process.env.DONGGUK_FINANCE_CONTEXT_ENABLED='1';process.env.DONGGUK_LEGAL_MCP_ENABLED='0';
for(const name of ['DONGGUK_FINANCE_PACK_PATH','DONGGUK_HANDBOOK_PACK_PATH','DONGGUK_PRACTICE_PACK_PATH'])delete process.env[name];
let requests=0,allowedSyntheticQuery=null,observedSyntheticQuery=null;
const fetchPath=require.resolve('node-fetch');require(fetchPath);require.cache[fetchPath].exports=async(url,options)=>{
 requests++;
 const query=new URLSearchParams(options?.body).get('SEARCH_TEXT');
 if(allowedSyntheticQuery!==null&&query===allowedSyntheticQuery){
  observedSyntheticQuery=query;
  return {ok:true,status:200,text:async()=>'<p class="infoLeft"><span>0</span>건</p><table><tbody class="tbody"></tbody></table>'};
 }
 throw Error('NETWORK_FORBIDDEN');
};
const {createServer}=require('../src/index');
const {createHttpServer}=require('../src/http-server');
const {createQueryLog,maskQuery}=require('../src/query-log');
let passed=0;const coverage=[];
async function check(label,fn){try{await fn();passed++;}catch{throw Error('Sensitive gate failed: '+label);}}
const rawFiles=dir=>fs.existsSync(dir)?fs.readdirSync(dir).filter(x=>x.endsWith('.jsonl')).map(x=>fs.readFileSync(path.join(dir,x),'utf8')).join(''):'';
function rejected(result){assert.equal(result.structuredContent?.error?.code,'SENSITIVE_INPUT');assert(!JSON.stringify(result).includes(phone));assert(!JSON.stringify(result).includes('synthetic-only'));}
(async()=>{
 const stderr=[],old=process.stderr.write;process.stderr.write=function(chunk,...args){stderr.push(String(chunk));return old.call(this,chunk,...args);};
 try{
  for(const profile of ['rules','finance']){
   const server=createServer({profile}),client=new Client({name:'synthetic-pii',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();await server.connect(a);await client.connect(b);
   try{
    const tools=(await client.listTools()).tools;assert.equal(tools.length,profile==='rules'?15:19);
    for(const tool of tools){
     const properties=tool.inputSchema.properties||{};
     for(const [key,schema] of Object.entries(properties)){
      const value=schema.type==='array'?[phone]:schema.type==='object'?{nested:[{value:phone}]}:phone;
      await check(profile+' '+tool.name+' '+key,async()=>rejected(await client.callTool({name:tool.name,arguments:{[key]:value}})));
      coverage.push({profile,tool:tool.name,argument:key,schema,gate:true});
     }
     await check(profile+' '+tool.name+' nested unknown',async()=>rejected(await client.callTool({name:tool.name,arguments:{extra:{nested:[phone]}}})));
    }
    for(const suffix of ['원본','원칙','조교','조문','억울합니다'])for(const value of [phone,phone.replaceAll('-','')])
     await check('prose suffix is refused before lookup '+profile,async()=>rejected(await client.callTool({name:'search_rule',arguments:{keyword:value+' '+suffix}})));
    await check('field names checked',async()=>rejected(await client.callTool({name:'search_rule',arguments:{[phone]:'normal'}})));
    await check('credential object labels',async()=>rejected(await client.callTool({name:'search_rule',arguments:{extra:{password:'synthetic-only'}}})));
    await check('gate precedes length validation',async()=>rejected(await client.callTool({name:'lookup_dongguk_rule',arguments:{query:'출장',keywords:'가'.repeat(201)+phone}})));
    await check('gate precedes type validation',async()=>rejected(await client.callTool({name:'lookup_dongguk_rule',arguments:{query:'출장',keywords:{nested:phone}}})));
   }finally{await client.close();await server.close();}
  }
  const qdir=path.join(root,'questions'),udir=path.join(root,'usage');
  const http=createHttpServer({createServer:()=>createServer({profile:'rules'}),endpointFactories:{'/mcp/rules':()=>createServer({profile:'rules'})},host:'127.0.0.1',queryLogDir:qdir,usageLogDir:udir,rateLimitPerMinute:0,rateLimitPerDay:0});await new Promise(r=>http.listen(0,'127.0.0.1',r));
  try{
   for(const args of [{query:phone},{query:phone+' 원본'},{query:phone.replaceAll('-','')+' 조문'},{query:'출장',extra:{contact:phone}},{query:'가'.repeat(2100),extra:{contact:phone}}])await check('HTTP refusal not persisted',async()=>{
    const response=await fetch(`http://127.0.0.1:${http.address().port}/mcp/rules`,{method:'POST',headers:{'Content-Type':'application/json',Accept:'application/json, text/event-stream'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'lookup_dongguk_rule',arguments:args}})});rejected((await response.json()).result);
   });
   await http.flushQueryLog();await http.flushUsageLog();assert.equal(rawFiles(qdir),'');assert(!rawFiles(udir).includes(phone));
  }finally{await http.shutdown();}
  for(const mode of ['sensitive-result','malformed','overflow','close','input-sensitive','nested-sensitive','late-sensitive'])await check('fail-closed question logging '+mode,async()=>{
   const dir=path.join(root,mode),log=createQueryLog({dir,maxCaptureBytes:512}),res=new EventEmitter();res.statusCode=200;res.write=()=>true;res.end=()=>{};
   const args=mode==='input-sensitive'?{query:phone}:mode==='nested-sensitive'?{query:'출장',facts:{x:phone}}:mode==='late-sensitive'?{query:'가'.repeat(2100)+phone}:{query:'출장'};
   log.track({},res,'/mcp/rules',Date.now(),{method:'tools/call',params:{name:'lookup_dongguk_rule',arguments:args}});
   if(mode==='sensitive-result')res.end(JSON.stringify({result:{structuredContent:{ok:false,error:{code:'SENSITIVE_INPUT'}}}}));
   else if(mode==='overflow')res.end('x'.repeat(513));else if(mode!=='close')res.end('not-json');
   res.emit(mode==='close'?'close':'finish');await log.flush();assert.equal(rawFiles(dir),'');
  });
  await check('no external lookup or stderr echo',()=>{assert.equal(requests,0);assert(!stderr.join('').includes(phone));assert(!stderr.join('').includes('synthetic-only'));});
  // Baseline ce1f52f src/finance.js: this exact 13..19-digit branch was used
  // by the public keyword gate. Keep the accepted difference explicit, not as
  // an assertion that every main refusal is preserved. Never output the values.
  const mainLongNumberGuard=/\b(?:\d[ -]?){13,19}\b/;
  const server=createServer({profile:'rules'}),client=new Client({name:'synthetic-narrowing',version:'1'}),[a,b]=InMemoryTransport.createLinkedPair();
  await server.connect(a);await client.connect(b);
  try{
   for(const [id,trunk] of [['intl-mobile-trunk-bare','010'],['intl-regional-trunk-bare','031']])
    await check('documented main-to-public allowance '+id,async()=>{
     const synthetic=['82',trunk,'0'.repeat(8)].join(''),query='연락처 '+synthetic+' 문의 근거';
     assert.equal(synthetic.length,13);assert(mainLongNumberGuard.test(query));
     assert(require('../src/sensitive-input').blocksToolInput('review_finance_case',{query}));
     allowedSyntheticQuery=query;observedSyntheticQuery=null;const before=requests;
     const result=await client.callTool({name:'search_rule',arguments:{keyword:query}});
     assert.equal(result.structuredContent?.error?.code,'NOT_FOUND');
     assert.equal(requests-before,1);assert.equal(observedSyntheticQuery,query);
     assert(JSON.stringify(result).includes(synthetic));
     assert.deepEqual(maskQuery(query),{text:'연락처 [숫자] 문의 근거',masked:['digits'],truncated:false});
     allowedSyntheticQuery=null;observedSyntheticQuery=null;
    });
  }finally{allowedSyntheticQuery=null;observedSyntheticQuery=null;await client.close();await server.close();}
  if(process.env.PII_COVERAGE_OUTPUT)fs.writeFileSync(process.env.PII_COVERAGE_OUTPUT,JSON.stringify(coverage,null,2));
 }finally{process.stderr.write=old;fs.rmSync(root,{recursive:true,force:true});}
 console.log(`Sensitive gate: ${passed} passed / 0 failed; ${coverage.length} tool/argument checks`);
})().catch(()=>{console.error('Sensitive gate test failed (synthetic input withheld)');process.exitCode=1;});

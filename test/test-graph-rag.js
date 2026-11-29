'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const { expand, graphEvidence, references, localReader } = require('../src/graph-rag');
const { createResolver } = require('../src/references');
const art = (n, title, body) => `### 제${n}조(${title})\n${body}`;
const source = { lawId: 90001, historyId: 91001, title: '실험장비규정', revisedAt: '2026.01.01' };
const target = { lawId: 90002, historyId: 91002, title: '실험변상규정', revisedAt: '2026.01.01' };
const body = art(2, '장비 분실', '장비 분실의 변상은 「실험변상규정」 제7조에 따른다.');
const targetBody = art(7, '변상', '장비 분실 시 현물로 변상한다.');
let checks = 0;
const check = (x, note) => { assert(x, note); checks++; };
function opts({ text = body, returned = text, content = targetBody, catalog = [source,target], history = [{historyId:target.historyId}], read } = {}) {
  return { rules: [{...source,excerpt:{text:returned}}], documents:new Map([[source.lawId,{historyId:source.historyId,markdown:text}]]),
    query:'장비 분실 변상',tokens:['장비','분실','변상'],directory:'/unused',contentCategory:'content-v4',ttl:{catalog:600,history:600,content:3600},
    signal:new AbortController().signal,deadline:Infinity,
    read:read || (async(category,key)=>category==='catalog'?catalog:category==='history'?history:category==='original-structure-v2'?null:{markdown:content}) };
}
(async()=>{
  let o = opts(), before=JSON.stringify(o.rules), r = await expand(o);
  check(r.additionalRules.length===1,'explicit outgoing target');
  check(r.additionalRules[0].excerpt.text===targetBody,'complete article, no invented text');
  check(r.additionalRules[0].graphPath.source.article==='제2조','source article provenance');
  check(r.additionalRules[0].graphPath.direction==='outgoing','one direction');
  check(JSON.stringify(o.rules)===before,'original response untouched');
  check(r.additionalRules[0].sourceType==='HTML 본문(캐시)','HTML fallback');
  check(r.additionalRules[0].sourceUrl.includes('lawFullView.srv?SEQ=90002&SEQ_HISTORY=91002'),'source URL');
  check((await expand(opts({returned:body.slice(0,-4)}))).additionalRules.length===0,'partial source excluded');
  check((await expand(opts({text:'## 부칙 (2020.1.1.)\n'+body}))).additionalRules.length===0,'supplement excluded');
  check((await expand(opts({text:'### 별표 1\n'+body}))).additionalRules.length===0,'form article is not a source node');
  check((await expand(opts({content:'### 별표 1\n'+targetBody}))).additionalRules.length===0,'form article is not a target node');
  check((await expand(opts({text:body.replace('제7조','부칙 제7조')}))).additionalRules.length===0,'supplement citation not main article');
  check((await expand(opts({text:body.replace('제7조','별표 7')}))).additionalRules.length===0,'appendix citation not main article');
  check((await expand(opts({content:art(7,'도서','도서의 반납기한은 일주일이다.')}))).additionalRules.length===0,'topic mismatch');
  check((await expand(opts({history:[{historyId:99999}]}))).additionalRules.length===0,'stale target revision');
  check((await expand(opts({history:null}))).additionalRules.length===0,'missing fresh history');
  check((await expand({...opts(),maxChars:5})).additionalRules.length===0,'no partial target to fit budget');
  check((await expand(opts({content:targetBody+'\n\n'+targetBody}))).additionalRules.length===0,'duplicate main article');
  check((await expand(opts({text:art(2,'장비','장비 분실은 실험변상규정을 준용한다.')}))).additionalRules.length===1,'unquoted operative reference');
  check((await expand(opts({text:art(2,'장비','장비 분실은 실험변상규정을 준용하지 않는다.')}))).additionalRules.length===0,'negation');
  check((await expand(opts({text:art(2,'장비','장비 분실 보고서에 「실험변상규정」을 적는다.')}))).additionalRules.length===0,'passing title mention');
  check((await expand(opts({catalog:[source,target,{...target,lawId:90003}]}))).additionalRules.length===0,'ambiguous target title');
  o=opts();o.rules.push({...target,excerpt:{text:targetBody}});
  check((await expand(o)).additionalRules.length===0,'already returned target');
  o=opts({content:targetBody+'\n장비 분실은 「제삼실험규정」 제3조에 따른다.'});
  check((await expand(o)).additionalRules.length===1,'no recursion');
  r=await expand(opts({text:art(2,'장비','장비 분실은 「합성실험법」 제9조를 준용한다.')}));
  check(r.externalReferences.length===1&&r.additionalRules.length===0,'external citation metadata only');
  check(r.externalReferences[0].verification==='unverified','external source is not verified law');
  o=opts();o.deadline=0;
  check((await expand(o)).status==='budget_exceeded','deadline');
  const start=performance.now();r=await graphEvidence(opts({read:()=>new Promise(()=>{})}));
  check(r.status==='budget_exceeded'&&performance.now()-start<1000,'slow supplementary read does not hold primary answer');
  const resolver=createResolver([source,target],source);
  check(references('실험변상규정을 준용한다.',resolver).length===1,'shared extractor supports opt-in document citation');
  check(references('### 제2조(장비)\n장비를 관리한다.\n\n[2026.3.13. 제7조에서 제2조로 개정·이동]',resolver).length===0,'editorial history is not a citation');
  check(references('### 제2조(장비)\n장비 분실은 제7조에 따른다.\n\n[2026.3.13. 제6조에서 제2조로 이동]',resolver).map(x=>x.article).join(',')==='제7조','real local reference kept while history removed');
  check(references('타기관 실험변상규정을 준용한다.',resolver).length===0,'unknown longer title is not a catalog suffix');
  check(references('시행령 제7조에 따라 장비를 관리한다.',resolver).length===0,'unresolved external abbreviation is not local');
  check(references('동법 제7조에 따른다.',resolver).length===0,'unresolved law anaphora is not local');
  check(references('이 규정 제7조에 따른다.',resolver).some(x=>x.scope==='same_rule'&&x.article==='제7조'),'explicit self reference');

  const root=fs.mkdtempSync(path.join(os.tmpdir(),'graph-rag-'));
  try {
    fs.mkdirSync(path.join(root,'catalog'));const f=path.join(root,'catalog/all.json');fs.writeFileSync(f,'[]');
    const read=localReader(root,new AbortController().signal);
    check(Array.isArray(await read('catalog','all',600)),'local cache read');
    fs.utimesSync(f,0,0);check(await read('catalog','all',600)===null,'expired cache');
    check(await read('../catalog','all',600)===null,'no traversal');
  } finally {fs.rmSync(root,{recursive:true,force:true});}
  console.log(`graph RAG: ${checks} checks passed`);
})().catch(e=>{console.error(e);process.exitCode=1;});

'use strict';
const {success} = require('./protocol');
const {listArticleBlocks} = require('./parsers');
const {appendixHeading,isBodyBoundary} = require('./appendices');
const {parseKeywords,articleSelectors,appendixSelectors} = require('./lookup');
const {delegationNotices,annotateDelegationExcerpt} = require('./delegation-notices');
const MAX_RULES=3, MAX_ARTICLES=3, MAX_RULE_CHARS=6000, MAX_TOTAL_CHARS=18000;
const NOTICE='질문만으로 고른 추가 근거입니다. keywords와 맞지 않을 수 있으며 적용할 규정이 확정된 것은 아닙니다. 앞의 생략 안내는 기본 발췌 기준입니다.';
const normalize=text=>String(text||'').replace(/\s+/g,' ').trim();
function eligible(args, result) {
  if(!result?.ok||!result.data?.search?.keywords?.applied||typeof args.query!=='string'||!args.query.trim()||!parseKeywords(args.keywords).length)return false;
  if(['max_rules','max_sections','max_chars','terms','rule_keyword','law_id','as_of','date','history_id'].some(k=>Object.hasOwn(args,k)))return false;
  const selectors=args.query+' '+args.keywords;
  return !articleSelectors(selectors).length&&!appendixSelectors(selectors).length;
}
// Never infer a main article from a number that appears after an attachment or
// supplementary heading. Context inside a complete article (including its table)
// remains intact. Unknown/truncated chunks are not promoted into evidence.
function mainArticles(text) {
  const lines=String(text||'').split('\n');
  const boundary=lines.findIndex(line=>isBodyBoundary(line)==='supplementary'||appendixHeading(line));
  const body=(boundary<0?lines:lines.slice(0,boundary)).join('\n')
    .replace(/^> 추가 참고 조문: 질문 낱말과 일치한 후보입니다\. 적용 대상과 조건을 확인하세요\.[ \t]*\n?/gm,'')
    .replace(/\n*\.\.\.\(블록 수 제한으로 (?:관련|원문) 블록 \d+개 생략\)\s*$/,'');
  const blocks=listArticleBlocks(body).filter(x=>!x.supplementary);
  const counts=new Map();for(const b of blocks)counts.set(b.canonical,(counts.get(b.canonical)||0)+1);
  return blocks.filter(b=>counts.get(b.canonical)===1);
}
function completeQuestionArticles(rule, document) {
  if(!document||document.sourceType!==rule.sourceType)return [];
  const full=new Map(mainArticles(document.markdown).map(b=>[b.canonical,b]));
  return mainArticles(rule.excerpt?.text).filter(b=>full.has(b.canonical)&&normalize(full.get(b.canonical).content)===normalize(b.content));
}
function unavailable(primary, reason) {
  return success(primary.text+'\n\n> 질문만 조회의 추가 근거를 확인하지 못했습니다. 기존 핵심어 조회 결과를 보존했습니다.',{
    ...primary.data,evidenceStatus:'partial',questionEvidence:{origin:'question_only',status:'unavailable',reason,additionalRules:[],supplementedRules:[]}
  });
}
function preserve(primary, question, documents, query) {
  if(!question?.ok)return unavailable(primary,question?.code||'QUESTION_LOOKUP_FAILED');
  const rules=primary.data.rules.map(rule=>({...rule,excerpt:{...rule.excerpt}}));
  const additionalRules=[],supplementedRules=[],omitted=[];let addedChars=0,text='';
  const addNotice=rule=>`\n\n## 질문만으로 고른 추가 근거: ${rule.title}\n\n> ${NOTICE}\n\n- LAW_ID / HISTORY_ID: ${rule.lawId} / ${rule.historyId}\n- 원문: ${rule.sourceUrl}\n- 원문 유형: ${rule.sourceType}\n- 조회 개정일: ${rule.revisedAt||'확인 필요'}\n- 근거 상태: ${rule.evidenceStatus}; 적용 여부·시행일은 별도 확인\n`+
    (rule.incompleteReasons?.length?`- 확인 필요 사유: ${rule.incompleteReasons.join(', ')}\n`:'')+
    (rule.scopeFirstArticle?.length?`- 적용 범위 확인: 제1조는 ${rule.scopeFirstArticle.map(x=>({seoul:'서울캠퍼스',wise:'WISE캠퍼스'}[x]||x)).join('·')}를 적고 있습니다. 질문의 캠퍼스에 적용되는지 확인하세요.\n`:'')+
    (rule.scopeNameOnly?'- 기관·캠퍼스 이름만 맞은 후보입니다. 질문 주제와의 관련성은 추가 확인이 필요합니다.\n':'')+
    (rule.warning?.message?`- 원문 조회 주의: ${rule.warning.message}\n`:'');
  for(const qr of (question.data.rules||[]).slice(0,MAX_RULES)) {
    const current=rules.find(r=>r.lawId===qr.lawId);
    if(current&&(current.historyId!==qr.historyId||current.sourceType!==qr.sourceType||current.sourceUrl!==qr.sourceUrl)) {
      omitted.push({lawId:qr.lawId,historyId:qr.historyId,currentHistoryId:current.historyId,reason:'SOURCE_MISMATCH'});continue;
    }
    const candidates=completeQuestionArticles(qr,documents.get(`${qr.lawId}:${qr.historyId}`));
    const existing=new Map(mainArticles(current?.excerpt?.text).map(b=>[b.canonical,normalize(b.content)]));
    for(const block of mainArticles(qr.excerpt?.text)) {
      if(!candidates.some(b=>b.canonical===block.canonical)&&!existing.get(block.canonical)?.includes(normalize(block.content)))
        omitted.push({lawId:qr.lawId,historyId:qr.historyId,article:block.canonical,reason:'QUESTION_ARTICLE_INCOMPLETE_OR_UNVERIFIED'});
    }
    const missing=candidates.filter(b=>!existing.get(b.canonical)?.includes(normalize(b.content)));
    if(!missing.length)continue;
    // The old keyword excerpt and ALL of its old additions have already been
    // produced. Only unused additional slots are available to this new path.
    const slots=current?Math.max(0,MAX_ARTICLES-(current.excerpt.additionalArticles?.included?.length||0)):MAX_ARTICLES;
    const chosen=[];let chars=0;
    for(const b of missing) {
      const cost=b.content.length+(chosen.length?2:0);
      if(chosen.length>=slots||chars+cost>MAX_RULE_CHARS||addedChars+chars+cost>MAX_TOTAL_CHARS){omitted.push({lawId:qr.lawId,historyId:qr.historyId,article:b.canonical,reason:'QUESTION_EVIDENCE_LIMIT'});continue;}
      chosen.push(b);chars+=cost;
    }
    if(!chosen.length)continue;
    const excerpt=chosen.map(b=>b.content).join('\n\n');addedChars+=excerpt.length;
    const provenance={origin:'question_only',lawId:qr.lawId,historyId:qr.historyId,sourceUrl:qr.sourceUrl,sourceType:qr.sourceType,articles:chosen.map(b=>b.canonical),notice:NOTICE};
    const notices=delegationNotices([{...qr,excerpt:{text:excerpt}}]);
    if(notices.length)provenance.delegationNotices=notices;
    text+=addNotice(qr)+'\n'+annotateDelegationExcerpt(excerpt,notices);
    if(current) {
      const start=current.excerpt.text.length;
      current.excerpt.text+='\n\n> '+NOTICE+'\n\n'+excerpt;
      current.excerpt.questionEvidence={...provenance,start,addedChars:excerpt.length,primaryBlockCount:current.excerpt.blockCount};
      current.excerpt.blockCount=(current.excerpt.blockCount||0)+excerpt.split(/\n\s*\n/).length+1;
      supplementedRules.push(provenance);
    } else {
      additionalRules.push({...qr,selectedBy:'question_only',evidenceOrigin:'question_only',questionEvidence:provenance,
        excerpt:{text:excerpt,blockCount:excerpt.split(/\n\s*\n/).length,completeArticles:provenance.articles,sourceExcerptTruncated:!!qr.excerpt?.truncated}});
    }
  }
  if(!text&&!omitted.length)return primary;
  if(omitted.length)text+='\n\n> 질문만 조회의 일부 근거는 추가 한도·출처 차이 또는 조문 완전성 미확인으로 보존하지 못했습니다. '+omitted.map(x=>`LAW_ID ${x.lawId} / HISTORY_ID ${x.historyId}${x.article?' '+x.article:''} (${{SOURCE_MISMATCH:'조회 출처·연혁이 다름',QUESTION_EVIDENCE_LIMIT:'추가 한도 부족',QUESTION_ARTICLE_INCOMPLETE_OR_UNVERIFIED:'완전한 본칙 조문인지 확인하지 못함'}[x.reason]||'추가 확인 필요'})`).join('; ');
  return success(primary.text+text,{...primary.data,rules,
    evidenceStatus:omitted.length||additionalRules.some(r=>r.evidenceStatus==='partial')?'partial':primary.data.evidenceStatus,
    questionEvidence:{origin:'question_only',query,notice:NOTICE,status:omitted.length?'partial':'added',limits:{rules:MAX_RULES,articlesPerRule:MAX_ARTICLES,charsPerRule:MAX_RULE_CHARS,totalChars:MAX_TOTAL_CHARS},addedChars,additionalRules,supplementedRules,omitted}
  });
}
module.exports={eligible,preserve,unavailable,mainArticles,completeQuestionArticles};

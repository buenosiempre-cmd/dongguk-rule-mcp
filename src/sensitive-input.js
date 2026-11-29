'use strict';

// Local, deterministic format checks. No input or matched value leaves this module.
// Normalization is for inspection only; masking replaces spans in the original text.
const MESSAGE = '개인번호·연락처·계좌·카드·인증정보를 제거한 업무 질문만 입력하세요. 기관 연락처도 번호·주소를 빼고 문의하세요(예: 총무팀 연락처 안내 규정).';
const FINANCE_TOOLS = new Set(['get_finance_context','get_finance_evidence','review_finance_case','search_finance_handbook']);
const normalize = value => String(value).normalize('NFKC')
  .replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g, '')
  .replace(/[‐‑‒–—―−]/g, '-');
// Only an uninterrupted number followed by a complete amount-unit token can be
// money. A formatted telephone never becomes an amount because of following prose.
// Suffixes must end the token too: a unit's first syllable is not a word boundary.
const MONEY_END = /^(?:조원|억원|만원|원|억|조)(?=$|[^\p{L}\p{N}_]|(?:으로|에서|부터|까지|보다|이며|이고|입니다|이다|은|는|이|가|을|를|의|에|로|과|와|도|만)(?=$|[^\p{L}\p{N}_]))/u;
const money = (m, i, text) => /^\d+$/.test(m) && MONEY_END.test(text.slice(i + m.length).trimStart());
function luhn(value) {
  let sum=0, twice=false;
  for(let i=value.length-1;i>=0;i--){let n=Number(value[i]);if(twice&&(n*=2)>9)n-=9;sum+=n;twice=!twice;}
  return sum%10===0;
}
// Shared definitions for blocking and log masking. Mask-only patterns deliberately
// cover ambiguous identifiers too; these must not reject public regulation queries.
const RULES = [
  {kind:'url',re:/\b(?:https?|ftp):\/\/\S+|\bwww\.\S+/gi,mask:'[URL]'},
  {kind:'email',re:/[A-Z0-9._%+-]{1,64}\s*@\s*[A-Z0-9.-]{1,253}\s*\.\s*[A-Z]{2,63}/gi,mask:'[이메일]',block:true},
  {kind:'secret',re:/(?:비밀번호|패스워드|password|passwd|api[_ -]?key|인증토큰|access[_ -]?token|refresh[_ -]?token|인증번호|OTP)\s*[:=]\s*[^\s,;]+|\bBearer\s+[A-Z0-9._~+\/-]{4,}={0,2}/gi,mask:'[비밀값]',block:true},
  {kind:'secret',re:/(?<![A-Z0-9_-])(?=[A-Z0-9_-]*[A-Z])(?=[A-Z0-9_-]*\d)[A-Z0-9_-]{24,}(?![A-Z0-9_-])/gi,mask:'[비밀값]'},
  {kind:'rrn',re:/(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\s*[-. ]?\s*[1-8]\d{6}(?!\d)/g,mask:'[주민번호]',block:(m,i,t)=>!money(m,i,t)},
  {kind:'rrn',re:/(?:주민등록|외국인등록|주민)\s*(?:번호)?\s*[:=]?\s*\d[\d\s.-]{7,40}\d/g,mask:'[주민번호]',block:true},
  {kind:'phone',re:/(?<!\d)(?:\+?82[-.\s]?0?1[016789]|01[016789]|\+?82[-.\s]?0?(?:2|[3-6][1-5])|02|0[3-6][1-5]|070|050\d?)[-.\s)]?\d{3,4}[-.\s]?\d{4}(?!\d)|(?<!\d)1[568]\d\d[-.\s]?\d{4}(?!\d)/g,mask:'[전화번호]',block:(m,i,t)=>!money(m,i,t)},
  {kind:'card',re:/(?<!\d)(?:(?:2[2-7]|5[1-5]|[46]\d)\d{2}[-\s.]\d{4}[-\s.]\d{4}[-\s.]\d{3,4}|3[47]\d{2}[-\s.]\d{6}[-\s.]\d{5})(?!\d)/g,mask:'[카드번호]',block:(m,i,t)=>!money(m,i,t)},
  {kind:'card',re:/(?<!\d)(?:3[47]\d{13}|(?:2[2-7]|5[1-5]|[46]\d)\d{14})(?!\d)/g,mask:'[카드번호]',block:(m,i,t)=>luhn(m)&&!money(m,i,t)},
  {kind:'card',re:/(?<!\d)\d{4}([-\s])\d{4}\1\d{4}\1\d{3,4}(?!\d)/g,mask:'[카드번호]'},
  {kind:'card',re:/카드\s*(?:번호)?\s*[:=]?\s*\d[\d\s.-]{7,40}\d/g,mask:'[카드번호]',valueOnly:true,block:true},
  {kind:'account',re:/계좌\s*(?:번호)?\s*[:=]?\s*\d[\d\s.-]{7,40}\d/g,mask:'[계좌번호]',valueOnly:true,block:true},
  {kind:'bizno',re:/(?<!\d)\d{3}-\d{2}-\d{5}(?!\d)/g,mask:'[사업자번호]'},
  {kind:'account',re:/(?<!\d)\d{2,6}(?:[-\s]\d{2,8}){2,4}(?!\d)/g,mask:'[계좌번호]',when:m=>m.replace(/\D/g,'').length>=10},
  {kind:'digits',re:/(?<![\d.,])\d{7,}(?![\d.,])/g,mask:'[숫자]'},
];
// Compatibility policy: keep the old finance denials, including ambiguous long
// numbers, in one place. Public tools use only the narrower blocking rules above.
const LEGACY_FINANCE = /\b01[016789][ -]?\d{3,4}[ -]?\d{4}\b|[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}|(?:계좌|카드|주민등록)\s*(?:번호)?\s*[:=]?\s*\d[\d -]{7,}\d|\b\d{6}\s*[- ]\s*[1-8]\d{6}\b|\b(?:\d[ -]?){13,19}\b|(?:비밀번호|password|api[_ -]?key|인증토큰)\s*[:=]\s*\S+/i;
function numericView(text) {
  const map=[],chars=[];
  for(let i=0;i<text.length;i++){
    if(/[\s.-]/.test(text[i])&&i>0&&/\d/.test(text[i-1])){
      let j=i;while(j<text.length&&/[\s.-]/.test(text[j]))j++;
      if(j<text.length&&/\d/.test(text[j])){i=j-1;continue;}
    }
    map.push(i);chars.push(text[i]);
  }
  return {text:chars.join(''),map};
}
function matches(text, blockedOnly, visit, original=null) {
  for(const rule of RULES){
    if(blockedOnly&&!rule.block)continue;
    // Fresh regex per traversal, so neither async callers nor global lastIndex
    // state can influence another request.
    const re=new RegExp(rule.re.source,rule.re.flags);let m;
    while((m=re.exec(text))){
      if(rule.when&&!rule.when(m[0]))continue;
      if(blockedOnly&&typeof rule.block==='function'&&!rule.block(m[0],m.index,text)){
        const groups=original&&rule.kind==='card'?original(m.index,m.index+m[0].length).match(/\d+/g):null;
        if(!groups||!(groups.length>=13&&groups.every(g=>g.length===1)))continue;
      }
      if(visit(rule,m.index,m.index+m[0].length))return true;
    }
  }
  return false;
}
function sensitiveString(value,{finance=false}={}) {
  const text=normalize(value);
  if(finance&&LEGACY_FINANCE.test(text))return true;
  if(matches(text,true,()=>true))return true;
  if(/\d[\s.-]+\d/.test(text)){const v=numericView(text);return matches(v.text,true,()=>true,(a,b)=>text.slice(v.map[a],v.map[b-1]+1));}
  return false;
}
const SECRET_KEY=/^(?:password|passwd|token|secret|client[_ -]?secret|api[_ -]?key|access[_ -]?token|refresh[_ -]?token|authorization|인증토큰|비밀번호|인증번호|otp)$/i;
const NUMBER_KEY=/^(?:account(?:[_ -]?number)?|card(?:[_ -]?number)?|rrn|ssn|계좌(?:번호)?|카드번호|주민등록번호|외국인등록번호)$/i;
function hasSensitiveInput(value,options={}) {
  const pending=[value],seen=new Set();
  while(pending.length){
    const item=pending.pop();
    if(typeof item==='string'){if(sensitiveString(item,options))return true;}
    else if(item&&typeof item==='object'&&!seen.has(item)){
      seen.add(item);
      for(const [key,v] of Object.entries(item)){
        if(sensitiveString(key,options))return true;
        const k=normalize(key);
        if(SECRET_KEY.test(k)&&((typeof v==='string'&&v.trim())||typeof v==='number'||(v&&typeof v==='object'&&Object.keys(v).length)))return true;
        if(NUMBER_KEY.test(k)&&typeof v!=='object'&&v!=null&&sensitiveString('계좌: '+String(v),options))return true;
        pending.push(v);
      }
    }
  }
  return false;
}
// Grapheme boundaries retain normalization expansions/compositions (e.g. Roman
// numerals, ligatures, combining Hangul) as whole original spans. Removed format
// characters inside a match are covered by its original start/end positions.
const graphemes = new Intl.Segmenter('und', {granularity:'grapheme'});
function inspectionView(original) {
  const text=normalize(original);
  if(text===original)return {text,range:(a,b)=>[a,b]};
  const starts=[],ends=[],parts=[];
  for(const {segment,index} of graphemes.segment(original)){
    const part=normalize(segment);parts.push(part);
    for(let i=0;i<part.length;i++){starts.push(index);ends.push(index+segment.length);}
  }
  return {text:parts.join(''),range:(a,b)=>[starts[a],ends[b-1]]};
}
function maskSensitiveText(value,{maxInputChars=Infinity}={}) {
  const original=String(value),view=inspectionView(original),text=view.text,spans=[];
  const add=(rule,start,end)=>{
    if(rule.valueOnly)start+=text.slice(start,end).search(/\d/);
    [start,end]=view.range(start,end);
    // Detect the complete token first, then clip only its original output span.
    if(start>=maxInputChars)return;
    end=Math.min(end,maxInputChars);
    const overlap=spans.filter(s=>start<s.end&&end>s.start);
    if(overlap.some(s=>s.start<=start&&s.end>=end))return;
    // A wider secret can include an already matched email. Merge the whole span
    // rather than leaving the remainder of the credential visible.
    for(const s of overlap){start=Math.min(start,s.start);end=Math.max(end,s.end);spans.splice(spans.indexOf(s),1);}
    spans.push({start,end,rule});
  };
  matches(text,false,(rule,start,end)=>{add(rule,start,end);return false;});
  if(/\d[\s.-]+\d/.test(text)){
    const view=numericView(text);
    matches(view.text,true,(rule,start,end)=>{add(rule,view.map[start],view.map[end-1]+1);return false;},(a,b)=>text.slice(view.map[a],view.map[b-1]+1));
  }
  spans.sort((a,b)=>a.start-b.start);
  let output='',cursor=0;const kinds=[];
  for(const s of spans){output+=original.slice(cursor,s.start)+s.rule.mask;cursor=s.end;if(!kinds.includes(s.rule.kind))kinds.push(s.rule.kind);}
  return {text:output+original.slice(cursor,maxInputChars),masked:kinds};
}
function blocksToolInput(name,args){return hasSensitiveInput(name)||hasSensitiveInput(args,{finance:FINANCE_TOOLS.has(name)});}
module.exports={hasSensitiveInput,blocksToolInput,maskSensitiveText,MESSAGE,FINANCE_TOOLS};

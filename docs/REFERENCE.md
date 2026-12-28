# 운영·조회 참고

소개용 [README](../README.md)를 재구성하면서, 그 전에 README에 있던 문장 전체를 이 문서로 옮겼습니다. 응답 필드, 전문·상위법령 계약, 공용 서버 경로, 타대학 비교 범위가 포함됩니다. 첫 연결과 사용 장면은 README를, 구성원 안내는 [COP_GUIDE.md](COP_GUIDE.md), 서버 운영은 [OPERATIONS.md](OPERATIONS.md)를 보세요.

---

# 동국 규정 MCP

동국대학교 구성원이 AI에서 [공식 통합규정관리시스템](https://rule.dongguk.edu/)의 규정·조문·별표·개정 이력을 찾는 읽기 전용 MCP 서버입니다. **기본 `rules` 프로필은 공개 규정용**이며, 내부 재무지식 기능은 별도 `finance` 프로필로 선택합니다.

[구성원 시작 페이지](https://dgu.kr-univ-rules.com/guide) · [상세 사용 가이드](COP_GUIDE.md) · [운영 가이드](OPERATIONS.md) · [CoP 평가 가이드](EVALUATION.md) · [GitHub 릴리스](https://github.com/buenosiempre-cmd/dongguk-rule-mcp/releases/tag/v0.15.28)

**v0.12.0**은 HWP 원문을 우선해 조문을 비교하고, 표의 셀 좌표·병합 범위·값과 포함된 그림의 파일 내용을 함께 비교합니다. 문서마다 실제 추출 범위와 미지원 항목을 표시하며, HWP를 읽지 못해 HTML로 대체한 결과는 부분 비교로 남깁니다. [v0.12.0 변경 기록](RELEASE-v0.12.0.md)에서 범위를 확인하세요. 출장비·외부 강사료의 교내 규정·한국법령 공동 조회 기능은 유지합니다. [자동 법령 연계 안내](AUTO_LEGAL_INTEGRATION.md) · [v0.10.4 변경 기록](review-2026-10-27.md) · [이전 개선 기록](review-2026-10-07.md) · [빠른 사용과 운영 설정](PERFORMANCE.md)

개발판 **v0.14.0**은 규정이 인용한 국가 법령 조문의 원문을 함께 가져오는 `get_rule_references(include_law_text=true)`와, 최근 개정된 규정과 변경 조문을 정리해 Slack에 올리는 `npm run weekly-updates`를 추가했습니다.

**v0.15.18**은 두 가지를 더합니다. 조회한 판본의 최신 부칙에 적힌 시행일이 조회일(KST) 뒤이면 `lookup_dongguk_rule`·`get_rule_content`·`get_rule_full_text`·`verify_rule_citations` 응답 앞과 구조화 결과(`futureEditionNotice(s)`)에 그 사실과 직전 판본 조회 방법을 알립니다. 직전 판본이 지금 시행 중인지는 판단하지 않습니다. 또 "○○규정에서 …하나요?" 같은 문장형 질문이 제목 후보가 여럿이라는 이유로 `AMBIGUOUS_RULE` 오류로 끝나던 경우, 질문 전체로 다시 찾아 후보 규정을 여러 개 돌려줍니다. 규정 선택·순위·발췌는 v0.15.17과 같습니다.

**v0.15.17**은 `lookup_dongguk_rule`에 `keywords`를 함께 넣은 조회에서 질문만으로 고르던 조문을 잃지 않게 합니다. 자동 조회(`max_sections`·조문 선택자 없음)일 때 질문이 고른 본칙 조문을 keywords 발췌 뒤에 최대 3개까지 덧붙이고 `excerpt.additionalArticles`로 표시합니다. 규정 상위 3 구성과 질문만 조회의 응답은 v0.15.16과 같습니다.

**v0.15.16**은 기본값을 바꿉니다. 순위 결합(hybrid)과 일상어 이름 사전이 설정 없이 켜지고(`DONGGUK_MCP_RANKING=legacy`, `DONGGUK_MCP_LABELS=0`으로 끔), 미완성인 재무 컨텍스트 도구 2개(`get_finance_context`, `get_finance_evidence`)는 기본 목록에서 빠집니다(finance 프로필 + `DONGGUK_FINANCE_CONTEXT_ENABLED=1`로 켬). `compare_university_rules`는 서울시립대 등 번호 없는 본문 문단을 복원하고, 제목에 폐지 상태가 괄호·날짜로 표시된 규정을 비교에서 뺍니다. 캠퍼스 "적용 범위 확인" 안내는 조회한 원문의 제1조로 다시 확인한 뒤 붙입니다.

**v0.15.15**는 `lookup_dongguk_rule`가 한 규정만 보여 주는 조건을 좁히고 짧은 규정의 발췌를 넓힙니다. 질문과 `campus` 인자가 캠퍼스를 말하지 않으면 제목이 캠퍼스 전용인 규정은 한 규정으로 확정하지 않고 후보를 함께 보여 주며, 제1조가 다른 캠퍼스만 적은 규정에는 적용 범위 확인 안내를 붙입니다. 질문으로 찾은 규정의 본문이 2,000자 이하이고 문자 한도 안에 모두 들어가면 조문을 고르지 않고 본문 전체를 보여 줍니다(`excerpt.wholeBody`). 기본 설정의 응답이 일부 달라집니다.

**v0.15.14**는 확인하지 못한 것을 맞는 것처럼 보이지 않게 하는 표시를 더합니다. `verify_rule_citations`는 낫표 없이 쓴 국가 법령명(…법·법률·시행령·시행규칙, 띄어 쓴 … 규칙)과 그 뒤 조문을 앞의 교내 규정에 붙이지 않고 국가 법령 후보나 출처 미확인으로 알리며, 원문이 조문 번호를 `제제69조`처럼 잘못 적은 줄이 있으면 "없음" 대신 확정하지 못함을 알립니다. `lookup_dongguk_rule`·`search_rule_deep`는 규정에 없는 낱말의 앞부분을 떼어 찾았을 때 뜻이 달라질 수 있다는 경고를 응답 앞에 내고, 발췌한 조문이 기준을 지침 등에 넘기면("따로 정한다") 그 문단 옆에 알립니다. `get_rule_upper_laws`·`get_rule_references`는 낫표·조문 번호 없는 법명도 공식 명칭 대조 뒤 반영하고, `compare_university_rules`는 재무 주제에서 주제와 맞는 조문을 앞에 두고 약한 후보를 표시합니다. 규정 조회의 규정·조문 선택은 v0.15.13과 같습니다.

**v0.15.13**은 근거를 어디까지 확인했는지 알리는 표시를 다듬습니다. `get_rule_upper_laws`는 법령 서버가 조문 제목·목차만 돌려주면 본문을 확보한 것으로 표시하지 않고, 검증에 실패한 본문을 캐시에 남기지 않습니다. 법명 뒤에 약칭 괄호가 붙은 인용과 접속사가 든 긴 법명을 더 잘 읽고, `get_rule_references`의 법령 본문 조회 상태가 전체 상태에 반영됩니다. `compare_university_rules`는 경과조치 문구 때문에 미확인이 되던 시행일을 되살리고, 규정 제목에 없는 기본 학사 주제를 제목 후보가 없을 때 학칙에서 찾으며, 조문 경계가 의심되면 확인 필요 표시를 붙입니다. 회원용 사안 검토는 기준일을 줘도 계정 후보를 내고 "적용 회계연도는 부칙 확인 필요"를 안내합니다. 규정 조회(`lookup_dongguk_rule`) 결과는 v0.15.12와 같습니다. [변경 기록](../CHANGELOG.md)

**v0.15.12**는 시행일 표시 두 곳을 고칩니다. `get_rule_upper_laws`는 현행 시행일을 지정해 법령 본문을 받고, 본문 시행일이 다르거나 없으면 현행 조문으로 내보내지 않습니다. `compare_university_rules`는 한 부칙에 일반 시행일이 여럿이면 시행일을 미확인으로 표시합니다. 조문 단위 의미검색과 규정 후보 순위 결합(`hybrid`)·일상어 이름 사전이 선택 기능으로 들어갔고, 따로 설치하거나 켜지 않으면 조회 결과는 v0.15.11과 같습니다(응답에 `search.semantic: false`만 더해짐). [변경 기록](../CHANGELOG.md) · [순위 결합 설명](ranking.md)

**v0.15.11**은 자연어 질문 조회를 일반 규칙으로 다듬고 `lookup_dongguk_rule`에 `keywords`(호출하는 AI가 넘기는 규정 용어 핵심어) 입력을 더합니다. `verify_rule_citations`는 날짜가 붙은 부칙과 별표·별지·호·목 같은 미지원 인용을 상위 조문으로 줄여 확인됨으로 세지 않고 확인필요로 남깁니다. HTML 본문에서 번호 없는 본문과 이어지는 문장이 빠지던 문제를 고쳤고, 이 때문에 본문 캐시가 `content-v4`로 바뀌어 설치 뒤 `--build-index`로 전문 색인을 다시 만들어야 합니다. [변경 기록](../CHANGELOG.md) · [캐시 이행 절차](content-parser-repair.md)

**v0.15.10**는 같은 컴퓨터(loopback 주소)의 로컬 법령 서버를 쓸 때 `get_service_info`의 `legalCalls.quota`를 `shared_keyless` 대신 `local_operator_key`로 표시합니다. 조회 동작은 v0.15.9와 같습니다. [변경 기록](../CHANGELOG.md)

**v0.15.9**는 법령 서버 응답을 공유 캐시하고 429(요청 한도 초과)를 짧게 재시도해 상위·인용 법령 조회가 한도에 덜 걸리게 하고, 상위법령의 남은 법령을 `law_offset`으로 이어서 확인하게 합니다. 모든 도구가 기본으로 켜집니다. [변경 기록](../CHANGELOG.md)

이전 v0.15.8은 타대학 대표 규정의 개정일·본문 지문·조회 실패를 직전 기록과 비교하는 `university-watch`와, 사용 중 비교 실패를 집계하는 선택적 사용 로그를 추가합니다. 캐시 10분은 유지하고 본문은 장기 저장하지 않습니다. 기본은 출력만 하며 실제 Slack 게시에는 `--post`가 필요합니다. [변경 기록](../CHANGELOG.md)

이전 v0.15.7은 타대학 비교에 홍익(`hongik`)·한양(`hanyang`)·성균관(`skku`)·세종(`sejong`)·가천(`gachon`)을 추가합니다. 공개된 목록·본문만 읽고 조문만 비교하며, 별표·표·그림 본문은 비교 근거로 올리지 않습니다. 한국외대와 상명대는 넣지 않았습니다. [변경 기록](../CHANGELOG.md)

이전 v0.15.6은 타대학 비교에 중앙대(`cau`) PDF 조문 어댑터를 더합니다. 목록 개정일과 PDF 경로를 대조해 첨부를 고르고, 비교 범위는 조문으로 유지하며 표·별표·부록·서식은 PDF 원문에서 확인하도록 안내합니다. [변경 기록](../CHANGELOG.md)

이전 v0.15.5는 `get_rule_upper_laws(include_text=true)`로 규정 조문 원문과 인용한 현행 국가 법령 조문 원문을 나란히 보여 줍니다. 잘림·미확보·생략은 부분 조회로 남기고, 충돌·적용 여부는 판정하지 않습니다. [변경 기록](../CHANGELOG.md)

이전 v0.15.4는 지정한 규정의 조문·부칙·별표·서식 전문을 HWP 우선으로 돌려주는 `get_rule_full_text`를 추가합니다. 긴 문서는 같은 개정본·출처·추출문 해시의 cursor로 이어 받고, 일부 전달·HTML 대체·추출 누락은 부분 조회로 남깁니다. 공개 도구는 15개입니다. [변경 기록](../CHANGELOG.md)

이전 v0.15.3은 자연어 질문의 어미·의문사를 정리하고 규정 용어로 검색을 넓힙니다. 모호한 후보는 최대 3개 규정의 미확정 발췌로 보여 주며, 명시한 발췌 조건·조문 선택자와 기관·캠퍼스 범위를 보존합니다. 반환 개수에 맞는 선택 상태와 별도 실조회 평가 스크립트도 포함합니다. [변경 기록](../CHANGELOG.md)

이전 v0.15.2는 근거 조회 상태가 실제보다 좋게 표시되던 문제를 고쳤습니다. 재무 근거 조회(`get_finance_evidence`, `review_finance_case`)는 하위 규정 조회가 일부 조회면 그대로 일부 조회로 표시하고, `get_rule_upper_laws`는 법령 본문이 잘리거나 오지 않은 경우를 `textCoverage`로 따로 알립니다. 새 기능은 없습니다. [변경 기록](../CHANGELOG.md)

이전 개발판 v0.15.1은 타대학 규정 비교를 크게 넓혔습니다. 같은 사안을 규정명이 아니라 주체·행위·규율 요소로 정의한 **사안 프레임**(겸직·여비·연구비·등록금 반환·퇴직급여·근로장학·장학금)으로 조문을 고르고 규율 요소 × 대학 대조표를 보여 주며, 규정 제목 검색을 먼저 돌려 전담 규정을 찾습니다. 비교 대상은 경희·숙명여대·광운·명지·서강·이화·서울대(OC 키 필요)·연세가 더해져 13곳이고, 고려대는 공개 규정 범위만 조회합니다. 규정명이 없는 자연어 질문이 30초 뒤 실패하던 `lookup_dongguk_rule`도 색인 우선 조회로 고쳤습니다. [변경 기록](../CHANGELOG.md)

이전 개발판 v0.15.0은 규정이 인용한 국가 법령을 현행 법령 목록과 대조하는 `get_rule_upper_laws`와, 동국대와 타대학 규정의 주제어 일치 조문을 나란히 보여 주는 `compare_university_rules`(운영자가 켤 때만 동작)를 추가했습니다. 띄어 쓴 규정명 인식과 법령 인용 추출도 고쳤습니다. [변경 기록](../CHANGELOG.md)

**v0.13.0**은 여러 규정의 개정 여부를 한 번에 점검하는 `check_rule_updates`, 규정이 인용한 교내 규정·국가 법령과 그 규정을 인용한 교내 규정을 찾는 `get_rule_references`, 전체 공개 규정의 전문 색인을 추가했습니다. 색인이 있으면 `search_rule_deep`이 공식 사이트 전문검색 대신 색인에서 후보를 찾고 현행 개정본과 대조합니다. [점검 기록](review-2026-11-11.md)

이전 개발판 v0.12.3은 부칙이 본칙과 섞여 `제1조`·`제2조` 조회와 인용 검증이 막히던 문제를 고치고, `부칙(2024.8.27.) 제1조`처럼 부칙 개정일로 조문을 고를 수 있게 했습니다. 규정명이 없는 질문과 원문에 없는 단어가 섞인 전문검색은 핵심어로 다시 찾습니다. [점검 기록](review-2026-11-09.md)

이전 개발판 v0.12.2는 “여비규정 별표를 보여줘” 같은 자연어 질문에서 별표를 놓치는 문제를 고치고, 표 아래 여러 문단의 주석을 함께 반환합니다. 별표 번호·가지번호를 구분하며, 원문에서 별표 본체를 찾지 못하면 미확인 상태를 표시합니다. [별표 조회 수정](appendix-query-2026-11-05.md)과 이전 [유지보수 및 새 기능 검토](review-2026-11-05.md)에 범위·검증을 정리했습니다. 아래 개인 설치 링크는 v0.15.19 패키지를 가리킵니다. 공용 서버 반영은 별도 배포 후 확인합니다.

## 시작하기

| 방법 | 준비 | 연결 |
|---|---|---|
| 공용 서버 | 원격 MCP 지원 앱. 인증 없이 주소만 입력 | `https://dgu.kr-univ-rules.com/mcp/rules` |
| 내 PC | Node.js 20.19 이상 20계열 또는 22.12 이상, 로컬 MCP 지원 앱 | 아래 GitHub 릴리스 설치, 공유 토큰 불필요 |

앱별 등록 방법(Claude Desktop, Claude Code, Cursor, Codex, ChatGPT)은 [README의 설치](../README.md#설치-주소-하나만-넣으면-됩니다)에 있습니다. 재무 도구가 더해진 `/mcp` 주소는 구성원 토큰이 필요하며, 토큰은 운영자(동국대 재무팀 담당자)에게 개별 요청합니다.

공용 주소는 공개 규정 조회 전용이며 접속한 곳(IP)마다 1분 60회까지 받습니다(하루 한도는 2026-11-29부터 없습니다). 넘으면 HTTP 429와 재시도 시간을 돌려줍니다. 동국대학교의 공식 서비스가 아닌 개인 운영 도구입니다. 앱·요금제·기관 정책별 연결 가능 여부는 실제 환경에서 확인해야 합니다.

### 개인 설치

**npm 레지스트리는 현재 미발행**입니다. GitHub의 고정 버전 패키지로 설치합니다.

```bash
npm install -g https://github.com/buenosiempre-cmd/dongguk-rule-mcp/releases/download/v0.15.28/dongguk-rule-mcp-0.15.28.tgz
dongguk-rule-mcp --version
dongguk-rule-mcp --doctor --json
```

[tgz를 내려받아](https://github.com/buenosiempre-cmd/dongguk-rule-mcp/releases/download/v0.15.28/dongguk-rule-mcp-0.15.28.tgz) `npm install -g ./dongguk-rule-mcp-0.15.28.tgz`로 설치해도 됩니다. 설치 권한이 제한된 기관 PC에서는 [직접 실행 방법](COP_GUIDE.md) 또는 공용 연결을 확인하세요.

사용할 앱의 설정 예시를 출력합니다. 아래 중 하나를 선택해 기존 MCP 설정에 추가한 뒤 앱을 완전히 종료하고 다시 실행합니다.

```bash
dongguk-rule-mcp --print-config codex
dongguk-rule-mcp --print-config claude
dongguk-rule-mcp --print-config cursor
```

업데이트 뒤에는 설치 파일의 `--version`, 공용 서버의 `/health`, 실제 앱 연결의 `get_service_info` 버전을 각각 확인합니다. Codex의 기존 연결이 구버전을 유지하면 앱을 완전히 종료한 뒤 다시 실행하고 같은 도구로 재확인합니다. Aside의 도구 목록 갱신과 확인 절차는 [운영 가이드](OPERATIONS.md#클라이언트와-기존-연결-갱신)를 따릅니다.

출력은 현재 Node와 설치 경로를 사용하며 앱 설정을 직접 변경하지 않습니다. 패키지를 이동·삭제한 경우 새 경로에서 설정을 다시 출력합니다. `--doctor --json`은 오프라인 설치 점검이고, `--doctor --json --live`는 대표 공개 규정 조회를 추가합니다. 설치 진단만으로 앱 연결·모든 원문·업무 적용이 검증되지는 않습니다.

### 첫 질문

> 동국 규정 MCP의 `get_service_info`로 버전과 도구를 확인해줘. 이어서 `lookup_dongguk_rule`로 출장 관련 규정을 찾아줘. 소속·캠퍼스는 [입력], 신분은 [입력], 업무 기준일은 [YYYY-MM-DD]야. 정확한 규정명·LAW_ID·HISTORY_ID·조문/별표·원문 링크를 보여주고, 적용범위·시행일·표의 행과 단위를 확인하기 전 금액이나 전결권자를 확정하지 마.

### 평소 빠르게 질문하기

연결 확인 후에는 `get_service_info`를 매번 부를 필요가 없습니다. 규정명과 핵심어를 포함해 바로 조회하고, 근거가 충분하면 같은 검색·본문·목차를 반복 조회하지 않습니다.

> 동국규정에서 여비규정의 국내 숙박비 기준을 찾아줘. 관련 조문·별표와 원문 링크를 먼저 보여주고 핵심만 짧게 정리해줘. 근거가 부족하거나 잘렸으면 그 부분만 추가 확인해줘.

`lookup_dongguk_rule` 한 번으로 검색·최신 개정본·원문 HWP·관련 별표를 함께 받습니다. 짧은 답변과 별개로 필요한 표의 행·단위·주석, 적용범위와 시행일은 확인해야 합니다. [앱 지침 예시와 캐시 사전 준비](PERFORMANCE.md)

급여·출장비·위임전결·과거 감사·기안문 인용에 바로 적용할 질문과 도구 입력 예시는 [업무 활용 가이드](WORKFLOWS.md)를 참고하세요.

## 공개 규정 도구 — 기본 19개

| 도구 | 용도 |
|---|---|
| `get_service_info` | 버전·프로필·도구 범위·이용 안내 확인 |
| `lookup_dongguk_rule` | 기본 조회: 자연어/규정명 검색 → 개정본 → HWP 조문·별표 발췌; `law_id` 직접 선택 지원 |
| `search_rule` | 제목·전문으로 규정 후보 목록 검색 |
| `get_rule_content` | 선택한 규정의 본문·조문·장·별표·키워드 조회 |
| `get_rule_full_text` | LAW_ID(선택 HISTORY_ID)의 조문·부칙·별표·서식 텍스트 전문. HWP 우선, 긴 문서는 여러 번에 나누어 받으며 다음 부분은 `cursor` 인수로 이어받기 |
| `get_rule_toc` | 목차 조회 |
| `list_rule_history` | 개정 이력 조회 |
| `applicable_rule` | 기준일 이전 개정본 후보, 부칙의 명시 시행일 대조, 현행 대비 조문·별표 변경 |
| `compare_rule_versions` | HWP 조문 우선 비교와 별표·서식 텍스트, 표 셀·병합 범위, 그림 파일 내용 비교 |
| `verify_rule_citations` | 비식별 문장의 규정명·조문·제목·항·별표 인용 실존 점검, 법령 서버 연결 시 국가 법령 조문 대조 |
| `search_rule_deep` | 여러 규정의 전문과 관련 조문 탐색. 전문 색인이 있으면 색인 사용(`mode`로 선택) |
| `check_rule_updates` | 여러 규정의 개정 여부 일괄 점검, 기준일 이후 개정된 규정 목록 |
| `get_rule_references` | 규정·조문이 인용한 교내 규정·국가 법령과 역방향 인용(색인 필요). `include_law_text=true`이면 인용된 법령 조문의 현행 원문까지 |
| `get_rule_upper_laws` | 규정·조문이 인용한 국가 법령을 현행 법령 목록과 대조: 현행 여부·시행일, 인용 조문의 존재·삭제, 옛 법령명, 규정 개정 뒤 법령 개정, 시행예정 개정을 점검 신호로 표시. `include_text=true`이면 규정 조문 원문과 현행 법령 조문 원문을 2열 대조 |
| `find_rules_by_law` | 국가 법령·조문을 인용한 규정 조문을 거꾸로 조회(전문 색인 필요). `amendment`를 주면 그 개정으로 바뀐 조문을 인용한 규정만, 전후 문구·조문별 시행일·조문 이동 여부와 함께 |
| `compare_university_rules` | 동국대와 타대학(최대 5개) 규정에서 주제어가 든 조문을 학교별로 나란히 표시. 기본 켜짐(운영자가 `DONGGUK_UNIVERSITY_COMPARISON_ENABLED=0`으로 끌 수 있음), 자세한 범위는 아래 "타대학 규정 비교" |
| `compare_university_topic` | 한 주제를 등록된 타대학 전체와 동국대에서 한 번에 비교. 위임전결 금액·결재권한·계약 금액은 저장된 원문 인용을 쓰고, 금액은 원문 문장만 인용하며 없으면 추정하지 않음. 규정을 찾지 못하면 `자료 없음` |
| `find_approval_authority` | 업무와 금액에 맞는 줄을 위임전결규정 별표에서 찾아 전결권자 표시. `organization`으로 WISE캠퍼스·산학협력단 규정 선택. 금액은 가장 좁은 구간에 맞추며, 표시가 하나가 아닌 줄은 확인 필요로 알림 |
| `check_citation_drift` | 규정끼리의 인용을 지금 조문과 대조해 없는 조문, 삭제된 조문, 번호가 옮겨진 조문, 제목이 다른 조문, 없는 항을 점검 신호로 표시(전문 색인 필요). 오류 판정이 아니라 다시 볼 지점 |

제목 검색·공식 사이트 전문검색의 기본 단일 조회에서 후보가 모호하면 `AMBIGUOUS_RULE`과 후보 목록을 반환합니다. 자연어 색인 조회에서는 아래와 같이 최대 3개 규정의 미확정 미리보기를 반환합니다. 제목·적용범위를 확인한 뒤 후보의 `LAW_ID`를 `lookup_dongguk_rule`의 `law_id`로 보내 선택합니다. 관련 없는 첫 검색 결과를 업무 근거로 확정하지 않습니다.

**캠퍼스 자동필터는 없습니다.** 공식 화면의 `LAWGROUP`은 캠퍼스 구분이 아닌 문서 종류입니다. 잘못된 `seoul=1 / wise=2` 매핑을 제거했습니다. `campus`는 업무 맥락으로 보존하고 전체 통합목록을 검색하며 `filterApplied:false`를 표시합니다. 서울·WISE·법인 등 소속과 교원·직원·학생 등 대상의 적용범위는 원문에서 확인해야 합니다. [공식 검색 화면](https://rule.dongguk.edu/lmxsrv/main/main.srv), [통합 규정목록](https://rule.dongguk.edu/lmxsrv/law/lawTree.srv) — 2026-09-08 확인.

## 근거의 범위와 한계

- **시점:** 최신 연혁은 최대 10분 캐시합니다. `applicable_rule`은 개정일을 바탕으로 후보를 찾으며 시행일·경과조치·소급 적용까지 최종 확정하지 않습니다.
- **원문 품질:** HWP 추출 실패·HTML 대체·빈 본문·발췌 잘림·검색어 미일치를 구분합니다. 비교 결과에는 문서별 추출 범위와 실제 미지원 객체·누락 진단을 남깁니다. 공식 API가 아닌 웹 원문 파싱이므로 사이트 변경의 영향을 받습니다.
- **개정 비교:** 양쪽 개정본의 HWP 조문을 우선 비교합니다. HWP를 읽을 수 없으면 HTML 조문으로 대체하고 부분 상태와 대체 사유를 표시합니다. 기본값인 `include_appendices:true`에서는 별표·서식 텍스트와 표의 셀 좌표·행/열 병합 범위·값, 포함된 그림 파일의 SHA-256 해시도 비교합니다. `include_appendices:false`는 별표·서식 비교를 생략하며 HWP 조문 우선 원칙은 유지합니다.
- **결과 해석:** 그림 파일의 동일·변경 판정은 OCR, 그림 속 문구의 의미 해석 또는 페이지 배치 비교를 뜻하지 않습니다. 실제 추출 누락·미지원 객체·식별 모호성은 부분 상태로 남기며 “변경 없음”으로 단정하지 않습니다. 시행일과 업무 적용성은 부칙·적용범위를 별도로 확인합니다.
- **전문 색인:** `dongguk-rule-mcp --build-index`로 만든 HTML 본문 색인은 후보를 찾는 데 사용하며, 별표 내용은 순위에 반영되지 않습니다. `search_rule_deep`은 색인 결과를 현행 목록의 최신 개정본과 대조하고, 개정된 규정은 다시 읽습니다. 색인이 없거나 8일을 넘기면 공식 사이트 검색으로 대체합니다. `lookup_dongguk_rule`은 오래된 색인도 후보 탐색에 사용하되 오래됨을 표시하고, 선택한 규정의 연혁·원문을 별도로 조회합니다(기존 캐시 정책 적용). 별표·금액표는 이 통합 조회의 원문 발췌로 확인합니다.
- **의미검색(선택):** 운영자가 로컬 임베딩 런타임을 설치하고 `--build-semantic-index`를 실행한 서버에서만 `lookup_dongguk_rule`의 자연어 질문 조회에 조문 단위 의미검색을 함께 씁니다. 낱말 색인을 보조해 규정 순위를 조정하고, 규정 안에서는 낱말과 뜻을 같은 비중으로 합쳐 조문 순서와 개수를 정합니다([설명](ranking.md#후보와-조문을-얼마나-보여-줄지)). 적용 규정을 확정하지는 않습니다. 별표·서식은 범위 밖이고, 설치하지 않았거나 불러오지 못하면 낱말 색인만으로 답합니다. 사용 여부는 응답의 `search.semantic`에 표시합니다.
- **범위 판별(기본 켜짐):** 순위 결합과 일상어 이름 사전을 기본으로 사용합니다. `DONGGUK_MCP_RANKING=legacy`, `DONGGUK_MCP_LABELS=0`으로 각각 끄며 변수 삭제·빈 값·모르는 값은 기본 켜짐으로 돌아갑니다. 의미검색은 런타임·벡터가 있으면 자동입니다. 순위는 법적 적용 여부를 확정하지 않습니다. [설명](ranking.md)
- **법령 원문 연계:** 법령 서버 주소(`DONGGUK_LEGAL_MCP_URL`)나 키(`LAW_OC`)가 있는 서버에서 기본으로 켜집니다. 없으면 오류 대신 `not_configured`와 설정 안내(`notice`, `setup`)를 돌려주고 규정 인용 결과는 그대로 반환합니다. 조문이 특정된 인용만, 한 번에 8개 조문까지 현행 원문을 가져옵니다. 법령 서버의 성공 응답은 캐시해 같은 법령을 여러 규정이 인용해도 다시 부르지 않습니다. 규정 제정·개정 당시의 조문과 다를 수 있습니다. 법령 서버가 응답하지 않으면 규정 인용 결과만 돌려줍니다.
- **상위법령 관계:** `get_rule_upper_laws`의 점검 신호는 규정을 다시 볼 지점이며, 법령과 규정의 충돌이나 적용 여부의 판정이 아닙니다. 법령은 조회 시점의 현행본과 대조합니다. 조문 개정 표시는 공포일 기준이고, 인용한 규정 조문에 개정 표시일이 없으면 규정 개정일과 비교합니다. 제명이 바뀐 법령은 같은 번호의 현행 조문을 보여 주되 같은 내용이라고 보지 않습니다. 법령을 인용하지 않은 규정에 붙는 주제 후보는 규정 제목으로 고른 목록입니다. 한 번에 법령 12개·조문 8개까지 확인하고(남은 법령은 `law_offset`에 `page.nextOffset`을 넣어 이어서 확인), 법령 서버 연결 정보가 없거나 운영자가 꺼 둔 서버에서도 확인할 법령명·조문과 설정 안내를 돌려주며, `include_text=true`이면 인용 규정 조문과 법령 본문 미확보 상태를 함께 보여 줍니다.
- **상위법령 본문 범위:** `get_rule_upper_laws`의 `lookup.status`는 법령·조문을 확인했는지, `textCoverage.status`는 `include_text=true`로 요청한 본문을 얼마나 받았는지를 따로 알립니다. 본문이 잘리면 `incompleteReasons`에 `LAW_TEXT_TRUNCATED`, 받지 못하면 `LAW_TEXT_UNAVAILABLE`이 들어가고 `evidenceStatus`는 `partial`입니다. 조문의 존재·삭제 여부는 `laws[].articles[].status`로 확인합니다.

  | `textCoverage.status` | 뜻 |
  |---|---|
  | `not_requested` | `include_text`를 요청하지 않았습니다. 실패나 불필요가 아닙니다. |
  | `not_required` | 돌려줄 본문 대상이 없습니다(인용 조문 없음, 본문 없이 삭제·없음이 확인된 조문, 목록에 없는 법령). 법령 확인이 필요 없다는 뜻이 아닙니다. |
  | `unavailable` | 본문 대상이 있는데 하나도 받지 못했습니다. 사유는 `textCoverage.missingArticles[].reason`(예: `LAW_LINK_NOT_CONFIGURED`, `LEGAL_BODY_ERROR`)입니다. |
  | `partial` | 일부 본문만 받았거나 받은 본문이 잘렸습니다. 못 받은 조문은 `missingArticles`, 잘린 조문은 `truncatedArticles`입니다. |
  | `complete` | 대상으로 센 본문을 모두 받았고 누락·잘림이 없습니다. 인용한 조문이 모두 존재한다거나 법령이 현행이라는 뜻이 아닙니다. |

- **인용 관계:** `get_rule_references`와 `get_rule_upper_laws`는 이름을 적은 인용을 찾습니다. "「사립학교법」 제29조, 제31조 및 제32조의2"처럼 나열한 조문, 같은 조문 안의 "동법"·"같은 법 시행령"·"동조 제3항"을 앞의 법령에 연결합니다(`anaphora`). "(이하 "시행령"이라 한다)"로 정의한 약칭은 정의한 조문(`defined_abbreviation`)뿐 아니라 그 뒤의 본문 조문(`inherited_abbreviation`)에서도 연결합니다. 조문 하나만 조회해도 규정 전체에서 정의를 찾습니다. 부칙에는 본문 약칭을 이어 쓰지 않습니다. 항이 여럿이면 `paragraphs`에 모두, "제41조부터 제45조까지"는 양 끝 조문과 `articleRange`를 돌려줍니다. 낫표 없이 띄어 쓴 법령명은 앞 단어까지 넓혀 추정하고 `name_heuristic`으로 표시하며, 법령 서버에서 정식 이름과 맞춰 본 뒤에만 확정합니다. 정의가 없는 "법 제5조", 대상을 정할 수 없는 "이 법 제5조", 사이 조문을 확인하지 않은 범위는 추측하지 않고 `unresolvedCitations`(최대 50건)와 `unresolvedCount`로 알립니다. 이때 `get_rule_references`는 `coverage.outgoing.complete=false`, `get_rule_upper_laws`는 `CITATION_UNRESOLVED`이며 둘 다 `evidenceStatus=partial`입니다. "관계 법령"처럼 이름이 없는 인용과 다른 조문에 걸친 "동법"은 찾지 못합니다. 이런 표현은 못 읽은 인용으로도 세지 않습니다. 역방향 조회의 범위는 색인 범위와 같습니다.
- **인용:** 인용의 실존 확인과 해당 업무의 적용 적합성은 다릅니다. 검색 0건·확인 필요·부분 조회는 검증 통과가 아닙니다.
- **업무와 데이터:** 공개 `rules`는 로그인 쿠키와 내부 지식팩을 사용하지 않습니다. 개인별 급여·계좌·학생기록·인증정보를 입력하지 않습니다. 신고·지급·결재 또는 외부 발송을 수행하지 않습니다.

모든 도구는 읽기용 Markdown `content`와 기계용 `structuredContent`를 함께 반환합니다. v0.10.2부터 `structuredContent`를 표시하지 않는 클라이언트에서도 확인할 수 있도록 `get_service_info`의 `version`·`profile`·`toolCount`와 `lookup_dongguk_rule`의 `sourceType`·`evidenceStatus`·부분 조회 사유를 Markdown에도 표시합니다. 자동화에서는 `ok`, `data`, `error.code`와 개별 원문의 경고·부분 상태를 함께 확인합니다. 규정명·LAW_ID·HISTORY_ID·조문/별표 위치·기준일·조회일·원문 URL을 기록하면 근거를 다시 확인할 수 있습니다.

v0.10.1의 `lookup_dongguk_rule`은 응답과 규정별 `evidenceStatus`(`retrieved`/`partial`) 및 규정별 `incompleteReasons`를 반환합니다. HWP 대체·빈 발췌·글자 수 제한·미확정 후보는 부분 조회이며, `retrieved`도 발췌 확보만 뜻하고 적용성 판단은 아닙니다. `rule_keyword`와 `query`를 함께 보내도 질문으로 관련 부분을 찾습니다. 색인 경로를 포함해 명시한 `terms`가 발췌 조건으로 우선합니다. `terms`가 없으면 자연어 색인의 확장 검색어를 사용하되 질문의 조문·가지조문·별표 선택자도 보존합니다. 여러 단어로 된 질문은 현행 규정 목록에서 질문에 들어 있는 가장 긴 규정 제목을 찾아 그 규정을 고릅니다(`identityStatus:"catalog_title"`). "등록금에 관한 시행세칙 제7조 반환"처럼 띄어 쓴 제목도 낫표 없이 인식합니다. 규정 이름은 발췌 검색어에서 빼므로, 남은 단어가 본문에 없으면 `NO_MATCHING_EXCERPT`로 알립니다. 비정상 검색 페이지는 `NOT_FOUND` 대신 `UPSTREAM_FORMAT_CHANGED`로 반환하고 새 캐시에 저장하지 않습니다.

### 상위법령 조문 원문 대조 (개발 중)

`get_rule_upper_laws({"law_id": LAW_ID, "article": "제9조", "include_text": true})`로 인용이 나온 **규정 조문 원문과 인용한 현행 국가 법령 조문 원문**을 2열로 읽을 수 있습니다. `article`을 생략하면 규정 전체에서 인용을 찾고, 과거 규정은 `history_id`로 고릅니다. 과거 규정을 골라도 오른쪽 법령은 조회 시점의 현행본입니다. 과거 당시 법령의 대조나 충돌·적용 여부 판정이 아닙니다. 점검 신호·CAVEAT는 그대로 제공합니다.

규정 쪽은 인용 추출에 쓴 **HTML 조문 전체**이며 짧은 `citationText`만 보여 주지 않습니다. 별표·서식·그림을 포함한 규정 전문 조회는 `get_rule_full_text`를 사용하세요. 법령 쪽은 기존 korean-law 연동으로 확보한 본문을 재사용하며 새 API나 추가 법령 조회를 만들지 않습니다. `include_text:false`(기본)에서는 양쪽 본문과 대조 쌍을 반환하지 않습니다. 도구 수는 공개 19개·finance 기본 21개이며 재무 컨텍스트 2개를 별도로 켜면 23개입니다.

구조화 응답의 기존 `laws`, `textCoverage`, `evidenceStatus`, `incompleteReasons`에 `comparison`을 추가했습니다.

| 필드 | 의미 |
|---|---|
| `comparison.status` | 대조 본문의 전달 상태: `not_requested`(본문 요청 안 함), `not_required`(명시적 인용 없음), `complete`(대상 양쪽 본문을 모두 전달), `partial`(일부 전달·잘림·생략), `unavailable`(양쪽 본문을 함께 받은 쌍이 없음). 법령의 효력·적용성 판단이 아닙니다. |
| `comparison.ruleArticles[]` | 중복 없는 규정 조문. `id`, `article`, `supplementaryHeading`, `contentMarkdown`, 출처 `source`(LAW_ID·HISTORY_ID·개정일·URL·HTML 표시), `textCoverage`, 전문 재조회용 `fullTextRequest`를 포함합니다. |
| `comparison.pairs[]` | 인용별 연결. `ruleArticleId`로 규정 조문을, 0부터 시작하는 `lawIndex`·`lawArticleIndex`로 `laws[lawIndex].articles[lawArticleIndex]`를 찾습니다. `citationText`·인용 항 `paragraph`·해석 근거 `resolutionStatus`·쌍의 `status`·`lawTextStatus`를 보존합니다. 조문 번호가 없으면 `lawArticleIndex:null`, `lawTextStatus:not_specified`이며 임의 조문을 고르지 않습니다. |
| `comparison.omittedPairs` | 표시 한도 때문에 생략한 인용 수. `laws[].citedBy`에는 인용 목록을 유지합니다. |
| `laws[].citedBy[].ruleBlockId` | 대조 쌍과 같은 규정 본문 블록 식별자입니다. 요청 내 식별자이며 영구 ID가 아닙니다. |

규정 본문은 조문당 6,000·합계 24,000 UTF-16 코드 단위, 대조 인용은 24건까지입니다. 같은 조문은 합계 한도에서 한 번만 셉니다. 줄바꿈·표 구분자·기호는 구조화 원문에 보존하고, 표 표시에서는 줄바꿈과 기호를 이스케이프합니다. 여러 부칙의 같은 조 번호는 블록 ID와 부칙 제목으로 구분합니다. 법령은 기존대로 최대 12개(기본 8개)·인용 조문 8개·조문당 3,000자입니다.

- 규정 본문 잘림·미반환은 `RULE_TEXT_TRUNCATED`·`RULE_TEXT_UNAVAILABLE`, 대조 인용 생략은 `COMPARISON_LIMIT`입니다. `article`로 범위를 좁히거나 `ruleArticles[].fullTextRequest`의 고정 개정본 전문을 이어 받으세요.
- 법령 조문 미지정은 `LAW_ARTICLE_UNSPECIFIED`입니다. 법령 미확보·잘림은 기존 `LAW_TEXT_UNAVAILABLE`·`LAW_TEXT_TRUNCATED`이며 한국법령 MCP에서 해당 MST·조문을 확인합니다. 새 사유도 최상위 `incompleteReasons`에 전파되어 `evidenceStatus:partial`이 됩니다.
- 기존 `textCoverage`는 **법령 본문만**의 범위를 유지합니다. 따라서 법령 본문이 `complete`여도 규정 본문이 잘리면 대조는 `partial`입니다. 현행에 없는 법령·조문은 기존 `textCoverage:not_required`일 수 있지만 양쪽 원문 대조는 `unavailable`이며 부분 상태입니다. 삭제 표지 본문을 받았다면 받은 텍스트로 표시하고 `ARTICLE_DELETED` 점검 신호를 유지합니다.
- 주제 후보는 근거가 확인된 대조 쌍으로 만들지 않습니다. `comparison.status:complete`여도 법령명 미확정·목록 누락 등의 기존 사유가 있으면 전체 `evidenceStatus`는 `partial`일 수 있습니다.

### 법령에서 규정 거꾸로 찾기 (개발 중)

`find_rules_by_law`는 법령에서 출발해 그 법령을 인용한 규정 조문을 찾습니다. 규정에서 출발할 때는 `get_rule_upper_laws`를 씁니다.

| 입력 | 뜻 |
|---|---|
| `law_name` | 법령 이름. `고등교육법`, `개인정보 보호법 시행령`. 약칭은 법령 서버가 연결돼 있을 때 알아듣습니다 |
| `article` | 법령 조문. `제11조의2`. 생략하면 법령 전체 |
| `amendment` | `latest`(현행 개정), `pending`(공포됐지만 시행 전), `YYYY-MM-DD`(그날 이후), 법령 일련번호(MST). 넣으면 그 개정으로 바뀐 조문을 인용한 규정만 봅니다 |
| `include_topics` | 담당자가 확인한 주제 연결 포함 여부. 기본 `true` |
| `limit`, `offset` | 한 번에 1~50건(기본 20). 이어 볼 때는 `nextOffset`을 넣습니다. 위치는 500까지이며, 그 뒤에 결과가 남으면 `offsetLimitReached`로 알립니다 |

- **준비:** 규정 전문 색인이 있어야 합니다. `dongguk-rule-mcp --build-index`를 돌리면 법령 연결 색인 `corpus/law-links-v1.json`도 함께 만듭니다. 규정 색인만 바뀌고 이 파일이 옛것이면 서버가 규정 색인에서 다시 읽습니다. 개정 조회에는 법령 서버 연결이 필요하고, 인용 조회에는 필요하지 않습니다.
- **바뀐 정도:** `changeLabel`은 조문 이동·삭제·신설·내용 변경·문구 변경·명칭 정리로 나뉩니다. 부처 이름만 바뀐 개정은 `명칭 정리`(참고)로 묶습니다. 이름 목록은 `config/name-changes.json`에 있습니다.
- **시행일:** `effective`는 조문·항·호별 시행일입니다. 한 개정 안에서 날짜가 다르면 모두 적고, 받지 못한 날짜는 `null`입니다.
- **조문 이동:** 규정이 인용한 조문의 내용이 다른 번호로 옮겨 가면 `movedTo`에 새 번호를 적습니다. 예를 들어 고등교육법의 `평가 등`은 2026-09-11에 제11조의2에서 제11조의3으로 옮겨졌습니다.
- **한계:** 규정 본문에 적힌 인용만 찾습니다. 별표 안의 인용과, 법령 이름을 적지 않은 관계는 찾지 못합니다. 그래서 `evidenceStatus`는 늘 `partial`이고, 0건은 관련 규정이 없다는 뜻이 아닙니다. 결과는 다시 볼 후보이며 규정의 잘못이나 적용 여부를 판단하지 않습니다.
- **주제 연결표:** `config/law-topic-links.json`에는 인용은 없지만 관련이 있어 보이는 연결을 적습니다. 상태가 `확인됨`이고 확인한 사람과 날짜가 있는 줄만 답에 나옵니다. 지금은 모두 `후보`라 나오지 않습니다.

규정이 인용한 법령 전체를 한 번에 점검하려면 다음 명령을 씁니다. 결과는 화면에만 나오며 다른 곳에 보내지 않습니다.

```sh
node scripts/law-updates.js --dry-run          # 기록을 남기지 않고 보기
node scripts/law-updates.js                    # 이전 점검 뒤 새로 생긴 개정만 보기
node scripts/law-updates.js --law 고등교육법 --since 2026-01-01
```

- 첫 점검은 공포됐지만 아직 시행 전인 개정을 한 번에 보여 줍니다. 그중 이미 시행된 부분만 인용한 규정은 빼고 그 수를 적습니다. 이미 시행된 개정까지 보려면 `--since`에 날짜를 넣습니다.
- 다음 점검부터는 새 개정과, 30일 안에 시행될 개정만 나옵니다. `--since`를 넣으면 전에 본 개정도 다시 나옵니다.
- 확인하지 못한 법령은 이름을 따로 적고, 다음 점검에서 그날부터의 개정을 다시 찾습니다.
- 법령 서버가 답하지 않은 채 색인을 다시 만들어도 전에 확인한 법령 번호는 그대로 둡니다.

### 규정 전문 조회 (개발 중)

규정 하나의 전문이 필요하면 `get_rule_full_text({"law_id": LAW_ID})`를 호출합니다. 과거 개정본은 `history_id`도 지정합니다. 생략하면 해당 규정의 최신 개정본을 고르고, 지정한 HISTORY_ID가 그 LAW_ID의 연혁에 있는지 확인합니다. 관련 부분만 고르는 `lookup_dongguk_rule`, HTML의 조·장을 고르는 `get_rule_content`와 달리, 이 도구는 검색어 필터 없이 HWP에서 추출한 조문·부칙·별표·서식을 원문 순서로 반환합니다. 표의 셀 좌표·행/열 병합 범위와 표 아래 주석도 보존합니다.

- 응답의 `contentMarkdown`이 전문 텍스트입니다. 기본 페이지 한도는 30,000, `max_chars`로 1,000~60,000 UTF-16 코드 단위까지 지정할 수 있습니다(설명·메타데이터 제외). 이모지 등의 서로게이트 쌍은 나누지 않지만 표·줄 중간에서 페이지가 끊길 수 있습니다.
- 여기서 `cursor`는 긴 전문의 다음 부분이 어디서 시작하는지 가리키는 입력 인수 이름입니다. 코드 편집기 Cursor 앱과는 관계가 없습니다. 일반 이용자는 신경 쓸 필요가 없고, AI 앱이 응답의 `nextArguments`를 그대로 다시 보내 이어받습니다.
- `textCoverage.hasMore: true`이면 `textCoverage.nextArguments`를 그대로 다음 `get_rule_full_text` 호출에 전달합니다. 첫 응답의 LAW_ID·HISTORY_ID·추출 출처·텍스트 SHA-256을 cursor가 고정하므로, 최신 개정본이 바뀌어도 이어받는 개정본은 바뀌지 않습니다. HTML로 시작했다면 이어받기도 HTML입니다. 원문 텍스트나 출처가 바뀌면 `FULL_TEXT_CHANGED` 오류를 반환하므로 첫 페이지부터 다시 받습니다. 다른 규정·개정본과 cursor를 섞으면 `INVALID_ARGUMENT`입니다.
- 마지막 페이지의 `nextArguments`와 `nextCursor`는 `null`입니다. 모든 페이지의 **`contentMarkdown`만 순서대로 구분자 없이** 합치세요. `offset`(포함)·`endOffset`(제외)·`totalChars`로 전달 범위를, `sha256`으로 결합한 UTF-8 텍스트의 해시를 확인할 수 있습니다. 이 해시는 다운로드한 HWP 파일의 해시가 아닙니다.
- 한 응답이 전문의 일부이면 첫·중간·마지막 페이지 모두 `evidenceStatus: partial`, `FULL_TEXT_PAGINATED`, `textCoverage.status: partial`입니다. `truncated`는 그 페이지 뒤에 남은 본문이 있는지 뜻하므로 마지막 페이지에서는 `false`입니다. 페이지 단위 전달 상태와 별도로 `sourceEvidenceStatus`가 추출 원문의 상태를 표시합니다.

| `incompleteReasons` | 의미와 후속 확인 |
|---|---|
| `FULL_TEXT_PAGINATED` | 전문의 일부 페이지입니다. 이전 페이지와 합치고, 다음 페이지가 있으면 이어받습니다. |
| `HWP_FALLBACK` | HWP 실패·빈 본문으로 HTML 대체. 별표·서식 누락 가능성이 있어 공식 원문을 확인합니다. |
| `HWP_COVERAGE_UNVERIFIED` | 구조 정보가 없거나 원시 HWP 대조가 확인되지 않은 캐시입니다. |
| `HWP_STRUCTURE_PARTIAL` | 추출 진단이 있습니다. `originalCoverage.diagnostics`에서 누락·미지원 객체 등 구체적 사유를 확인합니다. |
| `IMAGE_TEXT_UNAVAILABLE` | 그림은 해시·표지만 있고 OCR 문구는 없습니다. 그림 속 문구는 원문에서 확인합니다. |

이어받기를 마쳐도 `sourceEvidenceStatus: partial`인 원문의 누락 한계는 해소되지 않습니다. `retrieved`도 추출 텍스트 확보만 뜻하며, 원본 화면 배치나 시행일·업무 적용성 판단을 보증하지 않습니다. HWP·HTML 모두 본문을 확보하지 못하면 성공 대신 오류를 반환합니다. 출처 URL·개정일·조회 시점은 `sourceUrl`, `revisedAt`, `returnedAt`에 있습니다.

이 도구는 기존 HTML 전문 색인의 검색 순위를 바꾸지 않습니다. 자연어 검색에서 빠진 별표도 LAW_ID를 지정하면 직접 조회할 수 있습니다. 공용 서버 색인 갱신·법령 API·런처 설정은 이 기능 추가로 켜지거나 바뀌지 않습니다.

### 자연어 질문 조회 (v0.15.3)

규정명을 몰라도 `lookup_dongguk_rule({"query":"해외출장 갈 때 일비는 얼마 받아?"})`처럼 질문할 수 있습니다. 질문에 정확한 규정명이나 `law_id`가 있으면 그 선택을 우선하며, 이름이 없는 질문은 공개 전문 색인에서 후보를 찾습니다.

- **어미·의문사 제거:** `겸직하려면→겸직`, `전결해→전결`처럼 명사를 남기고 `어떻게`, `누가`, `받아` 등은 검색 핵심어에서 제외합니다. `피해`, `손해`처럼 `해`로 끝나는 명사는 보존합니다.
- **규정 용어 확장:** `해외출장→국외출장·국외`, `강사료→강의료`, `환불→반환` 등 등록된 표현 중 색인에 실제로 있는 말도 검색합니다. `이중 수혜`는 `이중수혜`도 찾고, 없는 복합어는 짧은 형태로 다시 찾습니다. 후보 검색에 쓴 표현은 `search.searchTerms`, 실제 발췌 조건은 `query.effectiveTerms`로 확인할 수 있습니다. 명시한 `terms`(예: `감액`, `제10조`)는 자동 확장으로 덮어쓰지 않습니다.
- **후보와 캠퍼스 판:** 조문 제목의 일치에 가점을 줍니다. 질문의 단어가 규정명에 있는 후보도 일정 점수 이상이면 상위 미리보기에 보존합니다(예: 전결 질문의 위임전결규정). 같은 규정의 WISE캠퍼스·의학계열·산학협력단 판을 비교할 때 질문에 명시한 기관·캠퍼스와 `campus` 입력을 먼저 존중합니다. 예를 들어 산학협력단을 물었으면 산학협력단판을 우선하며, WISE와 산학협력단을 함께 지정하면 해당 복합 판을 우선합니다. 범위를 지정하지 않았거나 여러 판이 맞거나 질문과 `campus`가 충돌하면 서로 다른 판을 별도 후보로 남깁니다. 각 판은 자기 점수를 유지하고, 다른 판의 제목·LAW_ID는 `rules[].editions`와 본문에도 표시합니다. 판 선택은 제목 접두어에 따른 후보 탐색이며 적용범위 확정이 아닙니다. 반환 한도 밖의 판은 다른 후보·다른 판 안내에서 확인하고 `law_id`로 조회하세요.
- **여러 후보 미리보기:** 1위가 뚜렷하면 단일 후보를, 비슷한 후보가 있으면 기본 `max_rules:1` 요청에도 최대 3개 규정의 발췌를 반환합니다. `search.selection`은 실제 반환 규정 수가 1개이면 `single_candidate`, 2개 이상이면 `multiple_candidates`입니다. `max_rules:2/3`을 명시한 경우도 같은 기준이며, 다중 미리보기는 규정당 최대 3개 관련 블록·6,000자로 제한됩니다. `identityStatus:"candidate_preview"`, `evidenceStatus:"partial"`, `RULE_IDENTITY_UNCONFIRMED`를 확인하고 적용범위를 검토한 뒤 `law_id`로 다시 조회하세요. 후보가 여러 개여도 조회 성공(`ok:true`)이 곧 적용 규정 확정을 뜻하지 않습니다.
- **발췌 순서:** 색인으로 찾은 자연어 질문은 관련도가 높은 조문부터 보여 줍니다. 글자 수 제한에서도 핵심 조문을 우선 보존하며, 일반 조회는 문서 순서를 유지합니다. 색인이 없거나 일치 후보가 없으면 공식 사이트 전문검색으로 대체하며, 이 경로의 모호한 후보는 `AMBIGUOUS_RULE`로 반환합니다.

### 핵심어(`keywords`)를 함께 보내는 조회

규정은 구어가 아니라 한자어 명사로 쓰여 있습니다. 호출하는 AI가 질문을 규정 용어로 바꿔 `keywords`에 함께 넣으면 맞는 규정과 조문을 더 잘 찾습니다.

```json
{"query": "빌린 장비 잃어버리면 물어내야 해?", "keywords": "물품, 분실, 변상"}
```

- **쓰임:** 핵심어는 규정 고르기와 조문 고르기에 모두 쓰이며, 질문의 구어 표현보다 우선합니다. 질문의 낱말은 낮은 비중으로 함께 세어 핵심어가 빠뜨린 맥락을 채웁니다. 의미검색을 함께 쓰면 핵심어 검색과 질문만의 검색 결과를 같은 비중으로 합쳐 규정 순서를 정합니다. 캠퍼스·기관 범위(WISE, 산학협력단, 대학원 등)는 핵심어가 아니라 `query`에서 읽습니다.
- **형식:** 명사 2~6개를 쉼표로 구분합니다. "계약 해지"처럼 띄어 쓴 핵심어는 한 구로 보고, 규정이 붙여 쓴 꼴(계약해지)과 조문 제목에 구 전체가 든 경우를 함께 찾습니다. 200자를 넘거나 문자열이 아니면 `INVALID_ARGUMENT`, 개인번호·계좌·인증정보가 있으면 `SENSITIVE_INPUT`으로 거절합니다. 8개를 넘는 핵심어와 "규정"·"동국대" 같은 말은 쓰지 않습니다.
- **핵심어가 맞지 않을 때:** 어느 규정에도 없는 핵심어만 있거나 비어 있으면 질문만 넣은 조회와 같은 결과를 반환합니다. 규정에는 있지만 질문과 동떨어진 핵심어를 줘도, 질문만으로 고른 1순위 규정은 미리보기 3개 가운데 마지막 자리에 남기고(`rules[].selectedBy:"question"`), 두 검색이 함께 찾은 규정에서는 아래 한도 안에서 질문만으로 고른 조문도 보존합니다. 한 규정만 단독으로 보여 주는 것은 질문만으로도 그 규정이 뚜렷할 때로 한정합니다.
- **질문의 2순위 후보:** 두 검색의 선두가 같고 질문만으로는 여러 규정이 필요한 경우, 범위에 맞는 2위 후보를 빈 자리에 추가할 수 있습니다. 자리가 가득 차 있으면 기존 검색과 질문 1위 보존이 정한 상위 3개 및 순서를 유지합니다. 새 질문 2위 후보가 이 구성을 교체하지 않습니다. 이때 상위 후보 둘 이상이 같고 질문의 2위가 핵심어 미리보기 바로 다음이거나, 질문과 핵심어가 함께 적은 낱말이 그 규정 본문에 있고 전체 규정의 1% 이하에서 쓰이면 `search.otherCandidates`에 남깁니다. 기관·캠퍼스 이름만으로 희소 주제 조건을 채우지 않습니다. 규정 수 상한은 그대로 3개입니다.
- **조문 보존과 한도:** 기본 발췌(질문 경로로 되살린 규정 포함)의 우선순위를 유지한 뒤 두 검색이 따로 고른 누락 본칙 조문 중 관련성 조건을 통과한 것만 추가합니다. 질문 낱말 하나가 조문 제목에 있거나 서로 다른 질문 낱말 둘 이상이 실제 조문 본문에 있어야 합니다. 캠퍼스·기관 이름만의 일치는 쓰지 않습니다. 이미 범위 불일치로 표시된 후보, 질문과 다른 주체의 규정, 질문이 요청하지 않은 대학원 규정은 추가하지 않습니다. 텍스트에도 ‘추가 참고 조문’ 경계를 표시하며 일치만으로 적용 여부를 확정하지 않습니다. `max_sections`를 생략하고 `terms`·조문/별표 선택자·기준일이 없는 자동 조회에서만 기존 자리 외 최대 3개, 합계 최대 6개 자리까지 사용합니다(`query.maxSections`). 조문의 예외·후속 문단을 통째로 넣을 공간이 없으면 추가하지 않습니다. 기존 글자 한도(다중 미리보기 6,000)는 늘리지 않습니다. 의미검색을 함께 쓰면 질문만으로 고른 조문 가운데 그 규정의 첫 조문에 견주어 근거가 충분한 것만 추가합니다. 색인 개정본과 조회 개정본이 다르면 이 추가를 하지 않습니다. 짧은 본문 전체 반환과 조문에 딸린 문단은 종전처럼 별도 문맥으로 취급하므로, 이 자리 수가 실제 Markdown 문단 수와 같지는 않습니다.
- **응답 기록:** 적용한 핵심어와 규정에 없어 쓰지 못한 핵심어는 `search.keywords`(`applied`, `used`, `missing`, `rewritten`, `questionRuleKept`)와 본문의 "핵심어(keywords)" 줄에서 확인합니다. `questionRuleKept`는 질문 경로 때문에 실제 미리보기에 보존한 규정의 ID이며 1위 또는 위 조건을 만족한 2위일 수 있습니다. `search.otherCandidates`에만 남긴 규정은 `questionRuleKept`로 표시하지 않으며 `selectedBy:"question"`으로 구분합니다. 이 후보의 본문은 아직 조회하지 않았으므로 필요하면 law_id로 다시 조회합니다. 관련성·대상 조건으로 제외한 조문은 한도 누락 목록에 넣지 않습니다. 추가 발췌가 있거나 한도로 추가하지 못한 조문이 있으면 선택 필드 `rules[].excerpt.additionalArticles`의 `included`·`omitted`에 기록합니다. 한도로 빠진 조문은 본문에도 번호로 안내하고 `incompleteReasons`에 `ADDITIONAL_ARTICLE_LIMIT`를 더합니다. `omitted`가 비었다고 질문에 필요한 모든 조문을 찾았다는 뜻은 아닙니다.
- **`terms`와의 차이:** `terms`는 그대로 명시 발췌 조건입니다. 조문·별표 번호를 알 때만 쓰고, 주제어는 `keywords`에 넣습니다. `law_id`나 규정명으로 규정을 정한 조회에서도 `keywords`로 그 규정 안의 조문을 고릅니다.
- **`rule_keyword`:** 규정의 정확한 이름을 알 때만 씁니다. `query`와 함께 보낸 `rule_keyword`가 현행 규정명(별칭 포함)과 일치하지 않으면 제목 검색으로 후보 목록을 돌려주는 대신 그 값을 핵심어로 쓰고 질문으로 규정을 찾습니다(`query.ruleKeywordUsedAsKeyword`). 이때 조문·별표 번호 없이 주제어만 든 `terms`는 발췌 조건으로 그대로 쓰면서 규정 고르기에도 반영하고, 색인이 고른 조문을 발췌에 함께 넣습니다. 색인이 없으면 이 처리를 하지 않습니다. `query` 없이 `rule_keyword`만 보낸 조회는 그대로입니다.

### 자연어 조회 평가

```bash
npm ci
npm test                        # 오프라인 회귀 테스트만 실행
node src/index.js --build-index  # 별도 실행: 네트워크를 사용해 공개 색인 준비
npm run evaluate:natural-language -- --output /tmp/natural-language-evaluation.json
```

실조회 평가 스크립트는 [scripts/evaluate-natural-language.js](../scripts/evaluate-natural-language.js)이며 기본 `npm test`와 CI에 포함되지 않습니다. 실제 MCP 프로세스의 `lookup_dongguk_rule`을 순차 호출합니다. 공개 색인이 있어야 시작하고 정상 공개 캐시를 사용하므로, 매번 원문을 새로 받는 성능 실험은 아닙니다. 보고서에는 색인 시점·범위·오래됨 여부, 서버 버전, 문항별 소요 시간·규정 식별자·발췌·부분 조회 상태를 기록합니다.

[문항 파일](../test/fixtures/natural-language-questions.json)은 `[질문, 허용 규정명 배열 또는 null, 발췌 키워드 또는 null]` 형식으로 총 30문항입니다. 정답 규정이 있는 28문항을 채점하고, 정답 미지정 2문항도 조회하되 `unscored`로 분리합니다. 공백을 제거한 규정명의 부분 일치로 반환된 규정 상위 3개만 평가하며, 단순 후보 목록은 순위에 넣지 않습니다. `top1`·`top3`·`excerptMatched`를 따로 집계하고, 문항 통과는 **상위 3개 정답 규정 포함 + 해당 정답 규정 발췌의 키워드 일치**(키워드 지정 시)입니다. 이는 검색 회귀 평가이며 금액·절차의 법적 정답이나 적용성 판정은 아닙니다.

`--questions FILE`, `--timeout MS`(문항당 기본 60,000ms), `--output NEW_FILE`을 지원합니다. 결과 JSON은 표준 출력과 지정 파일에 저장하며 기존 파일을 덮어쓰지 않습니다. 채점 실패 또는 호출 오류(미채점 문항 포함)가 있으면 종료 코드 1, 모두 통과하면 0입니다. 개별 호출 실패 후에도 나머지 문항을 평가합니다. 평가 집계 자체는 합성 응답으로 오프라인 테스트합니다.

## 공용 서버와 선택 기능

HTTP는 stateless Streamable HTTP이며 MCP 경로는 POST 요청을 사용합니다.

| 경로 | 범위 |
|---|---|
| `/`, `/guide` | 인증정보를 포함하지 않는 구성원 안내 페이지 |
| `/mcp/rules` | 서버 프로필과 무관하게 공개 규정 19개 도구. 공용 서버에서는 인증 없이 열고 IP별 호출 제한 적용 |
| `/mcp` | 운영자가 지정한 프로필의 도구, 기존 연결 경로. 공용 서버에서는 토큰 필요 |
| `/health`, `/ready` | 프로세스·요청 수용 상태; 원문 조회 성공을 의미하지 않음 |
| `/status` | 관리용 인증이 필요한 집계 운영 상태 |

운영자가 개인 또는 그룹별 자격증명을 발급·회수하고 만료·허용 경로를 관리합니다. 등록 파일은 SHA-256 해시를 보관하며 `--token-file` 또는 `DONGGUK_MCP_TOKEN_FILE`로 지정합니다. 설정 예시와 발급 명령은 [운영 가이드](OPERATIONS.md)에 있습니다. 토큰 없이 여는 프로세스는 `rules` 프로필로만 띄우고, 재무 기능이 있는 경로에는 HTTPS와 인증을 사용합니다.

```bash
# 접근제한 운영 폴더의 토큰 등록 파일을 지정
dongguk-rule-mcp --http --profile rules --host 127.0.0.1 --port 3845 --token-file /secure/dongguk/tokens.json
```

공용 서버는 개인이 운영하는 장비 한 대에서 돌아가며 잠자기·전원·인터넷·터널·공식 원문 서버 상태에 따라 중단될 수 있습니다. 전교 동시 이용 규모·기관 SSO·모든 구성원의 앱 연결·현업 시간절감은 별도 검증 대상이며, 이 릴리스가 전원 계정 개통이나 가용성 SLA를 의미하지 않습니다.

`--profile finance` 또는 `DONGGUK_MCP_PROFILE=finance`는 `search_finance_handbook`, `review_finance_case`가 추가된 **21개 도구**를 제공합니다. 미완성인 `get_finance_context`, `get_finance_evidence`는 목록·실행에서 기본 제외하며 `DONGGUK_FINANCE_CONTEXT_ENABLED=1`로 켜면 23개가 됩니다. `1/on/true/yes`만 켬으로 읽으며 다른 값은 꺼짐입니다. 자료팩 경로만 설정해도 두 도구가 켜지는 것은 아닙니다. 내장 출장비·외부 강사료 공동 조회는 유지합니다. 내부 자료팩·쿠키·인증정보는 공개 저장소에 포함하지 않습니다.

### 켜고 끄는 설정

> 이 절은 현재 소스 기준입니다. v0.15.20 배포본의 순위 결합·이름 사전 코드 기본값은 꺼짐이며 재무 컨텍스트 2개는 finance에서 켜져 있으므로, 배포 판본을 서비스 정보로 확인하세요. v0.15.8 이하 설치본은 타대학 비교에 `DONGGUK_UNIVERSITY_COMPARISON_ENABLED=1`, 법령 연결에 `DONGGUK_LEGAL_MCP_ENABLED=1`·`DONGGUK_PUBLIC_LAW_LINK=1`과 주소(`DONGGUK_LEGAL_MCP_TRANSPORT=streamable-http`, `DONGGUK_LEGAL_MCP_URL`) 또는 `LAW_OC`를 넣어야 켜집니다. 바뀐 내용은 [변경 기록](../CHANGELOG.md)의 v0.15.17 항목에 있습니다.

재무 업무 컨텍스트 2개는 명시적으로 켜야 합니다. 그 밖의 기능은 프로필·연결 조건에 따라 제공되며, 환경변수로 끄거나 외부 서비스 연결 정보를 넣습니다. 실제 상태는 `get_service_info`의 `integrations`에서 확인합니다.

| 기능 | 기본 | 끄는 값 | 내용을 채우는 데 필요한 것 |
|---|---|---|---|
| 타대학 비교(`compare_university_rules`) | 켜짐 | `DONGGUK_UNIVERSITY_COMPARISON_ENABLED=0` | 없음. 서울대만 `DONGGUK_LAWGO_OC` |
| 법령 연결(`get_rule_references`의 `include_law_text`, `get_rule_upper_laws`) | 주소나 키가 있으면 켜짐 | `DONGGUK_LEGAL_MCP_ENABLED=0`(전체), `DONGGUK_PUBLIC_LAW_LINK=0`(공개 프로필만) | `DONGGUK_LEGAL_MCP_URL`(한국법령 MCP 주소) 또는 `LAW_OC`(법제처 Open API 인증키 + 서버에 설치된 `korean-law-mcp`) |

- 위 표의 타대학 비교·법령 연결을 끄는 값은 문자 `0`뿐입니다. 값이 없거나 `0`이 아닌 값이면 켜진 것으로 봅니다.
- 법령 서버 주소·키가 없을 때는 오류가 아니라 `status: "not_configured"`, `code: "LAW_LINK_NOT_CONFIGURED"`와 함께 `notice`(사람이 읽는 안내), `setup.state`(`missing`·`invalid`·`disabled`·`disabled_public`), `setup.env`(넣을 환경변수 이름), `setup.ocApplyUrl`(OC 신청처)을 돌려줍니다. 규정 쪽 결과는 그대로입니다.
- 주소만 넣으면 `DONGGUK_LEGAL_MCP_TRANSPORT`를 생략해도 `streamable-http`로 연결합니다. 기본 법령 서버 주소는 코드에 없습니다.
- 법제처 Open API 인증키(OC)는 [open.law.go.kr](https://open.law.go.kr)에서 신청합니다. 키와 토큰은 접근제한 환경파일로만 주입하고 명령행·문서·저장소에 적지 않습니다.
- 공용 서버에는 타대학 비교, 법령 연결, 서울대용 인증키가 모두 들어 있어 꺼진 도구가 없습니다(2026-11-26 확인).

## 소스 실행과 검증

```bash
git clone --branch v0.12.0 https://github.com/buenosiempre-cmd/dongguk-rule-mcp.git
cd dongguk-rule-mcp
npm ci
npm test
npm run test:live
node src/index.js --doctor --json
npm pack --dry-run
```

| 명령 | 확인 범위 |
|---|---|
| `npm test` / `npm run test:offline` | 파서·입력·근거·MCP·HTTP·프로필 등 오프라인 회귀 |
| `npm run test:live` | 새 MCP 프로세스에서 공식 원문 조회·연혁·별표 등 대표 경로 |
| `npm run test:live:cop` | 학사·인사·회계 등 대표 업무 규정의 LAW_ID 직접조회·최신 연혁·본문 연결 확인 |
| `npm run doctor -- --json` | 설치와 도구 등록; `--live`로 대표 원문 조회 추가 |
| `npm run audit:deps` | 설치 의존성의 알려진 취약점 조회; CI에서도 실행 |
| `npm run benchmark` | 로컬 HTTP 부하 측정; 전교 운영 용량이나 원문 서버 SLA 검증은 아님 |
| `node src/index.js --build-index` | 전체 공개 규정의 전문 색인 생성·갱신(실측 약 5분, 바뀐 규정만 다시 읽음) |
| `node src/index.js --build-semantic-index` | 선택 기능: 의미검색용 조문 벡터 생성·갱신(`@huggingface/transformers` 별도 설치 필요, [운영 문서](docs/OPERATIONS.md) 참고) |
| `npm run issue-token -- --help` | 운영자용 개인/그룹 자격증명 발급 도구 사용법 |

실원문 검사는 원문 서버에 접근 가능한 네트워크가 필요합니다. HTTP 오류만으로 특정 IP 차단을 단정하지 않습니다. 자동 검사와 현업 효과는 구분하고, 실제 앱·캠퍼스·직군별 평가는 [빈 평가 양식](../examples/cop-evaluation.csv)으로 기록합니다.

추가 설정: `DONGGUK_RULE_ALIASES`는 부서별 규정 별칭 JSON, `DONGGUK_MCP_NO_CACHE=1`은 디스크 캐시 비활성화입니다. 나머지 실행 옵션은 `dongguk-rule-mcp --help`와 [운영 가이드](OPERATIONS.md)를 확인하세요.

## 라이선스·기여

MIT. 원본 Python 구현: 서준호. Node.js MCP 포팅·운영 개선: 오승훈. [korean-law-mcp](https://github.com/chrisryugj/korean-law-mcp)에서 영감을 받았습니다.

[GitHub Issues](https://github.com/buenosiempre-cmd/dongguk-rule-mcp/issues)에 버전·비식별 재현 질문·오류코드를 남겨주세요. 개인 정보·인증값·내부 문서를 첨부하지 않습니다.

[Finance Desk 통합 기능과 외부 자료팩 설정](FINANCE_DESK.md)

## 타대학 규정 비교 (개발 중)

`compare_university_rules`는 동국대와 타대학의 같은 사안 조문을 학교별 열로 나란히 보여줍니다. 행 순서나 조문 번호는 법적 동등성을 뜻하지 않습니다.

**사안 프레임**: 규정명과 위계(규정·세칙·내규)는 대학마다 다르므로, 등록된 주제(겸직·여비·연구비·등록금 반환·퇴직급여·근로장학·장학금)는 사안을 **주체 × 행위 × 규율 요소**로 정의한 프레임(`src/issue-frames.js`)으로 조문을 고릅니다. 같은 단어가 다른 뜻으로 쓰인 조문(교내 겸무의 "겸직", 지도교수의 학과 겸직 등)은 제외어로 빼고 `columns[].dropped`에 사유별 건수만 남깁니다. 남은 조문에는 규율 요소(`slots`: 허가권자·기간·보수 등)와 주체, 조문이 인용한 국가 법령(`anchorLaws`, 프레임의 근거 법령과 같으면 `inFrame`)을 붙이고, 대학별로 주규정(`role: primary`, 제목에 사안어가 있거나 요소를 가장 많이 다루는 규정)과 보조규정을 가릅니다. `slotMatrix`는 규율 요소 × 대학 표로, 칸마다 `found`(규정·조문·근거 줄·URL·시행일)·`not_found_in_scope`·`unavailable`·`unsupported`를 구분합니다. 빈 칸은 조회 범위에서 찾지 못했다는 뜻이며 규정 부존재가 아닙니다. 모든 판정은 문자열 대조이고 법적 동등성·적용 여부가 아닙니다(`alignment: "issue_frame_slots_not_legal_equivalence"`). 미등록 주제는 주제어 일치 발췌만 제공합니다. 등록 프레임은 `get_service_info`의 `universityComparison.issueFrames`와 결과의 `supportedTopics`에 나옵니다.

```json
{"topic":"여비","universities":["korea","uos"],"max_articles":3}
```

- 동국대 자동 포함. 타대학 키: `korea`(고려), `uos`(서울시립), `konkuk`(건국), `kookmin`(국민), `ssu`(숭실), `khu`(경희), `sookmyung`(숙명여대), `kw`(광운), `mju`(명지), `sogang`(서강), `ewha`(이화), `snu`(서울대, OC 키 필요), `yonsei`(연세), `cau`(중앙), `hongik`(홍익), `hanyang`(한양), `skku`(성균관), `sejong`(세종), `gachon`(가천). 한 번에 최대 5개. 다른 영문 키는 `unsupported`.
- `columns`마다 조문 번호·본문·규정명·URL·개정일(동국만 확인, 타대학 미확인)·시행일(`effectiveAt`과 출처 `effectiveSource`: 규정 목록의 시행일자 `list` 또는 마지막 부칙의 명시 시행일 `addenda`, `null`은 미확인), `status`, `coverage`, 실패 내역 제공. 학교당 최대 5개 조문, 조문당 2,000자이며 잘림 표시.
- 주제어는 접두어(교내·교외·학부·대학원·학사)와 끝의 '금'을 떼고 등록된 동의어로 넓힙니다(교내근로장학금 → 근로장학·근로보조금·교내근로·근로학생). 동의어 검색은 후보가 부족할 때만 추가로 합니다(`coverage.queries`).
- 서울시립은 `.srv`, 국민·숭실·경희·숙명여대는 `.do` 검색을 씁니다. 먼저 규정 제목 검색(대표어와 첫 제목 단서, `coverage.titleQueries`·`titleMatches`)으로 사안을 전담하는 규정(「전임교원 겸직허가에 관한 규정」 등)을 찾아 가장 먼저 읽고(`matchedBy:"title"`), 그다음 전문검색 첫 페이지 후보를 더해 최대 5개 규정을 조회합니다. 제목 검색이 실패하면 전문검색만으로 이어갑니다. 건국·광운·명지는 공개 규정 트리 전체(각 430·255·267개)에서 제목을 대조합니다(`coverage.mode:"title_tree"`, 제목에 주제 단서가 없는 규정 속 조문은 놓칠 수 있어 `complete:false`). 명지는 본문 제목·부칙이 `lawname2`·`addenda2` 클래스라 함께 처리합니다. 고려는 로그인 없이 **약 55개 규정만 공개**하며(다른 규정은 로그인 화면으로 이동, 2026-11-24 확인) 검색·전체 트리·부서별 목록도 세션이 필요합니다. 공개 분류 목록(`lawListManager`, 8개 분류, 10건씩 페이지 넘김)을 모두 읽어 제목을 대조하고(`coverage.mode:"public_folder_list"`, `publicOnly:true`), 결과 표의 상태에 "공개 규정만"을 붙입니다. 목록에 없는 규정(예: 여비규정)은 비공개로 추정되며 조회할 수 없습니다. 목록 형식이 바뀌면 최근 개정 목록(`recent_list_only`)으로 대체합니다. 동국은 제목 검색 우선·미발견 시 전문검색 20행을 규정 단위로 합쳐 후보 최대 5개를 조회합니다.
- LawMaster가 아닌 대학은 전용 어댑터로 조문을 읽습니다. **서강**(`sogang`)은 자체 REST JSON(`coverage.mode:"rest_json"`)에서 주제어를 제목으로 질의해 매칭 규정의 `content`(조문 HTML)를 받고, **이화**(`ewha`)는 규정집 목록 HTML의 `view-rule` 링크를 따라 각 규정 `.fr-view`의 조문 전문을 읽습니다(`coverage.mode:"html_catalog"`). 두 대학의 조문·부칙 HTML은 공통 변환기(`htmlToArticleMarkdown`)로 `### 제N조`·`## 부칙` 형식으로 바꿔 동일 비교 파이프라인에 올립니다. 개정일은 머리말·부칙 헤딩의 날짜 중 가장 늦은 날, 시행일은 마지막 부칙의 명시일로 채웁니다. 서강대 서버가 중간 인증서를 빠뜨려 TLS 체인이 끊기므로, 공개 중간 인증서(`src/ca/`)를 기본 루트에 **추가**해 검증을 끄지 않고 해결합니다.
- **서울대**(`snu`, 국립)는 규정이 각 대학 사이트가 아니라 국가법령정보센터(law.go.kr)의 학칙 채널에 공개됩니다. DRF 공개 API(`target=school`)를 XML로 직접 호출하며(`coverage.mode:"lawgo_school"`), 운영자가 law.go.kr에서 발급한 무료 OC 키를 `DONGGUK_LAWGO_OC`로 넣어야 동작합니다(중간 서버 없음). 목록(`lawSearch`)의 `<admrul>`에서 소관부처=서울대·현행 규정만 골라 발령일자(개정일)·시행일자를 읽고, 본문(`lawService`)의 `<조문내용>` 요소를 조문 단위로 받습니다. OC 키가 없으면 해당 열이 `unavailable (LAWGO_OC_NOT_CONFIGURED)`로 표시됩니다. 인용 URL에는 OC 키를 넣지 않습니다. 사립대는 이 학칙 채널에 대부분 없습니다.
- **연세대**(`yonsei`)는 규정집이 Next.js(App Router) 앱이라 공개 REST API가 없습니다. 페이지에 내장된 RSC flight 데이터(`self.__next_f.push`)를 재조립해 목록(현행 682개 규정의 이름·개정일·UUID)과 본문(규정 페이지의 조문 HTML row)을 읽습니다(`coverage.mode:"nextjs_rsc"`, 로그인 불필요). 본문 HTML row의 길이는 바이트 기준이라 버퍼로 정확히 잘라 인접 데이터가 새지 않게 합니다. flight 스키마는 배포마다 바뀔 수 있어 필드명(`name`·`revisionHistories`·`html`) 기반으로 느슨하게 파싱합니다.
- **중앙대**(`cau`, A안)는 공개 JSON 목록과 상세 페이지에 연결된 PDF 텍스트 레이어에서 **조문만 비교**합니다. 목록 `MAX_DT`와 같은 규정의 PDF 경로 날짜가 일치하는 첨부가 하나일 때만 조회합니다. 첨부 순서로 최신본을 추측하지 않으며 불일치·복수 후보는 `PDF_REVISION_UNVERIFIED`입니다. `historyId`는 선택한 PDF 경로의 YYYYMMDD, `revisedAt`은 목록 개정일이며 시행일과 다릅니다.
- 중앙대는 `coverage.comparisonScope:"articles_only"`, `appendicesCompared:false`, `textLayerOnly:true`, `complete:false`로 범위를 표시합니다. 조회한 조문이 있어도 열 상태는 `partial`입니다. **표의 셀·병합·금액 대응, 별표·별지·부록·서식·그림은 비교하지 않습니다.** `〔별표〕`·`〔부록〕`·`[서식]` 등을 포함한 독립 부속 표제 이후는 조문 후보에서 제외하고, 그 뒤 최신 부칙이 있을 수 있어 이 경우 시행일도 미확인으로 남깁니다. 금액·조건은 `articles[].originalPdfUrl`과 Markdown의 PDF 원문 링크에서 확인하도록 안내합니다. 줄바꿈·읽기 순서는 원본 배치와 다를 수 있습니다. `별표 1에 따른…` 같은 본문 참조는 유지하며, 줄바꿈된 `제9조(일비)에 따른다`는 앞 조문의 인용 문장으로 보존합니다. OCR은 수행하지 않습니다.
- 중앙대 스캔본·빈 텍스트(`PDF_NO_TEXT`), 조문 미검출(`PDF_NO_ARTICLES`), 손상 파일(`PDF_PARSE_FAILED`), 개정본 미확인을 규정별 실패로 남깁니다. 일부 실패는 다른 후보 조회를 계속하고, 모두 실패하면 `unavailable`입니다. 규정 부존재나 비교 완료로 표시하지 않습니다.
- **홍익대**(`hongik`)는 규정집 페이지의 규정 트리(전체 제목)에서 제목을 대조하고 규정별 페이지의 `.fr-view` 조문 HTML을 읽습니다(`coverage.mode:"html_catalog"`). **한양대**(`hanyang`)는 규정집 화면이 쓰는 공개 JSON에서 규정명을 검색하고 조문별 본문을 읽습니다(`coverage.mode:"rest_json"`). 응답에 섞인 등록자·IP 같은 관리 필드는 읽지 않습니다. 한양의 개정일은 목록의 개정일, 시행일은 마지막 부칙의 명시일입니다.
- 홍익·한양도 **조문만 비교**합니다(`comparisonScope:"articles_only"`, `appendicesCompared:false`, `tablesCompared:false`). HTML의 표는 통째로 버리고(`tablesOmitted`), 독립 별표 표제(`[별표 1]`, `〔별표 1〕` 등) 뒤와 한양의 별표·서식 묶음(이름이 괄호로 싸여 있어도)은 조문 후보에서 뺍니다. 본문 속 `별표 1에 따라…` 같은 참조와 그 뒤 조문은 그대로 둡니다. 홍익은 잘라낸 뒤쪽에 부칙이 있을 때만 시행일을 미확인으로 둡니다.
- 조문 제목만 있고 읽은 본문이 없는 조문(본문이 그림뿐이거나 비어 있음)은 비교 조문과 규율 요소 표에 넣지 않습니다. 규정별 `unreadArticles`와 열의 `failures`(`ARTICLE_TEXT_UNAVAILABLE`, `article`, `reason: image_only|empty`)에 남기고, 표시문에 조문 이름과 함께 원문 확인을 안내합니다. 본문 안의 그림은 `imagesOmitted`로 셉니다.
- **성균관대**(`skku`)·**세종대**(`sejong`)·**가천대**(`gachon`)는 공개 문서에서 **조문만 비교**합니다(`comparisonScope:"articles_only"`, `appendicesCompared:false`, `complete:false`, 열 상태 `partial`). 표·별표·서식·그림은 비교하지 않으며 `articles[].originalPdfUrl`의 원문 파일에서 확인합니다. 독립 별표 표제 이후를 제외한 경우 시행일은 미확인입니다.
  - 성균관대는 규정집 게시판을 제목으로 검색합니다(`coverage.mode:"board_pdf"`, 10건씩 최대 2쪽, 넘으면 `searchPagesTruncated`). 게시판은 개정본마다 한 줄이므로 오늘 이전 가장 늦은 제·개정일의 줄을 현행본으로 고르고, 시행 예정본이 있으면 `upcomingRevisionAt`으로 알립니다. 제목에 주제어가 없으면 본문 검색을 한 번 하는데(`coverage.channel:"content"`), 본문 검색은 그 단어가 든 개정본만 돌려주므로 규정명으로 다시 찾아 현행본을 확인합니다. 이 재검색도 최대 2쪽과 정렬 검증을 받습니다. 최신순이면 처음 만난 오늘 이전 줄을, 최신순이 아니면 모든 쪽을 읽었을 때만 가장 늦은 줄을 현행본으로 봅니다. 읽지 못한 쪽이 남아 확인할 수 없으면 그 규정은 내려받지 않고 `PDF_REVISION_UNVERIFIED`(`reason: CONFIRMATION_PAGES_UNREAD`)로 남기며 `searchPagesTruncated`·`confirmationPagesTruncated`·`truncated`를 켭니다. `currentRevisionConfirmedByTitle`은 재확인이 필요했던 조회 대상 후보를 모두 확인했을 때만 `true`입니다. 확인 불가뿐 아니라 형식 오류·전송 실패·취소로 재확인이 끝나지 않았거나 조회가 중단되어 시도하지 못한 후보도 `currentRevisionUnverified`에 셉니다. 재확인 단계의 실패는 원래 실패 코드에 `stage:"revision_confirmation"`과 `reason`(`CONFIRMATION_PAGES_UNREAD`·`TITLE_NOT_FOUND`·`CONFIRMATION_REQUEST_FAILED`)을 붙이고, 현행본을 확인한 뒤의 문서 실패는 `stage:"document"`로 구분합니다.
  - 세종대는 현행 규정 전체가 한 페이지(약 5MB)에 실려 있어 이 대학에만 응답 한도를 6 MiB로 두고, 원문은 캐시에 두지 않은 채(캐시는 UTF-8 바이트 기준 2 MiB 이하만) 파싱한 목록만 10분 동안 재사용합니다(`coverage.mode:"catalog_pdf"`). 시행일은 목록에 적힌 시행일(`effectiveSource:"list"`)이며, 목록에 제정·개정 날짜만 있는 규정은 시행일 미확인입니다.
  - 가천대는 규정집 위젯의 공개 JSON 목록과 규정별 첨부를 읽습니다(`coverage.mode:"catalog_files"`). 첨부가 PDF면 텍스트 레이어를, 한글 파일이면 기존 HWP 추출기의 본문을 씁니다(`sourceType`으로 구분). 그 밖의 형식은 `DOCUMENT_FORMAT_UNSUPPORTED`, 한글 파일 해석 실패는 `HWP_PARSE_FAILED`·`HWP_NO_ARTICLES`로 규정별 실패에 남깁니다.
- 한국외대와 상명대는 넣지 않았습니다. 한국외대 규정집은 본문이 이미지라 OCR 없이는 읽을 수 없고, 상명대 규정집은 게스트 로그인 세션이 있어야 열립니다(로그인·쿠키를 쓰지 않는 원칙).
- PDF는 8 MiB·200페이지·추출 텍스트 100만 코드 단위로 제한하고, 별도 worker에서 최대 10초·동시 2건까지 추출합니다. 초과·취소는 실패 사유로 반환합니다. PDF 바이너리는 공용 텍스트 캐시에 저장하지 않습니다. `pdf-parse` 2.4.5를 고정하며 지원 런타임은 Node 20.19.x 이상 20계열 또는 22.12 이상입니다(Node 21 제외). CI는 20.19·22·24에서 검증합니다. [추출기 공식 호환성 문서](https://github.com/mehmet-kozan/pdf-parse/blob/main/docs/troubleshooting.md)
- `retrieved`, `partial`, `no_match_in_scope`, `unsupported`, `unavailable` 구분. 조문 미발견은 규정 부존재를 뜻하지 않음. HWP 별표·시행일·법적 적용성은 미확인.
- 참고 저장소 2026년 7월 탐지 설정 포팅으로 현재 가용성을 보장하지 않음. 차단 우회·로그인·리다이렉트 없음. 서울시립·숭실은 참고 자료의 HTTP 공개 주소.
- 기본으로 켜져 있습니다(공개·재무 프로필 모두). 운영자가 `DONGGUK_UNIVERSITY_COMPARISON_ENABLED=0`을 넣었을 때만 꺼지고, 그때는 `NOT_CONFIGURED`와 꺼진 사유를 돌려줍니다. `get_service_info`의 `integrations.universityComparison.configured`에 켜짐 여부를 표시합니다.
- 서울대(`snu`)만 추가로 `DONGGUK_LAWGO_OC`(법제처 Open API 인증키, 무료)가 필요합니다. 키가 없으면 다른 대학은 정상 동작하고 서울대 열만 `unavailable (LAWGO_OC_NOT_CONFIGURED)`로 표시되며, 그 열의 `notice`·`setup`에 무엇이 없는지와 신청처를 안내합니다. 키는 open.law.go.kr에서 신청해 접근제한 환경파일로 주입하고 명령행·문서에 적지 않습니다.
- 외부대학에 쿠키·인증정보 전송 없음. 호출 전체 60초 제한, 요청당 8초, 외부대학당 15초 예산, 대학별 500ms 간격, HTML·JSON 응답 2 MiB 제한(세종대 목록만 6 MiB, 문서는 8 MiB). 시간 초과 시 받은 결과는 유지하고 남은 대학은 `TOTAL_TIMEOUT`으로 표시합니다. 공개 텍스트 응답 10분/최대 64개 메모리 캐시(UTF-8 2 MiB 이하 응답만)와 중복 요청 합치기. 백그라운드 크롤링·재시도 없음.

실측 예(2026-11-24, "겸직"): 동국대는 「JA교원 운영규정」 등 다른 사안 20건을 빼고 「전임교원 인사규정 시행세칙」 제37조·제39조·제40조를 주규정으로, 국민·건국은 전용 겸직 규정을 주규정으로 표시하며, 기간 칸은 조문 제목이 그 요소인 국민 「제7조(겸직 기간)」을 고릅니다.

합성 테스트 출력 예: 동국대 `제9조`와 고려대 `제5조`를 각각 발췌하고 고려대 열에 `coverage.mode:"public_folder_list"`, `status:"partial"`, "공개 규정만"을 표시합니다. 실제 학교의 지급 기준을 뜻하지 않습니다.

포팅 출처·라이선스: [THIRD_PARTY](THIRD_PARTY.md).

비교 표에는 짧은 발췌를, 표 아래에는 학교별 조문 본문을 제공합니다.

호출의 대기 취소는 공유 캐시 로더를 취소하지 않습니다. 다른 요청이 기다리는 원문 요청은 자체 시간 제한(외부대학 8초, 기존 동국 요청 20초) 내에서 완료되며, 취소된 비교 호출은 다음 원문 요청을 시작하지 않습니다. 타대학 전문검색 후보도 제목의 주제 일치를 우선 정렬합니다.

### 타대학 개정 감시 CLI

`npm run university-watch -- --snapshot /local/private/university-watch.json`으로 19개 대학 대표 여비 규정의 개정일·시행일·본문 앞부분 해시·실패를 직전 기록과 비교할 수 있습니다. 기본은 Markdown 출력이며 Slack 게시에는 명시적인 `--post`가 필요합니다. `--usage-only`는 `DONGGUK_MCP_USAGE_LOG_DIR`의 비교 실패 로그만 집계합니다. [운영 안내](OPERATIONS.md#타대학-주간-스모크와-사용-로그)를 참고하세요. 일반 비교의 캐시 TTL 10분·버전은 유지합니다.

### 자연어 정답 조문 벤치마크

다음 명령을 직접 실행하면 JSON·Markdown 보고서를 함께 만듭니다. 기존 보고서는 덮어쓰지 않습니다.

```sh
npm run benchmark:natural-language -- --questions test/fixtures/natural-language-benchmark.train.json --output /local/new-run.json
```

- 학습용 46문항의 정답 LAW_ID와 실제 반환 본문의 조문·별표 표제를 함께 검사합니다. 다른 규정의 같은 조문 번호, 후보 목록, 대표 조문 번호만 있는 메타데이터는 적중으로 세지 않습니다. 가지조문·별표 번호를 구분하며 대체 정답은 하나만 맞아도 적중입니다.
- 개발용 25문항(`test/fixtures/natural-language-benchmark.dev.json`)도 같은 방식으로 측정합니다. 처음에는 공개하지 않고 보관하던 문항입니다.
- 기존 30문항 배열은 기존 제목·키워드 기준으로 실행합니다. 보류 검증 문항은 팀이 보관하고 마지막에 별도 `--questions` 파일로 평가합니다.
- 문항에 `"args": {"keywords": "분실, 변상"}`처럼 인수 객체를 두면 `query` 옆에 합쳐서 호출합니다. `--args ARGS.json`은 문항 ID를 키로 한 별도 파일의 인수를 합치고, `--query-only`는 인수를 무시하고 질문만 보냅니다. 같은 문항 파일을 질문만 넣은 실행과 인수를 넣은 실행으로 나눠 잴 수 있고, 보고서에 어느 방식이었는지와 문항별로 보낸 인수를 남깁니다.
- 실조회는 기본 `npm test`에 포함하지 않습니다. 별도 `XDG_CACHE_HOME`을 지정해 `node src/index.js --build-index`로 색인을 만드세요. 전후 비교는 같은 색인·문항 순서·초기 공개 캐시 복사본을 쓰고 각각 새 프로세스로 실행합니다.
- 보고서에는 문항·색인·소스 해시와 버전, 본문 포함률, 상위 3개·1순위 적중률, 응답시간 중간값·p95(오름차순 95% 지점의 관측값), 오류 코드, 본문 없는 규정 선택 요청 수를 남깁니다. 시행일 조문 표제가 든 발췌 수, 500자 미만인 정답 규정 발췌 수, 평균 반환 규정 수·본문 글자 수도 함께 기록합니다.
- 종료 코드 0은 목표 정확도 달성이 아니라 측정 완료를 뜻합니다. 이 지표는 법적 정확성이나 적용 여부를 판정하지 않습니다.

자연어 검색이 규정과 조문을 고르는 기준은 다음과 같습니다. 모두 특정 질문이 아니라 규정의 종류와 낱말에 적용되는 일반 규칙입니다.

- **적용 범위:** 규정집 편제(분류 코드 첫 자리)로 학교 전체에 적용되는 규정(법인·학칙·행정 일반)과 한 기관의 규정(위원회·부속기관·연구소·산학협력단·자치기구)을 나눕니다. 질문이 그 기관을 말하지 않으면 기관 규정과 학생자치기구 회칙·세칙을 낮춥니다. "총학생회 회계연도", "북한학연구소 조교"처럼 기관을 말하면 낮추지 않습니다.
- **캠퍼스·대학원:** 캠퍼스·산학협력단 판은 같은 계열의 일반판이 있을 때만 낮춥니다. WISE·와이즈·경주·산단·석사·박사 등으로 범위를 말하면 낮추지 않습니다.
- **핵심 규정:** 다른 규정이 이름을 들어 인용하는 규정(「학칙」, 「교원인사규정」)과 조문이 많은 규정에 약한 우선순위를 줍니다.
- **업무 용어:** 일상 표현을 규정 용어 묶음으로 바꿔 함께 찾습니다(월급·봉급→보수, 선물·식사 대접→금품등, 잃어버리다→분실). 바꾼 낱말은 원래 낱말보다 무겁게 세지 않습니다. 다른 낱말 속에 든 검색어는 일치로 보지 않습니다("계약"은 계약직이 아님).
- **조문 선택:** 고른 규정 안에서는 질문 의도(언제·얼마·얼마나 자주·어떤 제재)에 맞는 조문 제목을 먼저 봅니다. 규정 제목에 든 낱말은 조문을 가르는 데 덜 쓰고, 목적·정의 조문은 뒤로 둡니다.
- **규정 이름을 말한 질문:** "여비규정에서 밥값은 얼마 나와?"처럼 규정을 지정하면 나머지 말을 같은 방식으로 읽어 그 규정 안에서 조문을 고릅니다.
- **질문의 주체:** 질문이 직원·교원·학생·강사·조교 가운데 하나만 말하면, 이름에 다른 주체만 든 규정(직원 질문의 전임교원 인사규정 등)을 낮춥니다. 이름에 주체가 없거나 교직원처럼 둘을 아우르는 규정은 그대로 둡니다.
- **기관명만 맞는 후보:** 질문과 기관·캠퍼스 이름만 같고 주제어가 나오는 조문이 없는 규정은 주제가 맞는 규정 뒤에 두고 "기관·캠퍼스 이름만 일치"라고 표시합니다(`rules[].scopeNameOnly`). 별표에만 답이 있을 수 있어 후보에서 빼지는 않습니다.

순위는 적용 여부를 확정하지 않습니다. 세칙이나 다른 캠퍼스 규정도 확인해야 하며, 판본 후보의 미확정 표시는 그대로 유지합니다.

업무 용어 사전은 `src/aliases.js`에서 관리합니다. 강사료↔강의료, 출장비↔여비, 법카↔법인카드는 타대학 비교에도 사용합니다. 자연어 자동 발췌에는 목적·정의를 제외한 본칙 대표 조문을 기존 발췌 한도 안에서 우선 포함합니다. 대표 조문은 순위가 고른 조문, 질문 낱말이 가장 많이 든 조문, 순위의 다음 조문 순서이며(핵심어가 있으면 핵심어가 고른 조문, 질문만으로 고른 조문, 핵심어의 다음 조문 순서), 블록 수 한도를 넘기지 않습니다. 부칙의 같은 번호와 본문 속 조문 번호 언급에는 우선순위를 주지 않으며, 대표 조문의 여러 문단은 한 자리를 차지하고 남는 자리는 기존 순위로 채웁니다. 대표 조문 추가로 기존 별표가 밀리면 같은 한도 안에서 낮은 순위의 일반 블록 대신 별표를 보존하고, 대표 조문이 자리를 다 채운 경우에는 마지막 대표 조문 하나가 별표에 자리를 내줍니다. 사용자가 명시한 조문·별표·검색어가 있으면 그 조건을 우선합니다.

## `verify_rule_citations` 구조화 요약 계약

규정명만 쓴 인용은 `RULE_EXISTS`로 검증한다. 조문·항·상세 선택자가 있으면 그 범위를 함께 판정한다. `ok:true`는 도구 호출의 성공이며 모든 인용의 검증 성공을 뜻하지 않는다.

| 필드 | 의미 |
|---|---|
| `raw` | 기존과 같은 짧은 규정명 + 인용 표기. 앞 문장을 반복하지 않는다. |
| `originalRange` | 실제 입력에서 선택자가 차지하는 `{start,end,text}`. 규정명만 쓴 인용은 그 멘션 범위다. |
| `parsedRange` | 지원 문법으로 파싱한 연속 범위 또는 `null`. 파싱은 실존 확인을 뜻하지 않는다. |
| `inheritedArticle` | `및 제2항`, `같은 조 제2항`이 바로 앞 조문을 이어받았으면 `true`. 실제 원문 범위는 여전히 `제2항`이다. |
| `unsupportedReasons` | 미지원 사유. `UNSUPPORTED_DETAIL`, `UNSUPPORTED_ARTICLE_NUMBER`, `UNSUPPORTED_PARAGRAPH_NUMBER`, `UNSUPPORTED_SELECTOR_SUFFIX`, `UNBOUND_PARAGRAPH`. |

범위는 0부터 시작하는 UTF-16 오프셋이고 `end`는 제외한다. `input.slice(start,end) === text`다. 결과는 동일 인용을 중복 제거하므로 모든 출현 위치를 나열하지 않는다.

조 번호 1~999, 가지번호 1~99, 원문자 ①~㊿로 확인할 수 있는 항 1~50을 지원한다. 숫자를 끝까지 읽은 뒤 지원 여부를 판정한다. 별표·별지·번호 붙은 서식·호·목과 범위 밖 번호는 `UNSUPPORTED_CITATION`(⚠)이다. 다만 번호만 쓴 별표(`별표 1`)가 최신 판 HWP 원문에 하나 있으면 `APPENDIX_EXISTS`(✓)다. 별표 안의 행·호는 확인하지 않으며, 원문에 없거나 원문을 읽지 못하면 별도 첨부일 수 있어 ⚠로 남긴다. `다목적실`이나 일반 명사 `서식`은 상세 인용으로 취급하지 않는다.

나열된 항은 같은 규정 멘션과 같은 문장에서 바로 앞 조문을 이어받는다. 이어받을 조문이 없으면 항 번호를 보존하고 `UNBOUND_PARAGRAPH` 사유로 확인필요 처리한다. 문장·문단·규정 멘션을 넘어 승계하지 않는다. 지원되는 항이라도 원문 항 표기가 없으면 `HANG_UNVERIFIED`, 확인된 항 목록에 없으면 `HANG_NOT_FOUND`다.

날짜 부칙은 본문 파서와 같은 선택자로 부칙 머리의 개정일을 대조한다. 날짜 표기 또는 같은 문장의 바로 다음 조문과의 연결을 해석할 수 없거나, 일치 날짜를 찾지 못한 상태에서 원문에 날짜 미상 부칙이 있으면 `ARTICLE_SELECTOR_UNVERIFIED`(⚠)다. 날짜가 확인되는 부칙만 있고 해당 날짜·조문이 없으면 `NOT_FOUND`다. 날짜 없는 인용이 여러 부칙 조문에 대응하면 `ARTICLE_AMBIGUOUS`다. 부칙 개정일을 시행일로 판정하지 않는다.

법·법률·시행령·시행규칙과 띄어 쓴 규칙·규정 명칭은 조문과 독립적으로 먼저 보존한다. 명칭 뒤 `중`, `에 따른`, 콜론 또는 별칭 괄호가 있어도 뒤 조문을 앞 교내 규정에 붙이지 않는다. `(이하 “법”이라 한다)` 안의 별칭은 새 규정명으로 읽지 않는다. 별칭을 뒤에서 따로 사용하는 경우의 의미까지 해석하는 기능은 아니다.

낫표 없는 명칭의 `현행`, `확인한`, `적용할`, `참고한` 등 제한된 서술 접두부는 벗긴 뒤 교내 검색의 정확한 제목(공백·가운뎃점 정규화)과 대조한다. 일치한 교내 제목만 검증하며 임의 수식어·교직원 같은 실질 범위 한정어는 제거하지 않는다. 부분 제목 일치로 성공을 만들지 않는다. `raw`에는 입력의 접두부를 보존하고 `ruleName`에는 대조할 명칭을 둔다.

정확한 교내 제목이 없을 때 법·법률·시행령·시행규칙 형태의 명칭은 `EXTERNAL_LAW`(⚠) 후보로 둔다. 규칙·규정 등 교내에도 쓰는 이름이나 `계산하는 법` 같은 서술은 `CITATION_SOURCE_UNVERIFIED`(⚠)로 구분하여 교내 규정명 오기·약칭 또는 다른 출처인지 확인하도록 안내한다. 검색 실패는 `RULE_SEARCH_UNAVAILABLE`이며, 어느 경고도 국가 법령의 실존 확인을 뜻하지 않는다.

`같은 법`·`동법`은 같은 문단의 직전 법령명을 이어받는다. 선행명이 없거나 직전 이름이 교내 규정 형태이면 `CITATION_SOURCE_UNVERIFIED`(⚠)로 조응을 보존한다. 이 상태와 `EXTERNAL_LAW`는 `needsReview`에만 포함하고 `verified`·`exists`에 포함하지 않는다.

법령 서버가 연결돼 있으면 조문이 있는 `EXTERNAL_LAW` 인용을 현행 법령과 대조한다(법령 6개, 법령마다 조문 8개까지). 결과는 `EXTERNAL_LAW_EXISTS`(✓), 제목 불일치·옛 법령명·호·목·항 미확인이면 `EXTERNAL_LAW_REVIEW`(⚠), 현행 법령에 조문이 없거나 삭제됐으면 `EXTERNAL_LAW_ARTICLE_NOT_FOUND`(✗, 옛 법령명이면 ⚠), 항이 없으면 `EXTERNAL_LAW_HANG_NOT_FOUND`(✗), 같은 이름의 법령이 없으면 `EXTERNAL_LAW_NAME_UNCONFIRMED`(⚠)다. 대조한 법령은 `law`에 이름·시행일·링크로 적는다. 서버가 없거나 답하지 않으면 `EXTERNAL_LAW`로 남는다. 과거 시점의 조문과 적용 여부는 확인하지 않는다. [공개 채점 셋 초안](citation-evaluation-draft.md)에 고정 근거와 재현 방법을 적었다.

| 요약 | 집계 계약 |
|---|---|
| `verified` | 미지원 범위가 없고 `EXISTS` 또는 `RULE_EXISTS`인 반환 인용과 `APPENDIX_EXISTS`, `EXTERNAL_LAW_EXISTS` 수 |
| `exists` | `EXISTS`, `RULE_EXISTS`, `CONTENT_MISMATCH`, `TITLE_SIMILAR`, `TITLE_UNVERIFIED`, `HANG_UNVERIFIED`, `APPENDIX_EXISTS`, `EXTERNAL_LAW_EXISTS`, `EXTERNAL_LAW_REVIEW` 수. 전체 검증 성공 수와 다르다. |
| `notFound` | `NOT_FOUND`, `HANG_NOT_FOUND`와 ✗로 표시한 국가 법령 결과 수 |
| `needsReview` | ⚠ 결과 수. `ARTICLE_SELECTOR_UNVERIFIED`와 `UNSUPPORTED_CITATION`을 포함한다. |
| `total` | 이번 호출에서 반환한 중복 제거 인용 수 |
| `floating` | 같은 문단에서 규정명을 확정하지 못한 선택자 수 |

`exists`와 `needsReview`는 중복될 수 있다. 새 확인필요 상태는 `verified`·`exists`에 넣지 않는다. 검토할 때는 `notFound`, `needsReview`, `floating`, `truncated`도 함께 확인한다.

범위(`제1조 내지 제3조`, `제1조~제3조`)는 제1조와 제3조를 모두 판정하고, 사이 조문인 제2조는 검증하지 않는다. 나열(`제3조·제4조`)은 적힌 조문 각각을 추출한다. 따라서 `verified`를 범위 전체의 실존 확인으로 해석하지 않는다. 인용 실존은 해당 사안의 법적 적용 적합성을 보장하지 않는다.

`99호`처럼 제를 생략한 호, `"가"목`처럼 따옴표가 있는 목, `제1조의2의3`·`제1항의2` 같은 중첩 접미부도 원래 범위에 포함한다. 미지원 세부 표기를 버리고 앞 조·항만 성공 처리하지 않는다. 중첩 숫자 접미부는 `UNSUPPORTED_SELECTOR_SUFFIX` 사유로 확인필요 처리한다.

`부칙(날짜)의 제1조`와 `부칙(날짜) 중 제1조`도 날짜를 유지해 부칙을 검증한다. `부칙의 취지를 고려해 제1조`와 같은 일반 문장과 구분한다.

날짜가 명시된 부칙 선택자는 조문과의 연결을 해석하지 못해도 버리지 않는다. `부칙(날짜)에서 제1조`, `중의 제1조`, `에 따른 제1조`, `가운데 제1조`는 확인필요로 남기고 원문 범위에 선택자와 연결 표현을 함께 보존한다. 날짜 없는 일반 서술문, 다음 문장, 다른 규정명에는 이 보존 규칙을 적용하지 않는다.

미지원 상세 인용은 후행 조사 목록으로 후보를 걸러내지 않는다. 호·목·중첩 번호의 후보 범위를 먼저 수집하고, 붙어 있는 미해석 낱말까지 `originalRange`와 `raw`에 보존한다. 예를 들어 `99호조차`를 `99호` 또는 상위 항으로 축소하지 않는다. 일반 명사(호실·다목적실 등)와 수량 단위는 상세 인용 후보와 구분한다.

날짜 부칙은 날짜·부칙·괄호·중간 수식어의 원문 범위를 먼저 보존한 뒤 해석한다. 해석할 수 없는 수식어 또는 연결을 날짜 없는 부칙/본칙으로 축소하지 않는다. `시행` 날짜와 개정일을 같다고 가정하지 않는다.

일반 문구의 번호 없는 `별지`는 상세 인용으로 읽지 않는다. 숫자가 붙은 `별지1`, `별지 1`, `별지 제1호`, `별지1호`, `별지 1호 서식`과 `별지 서식`은 인용 후보이며 확인필요다. `별표1`·`별표 1`도 확인필요다. 제를 생략한 `N호`는 조·항 바로 뒤에서만 후보로 읽으며, 단독 `제N호`와 번호 없는 `별표`는 확인필요를 유지한다.


### 타대학 비교 제외 근거

`compare_university_rules`는 제목 앞·끝의 `(폐지)`, `[폐지]`, `<폐지>`, `（폐지）` 또는 `폐지 2024.3.1.` 같은 날짜 상태 표시가 있는 후보만 제외합니다. 제외가 있으면 해당 열에 `excludedRules: [{ universityRule, lawId, reason: "REPEALED_TITLE" }]`를 제공하고 본문에도 안내합니다. 제외 뒤 조문이 없으면 `no_match_in_scope`이며 규정 부존재를 뜻하지 않습니다.

`제정 및 폐지`, `학과 설치 및 폐지`, `규정 폐지` 등 낱말만 있는 제목이나 불명확한 표기는 제외하지 않습니다. `repealReview: [{ universityRule, lawId, reason: "REPEAL_MARKER_UNCONFIRMED" }]`와 앞쪽 ‘폐지 표시 의심’ 안내를 추가하며 조문·순위·조회 상태는 유지합니다. 본문 부칙의 법적 적용성이나 경과조치까지 자동 판정하는 기능은 아닙니다. 국민대 실제 343/1523·349/1543 제목도 괄호 없는 ‘규정 폐지’이므로 후보를 유지하고 경고합니다.

19개 대학별 탐색 범위·시행일·조문 형식 점검은 [전수 점검표](UNIVERSITY_AUDIT_20261128.md)에 있습니다. 미번호 본문(`article_none`, `hang_none` 등)을 조문 제목으로 취급하지 않고 직전 조문 본문에 보존합니다.

### 시행 전 판본 안내

`lookup_dongguk_rule`, `get_rule_content`, `get_rule_full_text`는 반환한 판본의 최신 부칙에서 미래 시행일을 확인하면 응답 앞에 알립니다. `verify_rule_citations`도 같은 안내와 인용 기호 옆 표시를 제공합니다. ✓는 해당 판본에 조문이 존재한다는 뜻이며 현재 시행 중이라는 판정은 아닙니다.

조회일은 KST입니다. 최신 부칙의 개정·제정 날짜가 조회 판본 개정일과 같고 예외 없는 규정 전체 시행 문장 하나이며, HWP 원문 추출의 완전성 검증까지 충족할 때만 `not_yet_effective`로 표시합니다. 이는 추출된 부칙의 명시 시행일이 조회일 뒤라는 안내입니다. HTML·추출 partial·완전성 미검증·이미지 등 텍스트 미확보 요소가 있거나 조문별 날짜·경과조치·날짜 불일치가 있으면 `requires_review`로 낮춥니다. `textComplete`는 원문 텍스트 완전성 검증 여부이며 법적 효력을 뜻하지 않습니다. 확인 필요일 때 날짜 후보는 `dates`에 남기고 `effectiveAt`은 null입니다.

구조화 필드는 통합 조회의 `data.futureEditionNotices`, 조문·전문 조회의 `data.futureEditionNotice`, 인용 검증의 `data.citations[].futureEditionNotice`입니다. 각 안내의 LAW_ID·HISTORY_ID·확인일·부칙 근거와 직전 판본 조회 인수를 제공합니다. **직전 판본이 현재 시행 중이라고 판단하지 않습니다.** 유효기간 종료·폐지·경과조치 등을 심사하는 기능이 아니므로 `previousEdition.applicability`는 항상 `requires_review`이고, `confirmedEffective`·직전 `effectiveAt` 필드는 제공하지 않습니다.

안내는 반환 판본 선택 때 이미 읽은 연혁만 재사용합니다. 직전 본문·연혁을 추가 조회하거나 기다리는 요청은 0회입니다. 직전 번호를 특정하지 못하면 `list_rule_history` 경로만 표시합니다. 반환 판본·규정 순서·발췌·전문 바이트·커서·인용 실존 판정과 `applicable_rule(date)`·내부 기준일 조회 동작은 바꾸지 않습니다.

명시 시행일을 읽지 못하면 안내를 생략하며, 안내가 없다고 현재 시행 중임을 보증하지 않습니다. 날짜 추출은 기존 `extractEnforcementDates`를 사용하고 별표·서식 내부 부칙은 대상에서 제외합니다.

## 개인정보 입력 관문

> **질문 기록 안내:** 질문은 개인정보 가림 처리를 거쳐 품질 개선 목적으로 기록될 수 있습니다. 입력 관문이 주민등록번호·연락처·계좌·인증값 등의 형식을 민감 입력으로 판정하면 질문을 거절하고 기록하지 않습니다. 일부 형식(구분 기호 없는 전화번호 모양 등)은 거절하지 않고 기록에서만 가립니다. 이름·사건 서술은 자동으로 걸러지지 않으니 질문에 넣지 마세요. 실제 기록 여부와 보관 기준은 `get_service_info`의 질문기록 안내를 확인하세요.

모든 도구 호출은 입력 검증·조회 전에 공통 관문으로 문자열 인자와 중첩 배열/객체(키 포함)를 검사합니다. 민감 형식이 탐지되면 값이나 위치를 되풀이하지 않는 `SENSITIVE_INPUT` 응답만 반환하고 질문기록 행 전체를 남기지 않습니다. 서비스 정보의 `privacy.inputGate`와 `privacy.queryLog`가 적용 범위·한계를 알립니다. 거절 횟수는 별도 질문 행을 만들지 않으며 기존 무내용 사용 집계만 유지합니다.

형식 없는 이름·사건 서술과 모호한 숫자의 완전 탐지·익명화는 보장하지 않습니다. 숫자형 식별자는 일반 문자열 형식 탐지 대상이 아니며 기존 양의 정수 검증을 유지합니다. 비밀값/계좌 같은 명시적 객체 키는 값과 함께 확인합니다. 15xx·16xx·18xx 대표전화는 중간 구분 기호가 있어야 거절하며, 무구분 8자리는 금액·식별자와 구별하지 못해 가림만 합니다. 국제전화는 +82 표기를 요구하며 + 없는 82 시작 숫자도 가림 전용입니다. 뒤 단위·낱말에 따른 금액 예외는 없습니다. [형식·인자 전수표](SENSITIVE_INPUT.md), [질문 기록의 실제 보관·접근 범위](QUERY_LOG.md)를 참고하세요.


| main 대비 보호 범위의 한계 | main(ce1f52f) | 이 PR |
|---|---|---|
| + 없이 82 뒤에 국내 번호의 선행 0까지 붙인 13자리: `82 + 010 + 8자리`, `82 + 031 + 8자리` | 일반 긴 숫자 규칙으로 공개 조회 전에 거절 | 공개 관문을 통과하며 조회 인수·응답에는 원형이 나갈 수 있음. 질문기록에서는 숫자로 가리고 재무 관문은 거절 유지 |

위 두 유형은 main 대비 새 허용이다. 기록 가림은 조회 전 익명화가 아니며, 이 PR이 모든 연락처를 조회 전에 거절하거나 main의 보호 범위를 모두 유지한다는 뜻은 아니다.

### 질문만 조회 후속 안내(기본 off)

`DONGGUK_MCP_QUERY_ONLY_ASSIST=hint|toc|both`는 자동 질문만 조회의 기존 발췌 뒤에 재조회 안내·1위 규정의 목차를 붙입니다. 기본값은 `off`이며 규정 순위·본문을 변경하지 않습니다. [설정·적용 조건과 구조화 계약](QUERY_ONLY_ASSIST.md)을 참고하세요.

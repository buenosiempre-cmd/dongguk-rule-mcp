# 질문 로그와 노션 동기화

공용 서버에서 사람들이 무엇을 묻는지 남겨 검색 품질(자연어 정답률)을 높이는 데 씁니다. 기본은 꺼져 있고, 운영자가 `DONGGUK_MCP_QUERY_LOG_DIR`를 넣은 HTTP 서버에서만 켜집니다. 기존 사용 로그(`DONGGUK_MCP_USAGE_LOG_DIR`)와는 별개입니다.

## 수집 고지 (공개 문구 초안)

> 운영자가 켠 서버에서만 검색 품질 개선을 위해 질문을 기록합니다. 민감 형식으로 거절한 호출과 응답 판독 실패 호출은 질문 행 전체를 기록하지 않습니다. 통과한 질문도 형식별 가림 후 최대 200문자와 말줄임표까지 기록합니다. IP·계정·토큰·답변 본문은 디스크에 기록하지 않습니다. 보관 기준은 기본 365일이지만 자동 파기 예약은 없고 별도 월별 정리가 필요합니다. 이름·사건 경위는 자동으로 탐지하지 못하므로 입력하지 마세요.

`get_service_info`의 `privacy.queryLog`(`enabled`, `retentionDays`, `notice`)와 본문 `검색어 저장:` 줄이 서버 설정에 따라 이 내용을 그대로 알려 줍니다.

## 저장하는 것

대상 도구와 저장하는 인자(첫 번째로 값이 있는 것 하나만):

| 도구 | 인자 |
|---|---|
| `lookup_dongguk_rule` | `query`, 없으면 `rule_keyword` |
| `search_rule` | `keyword` |
| `search_rule_deep` | `query` |
| `applicable_rule` | `query`, 없으면 `rule_keyword` |
| `compare_university_rules` | `topic` |
| `search_finance_handbook`, `get_finance_context`, `get_finance_evidence` (회원 `/mcp`만) | `query` |

`review_finance_case`(기안문 `text`·`facts`), `get_rule_content`의 `grep`, `verify_rule_citations`의 `text`와 그 밖의 도구는 저장하지 않습니다.

JSONL 한 줄(`queries-YYYY-MM.jsonl`, 신규 디렉터리 0700·신규 파일 0600 요청):

기존 경로의 권한·소유자·ACL·심볼릭 링크는 검증/교정하지 않습니다. 파일은 평문이며 같은 OS 계정의 다른 프로세스·에이전트를 격리하지 못합니다. 운영 활성화 전 전용 계정과 비공개 저장 위치·상위 경로·동기화 제외를 별도로 확인해야 합니다.

| 필드 | 내용 |
|---|---|
| `id` | 무작위 UUID(노션 중복 확인용) |
| `ts` | 요청 시각(KST, `+09:00`) |
| `tool` | 도구 이름 |
| `endpoint` | `/mcp/rules`(공개) 또는 `/mcp`(회원) |
| `query` | 마스킹한 질문 최대 200 Unicode 문자 + 초과 시 `…` 1문자 |
| `queryMasked` | 가린 유형 목록(예: `["phone"]`) |
| `queryTruncated` | 잘렸는지 |
| `status` | `ok` / `error` (`unobserved`는 기존 기록에 있을 수 있음) |
| `resultStatus` | `retrieved`·`partial`·`no_results` 등 또는 오류 코드(`NOT_FOUND` 등, 영문 코드만) |
| `resultCount` | 결과 규정·문서 수(타대학 비교는 조문이 나온 대학 수) |
| `topRule` | 첫 결과 규정명(마스킹, 최대 100자) |
| `durationMs` | 소요 시간 |

다른 입력값, 답변 본문, IP, 헤더, 토큰, 회원 식별자는 저장하지 않습니다. 인자 전체를 먼저 검사하고 민감 형식이면 로거를 연결하지 않습니다. 응답의 구조화 결과가 없거나 파싱 실패·캡처 초과·중단으로 거절 여부를 확인할 수 없는 경우도 기록하지 않습니다. 원입력은 요청 처리 중 메모리에 존재하고 로거는 응답 최대 8MiB를 메모리에서 모아 요약하지만 디스크에는 답변 본문을 쓰지 않습니다. 질문 가림은 처음 2,000 UTF-16 코드 단위를 대상으로 하고 최종 출력은 200문자 + 말줄임표입니다. 민감 관문은 이 절단 전에 인자 전체를 검사합니다. 로그 쓰기 실패나 큐 포화(128건)는 응답에 영향을 주지 않으며 그때 기록은 빠질 수 있습니다. 서버는 노션을 호출하지 않습니다.

## 거절과 가림의 공통 정의

[`sensitive-input.js`](../src/sensitive-input.js)의 정의를 공개 관문·재무 도구·질문 가림이 공유합니다. 형식별 거절/가림과 우회 한계는 [개인정보 입력 관문](SENSITIVE_INPUT.md)에 정리했습니다. URL·사업자등록번호·맥락 없는 계좌 모양·긴 숫자/긴 영숫자는 가림 대상일 수 있어도 공개 조회의 무조건 거절 대상은 아닙니다. 재무 도구는 이전의 긴 숫자 등 엄격 거절을 호환 정책으로 유지합니다.

날짜·조문·쉼표 금액은 유지하지만 긴 숫자 금액 등은 로그에서 가릴 수 있습니다. **이름과 사건 서술은 가림·익명화를 보장하지 않습니다.** 외부 동기화 전에 사람이 비식별 여부를 검토해야 하며 ‘먼저 전송하고 나중에 찾아 지우기’는 운영 절차로 사용하지 않습니다. 동기화 스크립트의 재마스킹만으로 검토를 대신할 수 없습니다.

## 노션 데이터베이스 설계

다음은 기존 스크립트의 스키마 설명입니다. 노션 사용·공유·자동 동기화는 별도 승인과 비공개 범위 확인 전에는 켜지 않습니다. 데이터베이스는 운영자가 직접 만들고 승인된 통합(integration)에만 공유합니다. 속성 이름은 스크립트와 같아야 합니다.

| 속성 | 유형 | 채우는 쪽 | 설명 |
|---|---|---|---|
| 질문 | 제목(title) | 스크립트 | 마스킹한 질문 |
| 시각 | 날짜(date) | 스크립트 | KST 요청 시각 |
| 도구 | 선택(select) | 스크립트 | 도구 이름 |
| 경로 | 선택 | 스크립트 | `공개(/mcp/rules)` / `회원(/mcp)` |
| 결과 | 선택 | 스크립트 | `retrieved`, `partial`, `no_results`, `NOT_FOUND` 등 |
| 결과 건수 | 숫자 | 스크립트 | |
| 찾은 규정 | 텍스트 | 스크립트 | 첫 결과 규정명 |
| 소요시간(ms) | 숫자 | 스크립트 | |
| 답 품질 | 선택: 미검토·정답·오답·모름 | 스크립트가 `미검토`로 넣고 대표가 바꿈 | |
| 정답 규정 | 텍스트 | 대표 | 오답일 때 맞는 규정명(쉼표로 여러 개) |
| 메모 | 텍스트 | 대표 | |
| 로그 ID | 텍스트 | 스크립트 | 중복 확인용, 보기에서 숨김 |

권장 보기: `미검토`(답 품질=미검토, 시각 내림차순), `결과 없음`(결과=no_results 또는 NOT_FOUND), `오답 모음`(답 품질=오답), `도구별`(도구로 묶기).

## 동기화

```sh
# 단독 미리보기만: 질문 일부가 stdout에 표시됨. 실제 기록으로 실행하지 않음
node scripts/sync-query-log-notion.js --dry-run

# 올리기
NOTION_QUERY_LOG_TOKEN=… NOTION_QUERY_LOG_DATABASE_ID=… DONGGUK_MCP_QUERY_LOG_DIR=… \
  node scripts/sync-query-log-notion.js [--max 500] [--prune] [--prune-notion]
```

- 토큰: `NOTION_QUERY_LOG_TOKEN`(환경변수만, 출력하지 않음). DB ID: `NOTION_QUERY_LOG_DATABASE_ID` 또는 `--database-id`.
- 중복 방지: 파일별 바이트 오프셋을 `<로그 디렉터리>/notion-sync-state.json`(0600, `DONGGUK_MCP_QUERY_LOG_SYNC_STATE`나 `--state`로 변경)에 기록하고 페이지 하나를 만들 때마다 갱신합니다. 줄바꿈이 없는 마지막 줄(쓰는 중)은 다음 실행으로 미룹니다. 손상된 줄은 건너뜁니다. 페이지 생성 직후 프로세스가 죽은 경우에만 한 줄이 두 번 올라갈 수 있으며 `로그 ID`로 찾을 수 있습니다.
- 한 번에 최대 `--max`건(기본 500), 요청 간 0.35초, 429·5xx는 `Retry-After`를 따라 최대 5번 재시도합니다. Notion API 버전 `2022-06-28`.
- 자동 예약은 구현되어 있지 않습니다. `--dry-run` 단독은 상태를 쓰지 않지만 질문 미리보기를 출력합니다. `--prune`·`--prune-notion`·`--export-wrong`을 함께 주면 삭제나 외부 호출이 발생할 수 있으므로 실제 기록에서 조합 실행하지 마세요. 옵션 충돌 방지는 후속 범위입니다.

## 보관 기간과 삭제

- 보관 기준 기본 365일(`DONGGUK_MCP_QUERY_LOG_RETENTION_DAYS`, 1~3650일). 서버에 자동 파기 예약은 없습니다. 별도 실행이 필요하며 월 경계 대기로 개별 행은 기준보다 최대 약 한 달 더 남을 수 있고 실행 지연도 더해집니다.
- `--prune`: 달 전체가 보관 기간보다 오래된 로컬 `queries-YYYY-MM.jsonl`을 지웁니다.
- `--prune-notion`: `시각`이 보관 기간보다 오래된 노션 페이지를 보관(archive) 처리합니다. 코드는 `archived: true` 요청만 보내므로 영구 삭제 시점이나 백업 삭제를 보장하지 않습니다.
- 특정 질문 삭제 요청은 운영자 검토가 필요합니다. 로컬 줄 변경 시 현재 바이트 오프셋 방식은 누락·중복을 일으킬 수 있어 임의 편집과 오프셋 이동을 표준 절차로 사용하지 않습니다. ID 기반 안전한 개별 파기는 후속 범위입니다.
- 수집을 끄려면 런처에서 `DONGGUK_MCP_QUERY_LOG_DIR`를 빼고 재시작합니다.

## 오답을 정답률 질문 세트로

대표가 `답 품질`을 `오답`으로 바꾸고 `정답 규정`을 적으면 다음 명령이 평가기 형식(`[질문, [정답 규정…]|null, null]`)으로 내보냅니다. 같은 질문은 한 번만 넣고, 정답 규정이 빈 줄은 채점하지 않는 줄(`null`)로 둡니다.

```sh
node scripts/sync-query-log-notion.js --export-wrong /local/private/nl-holdout-from-notion.json
npm run evaluate:natural-language -- --questions /local/private/nl-holdout-from-notion.json
```

내보내기는 자동 비식별·정답 검토를 하지 않습니다. 실제 기록을 학습·프롬프트·공개 평가에 바로 넣지 말고 사람이 검토해 합성 문항으로 재작성하세요. 내보낸 질문은 개발에 쓰기 전에 홀드아웃(평가 전용)과 개발용으로 나눠, 홀드아웃은 키워드 보강에 보지 않는 것을 권장합니다.

## 공용 서버 반영 시 런처 변경(별도 승인)

아래는 설정 형식 설명이며 적용 지시가 아닙니다. 같은 계정의 다른 프로세스가 읽지 못하도록 전용 실행 계정·경로·권한·동기화 제외·파기 운영을 승인하고 검증한 뒤에만 `public-rules`·`public-http` 런처에 아래를 추가합니다.

```sh
export DONGGUK_MCP_QUERY_LOG_DIR="$HOME/.local/share/dongguk-rule-mcp/queries"
export DONGGUK_MCP_QUERY_LOG_RETENTION_DAYS=365
```

동기화는 서버와 별도의 LaunchAgent(예: `com.bueno.dongguk-query-log-sync`, 매일 07:00)로 돌리고, 토큰은 그 LaunchAgent가 읽는 0600 파일이나 키체인에서 넣습니다. 서버 런처에는 노션 토큰을 넣지 않습니다.

# 질문 기록·행별 파기·비공개 노션 동기화

기록은 기본 꺼짐입니다. 이용자 고지 배포를 확인하고 운영자가 승인한 뒤에만 켭니다. **보관 기간은 90일**, 운영 경로는 **`~/.local/share/dongguk-rule-mcp/private/query-log`**로 정했습니다. 환경변수에는 `~` 대신 확장한 절대 경로를 넣습니다. 이 PR은 폴더 준비·기록 활성화·예약 등록·실제 노션 전송을 하지 않습니다.

전용 OS 계정은 만들지 않고 같은 계정에서 0700/0600 권한으로 시작합니다. **같은 OS 계정으로 도는 다른 에이전트 페인·프로세스는 기록 파일을 읽을 수 있습니다.** 이 권한은 계정 내부 격리나 암호화를 제공하지 않습니다. 이름·사건 서술은 가린 질문에도 남을 수 있습니다. 노션 관리자 접근, 공유 설정 실수, 휴지통·백업 사본은 이 코드로 통제하지 못합니다. API의 삭제는 archive 요청이며 영구 삭제 시점은 미확인입니다.

## 수집과 실제 상태

`DONGGUK_MCP_QUERY_LOG_DIR`가 설정된 HTTP 서버의 `/mcp`, `/mcp/rules`에서 다음 8개 도구만 기록합니다.

| 도구 | 질문 인자(앞에서부터 첫 비어 있지 않은 값) |
|---|---|
| `lookup_dongguk_rule` | `query`, `rule_keyword` + `keywords`만 추가 |
| `search_rule` | `keyword` |
| `search_rule_deep` | `query` |
| `applicable_rule` | `query`, `rule_keyword` |
| `compare_university_rules` | `topic` |
| `search_finance_handbook` | `query` |
| `get_finance_context` | `query` |
| `get_finance_evidence` | `query` |

`keywords`는 문자열 또는 문자열 배열을 공백으로 연결한 뒤 가립니다. 다른 도구의 핵심어, 초안·사실관계·추가 인자, 입력 원문/원문 해시, IP·회원 식별자·쿠키·헤더·토큰, 응답 전문은 저장하지 않습니다. 입력 관문이 거절한 호출은 가린 문자열도 남기지 않습니다. 핵심어에만 민감 형식이 있는 경우도 같습니다. 응답의 `structuredContent.ok`를 판독하지 못했거나 `SENSITIVE_INPUT`이면 행을 쓰지 않습니다. 공통 탐지·가림의 한계는 [SENSITIVE_INPUT.md](SENSITIVE_INPUT.md)를 따릅니다.

질문·핵심어는 전체 문자열에서 가릴 구간을 찾은 뒤 처리 창 2,000 UTF-16 코드 단위, 저장 창 각 200 Unicode 문자 + 말줄임표를 적용합니다. 제어문자·공백 정리는 기존과 같습니다. 정규화는 탐지에만 쓰고 가림 밖 원문 문자는 유지합니다. 응답이 끝난 뒤 비동기로 쓰며 실패는 조회 응답을 바꾸지 않습니다. 캡처 8 MiB 초과·응답 손상·마지막 SSE가 알림인 경우, 디스크/권한 오류, 대기열 초과 시 행이 빠질 수 있으므로 전체 호출 수를 뜻하지 않습니다. 대기열은 최대 128개이며 공통 잠금이 바쁘면 최대 125초 기다립니다. 그 뒤 실패하거나 대기열이 넘치면 새 행은 쓰지 않습니다.

`get_service_info`의 `privacy.queryLog`와 HTTP 관리자 `/status`의 `queryLog`는 설정 여부(`configured`), 현재 수집 가능 여부(`enabled`), 고정 중단 코드(`suspensionCode`)를 구분합니다. 서비스 정보에는 보관 일수와 `externalSync`도 있습니다. `DONGGUK_MCP_QUERY_LOG_EXTERNAL_SYNC=1`일 때만 외부 동기화 표시가 켜지며 기본은 꺼짐입니다. 이는 운영자의 표시 설정이지 전송 성공 검증이나 작업 시작 스위치가 아닙니다. HTTP 기록기에 연결되지 않은 프로세스는 설정만 있더라도 `LOG_NOT_ATTACHED`로 표시합니다. 서비스 정보 요청과 수집 시 상태를 다시 검사합니다. 서버는 노션에 연결하지 않습니다.

## 로컬 v2와 노션 10개 속성

| 로컬 필드 | 노션 속성 | 노션 형식 | 저장 범위 |
|---|---|---|---|
| `id` | 행 ID | rich_text | 행마다 무작위 UUID |
| `ts` | 시각 | date | 로컬 KST; 전송은 같은 시각의 ISO UTC |
| `query` | 가린 질문 | title | 최대 200문자 + 말줄임표 |
| `keywords` | 가린 핵심어 | rich_text | 있을 때만 값, 같은 한도 |
| `tool` | 도구 | select | 위 8개 열거값 |
| `topRules` | 찾은 규정·조문 | rich_text | 상위 3개 제목(각 100문자 + 말줄임표)과 첫 조문 번호, 본문 없음 |
| `status` 기준 변환 | 결과 상태 | select | 성공은 ok, 성공이지만 결과 0건이면 NOT_FOUND, 실패는 허용된 오류 코드(알 수 없으면 ERROR) |
| `durationMs` | 응답 시간(ms) | number | 0 이상 정수 |
| `searchMode` | 검색 방식 | select | lexical, lexical+semantic, title; 확인 못 하면 비움 |
| `version` | 버전 | rich_text | 코드 버전; v1에 없으면 unknown |

`queryMasked`, `queryTruncated`, `resultStatus`, `endpoint`, `resultCount`, `schemaVersion`은 각각 별도 노션 속성으로 보내지 않습니다. 노션의 결과 상태는 호출 `status`를 기준으로 만듭니다. `status=ok`이면 근거 상태가 partial이어도 ok이며, `resultCount=0`인 성공 호출은 NOT_FOUND입니다. `status=error`일 때만 로컬 `resultStatus`에 담긴 허용 오류 코드(예: NOT_FOUND, UPSTREAM_ERROR)를 사용하고 알 수 없는 코드는 ERROR로 보냅니다. partial/retrieved/no_results 같은 근거 상태 문자열 자체는 전송하지 않습니다. v1에서 결과 건수가 없거나 미확인이면 성공 호출을 0건으로 추정하지 않습니다. v1의 `topRule`은 동기화 때 한 개짜리 `topRules`로 읽습니다. 기존 v1 행의 ID·시각·질문·도구가 유효해야 합니다. 데이터 오류를 버리고 진행하지 않습니다. 응답의 알려진 검색 설정만 열거값으로 바꾸며 자유 문자열은 저장하지 않습니다. 실제 첫 조문 번호를 구조화 필드 또는 발췌의 조문 머리에서 찾지 못하면 비워 둡니다. 이는 인용 검증 결과가 아닙니다.

DB의 속성은 위 **10개 이름·형식과 정확히 일치**해야 합니다. 기존 DB의 `답 품질`, `메모`, `정답 규정`, 경로·건수 속성은 새 계약에 없습니다. 스키마가 다르면 생성 전에 `NOTION_SCHEMA`로 중단합니다. `--export-wrong`은 제거했습니다. 동기화한 질문을 평가 파일로 자동 복사하지 않습니다.

## 경로·권한과 ACL

기록 디렉터리는 절대 경로·서비스 UID 소유·정확히 0700이어야 합니다. 마지막 디렉터리가 없으면 0700으로 만들지만 상위 폴더는 운영자가 준비해야 합니다. 모든 경로 요소의 심볼릭 링크를 거절합니다. macOS의 `/tmp`, `/var`처럼 링크인 경로 대신 물리 경로(`/private/tmp` 등)를 사용합니다. 상위 폴더의 group/other 쓰기가 허용되면 sticky bit가 있는 경우만 통과합니다.

Git 작업트리(`.git` 파일 포함), CloudStorage, Mobile Documents, Google Drive·Dropbox·OneDrive 이름을 포함한 경로, `herdr-work`와 그 실제 대상, 서버 패키지의 웹 문서/공개 경로는 금지합니다. 현재 HTTP 서버는 파일 디렉터리를 제공하지 않고 문자열 페이지를 제공합니다. 프록시 등에서 추가로 웹 제공하는 경로는 `DONGGUK_MCP_QUERY_LOG_FORBIDDEN_PREFIXES`에 OS 경로 구분자(macOS/Linux `:`)로 나열해야 합니다. 설정 경로와 실제 대상 모두 검사합니다. Git 안의 `eval/`도 예외가 아닙니다. 평가용 기록은 **Git·동기화 폴더 밖의 별도 합성 입력 디렉터리**를 써야 합니다.

월 파일·상태·장부·잠금·임시 파일 모두 0600입니다. 파일은 `O_NOFOLLOW`로 열고 `fstat`에서 일반 파일·UID·0600·링크 수 1을 확인합니다. 로그 추가는 `O_APPEND|O_CREAT`입니다. 기존 0644 파일·심볼릭 링크·하드링크를 고쳐 쓰지 않고 거절합니다. 실행 umask에 의존하지 않으며 운영 초안은 `umask 077`입니다.

ACL은 macOS `/bin/ls -lde`의 확장 ACL 표식을 확인해 거절합니다. 디렉터리 검사 및 파일을 열 때마다 확인하며 출력은 기록하지 않습니다. Linux는 `/usr/bin/getfacl --absolute-names --omit-header`의 기본 user/group/other 항목 외 ACL을 거절합니다. 도구가 없거나 판독에 실패하거나 지원하지 않는 OS이면 `LOG_ACL_UNAVAILABLE`로 **기록을 중단**합니다. Linux 운영에는 `getfacl` 설치가 필요합니다. 테스트의 모의 ACL은 제품 기본값을 바꾸지 않습니다.

0700 내부 작업은 잠금으로 직렬화하고 디렉터리 inode를 재확인합니다. 다른 UID에 대한 링크 우회를 줄이는 방어입니다. 같은 UID의 악의적인 프로세스가 검사와 변경 사이에 경로를 계속 바꾸는 공격까지 OS 차원에서 격리하는 것은 아닙니다.

## 행별 보관·감시

기본·운영 결정값은 **90일**입니다. `DONGGUK_MCP_QUERY_LOG_RETENTION_DAYS`는 1~3650 정수만 허용하고 잘못된 값은 90으로 돌아갑니다. `ts <= 실행시각 - 보관일수`인 행을 만료로 봅니다. 같은 월의 다른 행은 보존합니다. 만료 ID를 먼저 금지 목록에 기록하고, 같은 폴더의 새 0600 파일에 남길 행을 쓰고 fsync 후 원자적으로 교체합니다. 쓰기 후, fsync 후, rename 직전에 교체가 끊기면 기존 월 파일은 그대로입니다. 이때 남는 제품 임시 파일(`.tmp-`와 UUID)에는 질문 사본이 있을 수 있으므로 파기와 ID 삭제가 그 사본도 지웁니다. 다른 사용자의 파일, 열려 있는 작업 파일, 링크, 0600이 아닌 파일, 이름 형식이 다른 파일은 지우지 않습니다. 제품 임시 사본을 안전하게 지우지 못하면 파기 상태를 성공으로 기록하지 않고 잔여 만료 수를 알 수 없는 실패로 둡니다. 빈 월 파일은 빈 파일로 남습니다. 사용 집계 `usage-*.jsonl`의 보관 정책은 바꾸지 않습니다.

```sh
# 승인 후 준비된 절대 경로. 이 명령은 노션/키체인을 읽지 않음.
node scripts/prune-query-log.js --dir "$HOME/.local/share/dongguk-rule-mcp/private/query-log"
# 읽기 전용 집계: 네트워크·파일 변경·질문 출력 없음
node scripts/prune-query-log.js --dir "$HOME/.local/share/dongguk-rule-mcp/private/query-log" --dry-run
```

첫 파기 성공 기록이 없으면 `PRUNE_REQUIRED`로 수집을 시작하지 않습니다. `prune-status.json`에는 마지막 성공 시각·연속 실패 수·잔여 만료 행 수·삭제 건수만 있습니다. 판독 오류로 잔여 수를 모르면 null입니다. 실패 중 디렉터리 자체를 쓸 수 없으면 상태 파일도 갱신하지 못하지만 서버의 경로 검사와 마지막 성공 시각 검사가 수집을 막습니다.

마지막 성공이 48시간을 넘었거나 연속 실패 3회 이상이면 수집만 중단합니다. 각각 `DONGGUK_MCP_QUERY_LOG_PRUNE_MAX_AGE_HOURS`, `DONGGUK_MCP_QUERY_LOG_PRUNE_MAX_FAILURES`로 양수 설정을 바꿀 수 있습니다. 성공한 파기 후 다음 검사 때 회복됩니다. 미래 시각의 성공 기록도 중단합니다. 일일 예약이 실제 설치·정상 실행된 경우에만 “수집 후 90일이 지난 행은 다음 일일 파기 작업에서 삭제됩니다(최대 하루 지연)”라고 안내할 수 있습니다. 이번 PR 자체는 예약을 설치하지 않습니다.

## ID별 삭제

```sh
# 기본은 로컬만. 노션 설정 없이 완전히 동작.
node scripts/delete-query-log.js --dir "$HOME/.local/share/dongguk-rule-mcp/private/query-log" --id '<행 UUID>'
# 노션을 사용한 뒤에는 명시적으로 원격 사본도 archive
node scripts/delete-query-log.js --dir "$HOME/.local/share/dongguk-rule-mcp/private/query-log" --id '<행 UUID>' --id '<다른 UUID>' --notion
```

ID별 `local: deleted|absent`, `remote: deleted|absent|not_configured|failed`만 출력하고 질문은 출력하지 않습니다. 원격 설정/연결 실패여도 로컬 삭제는 먼저 완료합니다. `--notion` 없이 실행한 결과는 원격 사본이 없다는 확인이 아닙니다. `deleted-ids.json`에는 ID와 만료 관리에 필요한 삭제 시각만 보관하며 질문은 없습니다. 보관기간 + 30일(기본 120일) 후 다음 유지 작업에서 지웁니다. 동기화는 목록을 먼저 확인하고, 아직 원격 처리하지 못한 ID를 다시 조회·archive합니다. 원격 완료 ID도 장부로 관리해 매번 전체를 재조회하지 않습니다. 장부 정리는 같은 기간입니다. 120일 넘게 중단한 뒤 오래된 백업을 복원하면 삭제 ID 보호가 만료됐을 수 있습니다. 운영자가 백업 복원 범위를 확인해야 합니다.

## 동기화·장애 처리

```sh
# 합성 폴더에서 먼저 실행. 이 옵션은 자격증명도 읽지 않음.
node scripts/sync-query-log-notion.js --dir "$HOME/.local/share/dongguk-rule-mcp/private/query-log" --dry-run
# 토큰 준비·비공개 권한 확인·대표 승인 후에만 실제 전송
node scripts/sync-query-log-notion.js --dir "$HOME/.local/share/dongguk-rule-mcp/private/query-log" --max 500
# 별도 원격 만료 처리 (로컬 파기와 독립)
node scripts/sync-query-log-notion.js --dir "$HOME/.local/share/dongguk-rule-mcp/private/query-log" --prune-notion
```

설정이 없으면 `NOTION_NOT_CONFIGURED`로 종료하고 아무것도 전송하지 않습니다. 키체인/파일 설정 없이 로컬 기록·파기·삭제·감시는 동작합니다. `--dry-run`은 모든 지원 모드에서 로컬 건수만 출력합니다. 원격 건수는 조회하지 않습니다. 충돌하는 옵션·삭제 ID 없는 삭제·옛 `--export-wrong`/`--database-id`/`--state` 옵션은 실행 전에 `INVALID_OPTIONS`로 거절합니다.

바이트 오프셋을 사용하지 않습니다. `notion-sent-ids.json`의 ID 장부와 노션의 행 ID 조회를 함께 사용하므로 파일 재작성·축소·순서 변경으로 중복 전송하지 않습니다. 전송 전에 query/keywords를 다시 검사하며 관문 민감 형식이 있으면 행 전체를 보내지 않고 건수만 셉니다. 나머지는 다시 가린 값과 허용 10개 필드만 전송합니다. 만료 행과 삭제 ID는 생성하지 않습니다.

모든 로컬 변경과 동기화는 같은 O_EXCL 잠금(PID·시작 시각)으로 직렬화합니다. 종료된 PID의 잠금은 별도 복구 잠금 아래 회수합니다. PID가 살아 있거나 재사용됐으면 건드리지 않고 `LOG_BUSY`입니다. 파일 생성과 PID 쓰기 사이에 종료되어 잠금이 비었거나 복구 잠금 자체가 남은 극히 짧은 중단 구간은 자동 삭제하지 않습니다. 운영자가 실행 프로세스가 없는지 확인한 뒤 별도 승인으로 복구해야 합니다. 미완성 JSONL도 조용히 버리지 않고 `LOG_STATE_INVALID`로 중단합니다. 제품 임시 파일은 월 파일로 읽지 않습니다. 남아 있는 사본은 보관·삭제에서 빠지지 않도록 파기와 ID 삭제가 지우며, 지우지 못하면 성공으로 기록하지 않습니다.

429·5xx·네트워크 실패는 최대 5회, 지수 대기(250ms부터), Retry-After를 따릅니다. 한 대기 상한 30초나 네트워크 실행 예산 120초를 넘는 경우 일찍 재시도하지 않고 다음 실행으로 넘깁니다. 요청당 상한은 15초입니다. 4xx는 재시도하지 않습니다. 오류 출력은 고정 코드이며 질문·자격증명·노션 오류 본문을 출력하지 않습니다.

**생성 POST의 5xx/통신 단절은 예외입니다.** 서버가 생성했는지 모르는 상태에서 POST를 반복하면 중복이 생길 수 있어 먼저 생성 intent를 디스크에 기록합니다. 다음 실행은 ID 조회로 존재를 확인하면 완료 처리합니다. 조회에도 없으면 `NOTION_CREATE_UNCERTAIN`로 보류하고 자동 재생성하지 않습니다. POST 직전 중단도 여기에 해당합니다. 질문 행은 남아 있으며 운영자 확인 후 장부 복구가 필요합니다. 이는 분산 시스템의 무조건적인 “중복·누락 없음” 보장이 아닙니다. 가용성보다 중복 억제를 택한 조건입니다.

`notion-sync-status.json`(새 행 전송), `notion-prune-status.json`(원격 만료 처리)에는 마지막 성공·연속 실패·대기 수·보낸 수·고정 오류 코드만 있습니다. 설정 부재로 계산하지 못한 대기 수는 null입니다. 장시간 동기화가 끝나야 기록 대기열이 진행하므로 노션 장애는 조회를 막지 않지만 수집 누락 가능성은 있습니다. 실제 지연·페이지 생성 결과·접근 권한은 모의 시험으로 보장하지 않습니다.

API는 기존 호환을 위해 `Notion-Version: 2022-06-28`에 고정하며 단일 원본 DB를 전제로 합니다. 이 데이터베이스 API는 [공식 문서상 구버전 API](https://developers.notion.com/reference/post-database-query)입니다. 여러 데이터 소스가 있는 DB나 실제 서비스 호환성은 활성화 전 합성 행 시험으로 확인해야 합니다. [요청 제한](https://developers.notion.com/reference/request-limits)의 Retry-After를 존중하며 제한을 회피하지 않습니다.

## 키체인·0600 환경 파일

기본 service는 `dongguk-rule-mcp-query-log`, account는 `notion-token`, `notion-database-id`입니다. 아래는 **대표가 직접 승인 후 실행할 형식**입니다. 값은 적지 않았으며 에이전트가 실행하지 않습니다.

```sh
# -w를 맨 끝에 값 없이 둠: 숨김 입력 프롬프트에 입력
security add-generic-password -U -s dongguk-rule-mcp-query-log -a notion-token -w
security add-generic-password -U -s dongguk-rule-mcp-query-log -a notion-database-id -w
# 존재 확인: -w를 붙이지 않아 값을 출력하지 않음
security find-generic-password -s dongguk-rule-mcp-query-log -a notion-token
security find-generic-password -s dongguk-rule-mcp-query-log -a notion-database-id
# 폐기할 때만 대표가 실행
security delete-generic-password -s dongguk-rule-mcp-query-log -a notion-token
security delete-generic-password -s dongguk-rule-mcp-query-log -a notion-database-id
```

명령은 `/usr/bin/security find-generic-password -s … -a … -w`의 stdout만 메모리에서 읽습니다. 값은 인자·로그·오류·stdout에 넣지 않습니다. **같은 계정의 다른 프로세스도 security 명령으로 읽을 수 있습니다.** 무인 동기화와 매번 접근 승인창은 양립하지 않을 수 있습니다. 이 PR은 키체인 ACL을 바꾸지 않습니다. 이름만 `DONGGUK_MCP_QUERY_LOG_KEYCHAIN_SERVICE`, `..._TOKEN_ACCOUNT`, `..._DATABASE_ACCOUNT`로 변경할 수 있습니다.

대안은 `DONGGUK_MCP_QUERY_LOG_CREDENTIALS_FILE`로 지정한 절대 경로의 0600 환경 파일입니다. 서비스 UID 소유·일반 파일·하드링크 1개·심볼릭 링크/확장 ACL 없음이어야 합니다. FIFO·소켓·장치·디렉터리는 열기 전에 거절해 읽기가 기다리지 않고 `NOTION_CREDENTIALS_UNSAFE`를 반환합니다. 최대 8 KiB, `NOTION_TOKEN=값`과 `NOTION_QUERY_LOG_DATABASE_ID=값` 두 줄만 읽습니다. 공백 주석 줄은 허용하며 셸 확장·명령 실행은 하지 않습니다. 실제 값은 커밋·셸 인자·일반 환경변수로 받지 않습니다. 파일이 지정돼 있는데 잘못됐으면 키체인으로 우회하지 않습니다. 실제 파일 준비도 대표가 맡습니다.

## 노션을 켜기 전 확인

- 대표 개인 비공개 페이지 아래에 정확히 10속성 DB를 준비합니다.
- 공유 대상·게스트가 없고 공개 게시가 꺼졌는지, 상위 페이지에서 권한을 상속하지 않는지 확인합니다.
- 통합은 이 DB에만 연결합니다. API 스키마 검사는 공유 ACL 검사가 아닙니다.
- 고지 배포 → 안전 경로·권한 준비 → 로컬 합성 행/거절/파기 시험 → 대표 승인 후 실제 노션 합성 행 1건 → 운영 개시 순서입니다.
- 전용 계정은 현재 만들지 않습니다. 이후 필요하면 별도 승인으로 계정을 만들고 서비스·키체인·기록 경로를 옮긴 뒤 기존 계정 접근을 실제로 확인해야 합니다.

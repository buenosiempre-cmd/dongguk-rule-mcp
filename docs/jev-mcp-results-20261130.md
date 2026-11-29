# (d) JEV 검색 방식 비교 — t10z, 2026-11-30

**현 상태로 운영 채택을 권고하지 않는다. A(조문 추가)는 기존 답을 보존하면서 개발 정답 조문을 일부 회복하지만 무관 조문·지연·메모리가 늘고, corpus의 시각 메타데이터만 바뀌어도 모델이 거절된다. B(규정 순서 변경)는 신규 오답이 많아 교체 비권고다.** 두 조건을 기본 꺼짐의 draft 실험으로 남긴다. r3·r5·r6R 효과 판정은 평가 담당 t3z가 별도로 한다.

- Draft PR: https://github.com/buenosiempre-cmd/dongguk-rule-mcp/pull/120
- 브랜치: `experiment/jev-mcp-t10z-20261130` (원격 push 확인).
- 측정 구현: `d113d0a7f0925d9f73e4d82b8c96a13418d4551e`; 기준 main: `ce1f52fafa2c9a511099e995e798bfeb6b6eff6c`.
- 작업트리: `/Users/bueno/Documents/Codex/dongguk-rule-jev-mcp-t10z-20261130`.
- 개발 포트: 127.0.0.1:3874. 측정 뒤 서버 종료·포트 비어 있음 확인. 공용·평가 포트에는 접근하지 않았다.
- PR #118 작업과 공용 서버를 변경하지 않았다. 최신 원격 main은 보고 시 `c406902a91adeedf54ad060fea33982f68933736`; GitHub는 PR에 충돌을 표시한다. t3z의 평가 head 고정 요청에 따라 최신 main을 병합하거나 코드 충돌을 해소하지 않았다. 병합·릴리스·배포 없음.

## 1. 구현과 적용 표시

| 조건 | 환경변수 | 최종 MCP 동작 |
|---|---|---|
| 꺼짐 | 미설정 또는 0 | ce1f52f와 동일. JEV 모듈/모델을 읽지 않음 |
| A | `DONGGUK_MCP_JEV=articles` | 기존 규정 순서·발췌·표시문을 보존하고 같은 규정의 최고 JEV 조문을 별도 추가 |
| B | `DONGGUK_MCP_JEV=full` | 기존 낱말 후보의 score를 JEV 최고 조문 확률로 교체한 뒤 hybrid 판 선택. A와 같은 추가 조문 경로 |

추가 조문은 기존 상위 3규정에서 규정당 최대 1개, 총 3,000자 본문 상한이다. `data.jevEvidence.additionalRules`와 표시문 끝에 LAW_ID/HISTORY_ID/원문 주소를 같이 남긴다. 이번 조회에서 이미 읽은 원문·판본을 재사용하므로 **추가 원문 조회 0회**다. 정답표 밖 조문이 추가될 수 있고, 적용 가능성을 확정하지 않는다. 명시 max_rules/max_sections/max_chars/terms/law_id, 질문 본문의 조문·별표 선택자, 과거 판본·인증 조회는 추가 경로를 건너뛴다. B도 명시 제약에서는 기존 경로를 쓴다.

B는 dense-only 규정을 새 후보로 넣지 않고 `denseOnlyTop3`로 건수만 기록한다. 기존 제목 조회·campus/기관 선택·HWP→HTML fallback은 유지한다. JEV 확률로 단일 규정을 확정하지 않으며 B가 적용된 색인 경로의 dominant는 false다. A는 기존 확정 여부를 그대로 보존한다. fusion.js와 corpus.js는 변경하지 않았다.

`data.search.jev = {mode, applied, reason, addedArticles, addedChars, denseOnlyTop3?}`로 관찰한다. applied=true/addedArticles=0은 모델은 사용했지만 기존 발췌에 없는 추가 조문이 없음을 뜻한다. 요청 부적격은 INELIGIBLE_REQUEST, 모델/지문 실패는 코드와 PAUSED를 표시한다. 꺼짐에는 필드도 없다. 모델 출력은 사용자에게 법적 확신도로 표시하지 않는다.

프로세스당 worker 1개, 동시 JEV 1개·대기열 없음·2초 총 제한·실패 후30초 대기·단어 통계 최대256개다. 기존 의미검색 큐와 질의 벡터 캐시를 공유하며 single 조건만 사용한다. 추가 키 임베딩은 없다. Python은 학습에만 필요하다. MIT 고지와 모델은 npm 꾸러미에 포함되고 대용량 evidence/report는 포함하지 않는다.

## 2. 데이터·하네스·대사

- handoff manifest SHA256: `dbc6d1faa9b83f08e80784b1ff53b7b76708ebc0e5f20266230b0b452ae219e7`
- corpus SHA256: `830b69968e8f212450a9f152b890d6c78a4724d56d4b0a4e9b41caa18bdbd227`
- 벡터: `semantic-v1.fd7d662bb55c82f6d45f102866bc8e8837b046fdf7ac5658830c217a34de5def.bin`
- H1 harness SHA256: `c24eb47a2515f29f9486f78a86c22680ce9f31990adc376db9ae3a6b8e799792`; run2.sh 방식, 원본 수정 없음. 관찰 preload는 응답과 JEV 상태만 저장한다.
- 입력/기준 응답은 t114 `pii-gate-t114-20261129`의 허용된 사본. base-nov30은 ce1f52f, 4,236응답이다. r3/r5 파일명만 본 경우 외에 내용·평가 캐시·r6R을 열지 않았다.
- 25조건 × 꺼짐/A/B = **75조건 12,708응답**. standard339 네 설정, 총괄45, r1/r2/r4와 핵심어 동반, 진단222 포함. baseline4,236은 저장 응답 재사용. 222는 정답률을 매기지 않는 진단 입력이다.
- 꺼짐4,236/4,236이 조회시각을 제외하고 응답 전체 동일. A4,236/4,236은 기존 rules 전체와 표시문 접두부 보존. 신규 오류응답0.
- 4개 사본의 core733파일씩 모두 manifest 일치. 전 조건 측정 전후 src 해시 일치. H1 저장 채점과 별도 집계의 8,136행 top1/top3/조문 점수 차이0. 초기 이식 시험과 최종75조건은 폴더/태그를 분리해 보존했다.

공식 정확도 표는 같은 H1/lookup 핸들러 경로 안 비교다. 339는 정답표 scope12v2·scope22v2·dev_open4를 포함한다. 표의 조문3은 상위3 **기존 발췌**, 조문전체는 추가 조문까지 포함한다. A는 상위3 발췌를 바꾸지 않아 이 둘을 반드시 분리해야 한다. 지표는 허용 정답 규정·조문 제목 적중이며 답변의 법적 완전성을 뜻하지 않는다. 여러 입력 방식은 독립 문항으로 합쳐 효과를 과장하지 않는다.

## 3. 운영 설정 정확도 (hybrid·labels1·semantic on)

| 세트/입력 | n | baseline 1위/상위3/조문3/전체 | A 1위/상위3/조문3/전체 | B 1위/상위3/조문3/전체 | A 전체 개선/악화 | B 전체 개선/악화 |
|---|---:|---|---|---|---:|---:|
| q339 | 339 | 286/331/325/325 | 286/331/325/326 | 249/310/299/301 | 1/0 | 3/27 |
| sonnet339 | 339 | 297/334/329/329 | 297/334/329/330 | 249/325/317/319 | 1/0 | 3/13 |
| haiku339 | 339 | 293/333/329/329 | 293/333/329/330 | 249/324/317/319 | 1/0 | 2/12 |
| q45 | 45 | 37/40/35/35 | 37/40/35/38 | 26/37/33/36 | 3/0 | 2/1 |
| terra45 | 45 | 42/43/40/40 | 42/43/40/42 | 26/38/36/38 | 2/0 | 2/4 |
| astra45 | 45 | 40/43/39/39 | 40/43/39/42 | 26/38/35/37 | 3/0 | 2/4 |
| q165 | 165 | 131/153/137/137 | 131/153/137/138 | 128/154/136/138 | 1/0 | 7/6 |
| terra165 | 165 | 146/162/158/158 | 146/162/158/159 | 128/156/152/153 | 1/0 | 2/7 |
| astra165 | 165 | 148/161/158/158 | 148/161/158/159 | 128/156/153/154 | 1/0 | 2/6 |
| qr2 | 120 | 87/105/93/93 | 87/105/93/99 | 93/111/98/104 | 6/0 | 12/1 |
| terrar2 | 120 | 93/111/107/107 | 93/111/107/110 | 91/111/107/110 | 3/0 | 4/1 |
| astrar2 | 120 | 98/110/105/105 | 98/110/105/109 | 91/111/106/110 | 4/0 | 6/1 |
| qr4 | 120 | 101/113/106/106 | 101/113/106/106 | 96/112/106/106 | 0/0 | 3/3 |
| terrar4 | 120 | 102/118/114/114 | 102/118/114/116 | 96/114/111/112 | 2/0 | 2/4 |
| astrar4 | 120 | 103/116/113/113 | 103/116/113/115 | 96/114/112/113 | 2/0 | 4/4 |

r1/r2/r4의9조건1,215응답에서 A는 top1 **1009→1009**, top3 **1149→1149**, 조문3 **1091→1091**, 조문전체 **1091→1111**(20회복,0신규오답; 고유13문항). B는 top1 **1009→947**, top3 **1149→1139**, 조문3 **1091→1081**, 조문전체 **1091→1100**(42회복,33신규오답). 단독 오답은 baseline18, A18, B4이나 B의 단독 확정 억제 때문에 후보 수가 늘어난 영향이며 단독 정답의 개선으로 해석하지 않는다. 두 변형 모두 이1,215중1,212응답에 적용됐다.

### 범위를 명시한 개발 질문

질문에 서울/경주/WISE/와이즈/캠퍼스/산학협력단/의학계열/병원이 있는 r1/r2/r4 응답만 필터링했다(정규식 하위집합이며 독립 평가셋 아님).

| 조건 | 응답 수 | 1위 | 상위3 | 조문3 | 전체 |
|---|---:|---:|---:|---:|---:|
| baseline | 621 | 494 | 575 | 549 | 549 |
| A | 621 | 494 | 575 | 549 | 554 |
| B | 621 | 454 | 569 | 543 | 548 |

## 4. 교차검증과 학습 내 결과

학습은 저장소 공개 train46/dev25만 사용했다. 같은 정답 규정·대체 정답·중복 질문을 연결해24그룹, 외부5-fold(검증15/14/14/14/14), 내부3-fold OOF로 규정 확률 보정했다. 각 fold의 학습/검증 정답 규정 교집합0. r1/r2/r4와 추가 개발 문항으로 계수를 맞추지 않았다. C=1을 사전 고정하고 결과를 보고 조정하지 않았다.

| 공개71 조건 | 1위 | 상위3 | 조문3 | 전체 |
|---|---:|---:|---:|---:|
| baseline MCP |61|70|70|70|
| 전체71 학습 모델 A (학습 내)|61|70|70|70|
| 전체71 학습 모델 B (학습 내)|51|65|64|64|
| 규정그룹 OOF A MCP |61|70|70|70|
| 규정그룹 OOF B MCP |51|63|62|62|

OOF 최종 MCP는 별도 fold모델10회(A/B×5)·총142호출의 동일 오프라인 핸들러 보조 검증이다. 표준339 전체 H1 결과와 혼합하지 않았다. B OOF 신규 조문 오답8: `train:A24`, `dev:H09`, `train:A34`, `train:T02`, `dev:H02`, `train:A19`, `dev:H14`, `dev:H20`. 후보 검색만의 OOF는 규정1위51/71·상위3 63/71·선택조문61/71이다. C=0.5/1/2에서 이 세 건수는 모두51/63/61로 같았다. 전체71학습 계수의 개발 수치와 OOF를 구분하며, 일반화는 보류셋으로 판단해야 한다.

## 5. 길이·관련성·오답 원인

A는 r1/r2/r4에서404조문을 추가했다. 표시문 증가는 응답당 평균225.4자, B는 평균1300.8자다(B는 규정 수·후보 자체도 바뀌므로 추가 조문 길이만의 차이가 아님). 추가 본문 상한3000자에는 출처·표제 표시문이 포함되지 않아 전체 문자열 증가는 더 클 수 있다.

A 추가 조문을 질문별 첫 항목으로 중복 제거하고 저장 순서에서 등간격30개를 수동 검토했다. 직접 일부 관련3, 주변 정보5, 적용 판 확인 필요3, 무관19. 단일 검토자의 탐색적 표본이며 법적 적용판정·정답표 변경이 아니다. 삭제된 조문, 병가 질문에 승진제한, 비밀번호 오류 질문에 패치 설치 등이 추가됐다. 수치상 신규 오답0이 곧 유용한 응답이라는 뜻은 아니다. B 관련성 별도 표본 검토는 미실시다.

기존 오답 분류는 t11d의 classification.json(기준124실패, 관계4/표현50/기타70)을 그대로 대조했다. A는 관계0·표현4·기타16을 회복해 잔여4/46/54, B는0/13/29를 회복해 잔여4/37/41이며 **신규33은 별도로 규정순서/판선택32·발췌/길이1**이다. 관계 추적4건은 어느 변형도 회복하지 못했다. 새 실패 분류는 정답 규정이 최종 상위3에서 사라졌는지로 나눈 관찰 분류이며 인과 검증이 아니다.

## 6. 실제 HTTP 지연·자원

Apple M5 Max / Mac17,14 / RAM128GiB / Node22.22.3. 3874에 각 조건을 순서대로 기동해 의미검색 준비 후 총괄45의 첫20호출을 워밍업으로 버리고 같은45호출을 측정했다. 다른 자기 측정 프로세스는 종료한 뒤 실행했다. 타 페인의 기기 부하는 통제하지 못했다. **실제 HTTP MCP 서버·실제 시계**를 사용했고 H1의 시간 가속은 껐다. 고정 캐시와 H1의 제목 검색 모사를 사용하며 외부 원문 왕복은 막았으므로 인터넷 원문 조회를 포함한 운영 지연은 미측정이다. 질의 순서는 고정, 한 회차뿐이며 첫20문항은 질의 캐시가 따뜻하다.

| 조건 | /health ms | 의미 준비 ms | p50 ms | p95 ms | warm RSS MiB | 측정 뒤 RSS MiB | JEV 준비 ms |
|---|---:|---:|---:|---:|---:|---:|---:|
| baseline | 469.3 | 977.9 | 44.61 | 227.26 | 823.0 | 882.5 | — |
| disabled | 352.8 | 861.3 | 44.88 | 238.19 | 819.2 | 888.1 | — |
| articles | 341.6 | 847.0 | 82.26 | 121.71 | 933.9 | 1014.4 | 106.2 |
| full | 377.0 | 988.3 | 79.89 | 504.03 | 935.6 | 860.4 | 107.1 |

A/B 모두 실제 측정45/45에 applied=true, 워밍업 포함65회 추론·fallback0. HTTP 꺼짐45응답도 baseline과 조회시각 제외 동일하다. A p50은 +37.66ms, B는 +35.29ms; warm RSS는 각각+110.9/+112.6MiB. A p95가 낮은 한 회차 결과를 속도 개선으로 주장하지 않는다. 끝 RSS는 GC의 영향을 받아 B가 낮게 나왔고 peak 메모리는 측정하지 않았다. JEV worker/통계 준비는 첫 조회 시 지연 적재되므로 /health 시간만으로 준비 비용을 평가할 수 없다.

실제 측정 시각(UTC): baseline 2026-11-29T16:11:13.406Z ~ 2026-11-29T16:11:18.740Z; disabled 2026-11-29T16:11:19.306Z ~ 2026-11-29T16:11:24.502Z; articles 2026-11-29T16:11:25.045Z ~ 2026-11-29T16:11:31.977Z; full 2026-11-29T16:11:32.764Z ~ 2026-11-29T16:11:48.154Z.

## 7. fallback·시험

- 최종 구현 `npm test` 실제 exit0, Python 평가 테스트5 통과, GitHub CI Node20.19/22/24 세 작업 pass.
- 모델 fingerprint를 의도적으로 틀린 A45호출: 첫 JEV_FINGERPRINT_MISMATCH, 이후 PAUSED44. 진단 필드를 제외한 답45개 모두 baseline과 동일.
- 멈춘 임베딩을 주입한 시간 제한 시험: 약2039ms에 null 반환, 이벤트 루프50ms 틱39회 진행, 동시 두 번째 요청은 즉시 busy fallback. 로그와 스크립트 보존.
- 추가 조문 테스트: 기존 발췌 불변, 중복 조문 생략, 판본 불일치 생략. B는 dense-only 후보를 추가하지 않음.
- 개발75조건 신규 오류0. 본체 code·고정 입력을 결과에 맞춰 다시 조정하지 않았다.

## 8. 모델 재생성·기동 갱신 한계 (중요)

모델은2920바이트, `src/jev-model.json`에 16특징의 평균/scale/회귀계수와 intercept, 1차원 규정 보정값, fingerprint·학습 파일 해시만 있다. 질문·정답 규정ID 목록은 모델에 넣지 않았다. 평가용 캐시를 구현 담당은 읽지 않았으며 아래 명령은 t3z가 자신의 캐시 사본에서 실행한다.

```sh
DONGGUK_MCP_SEMANTIC_RUNTIME=/path/to/runtime DONGGUK_MCP_SEMANTIC_MODEL_DIR=/path/to/models uv run --offline --with numpy --with scikit-learn python scripts/build-jev-model.py --cache /path/to/public --output-dir /new/local/output
DONGGUK_MCP_JEV=articles DONGGUK_MCP_JEV_MODEL=/new/local/output/model.json node src/index.js --http --port 3864
```


입력은 저장소 train46/dev25에 고정. Python 패키지와 e5 로컬 파일은 사전 설치가 필요하며 offline 실행은 내려받지 않는다. 새 출력 폴더에 model.json·build-summary.json·evidence.json·report.json을 만든다. 개발 캐시에서 **8.35초/2920바이트**였고 두 번 만든 계수·지문은 동일했다(증거 파일 SHA는 실행 메타데이터 때문에 달라짐). 모델 경로 환경변수는 읽기 위치만 바꾸며 지문 검증을 우회하지 않는다.

**운영 장애 조건을 직접 재현했다.** `DONGGUK_MCP_INDEX_REFRESH_HOURS>=1`이면 HTTP listening 직후1회 및 매 주기 `buildRuleIndex→buildCorpus→saveCorpus`가 실행된다(코드 기본값0). CLI `--build-index`도 corpus를 다시 쓴다. 같은513규정·14116블록을 모두 재사용하고 loadContent0회인 두 buildCorpus 결과에서 rules는 완전히 같았지만 builtAt만1초 차이 나도 corpus SHA와 JEV fingerprint가 달랐다. SHA 예: `00acb59a…`→`5bee44fa…`. saveCorpus는 JSON을 임시파일로 쓴 후 rename하므로 파일 시각/내용이 갱신된다. 재사용 건수 같은 메타도 바이트 지문에 포함된다.

t3z 전달에 따르면 평가 캐시의 벡터는2aa4585a…로 개발fd7…와 달랐고, 재학습 후에도 기동 갱신으로 corpus SHA c95850a0…→67920c2f…가 바뀌어 거절됐다. 서버 기동 뒤 corpus로 재학습·모델 교체 후30초 재시도에서 적용됐다. 이는 **평가 담당의 관찰**이며 해당 캐시에 접근해 직접 확인하지 않았다. 개발 수치와 평가 수치는 corpus뿐 아니라 재학습된 계수도 다를 수 있다.

현재 모델은 갱신 뒤 자동 재학습되지 않는다. 채택을 검토하려면 후속 설계가 필요하다: (1) 갱신 완료 corpus/벡터로 공개 개발자료를 재학습하고 모델까지 같은 세대로 원자 교체, 또는 (2) builtAt/reused처럼 생성 메타데이터를 제외한 내용 지문을 사용하되 규정·조문 내용/순서·판본·특징 코드·임베딩 모델/차원/TEXT 버전·벡터 정합은 엄격히 검증. 실제 내용/분포가 달라지는 경우에는 별도 재학습·검증이 필요하다. **임의 지문 덮어쓰기나 현재 평가 head 변경은 하지 않았다.**

## 9. 전 조건 수치와 개선·악화 전수

형식은 각 셀 baseline→변형이다. off=의미끔/legacy/labels0, hybrid=의미끔/hybrid/labels0, semantic=의미켬/hybrid/labels0, all=운영 설정. 끔25조건은 전부동일이므로 아래는 A/B를 싣는다.

| 조건 | 변형 | n | 1위 | 상위3 | 조문3 | 전체 | 적용 | 추가조문 | 표시문 증가 평균/최대 |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| off/q339 | articles | 339 | 252→252 | 296→296 | 286→286 | 286→286 | 0 | 0 | 0.0/0 |
| off/q339 | full | 339 | 252→252 | 296→296 | 286→286 | 286→286 | 0 | 0 | 0.0/0 |
| off/q45 | articles | 45 | 37→37 | 38→38 | 31→31 | 31→31 | 0 | 0 | 0.0/0 |
| off/q45 | full | 45 | 37→37 | 38→38 | 31→31 | 31→31 | 0 | 0 | 0.0/0 |
| off/q165 | articles | 165 | 107→107 | 128→128 | 103→103 | 103→103 | 0 | 0 | 0.0/0 |
| off/q165 | full | 165 | 107→107 | 128→128 | 103→103 | 103→103 | 0 | 0 | 0.0/0 |
| hybrid/q339 | articles | 339 | 269→269 | 315→315 | 305→305 | 305→305 | 0 | 0 | 0.0/0 |
| hybrid/q339 | full | 339 | 269→269 | 315→315 | 305→305 | 305→305 | 0 | 0 | 0.0/0 |
| hybrid/q45 | articles | 45 | 39→39 | 40→40 | 33→33 | 33→33 | 0 | 0 | 0.0/0 |
| hybrid/q45 | full | 45 | 39→39 | 40→40 | 33→33 | 33→33 | 0 | 0 | 0.0/0 |
| hybrid/q165 | articles | 165 | 112→112 | 133→133 | 105→105 | 105→105 | 0 | 0 | 0.0/0 |
| hybrid/q165 | full | 165 | 112→112 | 133→133 | 105→105 | 105→105 | 0 | 0 | 0.0/0 |
| semantic/q339 | articles | 339 | 284→284 | 327→327 | 321→321 | 321→322 | 339 | 65 | 144.7/3086 |
| semantic/q339 | full | 339 | 284→248 | 327→307 | 321→296 | 321→298 | 339 | 63 | 1053.2/13107 |
| semantic/q45 | articles | 45 | 37→37 | 40→40 | 35→35 | 35→38 | 45 | 14 | 241.4/1765 |
| semantic/q45 | full | 45 | 37→26 | 40→37 | 35→33 | 35→36 | 45 | 9 | 1507.1/8474 |
| semantic/q165 | articles | 165 | 129→129 | 152→152 | 137→137 | 137→138 | 165 | 45 | 188.4/1979 |
| semantic/q165 | full | 165 | 129→128 | 152→153 | 137→136 | 137→138 | 165 | 45 | 1211.3/12957 |
| all/q339 | articles | 339 | 286→286 | 331→331 | 325→325 | 325→326 | 339 | 64 | 140.6/3086 |
| all/q339 | full | 339 | 286→249 | 331→310 | 325→299 | 325→301 | 339 | 62 | 1038.8/13107 |
| all/q45 | articles | 45 | 37→37 | 40→40 | 35→35 | 35→38 | 45 | 14 | 241.4/1765 |
| all/q45 | full | 45 | 37→26 | 40→37 | 35→33 | 35→36 | 45 | 9 | 1490.0/8474 |
| all/q165 | articles | 165 | 131→131 | 153→153 | 137→137 | 137→138 | 165 | 47 | 194.0/1979 |
| all/q165 | full | 165 | 131→128 | 153→154 | 137→136 | 137→138 | 165 | 46 | 1231.4/12958 |
| all/terra165 | articles | 165 | 146→146 | 162→162 | 158→158 | 158→159 | 165 | 64 | 257.9/2348 |
| all/terra165 | full | 165 | 146→128 | 162→156 | 158→152 | 158→153 | 165 | 63 | 885.8/10584 |
| all/astra165 | articles | 165 | 148→148 | 161→161 | 158→158 | 158→159 | 165 | 67 | 320.3/2571 |
| all/astra165 | full | 165 | 148→128 | 161→156 | 158→153 | 158→154 | 165 | 64 | 858.4/10571 |
| all/terra45 | articles | 45 | 42→42 | 43→43 | 40→40 | 40→42 | 45 | 23 | 366.2/2812 |
| all/terra45 | full | 45 | 42→26 | 43→38 | 40→36 | 40→38 | 45 | 16 | 1066.0/7210 |
| all/astra45 | articles | 45 | 40→40 | 43→43 | 39→39 | 39→42 | 45 | 22 | 348.8/2812 |
| all/astra45 | full | 45 | 40→26 | 43→38 | 39→35 | 39→37 | 45 | 16 | 1222.9/8482 |
| all/sonnet339 | articles | 339 | 297→297 | 334→334 | 329→329 | 329→330 | 339 | 83 | 182.6/3102 |
| all/sonnet339 | full | 339 | 297→249 | 334→325 | 329→317 | 329→319 | 339 | 76 | 942.4/13107 |
| all/haiku339 | articles | 339 | 293→293 | 333→333 | 329→329 | 329→330 | 339 | 91 | 188.8/3058 |
| all/haiku339 | full | 339 | 293→249 | 333→324 | 329→317 | 329→319 | 339 | 76 | 905.3/13107 |
| all/review-adversarial | articles | 222 | 0→0 | 0→0 | 0→0 | 0→0 | 210 | 116 | 400.2/2571 |
| all/review-adversarial | full | 222 | 0→0 | 0→0 | 0→0 | 0→0 | 210 | 98 | -79.4/8428 |
| all/qr2 | articles | 120 | 87→87 | 105→105 | 93→93 | 93→99 | 119 | 42 | 189.0/1948 |
| all/qr2 | full | 120 | 87→93 | 105→111 | 93→98 | 93→104 | 119 | 36 | 1399.2/12264 |
| all/terrar2 | articles | 120 | 93→93 | 111→111 | 107→107 | 107→110 | 119 | 44 | 227.8/1361 |
| all/terrar2 | full | 120 | 93→91 | 111→111 | 107→107 | 107→110 | 119 | 35 | 1293.2/11494 |
| all/astrar2 | articles | 120 | 98→98 | 110→110 | 105→105 | 105→109 | 119 | 48 | 278.4/1838 |
| all/astrar2 | full | 120 | 98→91 | 110→111 | 105→106 | 105→110 | 119 | 32 | 1040.9/12467 |
| all/qr4 | articles | 120 | 101→101 | 113→113 | 106→106 | 106→106 | 120 | 17 | 82.1/1670 |
| all/qr4 | full | 120 | 101→96 | 113→112 | 106→106 | 106→106 | 120 | 24 | 1911.2/13020 |
| all/terrar4 | articles | 120 | 102→102 | 118→118 | 114→114 | 114→116 | 120 | 34 | 192.2/2448 |
| all/terrar4 | full | 120 | 102→96 | 118→114 | 114→111 | 114→112 | 120 | 38 | 1837.0/10367 |
| all/astrar4 | articles | 120 | 103→103 | 116→116 | 113→113 | 113→115 | 120 | 41 | 250.4/2984 |
| all/astrar4 | full | 120 | 103→96 | 116→114 | 113→112 | 113→113 | 120 | 36 | 1597.7/13017 |

### semantic/q339 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `q339:scope22v2:Z131`; 악화: 없음.

### semantic/q339 — full

- top1 개선: `q339:train:A30`, `q339:train:T04`, `q339:train:T08`, `q339:train:T10`, `q339:dev:H06`, `q339:probe2:Q06`, `q339:probe2:Q10`, `q339:probe3:R04`, `q339:probe3:R17`, `q339:probe3:R18`, `q339:probe3:R19`, `q339:probe4:S17`, `q339:probe6:V14`, `q339:probe7:W20`, `q339:probe8:X02`, `q339:probe9:Y01`, `q339:probe9:Y25`, `q339:probe9:Y33`, `q339:scope12v2:K12`; 악화: `q339:train:A06`, `q339:train:A09`, `q339:train:A11`, `q339:train:A17`, `q339:train:A18`, `q339:train:A19`, `q339:train:A22`, `q339:train:A34`, `q339:train:T01`, `q339:train:T02`, `q339:dev:H02`, `q339:dev:H09`, `q339:dev:H14`, `q339:dev:H22`, `q339:dev:H25`, `q339:probe1:P03`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P23`, `q339:probe1:P28`, `q339:probe2:Q01`, `q339:probe2:Q07`, `q339:probe2:Q08`, `q339:probe2:Q14`, `q339:probe2:Q22`, `q339:probe3:R09`, `q339:probe3:R14`, `q339:probe3:R16`, `q339:probe3:R20`, `q339:probe3:R23`, `q339:probe4:S07`, `q339:probe4:S16`, `q339:probe4:S24`, `q339:probe5:U05`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U10`, `q339:probe5:U20`, `q339:probe6:V03`, `q339:probe6:V20`, `q339:probe7:W04`, `q339:probe7:W05`, `q339:probe7:W06`, `q339:probe7:W08`, `q339:probe7:W09`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:probe9:Y09`, `q339:scope12v2:K05`, `q339:scope12v2:K08`, `q339:scope12v2:K09`, `q339:scope22v2:Z125`, `q339:scope22v2:Z128`, `q339:scope22v2:Z131`, `q339:scope22v2:Z136`.

- top3 개선: `q339:probe3:R04`, `q339:probe7:W03`, `q339:probe9:Y01`, `q339:probe9:Y28`, `q339:scope22v2:Z130`; 악화: `q339:train:A19`, `q339:train:A24`, `q339:train:A34`, `q339:dev:H02`, `q339:dev:H14`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P19`, `q339:probe2:Q13`, `q339:probe2:Q22`, `q339:probe3:R01`, `q339:probe3:R09`, `q339:probe3:R16`, `q339:probe3:R23`, `q339:probe4:S02`, `q339:probe4:S20`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U19`, `q339:probe6:V06`, `q339:probe7:W06`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:scope22v2:Z123`, `q339:scope22v2:Z137`.

- articleTop3 개선: `q339:probe7:W03`, `q339:probe9:Y01`, `q339:probe9:Y28`; 악화: `q339:train:A19`, `q339:train:A24`, `q339:train:A34`, `q339:dev:H02`, `q339:dev:H14`, `q339:dev:H20`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P19`, `q339:probe2:Q13`, `q339:probe2:Q22`, `q339:probe3:R01`, `q339:probe3:R09`, `q339:probe3:R16`, `q339:probe3:R23`, `q339:probe4:S02`, `q339:probe4:S20`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U19`, `q339:probe6:V06`, `q339:probe7:W06`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:probe9:Y04`, `q339:scope22v2:Z122`, `q339:scope22v2:Z123`, `q339:scope22v2:Z137`.

- articleAll 개선: `q339:probe7:W03`, `q339:probe9:Y01`, `q339:probe9:Y28`, `q339:scope22v2:Z131`; 악화: `q339:train:A19`, `q339:train:A24`, `q339:train:A34`, `q339:dev:H02`, `q339:dev:H14`, `q339:dev:H20`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P19`, `q339:probe2:Q13`, `q339:probe2:Q22`, `q339:probe3:R01`, `q339:probe3:R09`, `q339:probe3:R16`, `q339:probe3:R23`, `q339:probe4:S02`, `q339:probe4:S20`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U19`, `q339:probe6:V06`, `q339:probe7:W06`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:probe9:Y04`, `q339:scope22v2:Z123`, `q339:scope22v2:Z137`.

### semantic/q45 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `q45:N06`, `q45:N23`, `q45:N41`; 악화: 없음.

### semantic/q45 — full

- top1 개선: `q45:N36`; 악화: `q45:N03`, `q45:N06`, `q45:N08`, `q45:N11`, `q45:N12`, `q45:N19`, `q45:N20`, `q45:N28`, `q45:N31`, `q45:N37`, `q45:N39`, `q45:N42`.

- top3 개선: 없음; 악화: `q45:N03`, `q45:N17`, `q45:N41`.

- articleTop3 개선: 없음; 악화: `q45:N03`, `q45:N07`.

- articleAll 개선: `q45:N06`, `q45:N23`; 악화: `q45:N03`.

### semantic/q165 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `q165:Q2_r1:Q2_23`; 악화: 없음.

### semantic/q165 — full

- top1 개선: `q165:Q1_r1:Q1_03`, `q165:Q1_r1:Q1_06`, `q165:Q1_r1:Q1_07`, `q165:Q1_r1:Q1_10`, `q165:Q1_r1:Q1_12`, `q165:Q1_r1:Q1_38`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_55`, `q165:Q2_r1:Q2_04`, `q165:Q2_r1:Q2_07`, `q165:Q2_r1:Q2_44`, `q165:Q2_r1:Q2_51`, `q165:총괄_r2:R02`, `q165:총괄_r2:R23`; 악화: `q165:Q1_r1:Q1_18`, `q165:Q1_r1:Q1_27`, `q165:Q1_r1:Q1_32`, `q165:Q1_r1:Q1_37`, `q165:Q1_r1:Q1_59`, `q165:Q2_r1:Q2_43`, `q165:Q2_r1:Q2_52`, `q165:Q2_r1:Q2_58`, `q165:총괄_r2:R01`, `q165:총괄_r2:R04`, `q165:총괄_r2:R05`, `q165:총괄_r2:R12`, `q165:총괄_r2:R17`, `q165:총괄_r2:R40`, `q165:총괄_r2:R41`.

- top3 개선: `q165:Q1_r1:Q1_02`, `q165:Q1_r1:Q1_07`, `q165:Q1_r1:Q1_16`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_54`, `q165:Q1_r1:Q1_55`, `q165:Q2_r1:Q2_51`; 악화: `q165:Q1_r1:Q1_09`, `q165:Q1_r1:Q1_22`, `q165:Q2_r1:Q2_15`, `q165:총괄_r2:R01`, `q165:총괄_r2:R21`, `q165:총괄_r2:R40`.

- articleTop3 개선: `q165:Q1_r1:Q1_02`, `q165:Q1_r1:Q1_16`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_54`, `q165:Q2_r1:Q2_51`; 악화: `q165:Q1_r1:Q1_22`, `q165:Q2_r1:Q2_15`, `q165:Q2_r1:Q2_36`, `q165:총괄_r2:R01`, `q165:총괄_r2:R21`, `q165:총괄_r2:R40`.

- articleAll 개선: `q165:Q1_r1:Q1_02`, `q165:Q1_r1:Q1_16`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_54`, `q165:Q1_r1:Q1_55`, `q165:Q2_r1:Q2_23`, `q165:Q2_r1:Q2_51`; 악화: `q165:Q1_r1:Q1_22`, `q165:Q2_r1:Q2_15`, `q165:Q2_r1:Q2_36`, `q165:총괄_r2:R01`, `q165:총괄_r2:R21`, `q165:총괄_r2:R40`.

### all/q339 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `q339:scope22v2:Z131`; 악화: 없음.

### all/q339 — full

- top1 개선: `q339:train:A30`, `q339:train:T04`, `q339:train:T08`, `q339:train:T10`, `q339:dev:H06`, `q339:probe2:Q06`, `q339:probe2:Q10`, `q339:probe3:R04`, `q339:probe3:R17`, `q339:probe3:R18`, `q339:probe3:R19`, `q339:probe4:S17`, `q339:probe6:V14`, `q339:probe7:W20`, `q339:probe8:X02`, `q339:probe9:Y25`, `q339:probe9:Y33`, `q339:scope12v2:K12`; 악화: `q339:train:A06`, `q339:train:A09`, `q339:train:A11`, `q339:train:A17`, `q339:train:A18`, `q339:train:A19`, `q339:train:A22`, `q339:train:A34`, `q339:train:T01`, `q339:train:T02`, `q339:dev:H02`, `q339:dev:H09`, `q339:dev:H14`, `q339:dev:H22`, `q339:dev:H25`, `q339:probe1:P03`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P23`, `q339:probe1:P28`, `q339:probe2:Q01`, `q339:probe2:Q07`, `q339:probe2:Q08`, `q339:probe2:Q14`, `q339:probe2:Q22`, `q339:probe3:R09`, `q339:probe3:R14`, `q339:probe3:R16`, `q339:probe3:R20`, `q339:probe3:R23`, `q339:probe4:S07`, `q339:probe4:S16`, `q339:probe4:S24`, `q339:probe5:U05`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U10`, `q339:probe5:U20`, `q339:probe6:V03`, `q339:probe6:V20`, `q339:probe7:W04`, `q339:probe7:W05`, `q339:probe7:W06`, `q339:probe7:W08`, `q339:probe7:W09`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:probe9:Y09`, `q339:scope12v2:K05`, `q339:scope12v2:K08`, `q339:scope12v2:K09`, `q339:scope22v2:Z125`, `q339:scope22v2:Z128`, `q339:scope22v2:Z131`, `q339:scope22v2:Z136`.

- top3 개선: `q339:probe3:R04`, `q339:probe7:W03`, `q339:probe9:Y28`, `q339:scope22v2:Z130`; 악화: `q339:train:A19`, `q339:train:A24`, `q339:train:A34`, `q339:dev:H02`, `q339:dev:H14`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P19`, `q339:probe2:Q13`, `q339:probe2:Q22`, `q339:probe3:R01`, `q339:probe3:R09`, `q339:probe3:R16`, `q339:probe3:R23`, `q339:probe4:S02`, `q339:probe4:S20`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U19`, `q339:probe6:V06`, `q339:probe7:W06`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:scope22v2:Z123`, `q339:scope22v2:Z137`.

- articleTop3 개선: `q339:probe7:W03`, `q339:probe9:Y28`; 악화: `q339:train:A19`, `q339:train:A24`, `q339:train:A34`, `q339:dev:H02`, `q339:dev:H14`, `q339:dev:H20`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P19`, `q339:probe2:Q13`, `q339:probe2:Q22`, `q339:probe3:R01`, `q339:probe3:R09`, `q339:probe3:R16`, `q339:probe3:R23`, `q339:probe4:S02`, `q339:probe4:S20`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U19`, `q339:probe6:V06`, `q339:probe7:W06`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:probe9:Y04`, `q339:scope22v2:Z122`, `q339:scope22v2:Z123`, `q339:scope22v2:Z137`.

- articleAll 개선: `q339:probe7:W03`, `q339:probe9:Y28`, `q339:scope22v2:Z131`; 악화: `q339:train:A19`, `q339:train:A24`, `q339:train:A34`, `q339:dev:H02`, `q339:dev:H14`, `q339:dev:H20`, `q339:probe1:P04`, `q339:probe1:P05`, `q339:probe1:P19`, `q339:probe2:Q13`, `q339:probe2:Q22`, `q339:probe3:R01`, `q339:probe3:R09`, `q339:probe3:R16`, `q339:probe3:R23`, `q339:probe4:S02`, `q339:probe4:S20`, `q339:probe5:U07`, `q339:probe5:U08`, `q339:probe5:U19`, `q339:probe6:V06`, `q339:probe7:W06`, `q339:probe7:W14`, `q339:probe8:X03`, `q339:probe9:Y04`, `q339:scope22v2:Z123`, `q339:scope22v2:Z137`.

### all/q45 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `q45:N06`, `q45:N23`, `q45:N41`; 악화: 없음.

### all/q45 — full

- top1 개선: `q45:N36`; 악화: `q45:N03`, `q45:N06`, `q45:N08`, `q45:N11`, `q45:N12`, `q45:N19`, `q45:N20`, `q45:N28`, `q45:N31`, `q45:N37`, `q45:N39`, `q45:N42`.

- top3 개선: 없음; 악화: `q45:N03`, `q45:N17`, `q45:N41`.

- articleTop3 개선: 없음; 악화: `q45:N03`, `q45:N07`.

- articleAll 개선: `q45:N06`, `q45:N23`; 악화: `q45:N03`.

### all/q165 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `q165:Q2_r1:Q2_23`; 악화: 없음.

### all/q165 — full

- top1 개선: `q165:Q1_r1:Q1_03`, `q165:Q1_r1:Q1_06`, `q165:Q1_r1:Q1_07`, `q165:Q1_r1:Q1_10`, `q165:Q1_r1:Q1_12`, `q165:Q1_r1:Q1_38`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_55`, `q165:Q2_r1:Q2_04`, `q165:Q2_r1:Q2_07`, `q165:Q2_r1:Q2_44`, `q165:Q2_r1:Q2_51`, `q165:총괄_r2:R02`, `q165:총괄_r2:R23`; 악화: `q165:Q1_r1:Q1_14`, `q165:Q1_r1:Q1_18`, `q165:Q1_r1:Q1_21`, `q165:Q1_r1:Q1_27`, `q165:Q1_r1:Q1_32`, `q165:Q1_r1:Q1_37`, `q165:Q1_r1:Q1_59`, `q165:Q2_r1:Q2_43`, `q165:Q2_r1:Q2_52`, `q165:Q2_r1:Q2_58`, `q165:총괄_r2:R01`, `q165:총괄_r2:R04`, `q165:총괄_r2:R05`, `q165:총괄_r2:R12`, `q165:총괄_r2:R17`, `q165:총괄_r2:R40`, `q165:총괄_r2:R41`.

- top3 개선: `q165:Q1_r1:Q1_02`, `q165:Q1_r1:Q1_07`, `q165:Q1_r1:Q1_16`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_54`, `q165:Q1_r1:Q1_55`, `q165:Q2_r1:Q2_51`; 악화: `q165:Q1_r1:Q1_09`, `q165:Q1_r1:Q1_22`, `q165:Q2_r1:Q2_15`, `q165:총괄_r2:R01`, `q165:총괄_r2:R21`, `q165:총괄_r2:R40`.

- articleTop3 개선: `q165:Q1_r1:Q1_02`, `q165:Q1_r1:Q1_16`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_54`, `q165:Q2_r1:Q2_51`; 악화: `q165:Q1_r1:Q1_22`, `q165:Q2_r1:Q2_15`, `q165:Q2_r1:Q2_36`, `q165:총괄_r2:R01`, `q165:총괄_r2:R21`, `q165:총괄_r2:R40`.

- articleAll 개선: `q165:Q1_r1:Q1_02`, `q165:Q1_r1:Q1_16`, `q165:Q1_r1:Q1_49`, `q165:Q1_r1:Q1_54`, `q165:Q1_r1:Q1_55`, `q165:Q2_r1:Q2_23`, `q165:Q2_r1:Q2_51`; 악화: `q165:Q1_r1:Q1_22`, `q165:Q2_r1:Q2_15`, `q165:Q2_r1:Q2_36`, `q165:총괄_r2:R01`, `q165:총괄_r2:R21`, `q165:총괄_r2:R40`.

### all/terra165 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `terra165:총괄_r2:R14`; 악화: 없음.

### all/terra165 — full

- top1 개선: `terra165:Q1_r1:Q1_03`, `terra165:Q1_r1:Q1_10`, `terra165:Q1_r1:Q1_12`, `terra165:Q2_r1:Q2_04`, `terra165:Q2_r1:Q2_07`, `terra165:Q2_r1:Q2_51`, `terra165:총괄_r2:R18`, `terra165:총괄_r2:R24`, `terra165:총괄_r2:R39`; 악화: `terra165:Q1_r1:Q1_01`, `terra165:Q1_r1:Q1_02`, `terra165:Q1_r1:Q1_09`, `terra165:Q1_r1:Q1_14`, `terra165:Q1_r1:Q1_18`, `terra165:Q1_r1:Q1_21`, `terra165:Q1_r1:Q1_27`, `terra165:Q1_r1:Q1_32`, `terra165:Q1_r1:Q1_40`, `terra165:Q1_r1:Q1_51`, `terra165:Q1_r1:Q1_53`, `terra165:Q1_r1:Q1_54`, `terra165:Q1_r1:Q1_57`, `terra165:Q1_r1:Q1_59`, `terra165:Q2_r1:Q2_25`, `terra165:Q2_r1:Q2_41`, `terra165:Q2_r1:Q2_43`, `terra165:Q2_r1:Q2_52`, `terra165:Q2_r1:Q2_58`, `terra165:총괄_r2:R01`, `terra165:총괄_r2:R04`, `terra165:총괄_r2:R05`, `terra165:총괄_r2:R12`, `terra165:총괄_r2:R16`, `terra165:총괄_r2:R17`, `terra165:총괄_r2:R21`, `terra165:총괄_r2:R41`.

- top3 개선: `terra165:Q2_r1:Q2_07`; 악화: `terra165:Q1_r1:Q1_08`, `terra165:Q1_r1:Q1_09`, `terra165:Q1_r1:Q1_51`, `terra165:Q1_r1:Q1_57`, `terra165:Q1_r1:Q1_58`, `terra165:Q2_r1:Q2_15`, `terra165:총괄_r2:R21`.

- articleTop3 개선: `terra165:Q2_r1:Q2_07`; 악화: `terra165:Q1_r1:Q1_08`, `terra165:Q1_r1:Q1_09`, `terra165:Q1_r1:Q1_51`, `terra165:Q1_r1:Q1_57`, `terra165:Q1_r1:Q1_58`, `terra165:Q2_r1:Q2_15`, `terra165:총괄_r2:R21`.

- articleAll 개선: `terra165:Q2_r1:Q2_07`, `terra165:총괄_r2:R14`; 악화: `terra165:Q1_r1:Q1_08`, `terra165:Q1_r1:Q1_09`, `terra165:Q1_r1:Q1_51`, `terra165:Q1_r1:Q1_57`, `terra165:Q1_r1:Q1_58`, `terra165:Q2_r1:Q2_15`, `terra165:총괄_r2:R21`.

### all/astra165 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `astra165:총괄_r2:R14`; 악화: 없음.

### all/astra165 — full

- top1 개선: `astra165:Q1_r1:Q1_03`, `astra165:Q1_r1:Q1_10`, `astra165:Q1_r1:Q1_25`, `astra165:Q2_r1:Q2_07`, `astra165:Q2_r1:Q2_50`, `astra165:Q2_r1:Q2_51`, `astra165:총괄_r2:R18`; 악화: `astra165:Q1_r1:Q1_01`, `astra165:Q1_r1:Q1_02`, `astra165:Q1_r1:Q1_09`, `astra165:Q1_r1:Q1_14`, `astra165:Q1_r1:Q1_18`, `astra165:Q1_r1:Q1_21`, `astra165:Q1_r1:Q1_27`, `astra165:Q1_r1:Q1_32`, `astra165:Q1_r1:Q1_40`, `astra165:Q1_r1:Q1_51`, `astra165:Q1_r1:Q1_53`, `astra165:Q1_r1:Q1_54`, `astra165:Q1_r1:Q1_57`, `astra165:Q1_r1:Q1_59`, `astra165:Q2_r1:Q2_15`, `astra165:Q2_r1:Q2_25`, `astra165:Q2_r1:Q2_41`, `astra165:Q2_r1:Q2_43`, `astra165:Q2_r1:Q2_52`, `astra165:Q2_r1:Q2_58`, `astra165:총괄_r2:R01`, `astra165:총괄_r2:R04`, `astra165:총괄_r2:R05`, `astra165:총괄_r2:R12`, `astra165:총괄_r2:R16`, `astra165:총괄_r2:R21`, `astra165:총괄_r2:R41`.

- top3 개선: `astra165:Q1_r1:Q1_16`; 악화: `astra165:Q1_r1:Q1_08`, `astra165:Q1_r1:Q1_09`, `astra165:Q1_r1:Q1_51`, `astra165:Q1_r1:Q1_57`, `astra165:Q2_r1:Q2_15`, `astra165:총괄_r2:R21`.

- articleTop3 개선: `astra165:Q1_r1:Q1_16`; 악화: `astra165:Q1_r1:Q1_08`, `astra165:Q1_r1:Q1_09`, `astra165:Q1_r1:Q1_51`, `astra165:Q1_r1:Q1_57`, `astra165:Q2_r1:Q2_15`, `astra165:총괄_r2:R21`.

- articleAll 개선: `astra165:Q1_r1:Q1_16`, `astra165:총괄_r2:R14`; 악화: `astra165:Q1_r1:Q1_08`, `astra165:Q1_r1:Q1_09`, `astra165:Q1_r1:Q1_51`, `astra165:Q1_r1:Q1_57`, `astra165:Q2_r1:Q2_15`, `astra165:총괄_r2:R21`.

### all/terra45 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `terra45:N06`, `terra45:N23`; 악화: 없음.

### all/terra45 — full

- top1 개선: 없음; 악화: `terra45:N02`, `terra45:N03`, `terra45:N06`, `terra45:N08`, `terra45:N11`, `terra45:N12`, `terra45:N13`, `terra45:N17`, `terra45:N18`, `terra45:N19`, `terra45:N20`, `terra45:N28`, `terra45:N31`, `terra45:N37`, `terra45:N39`, `terra45:N41`.

- top3 개선: 없음; 악화: `terra45:N02`, `terra45:N13`, `terra45:N17`, `terra45:N18`, `terra45:N41`.

- articleTop3 개선: 없음; 악화: `terra45:N02`, `terra45:N13`, `terra45:N17`, `terra45:N41`.

- articleAll 개선: `terra45:N06`, `terra45:N23`; 악화: `terra45:N02`, `terra45:N13`, `terra45:N17`, `terra45:N41`.

### all/astra45 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `astra45:N06`, `astra45:N23`, `astra45:N41`; 악화: 없음.

### all/astra45 — full

- top1 개선: `astra45:N05`; 악화: `astra45:N02`, `astra45:N03`, `astra45:N06`, `astra45:N08`, `astra45:N11`, `astra45:N12`, `astra45:N13`, `astra45:N17`, `astra45:N18`, `astra45:N19`, `astra45:N20`, `astra45:N28`, `astra45:N31`, `astra45:N39`, `astra45:N41`.

- top3 개선: 없음; 악화: `astra45:N02`, `astra45:N13`, `astra45:N17`, `astra45:N18`, `astra45:N41`.

- articleTop3 개선: 없음; 악화: `astra45:N02`, `astra45:N13`, `astra45:N17`, `astra45:N18`.

- articleAll 개선: `astra45:N06`, `astra45:N23`; 악화: `astra45:N02`, `astra45:N13`, `astra45:N17`, `astra45:N18`.

### all/sonnet339 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `sonnet339:scope22v2:Z131`; 악화: 없음.

### all/sonnet339 — full

- top1 개선: `sonnet339:train:A16`, `sonnet339:train:T12`, `sonnet339:dev:H05`, `sonnet339:dev:H15`, `sonnet339:probe1:P27`, `sonnet339:probe2:Q06`, `sonnet339:probe4:S14`, `sonnet339:probe6:V22`, `sonnet339:probe8:X04`, `sonnet339:probe8:X06`, `sonnet339:probe9:Y25`, `sonnet339:probe9:Y33`, `sonnet339:scope12v2:K12`; 악화: `sonnet339:train:A06`, `sonnet339:train:A09`, `sonnet339:train:A18`, `sonnet339:train:A22`, `sonnet339:train:A24`, `sonnet339:train:A34`, `sonnet339:train:T01`, `sonnet339:train:T02`, `sonnet339:train:T05`, `sonnet339:dev:H02`, `sonnet339:dev:H14`, `sonnet339:dev:H22`, `sonnet339:dev:H23`, `sonnet339:dev:H25`, `sonnet339:probe1:P03`, `sonnet339:probe1:P04`, `sonnet339:probe1:P05`, `sonnet339:probe1:P19`, `sonnet339:probe1:P23`, `sonnet339:probe1:P28`, `sonnet339:probe2:Q01`, `sonnet339:probe2:Q07`, `sonnet339:probe2:Q13`, `sonnet339:probe2:Q14`, `sonnet339:probe2:Q22`, `sonnet339:probe3:R01`, `sonnet339:probe3:R09`, `sonnet339:probe3:R14`, `sonnet339:probe3:R16`, `sonnet339:probe3:R20`, `sonnet339:probe3:R23`, `sonnet339:probe3:R24`, `sonnet339:probe4:S05`, `sonnet339:probe4:S07`, `sonnet339:probe4:S16`, `sonnet339:probe4:S20`, `sonnet339:probe4:S24`, `sonnet339:probe5:U05`, `sonnet339:probe5:U07`, `sonnet339:probe5:U08`, `sonnet339:probe5:U10`, `sonnet339:probe5:U20`, `sonnet339:probe6:V03`, `sonnet339:probe6:V06`, `sonnet339:probe6:V20`, `sonnet339:probe6:V23`, `sonnet339:probe7:W02`, `sonnet339:probe7:W03`, `sonnet339:probe7:W05`, `sonnet339:probe7:W06`, `sonnet339:probe7:W08`, `sonnet339:probe7:W09`, `sonnet339:probe8:X03`, `sonnet339:probe9:Y09`, `sonnet339:scope12v2:K05`, `sonnet339:scope12v2:K08`, `sonnet339:scope12v2:K09`, `sonnet339:scope22v2:Z125`, `sonnet339:scope22v2:Z128`, `sonnet339:scope22v2:Z131`, `sonnet339:scope22v2:Z136`.

- top3 개선: `sonnet339:probe2:Q06`, `sonnet339:probe9:Y28`, `sonnet339:scope22v2:Z130`; 악화: `sonnet339:train:A24`, `sonnet339:dev:H21`, `sonnet339:probe1:P10`, `sonnet339:probe1:P19`, `sonnet339:probe2:Q13`, `sonnet339:probe3:R01`, `sonnet339:probe4:S20`, `sonnet339:probe5:U19`, `sonnet339:probe6:V06`, `sonnet339:probe7:W02`, `sonnet339:scope22v2:Z123`, `sonnet339:scope22v2:Z137`.

- articleTop3 개선: `sonnet339:probe2:Q06`, `sonnet339:probe9:Y28`; 악화: `sonnet339:train:A24`, `sonnet339:dev:H21`, `sonnet339:probe1:P10`, `sonnet339:probe1:P19`, `sonnet339:probe2:Q13`, `sonnet339:probe3:R01`, `sonnet339:probe4:S20`, `sonnet339:probe5:U19`, `sonnet339:probe6:V06`, `sonnet339:probe7:W02`, `sonnet339:probe9:Y04`, `sonnet339:scope22v2:Z122`, `sonnet339:scope22v2:Z123`, `sonnet339:scope22v2:Z137`.

- articleAll 개선: `sonnet339:probe2:Q06`, `sonnet339:probe9:Y28`, `sonnet339:scope22v2:Z131`; 악화: `sonnet339:train:A24`, `sonnet339:dev:H21`, `sonnet339:probe1:P10`, `sonnet339:probe1:P19`, `sonnet339:probe2:Q13`, `sonnet339:probe3:R01`, `sonnet339:probe4:S20`, `sonnet339:probe5:U19`, `sonnet339:probe6:V06`, `sonnet339:probe7:W02`, `sonnet339:probe9:Y04`, `sonnet339:scope22v2:Z123`, `sonnet339:scope22v2:Z137`.

### all/haiku339 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `haiku339:scope22v2:Z131`; 악화: 없음.

### all/haiku339 — full

- top1 개선: `haiku339:train:A16`, `haiku339:train:A30`, `haiku339:probe1:P09`, `haiku339:probe1:P11`, `haiku339:probe1:P27`, `haiku339:probe2:Q10`, `haiku339:probe3:R13`, `haiku339:probe3:R21`, `haiku339:probe3:R26`, `haiku339:probe6:V17`, `haiku339:probe8:X02`, `haiku339:probe9:Y25`, `haiku339:probe9:Y33`, `haiku339:scope12v2:K12`; 악화: `haiku339:train:A06`, `haiku339:train:A09`, `haiku339:train:A11`, `haiku339:train:A17`, `haiku339:train:A18`, `haiku339:train:A24`, `haiku339:train:A34`, `haiku339:train:T01`, `haiku339:train:T02`, `haiku339:dev:H02`, `haiku339:dev:H09`, `haiku339:dev:H22`, `haiku339:dev:H23`, `haiku339:dev:H25`, `haiku339:probe1:P03`, `haiku339:probe1:P04`, `haiku339:probe1:P05`, `haiku339:probe1:P23`, `haiku339:probe1:P28`, `haiku339:probe2:Q01`, `haiku339:probe2:Q07`, `haiku339:probe2:Q08`, `haiku339:probe2:Q13`, `haiku339:probe2:Q14`, `haiku339:probe2:Q22`, `haiku339:probe2:Q23`, `haiku339:probe3:R14`, `haiku339:probe3:R16`, `haiku339:probe3:R20`, `haiku339:probe3:R23`, `haiku339:probe4:S07`, `haiku339:probe4:S20`, `haiku339:probe4:S24`, `haiku339:probe5:U05`, `haiku339:probe5:U07`, `haiku339:probe5:U08`, `haiku339:probe5:U10`, `haiku339:probe5:U17`, `haiku339:probe5:U18`, `haiku339:probe6:V03`, `haiku339:probe6:V06`, `haiku339:probe6:V20`, `haiku339:probe7:W03`, `haiku339:probe7:W04`, `haiku339:probe7:W05`, `haiku339:probe7:W06`, `haiku339:probe7:W08`, `haiku339:probe7:W09`, `haiku339:probe7:W14`, `haiku339:probe8:X03`, `haiku339:probe9:Y09`, `haiku339:scope12v2:K05`, `haiku339:scope12v2:K08`, `haiku339:scope12v2:K09`, `haiku339:scope22v2:Z125`, `haiku339:scope22v2:Z128`, `haiku339:scope22v2:Z131`, `haiku339:scope22v2:Z136`.

- top3 개선: `haiku339:probe9:Y28`, `haiku339:scope22v2:Z130`; 악화: `haiku339:train:A24`, `haiku339:probe1:P10`, `haiku339:probe1:P19`, `haiku339:probe2:Q13`, `haiku339:probe4:S20`, `haiku339:probe5:U19`, `haiku339:probe6:V06`, `haiku339:probe7:W02`, `haiku339:probe8:X03`, `haiku339:scope22v2:Z123`, `haiku339:scope22v2:Z137`.

- articleTop3 개선: `haiku339:probe9:Y28`; 악화: `haiku339:train:A24`, `haiku339:probe1:P10`, `haiku339:probe1:P19`, `haiku339:probe2:Q13`, `haiku339:probe4:S20`, `haiku339:probe5:U19`, `haiku339:probe6:V06`, `haiku339:probe7:W02`, `haiku339:probe8:X03`, `haiku339:probe9:Y04`, `haiku339:scope22v2:Z122`, `haiku339:scope22v2:Z123`, `haiku339:scope22v2:Z137`.

- articleAll 개선: `haiku339:probe9:Y28`, `haiku339:scope22v2:Z131`; 악화: `haiku339:train:A24`, `haiku339:probe1:P10`, `haiku339:probe1:P19`, `haiku339:probe2:Q13`, `haiku339:probe4:S20`, `haiku339:probe5:U19`, `haiku339:probe6:V06`, `haiku339:probe7:W02`, `haiku339:probe8:X03`, `haiku339:probe9:Y04`, `haiku339:scope22v2:Z123`, `haiku339:scope22v2:Z137`.

### all/qr2 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `qr2:Q1R2_15`, `qr2:Q1R2_21`, `qr2:Q1R2_46`, `qr2:Q2R2_04`, `qr2:Q2R2_06`, `qr2:Q2R2_46`; 악화: 없음.

### all/qr2 — full

- top1 개선: `qr2:Q1R2_01`, `qr2:Q1R2_16`, `qr2:Q1R2_19`, `qr2:Q1R2_31`, `qr2:Q1R2_52`, `qr2:Q1R2_56`, `qr2:Q1R2_57`, `qr2:Q1R2_59`, `qr2:Q2R2_19`, `qr2:Q2R2_45`, `qr2:Q2R2_55`, `qr2:Q2R2_56`, `qr2:Q2R2_57`, `qr2:Q2R2_59`; 악화: `qr2:Q1R2_09`, `qr2:Q1R2_10`, `qr2:Q1R2_33`, `qr2:Q1R2_38`, `qr2:Q2R2_03`, `qr2:Q2R2_06`, `qr2:Q2R2_21`, `qr2:Q2R2_36`.

- top3 개선: `qr2:Q1R2_31`, `qr2:Q1R2_52`, `qr2:Q1R2_58`, `qr2:Q1R2_59`, `qr2:Q2R2_24`, `qr2:Q2R2_54`, `qr2:Q2R2_56`; 악화: `qr2:Q2R2_21`.

- articleTop3 개선: `qr2:Q1R2_52`, `qr2:Q1R2_58`, `qr2:Q1R2_59`, `qr2:Q2R2_24`, `qr2:Q2R2_54`, `qr2:Q2R2_56`; 악화: `qr2:Q2R2_21`.

- articleAll 개선: `qr2:Q1R2_15`, `qr2:Q1R2_21`, `qr2:Q1R2_46`, `qr2:Q1R2_52`, `qr2:Q1R2_58`, `qr2:Q1R2_59`, `qr2:Q2R2_04`, `qr2:Q2R2_06`, `qr2:Q2R2_24`, `qr2:Q2R2_46`, `qr2:Q2R2_54`, `qr2:Q2R2_56`; 악화: `qr2:Q2R2_21`.

### all/terrar2 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `terrar2:Q2R2_04`, `terrar2:Q2R2_29`, `terrar2:Q2R2_46`; 악화: 없음.

### all/terrar2 — full

- top1 개선: `terrar2:Q1R2_01`, `terrar2:Q1R2_16`, `terrar2:Q1R2_19`, `terrar2:Q1R2_31`, `terrar2:Q1R2_56`, `terrar2:Q2R2_19`, `terrar2:Q2R2_23`, `terrar2:Q2R2_33`, `terrar2:Q2R2_45`, `terrar2:Q2R2_59`; 악화: `terrar2:Q1R2_10`, `terrar2:Q1R2_11`, `terrar2:Q1R2_29`, `terrar2:Q1R2_33`, `terrar2:Q1R2_53`, `terrar2:Q2R2_03`, `terrar2:Q2R2_06`, `terrar2:Q2R2_07`, `terrar2:Q2R2_21`, `terrar2:Q2R2_24`, `terrar2:Q2R2_36`, `terrar2:Q2R2_51`.

- top3 개선: `terrar2:Q1R2_58`; 악화: `terrar2:Q2R2_07`.

- articleTop3 개선: `terrar2:Q1R2_58`; 악화: `terrar2:Q2R2_07`.

- articleAll 개선: `terrar2:Q1R2_58`, `terrar2:Q2R2_04`, `terrar2:Q2R2_29`, `terrar2:Q2R2_46`; 악화: `terrar2:Q2R2_07`.

### all/astrar2 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `astrar2:Q1R2_56`, `astrar2:Q2R2_04`, `astrar2:Q2R2_24`, `astrar2:Q2R2_46`; 악화: 없음.

### all/astrar2 — full

- top1 개선: `astrar2:Q1R2_01`, `astrar2:Q1R2_08`, `astrar2:Q1R2_31`, `astrar2:Q1R2_56`, `astrar2:Q2R2_23`, `astrar2:Q2R2_33`, `astrar2:Q2R2_45`, `astrar2:Q2R2_59`; 악화: `astrar2:Q1R2_10`, `astrar2:Q1R2_11`, `astrar2:Q1R2_29`, `astrar2:Q1R2_33`, `astrar2:Q1R2_38`, `astrar2:Q1R2_40`, `astrar2:Q1R2_53`, `astrar2:Q2R2_03`, `astrar2:Q2R2_06`, `astrar2:Q2R2_07`, `astrar2:Q2R2_21`, `astrar2:Q2R2_24`, `astrar2:Q2R2_36`, `astrar2:Q2R2_51`, `astrar2:Q2R2_54`.

- top3 개선: `astrar2:Q1R2_01`, `astrar2:Q2R2_59`; 악화: `astrar2:Q2R2_07`.

- articleTop3 개선: `astrar2:Q1R2_01`, `astrar2:Q2R2_59`; 악화: `astrar2:Q2R2_07`.

- articleAll 개선: `astrar2:Q1R2_01`, `astrar2:Q1R2_56`, `astrar2:Q2R2_04`, `astrar2:Q2R2_24`, `astrar2:Q2R2_46`, `astrar2:Q2R2_59`; 악화: `astrar2:Q2R2_07`.

### all/qr4 — full

- top1 개선: `qr4:Q1R4_09`, `qr4:Q1R4_19`, `qr4:Q1R4_48`, `qr4:Q1R4_49`, `qr4:Q2R4_19`, `qr4:Q2R4_56`, `qr4:Q2R4_59`; 악화: `qr4:Q1R4_24`, `qr4:Q1R4_52`, `qr4:Q1R4_57`, `qr4:Q2R4_05`, `qr4:Q2R4_06`, `qr4:Q2R4_14`, `qr4:Q2R4_42`, `qr4:Q2R4_44`, `qr4:Q2R4_46`, `qr4:Q2R4_51`, `qr4:Q2R4_52`, `qr4:Q2R4_54`.

- top3 개선: `qr4:Q2R4_18`, `qr4:Q2R4_40`; 악화: `qr4:Q2R4_25`, `qr4:Q2R4_42`, `qr4:Q2R4_44`.

- articleTop3 개선: `qr4:Q1R4_35`, `qr4:Q2R4_18`, `qr4:Q2R4_40`; 악화: `qr4:Q2R4_25`, `qr4:Q2R4_42`, `qr4:Q2R4_44`.

- articleAll 개선: `qr4:Q1R4_35`, `qr4:Q2R4_18`, `qr4:Q2R4_40`; 악화: `qr4:Q2R4_25`, `qr4:Q2R4_42`, `qr4:Q2R4_44`.

### all/terrar4 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `terrar4:Q2R4_12`, `terrar4:Q2R4_56`; 악화: 없음.

### all/terrar4 — full

- top1 개선: `terrar4:Q1R4_13`, `terrar4:Q1R4_16`, `terrar4:Q1R4_19`, `terrar4:Q1R4_23`, `terrar4:Q1R4_48`, `terrar4:Q1R4_49`, `terrar4:Q2R4_09`, `terrar4:Q2R4_10`, `terrar4:Q2R4_19`, `terrar4:Q2R4_59`; 악화: `terrar4:Q1R4_52`, `terrar4:Q1R4_57`, `terrar4:Q2R4_05`, `terrar4:Q2R4_06`, `terrar4:Q2R4_12`, `terrar4:Q2R4_14`, `terrar4:Q2R4_17`, `terrar4:Q2R4_22`, `terrar4:Q2R4_23`, `terrar4:Q2R4_25`, `terrar4:Q2R4_30`, `terrar4:Q2R4_40`, `terrar4:Q2R4_42`, `terrar4:Q2R4_44`, `terrar4:Q2R4_52`, `terrar4:Q2R4_54`.

- top3 개선: `terrar4:Q1R4_49`; 악화: `terrar4:Q2R4_12`, `terrar4:Q2R4_13`, `terrar4:Q2R4_17`, `terrar4:Q2R4_23`, `terrar4:Q2R4_25`.

- articleTop3 개선: `terrar4:Q1R4_49`; 악화: `terrar4:Q2R4_13`, `terrar4:Q2R4_17`, `terrar4:Q2R4_23`, `terrar4:Q2R4_25`.

- articleAll 개선: `terrar4:Q1R4_49`, `terrar4:Q2R4_56`; 악화: `terrar4:Q2R4_13`, `terrar4:Q2R4_17`, `terrar4:Q2R4_23`, `terrar4:Q2R4_25`.

### all/astrar4 — articles

- top1 개선: 없음; 악화: 없음.

- top3 개선: 없음; 악화: 없음.

- articleTop3 개선: 없음; 악화: 없음.

- articleAll 개선: `astrar4:Q2R4_12`, `astrar4:Q2R4_56`; 악화: 없음.

### all/astrar4 — full

- top1 개선: `astrar4:Q1R4_13`, `astrar4:Q1R4_21`, `astrar4:Q1R4_23`, `astrar4:Q1R4_49`, `astrar4:Q2R4_09`, `astrar4:Q2R4_10`, `astrar4:Q2R4_19`, `astrar4:Q2R4_56`; 악화: `astrar4:Q1R4_30`, `astrar4:Q1R4_52`, `astrar4:Q1R4_57`, `astrar4:Q2R4_05`, `astrar4:Q2R4_06`, `astrar4:Q2R4_12`, `astrar4:Q2R4_14`, `astrar4:Q2R4_16`, `astrar4:Q2R4_17`, `astrar4:Q2R4_22`, `astrar4:Q2R4_23`, `astrar4:Q2R4_42`, `astrar4:Q2R4_44`, `astrar4:Q2R4_52`, `astrar4:Q2R4_54`.

- top3 개선: `astrar4:Q1R4_49`, `astrar4:Q2R4_18`, `astrar4:Q2R4_40`; 악화: `astrar4:Q2R4_12`, `astrar4:Q2R4_13`, `astrar4:Q2R4_17`, `astrar4:Q2R4_23`, `astrar4:Q2R4_25`.

- articleTop3 개선: `astrar4:Q1R4_49`, `astrar4:Q2R4_18`, `astrar4:Q2R4_40`; 악화: `astrar4:Q2R4_13`, `astrar4:Q2R4_17`, `astrar4:Q2R4_23`, `astrar4:Q2R4_25`.

- articleAll 개선: `astrar4:Q1R4_49`, `astrar4:Q2R4_18`, `astrar4:Q2R4_40`, `astrar4:Q2R4_56`; 악화: `astrar4:Q2R4_13`, `astrar4:Q2R4_17`, `astrar4:Q2R4_23`, `astrar4:Q2R4_25`.

## 10. 추가 조문 표본 전수 (A, 30개)

| 표본 | 조건:문항 | 규정/조문 | 분류 | 이유 |
|---|---|---|---|---|
| 1 | q339:train:A16 | 70 제74조 | 무관 | 성적장학금과 조기졸업 기준은 다름 |
| 2 | q339:dev:H13 | 120 제17조 | 적용 판 확인 필요 | 강사 질문에 일반 교원 재임용 절차; 해당 직군 적용 및 점수 근거 없음 |
| 3 | q339:probe3:R03 | 160 제2조 | 주변 정보 | 발명자·지식재산권 정의로 배분비율은 없음 |
| 4 | q339:probe5:U06 | 127 제79조 | 무관 | 납품계약과 직원 직위해제는 다른 사안 |
| 5 | q339:probe7:W04 | 181 제7조 | 주변 정보 | 사용관리 책임의 주변 맥락; 사적 사용 허용 여부는 없음 |
| 6 | q339:dev_open:RT19 | 180 제21조 | 무관 | 회계처리 원칙이며 센터의 일반/특별회계 구분 없음 |
| 7 | q45:N09 | 82 제24조 | 주변 정보 | 전결 서명표시이며 권한·금액 한도는 없음 |
| 8 | q165:Q1_r1:Q1_01 | 70 제15조 | 직접 일부 관련 | 최소 신청1학점이라는 답의 일부 맥락 제공; 정답표 취소 조문은 아님 |
| 9 | q165:Q1_r1:Q1_40 | 69 제39조 | 무관 | 학기별 취득학점과 나노디그리 편성학점은 다름 |
| 10 | q165:Q2_r1:Q2_11 | 127 제113조 | 무관 | 남녀차별 금지이며 파견 지원 근속·잔여정년 조건 없음 |
| 11 | q165:Q2_r1:Q2_58 | 101 제22조 | 무관 | 캠퍼스 건설 업무이며 장비 반출기간 허가와 무관 |
| 12 | q165:총괄_r2:R38 | 380 제12조 | 무관 | 승진제한이며 병가 진단서와 무관 |
| 13 | terra165:Q2_r1:Q2_16 | 380 제15조 | 무관 | 삭제된 복리후생 조문 |
| 14 | terra165:총괄_r2:R12 | 127 제74조 | 직접 일부 관련 | 질병 휴직에 진단서 첨부라는 부분은 관련; 기간은 없음 |
| 15 | astra165:Q1_r1:Q1_54 | 379 제8조 | 무관 | 직원 임용서류이며 학생연구자 고충처리 공개 여부와 무관 |
| 16 | terra45:N20 | 127 제22조 | 무관 | 주소 등 인적사항 신고이며 괴롭힘 신고와 무관 |
| 17 | sonnet339:probe1:P21 | 127 제61조 | 주변 정보 | 직책수당의 개념은 관련; 액수는 없음 |
| 18 | sonnet339:probe3:R13 | 658 제10조 | 무관 | 공익신고 보완요구이며 인권센터 신고 경로와 다른 사안 |
| 19 | sonnet339:probe6:V23 | 90 제12조 | 직접 일부 관련 | 계속 공간 배정 및 반납 조건을 일부 설명 |
| 20 | haiku339:dev:H20 | 127 제95조 | 적용 판 확인 필요 | 직원 징계절차이며 연구부정행위자 신분·적용규정 확인 필요 |
| 21 | haiku339:probe7:W10 | 180 제51조 | 무관 | 물품의 범위이며 계약서 생략 요건과 무관 |
| 22 | qr2:Q1R2_38 | 74 제7조 | 주변 정보 | 합동수업 가능성의 주변 맥락; 개인의 타 대학원 수강허가와 구별 |
| 23 | qr2:Q2R2_02 | 127 제37조 | 무관 | 미사용 연가보상이며 근무평가 제외와 무관 |
| 24 | qr2:Q2R2_18 | 510 제74조 | 적용 판 확인 필요 | WISE 산단 취업규칙의 감봉 숫자는 관련되나 기간제 전용판과 적용관계 미검증 |
| 25 | terrar2:Q1R2_16 | 242 제7조 | 무관 | 기숙사 운영부서이며 방 변경 금지·허가와 무관 |
| 26 | terrar2:Q2R2_33 | 163 제28조 | 무관 | 사고 긴급대처이며 규정 간 적용순서와 무관 |
| 27 | qr4:Q1R4_15 | 376 제15조 | 무관 | 전공 필수과목이며 재수강 시 기존학점 처리와 무관 |
| 28 | qr4:Q2R4_24 | 434 제23조 | 무관 | 보안 패치 설치이며 로그인 비밀번호 오류횟수와 무관 |
| 29 | terrar4:Q1R4_22 | 489 제29조 | 무관 | 선거운동원 등록이며 학생총회 공고기한과 무관 |
| 30 | astrar4:Q1R4_36 | 246 제4조 | 무관 | 관생수칙 제정 위임이며 입사 대기순번과 무관 |

## 11. 모델 계수와 산출물

| 특징 | mean | scale | weight |
|---|---:|---:|---:|
| bm25_full | 0.288386366968 | 0.243897890213 | 0.147468741058 |
| bm25_full_z | -6.861164038e-17 | 0.995818572871 | 0.566720835203 |
| bm25_full_rank | 0.815573871288 | 0.172949158622 | -0.0668242916767 |
| dense_full | -0.0516083953672 | 0.0251411277636 | 0.28763806526 |
| dense_full_z | 4.24385022924e-16 | 1 | 0.434798917877 |
| dense_full_rank | 0.815573871288 | 0.172949158622 | -0.235135391809 |
| dense_rocchio | -0.0603233230938 | 0.0241300391277 | 0.326769603247 |
| bm25_keys_max | 0.433783537685 | 0.360811783945 | 0.139343937314 |
| bm25_keys_mean | 0.206279731712 | 0.221021977916 | -0.0753371661733 |
| dense_keys_max | -0.0516083953672 | 0.0251411277636 | 0.28763806526 |
| dense_keys_mean | -0.0516083953672 | 0.0251411277636 | 0.28763806526 |
| bm25_votes | 0.102326478518 | 0.237227260593 | -0.411118861292 |
| dense_votes | 0.113946397047 | 0.296653365195 | -0.671329729354 |
| coverage | 0.365048399386 | 0.327974029906 | 0.399860807965 |
| rrf | 0.500935776074 | 0.143543308797 | 1.36488665594 |
| n_keys | 0.445925613866 | 0.0870726596218 | 0.0281044066959 |

조문 intercept: `-8.949213834072811`. 규정 보정: `{"mean": [0.012532943026659402], "scale": [0.07617281659579016], "weights": [0.9235406770576935], "intercept": -5.285845682912015}`. 정확한 부동소수 값은 src/jev-model.json을 따른다.

산출물 루트: `/Users/bueno/Documents/Codex/jev-mcp-artifacts-t10z-20261130`. 주요 파일은 다음과 같다.

- comparison-summary.json / comparison-changes.json: 전 조건 수치·개선/악화와 반환 규정.
- final-proof.json: 건수·응답 동일성·입력733파일×4·코드 해시 대사.
- oof/mcp-summary.json / manifest.json: 최종 MCP 교차검증142호출과 정답 규정 분리.
- train-report.json / rebuild-command/build-summary.json: 학습·교차검증·재현 명령 실측.
- http-{baseline,disabled,articles,full}.json: 실서버45개 원응답·지연·RSS·시작시각.
- relevance-review30.json / error-types.json: 추가 조문 검토와 t11d 오답분류 대조.
- fallback-validation.json / test-deadline.log / refresh-fingerprint.json: 실패·시간제한·메타데이터 갱신 재현.
- npm-test-final.log, run-comparison.py, run.py, run-all.py, http-measure.cjs: 실제 실행 기록·재현 스크립트.

주요 원응답·증거는 로컬에 두며 PR에는 코드·모델·요약 보고만 실었다. 새 성능 튜닝이나 운영 배포 없이 실험 완료했다.

# JEV MCP 비교 실험 (2026-11-30)

기준 main `ce1f52f` 위에 PR #55 (`a69b79d`)의 한국어 JEV 파생 검색기를 이식했다. 기본 꺼짐이며 `DONGGUK_MCP_JEV=articles`(A) 또는 `full`(B) 하나로 켠다. 나머지 값은 꺼짐이다. 모델 경로는 `DONGGUK_MCP_JEV_MODEL=/path/model.json`으로 지정할 수 있고 생략 시 동봉 모델을 쓴다. 의미검색이 꺼져 있거나 과거 판본·인증 조회이면 기존 경로를 사용한다. 기본 순위 방식 hybrid, 이름 사전, 로컬 e5 설정은 바꾸지 않는다. 모델은 법적 관련성이나 해석 확신도가 아니다.

## 연결 경계

JEV의 single 조건을 사전 선택했다. 전체 질문 벡터는 semantic.js의 기존 큐·캐시에서 재사용한다. corpus IDF로 고른 텍스트 키와 Rocchio 벡터의 후보를 16개 특징 및 로지스틱 회귀로 순위화한다. 추가 키 임베딩은 없다. 규정 점수는 최고 조문 확률, 규정 확률 보정은 별도로 보존한다.

B에서는 `questionSemantics`가 비동기 결과를 준비하고 `candidatesFromIndex`와 `focusWithinRule`이 기존 낱말 후보의 점수에만 연결한다. dense-only 후보는 넣지 않고 상위3 중 누락 건수만 기록한다. A에서는 최종 baseline 답을 먼저 만든다. 두 변형 모두 각 기존 규정의 JEV 최고 조문 하나를 선택해 별도 추가 근거로 붙인다(최대 3개, 본문 3,000자). A의 규정 순서·기존 발췌·기존 표시문은 그대로다. 추가 근거는 `data.jevEvidence.additionalRules`와 표시문 끝에 같은 출처로 기록한다. 메모리에 보관한 이번 응답의 원문/판본만 사용해 추가 원문 조회가 없다. 명시한 max_rules/max_sections/max_chars/terms/law_id·조문/별표 선택자·과거 판본은 건너뛴다. 기존 hybrid의 캠퍼스/기관 판 선택, 제목 검색, 키워드 질문 보존, 원문 판본 확인, 발췌 길이 제한, 추가 근거·fallback 경로를 거친 최종 `lookup_dongguk_rule` 응답을 비교한다. JEV 경로에서는 서로 척도가 다른 확률과 단어 점수로 한 규정을 확정하지 않도록 dominant를 끈다. 명시한 규정 검색은 기존 제목 경로를 우선한다.

CPU 검색은 worker thread에서 실행한다. 프로세스당 동시 JEV 1개, 대기열 없음, 총 2초 제한(준비·임베딩 포함)이다. 바쁜 상태, 모델 없음/잘못된 계수, fingerprint·색인 불일치, worker 실패, 시간 초과에는 원래 검색 결과를 사용한다. 실패한 worker를 종료하고 30초 뒤 재시도한다. 단어 빈도 캐시는 최대 256개다. worker에는 모델 런타임을 올리지 않는다. 꺼진 상태에서는 runtime 모듈도 읽지 않는다.

## 학습과 고정 입력

기존 #55의 계수는 corpus·벡터·소스 fingerprint가 다르므로 그대로 활성화하지 않았다. 같은 알고리즘/C=1로 저장소 공개 train46/dev25만 다시 학습했다. 새 개발 r1/r2/r4·339 추가 문항으로 학습하지 않았고 r3/r5는 열지 않았다. 정답 규정 연결요소별 5-fold, 규정 확률은 내부 3-fold OOF로 보정한다. 71 전체로 학습한 최종 모델의 71 MCP 결과는 학습 내 결과이며 효과 근거가 아니다.

- corpus SHA256: `830b69968e8f212450a9f152b890d6c78a4724d56d4b0a4e9b41caa18bdbd227`
- handoff manifest SHA256: `dbc6d1faa9b83f08e80784b1ff53b7b76708ebc0e5f20266230b0b452ae219e7`
- vector: `semantic-v1.fd7d662bb55c82f6d45f102866bc8e8837b046fdf7ac5658830c217a34de5def.bin`
- 출처: PR #55 및 Javad Dogani JEV `13ae4cc`; MIT 고지 [JEV-LICENSE](JEV-LICENSE).
- 모델: `src/jev-model.json`; corpus/벡터/jev.js/lookup.js/aliases.js fingerprint를 검증한다. 데이터 세대가 달라지면 재학습 전까지 fallback한다.

재현(로컬 runtime/model은 사전 설치되어 있어야 하며 다운로드하지 않음):

```sh
node scripts/collect-jev-evidence.js --corpus-dir /path/to/public --vector-dir /path/to/public --key-encoding single --output /tmp/jev-evidence.json
uv run --with numpy --with scikit-learn python scripts/evaluate-jev.py --evidence /tmp/jev-evidence.json --output /tmp/jev-report.json
# report.model에 report.metadata의 corpusHash/vectorHash/sources/keyEncoding 및 evidence SHA를 붙여 jev-model.json으로 저장.
DONGGUK_MCP_JEV=articles DONGGUK_MCP_PORT=3874 node src/index.js --http
```

개발 정확도는 H1 표준 오프라인 하네스에서, 속도는 시계 가속 없이 127.0.0.1:3874 실제 HTTP MCP 서버에서 측정한다. 상세 수치·상실/회복 문항·한계는 후속 결과 문서에 기록한다. main 병합·릴리스·배포는 범위 밖이다.

## 평가 담당자의 다른 캐시에서 재생성

```sh
DONGGUK_MCP_SEMANTIC_RUNTIME=/path/to/runtime DONGGUK_MCP_SEMANTIC_MODEL_DIR=/path/to/models uv run --offline --with numpy --with scikit-learn python scripts/build-jev-model.py --cache /path/to/public --output-dir /new/local/output
DONGGUK_MCP_JEV=articles DONGGUK_MCP_JEV_MODEL=/new/local/output/model.json node src/index.js --http --port 3864
```

`--cache`는 corpus/semantic 폴더가 있는 public 디렉터리다. 입력 문항은 저장소 train46/dev25에 고정되어 다른 파일을 받지 않는다. Python 패키지·로컬 e5가 사전 설치되어 있어야 하며 offline 실행은 내려받지 않는다. 출력 폴더를 덮어쓰지 않는다. 모델, evidence, report, build-summary.json(실제 학습 초·모델 크기·SHA)을 저장한다. evidence/report는 로컬 검증용이며 저장소에 커밋하지 않는다. 계수는 문항/규정 ID를 포함하지 않고 학습 파일 해시·출처만 갖는다.

개발 모델은 corpus/벡터/특징 소스가 모두 일치할 때만 적용된다. 운영 캐시 벡터 2aa4585a…는 개발 벡터 fd7d662b…와 달라 동봉 모델이 거절된다. **지문만 갱신하는 우회는 제공하지 않는다.** 평가 담당자가 평가 캐시 사본과 같은 공개71문항으로 재생성한 모델을 경로 환경변수로 지정해야 한다. 그러므로 개발 수치와 평가 수치는 입력 corpus뿐 아니라 모델 계수도 다를 수 있다. 평가 문항을 학습에 쓰지 않으며 평가 결과를 보고 재조정하지 않는다.

응답 `data.search.jev`의 mode/applied/reason/addedArticles/addedChars를 확인한다. applied=true, addedArticles=0은 모델은 사용했으나 추가할 새 조문이 없음을 뜻한다. 오류·시간 초과는 적용 false와 거절 코드로 표시하고 본래 답은 보존한다. 꺼진 상태에는 이 필드도 없다.

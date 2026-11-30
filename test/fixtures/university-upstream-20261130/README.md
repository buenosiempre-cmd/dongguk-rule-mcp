# 공개 규정 수집기 회귀 자료 (2026-11-30)

- `sogang.json`: [서강 규정집](https://www.sogang.ac.kr/ko/regulation/home)의 공개 `searchRuleData` API에서 받은 7개 규정의 pkid·title·content만 보관했습니다. 전각 조 번호, 【제목】, 제목 없는 조문, 기존 ASCII 대조, 중복 번호의 안전한 미변환을 검증합니다. API의 작성자 등 부가 필드는 포함하지 않습니다.
- `khu-empty-title.html`: [경희학원 정관 48/2063](https://rule.khu.ac.kr/lmxsrv/law/lawFullView.do?SEQ=48&SEQ_HISTORY=2063)의 빈 lawname과 첫 2개 조문 블록을 발췌했습니다. 조문 연혁 링크에 있는 규정·연혁 식별자는 보완 근거로 사용합니다.
- `khu-search.html`: 같은 규정의 공식 `searchEngineTotal.do` 검색 결과 행을 발췌했습니다. 시험용 전체 건수만 1로 줄였으며, `.sub_tit` 규정명과 `.tit` 조문명·본문 발췌를 구분합니다.
- 그 밖의 참조·별표·오류·학사 보충 사례는 `test-university-upstream.js`의 합성 자료입니다. 실제 이용자 질문·사용 로그·세션 자료는 없습니다. 네트워크를 쓰지 않습니다.

이 자료는 수집·파싱 회귀 검증용이며 현행성·법적 적용성을 판정하는 기준이 아닙니다.

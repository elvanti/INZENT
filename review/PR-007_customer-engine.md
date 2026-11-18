# PR #7 feat/TASK-042-customer-engine 검수 (code-reviewer, 2026-11-18)

**결과: PASS (엔진 한정). TASK-042 완료로 기록하면 안 된다.**

## 차단 이슈
없음. 접근 판정은 기본 거부(다른 테넌트·미배정 assistant·알 수 없는 role 은 false), 복호화는 등록자만(D-024). RLS `owner_scope`(schema.md §7)와 일치.

## 비차단 이슈 (UI 연결 전 수정 권장)
1. [validate.ts / normalize.ts:55] 생년월일 범위 검사 없음. 실측: `2999-01-01` 통과, `0000-01-01` 은 `normalizeDate` 가 `"0-01-01"` 로 돌려줘 통과(연도 미패딩). DB date 컬럼에 저장 시 오류 또는 쓰레기값. 1900-01-01 ~ 오늘 범위 검사와 연도 4자리 확인 권장(normalizeDate 는 coverage-analysis 소유 → 호출 쪽에서 막는 편이 안전).
2. [normalize.ts:22 normalizePhone] 전각 숫자 `０１０…` 는 `\D` 제거로 빈 문자열 → null 반환, 오류 없이 연락처가 사라진다. 입력 전 NFKC 정규화 권장. `0082 10…` 은 14자리로 형식 오류 처리(손상은 아님).
3. [마스킹 경로] `buildCustomerOverview` 는 주민번호를 항상 마스킹, 병력은 권한 없으면 locked, owner·admin 은 연락처 마스킹 — 이 경로엔 빠짐 없음. 다만 `searchCustomers`·`findDuplicatesOf` 는 `Customer` 원본(rrnEnc·medicalNoteEnc·전체 전화번호 포함)을 그대로 돌려주고, 목록용 마스킹된 투영(`toCustomerListItem` 류)이 없다. 목록 화면 작성자가 `maskPhone` 을 잊으면 owner·admin 에게 전체 번호가 나간다. 또 owner·admin 이 마스킹된 번호의 가운데 자리를 검색어로 넣으면 `matchesCustomer` 가 맞춰 준다(역추론 가능). 목록 투영 함수 + viewer 인지 검색(마스킹 viewer 는 끝 4자리만 검색)을 권한다.
4. [overview.ts] `memo` 는 권한 구분 없이 owner·admin 에게 노출. 메모에 민감정보가 적힐 수 있어 의도 확인 필요.
5. [import.ts] 상한 검사가 빈 행도 센다. 엑셀 날짜 직렬값(숫자 셀)은 생년월일 오류로 처리됨 — 호출자(브라우저 파서)가 문자열로 변환해야 한다는 계약을 README 에 명시하면 좋다.
6. [scope] 브랜치명이 TASK-042 이나 done_when("모바일 뷰포트 등록→검색→수정 E2E")은 미충족. PR 본문도 인정. tasks.md 상태를 바꾸지 말 것. coverage-analysis/dates.js 를 import 하므로 "다른 엔진 import 안 함"은 정확히는 dates 유틸 의존.
7. [공개 API] `packages/shared` 에 `customers` export 대량 추가(기존 변경 없음). `NAME_MAX_LENGTH`·관계 한글 코드·1000행 상한 등 [제안] 값은 README 에 표기됨. 관계 코드 한글 원문 확정은 architect 결정 필요.

## 경계 사례 확인(실측)
- 윤년: `deriveFromRrn('000229','1')`(1900년) → null, `'3'`(2000년) → 2000-02-29. `ageOn('2000-02-29','2023-02-28')`=22, `'2023-03-01'`=23.
- 이름: NFD 입력 → NFC 정리, NFD 이름도 `ㅎㄱ` 초성 검색 일치. 공백만/빈 값 → null·오류.
- 전화: `+82 (0)10-…` 와 `82-10-…` → 01012345678. 8자리 대표번호 마스킹 `1588-1234`, 10자리 `010-***-4567`.
- 엑셀: 13자리 주민번호 → 앞6+뒤1만 남고 뒤 6자리는 리포트에 없음. 12자리는 행 오류, 오류 메시지에 셀 값 미포함.

## 변이 검증 (모두 잡음)
테넌트 비교 제거, 등록자 비교를 true 로, 병력 locked 가드 제거, 연락처 마스킹 가드 제거, 마스킹 자릿수 변경, 성별 판정 반전, dedup 연락처 조건 제거, 주민번호 뒤1 슬라이스 확대 → 각각 1~5개 테스트 실패. (대조: 무변이 50/50 통과)

## 검증 (실행)
- `vitest run packages/shared`: 164/164 통과(고객 테스트 50개). `eslint packages/shared`: 오류 없음. `tsc --noEmit`(packages/shared): 오류 없음.
- 미검증: 루트 전체 `pnpm test`/format:check(작성자 보고에 환경 타임아웃 3건; #10 이 다루는 문제).

## 사용자 결정
- 없음(병합 판단은 osqtr). 참고: 관계 코드·수정 권한(owner·admin 열람만)·1000행 상한 등 [제안] 값 확정은 architect/TASK-013 에서.

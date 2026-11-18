# PR #21 feat/claim-prefill — 고객 자동 채움 엔진(F09) 검수 (2026-11-18, code-reviewer)

결과: **PASS** (차단 없음, 비차단 4건, 사용자 확인 1건)
대상: packages/shared/src/claim-prefill/{context,parties}.ts, time/kst.ts, test/claim-prefill.test.ts, test/poc/claim-prefill. 기준: schema claim_party·customer_relation("customer 기준 related는 ~이다"), 템플릿 contextKeys(insured_is_minor), 민법 제4조.

## 차단
없음.

## 비차단
- N1. 생년월일이 없거나 미래, 사고일 형식 불량(예 `2026-03-14T10:00`), 사고일이 생일 이전이면 `{}`를 돌려 `insured_is_minor`가 정해지지 않는다(실행 확인). 템플릿은 `eq true`라 값 없음 = 친권자 비필수로 평가된다. 설계상 "사용자가 직접 고르게"이나 위자드(TASK-063)가 미정 상태를 알리지 않으면 미성년 청구에서 법정대리인 서명이 조용히 빠진다. 반환 타입에 "unknown" 사유를 노출하거나 README에 호출자 의무를 명시 권장.
- N2. 친권자 판정은 피보험자 기준 관계코드 '부'·'모'로만 후보를 만들고(방향은 schema와 일치), '부모'만 있거나 복수 후보면 `ambiguous_guardian`, 없으면 `not_found`로 직접 선택을 요구한다. 관계(부·모) ≠ 친권자(이혼 후 단독 친권, 후견인, 조부모)이므로 초안일 뿐이라는 점을 UI가 확인시켜야 한다. 엔진 자체는 안전 방향(자동 확정하지 않음).
- N3. 병합 테스트에서 "동일 행 보존"(`e.sameAsRole !== null` 분기) 변이가 살아남았다. 해당 분기가 없어도 다음 customerId 불일치 분기가 충돌로 알려 주고 덮어쓰지는 않아서 동작 차이가 작다. 직접 단언 테스트 1건 추가 권장.
- N4. `kst.ts`, `time-kst.test.ts`가 #20과 동일 내용으로 중복 추가됨.

## 사용자 확인(비차단)
- 미성년 기준일이 **사고일**(없으면 오늘)이다. 사고 당시 미성년이어도 청구·서명 시점에 성년이면 본인이 서명할 수 있고, 반대로 사고 당시 성년이라도 서명 시점 미성년은 없다. 법정대리인 서명 필요 기준이 "서명(청구) 시점"인지 "사고 시점"인지 법률 확인이 필요하다. 추천: 서명일 기준을 기본으로 하고(`accidentDate` 인자는 유지) 법률 확인 후 확정. 병합은 막지 않는다.

## 스펙 충족·경계 (실행 확인)
- 만 나이: 생일 전날 18, 생일 당일 19. 2008-02-29생은 2027-02-28에 18, 2027-03-01에 19(평년 3월 1일에 성년, 민법 기간 계산과 일치), 2028-02-29에 20. now 기본값은 한국 날짜 기준(UTC 14:59:59 → 직전 날짜, 15:00 → 다음 날짜) 확인.
- 기존 값 보존: 직접 입력 행은 그대로 + customerId 충돌만 보고(`rrnEncFromCustomerId` 복사 안 됨), 같은 고객 행은 빈 칸만 채우고 다른 값은 conflict(전화번호는 숫자만 비교), 다른 고객 행 보존, "동일" 행 보존, 완전히 빈(공백 포함) 행만 교체. 입력 배열은 복사해서 변이하지 않음.
- 삭제·타 테넌트 고객 제외, 피보험자 부적격 시 `bad_insured`. 주민번호 평문 미취급(복사 대상 고객 ID만).

## 검증(실행)
- worktree `scratchpad/pr21`: claim-prefill + time-kst 27 passed. `vitest run packages/shared` 5 files 141 passed. `tsc --noEmit`(shared) 0, `eslint packages/shared` 0. PoC 빌드·smoke 미검증.
- 변이(원복함): 생일 비교 `<`→`<=` 4건 실패, 기준 나이 19→18 1건, `<`→`<=` 2건, 덮어쓰기 방지 제거 1건, 같은 고객 가드 제거 2건, 테넌트 검사 제거 1건, 삭제 검사 제거 2건 → 검출. 동일 행 보존 변이만 생존(N3).

## shared 경계
R2 위반 없음, 표현 코드 없음. 공개 API 추가(claim-prefill export), index.ts 1줄 추가(충돌은 판정 제외). PoC는 test/poc 하위.

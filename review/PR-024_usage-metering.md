# PR #24 feat/usage-metering (S04 사용량 계량) — code-reviewer

판정: **PASS** (차단 0 / 비차단 5 / 사용자 결정 2). 기준 커밋 6aa98a4, 검수일 2026-11-18.

## 검증
- `packages/shared` vitest 136 passed, `tsc --noEmit` exit 0, `eslint .` 오류 없음.
- 변이: period를 UTC 월로 변경(실패 1), 환불을 사용에 합산(실패 1), 멱등 분기 제거(실패 2), 부가세 floor→round(실패 1)은 잡힘. **생존 변이**: 환불 병합의 `delivered.tenantId === r.tenantId` 제거 → 테스트 전부 통과(미검증 분기).
- 직접 탐침(임시 테스트, 삭제함): 소수 수량 경계(123456789.123, 999999999.999) 정상 변환. 경계 시각 `2026-11-30T15:00Z`→period 12-01, `14:59:59Z`→11-01로 KST 월 경계 정확.

## 스펙 대조 (schema §3-8 usage_record, §5)
- qty numeric(12,3)·0 금지, cost numeric(10,2), period 월 1일, 키 유일: records.ts:35-46,54-90. 일치.
- 월 경계는 KST: records.ts:49-52 (kstDate). 발생 시각은 UTC ISO 정규화.
- 환불 이중 차감: 키 `fax-refund:<접수번호>`가 접수당 1건이고 장수 ≤ 전달 장수일 때만 허용(records.ts:227-242). 같은 환불 재시도는 skip, 다른 장수는 conflict. 이중 차감 없음.
- 집계는 테넌트·월 필터(aggregate.ts:30), 1/1000 정수 연산. 한도는 정수 밀리 단위 비교, 정확히 한도면 over 아님·warn 참(aggregate.ts:98-107).
- R2: 순수 함수, 표현 계층 없음. `codes.ts` USAGE_KINDS 재사용. index 1줄 추가.

## 이슈
비차단 (수정 권장, 병합 전 또는 TASK-080에서)
1. **빈 ID 키 충돌** records.ts:107,152,186. `receiptNo`·`dispatchId`·`jobId`가 빈 문자열/공백이면 키가 `fax:`·`msg:`·`ocr:`로 같아져 서로 다른 이벤트가 같은 내용이면 조용히 skip. 탐침으로 확인(`fax:`, refId `""`). 개선: 각 생성기에서 trim 후 빈 값 거부(`missing_key`). `refId`는 schema가 uuid인데 형식 검사도 없음.
2. **환불 period를 병합이 검증하지 않음** records.ts:227-242. 탐침: 11월 전달(fax:X)에 12월 deliveredAt으로 만든 환불이 `added`로 통과(period 12-01 vs 11-01). "환불은 원래 전달 월"이 호출자의 올바른 인자에만 의존. 개선: 환불 병합 시 `r.period === delivered.period` 확인(불일치는 새 reason으로 conflict).
3. 환불 병합이 같은 묶음 안에서 순서 의존(환불이 전달보다 앞이면 orphan). 정렬 보장 또는 문서화.
4. aggregate.ts:128-163 청구서 입력 검증 없음: `monthlyPriceKrw`가 음수·소수여도 통과(탐침: -100 → vat -10). 단가 `Math.round(price*100)`은 부동소수(1.005 등). 개선: 정수 원·0 이상 검증, 단가도 numeric 규칙 적용.
5. resolveUsageLimits(aggregate.ts:66-80): 잘못된 값은 `invalid`로 알리되 한도 미설정=무제한으로 열려 있다(fail-open). 호출자가 `invalid`를 무시하면 무제한. 사용자 결정 1과 묶어 정책 확정 필요.
- 참고(저자도 인지): 한도 0이면 사용 0에도 warn, 테넌트 필터 변이 미검증.

## 키 충돌·테넌트
- `fax:`·`msg:`·`ocr:` 키는 DB가 전역 유일이라 서로 다른 테넌트가 같은 접수번호를 쓰면 병합이 `different_content`로 충돌 보고(저장 안 함). 데이터 섞임은 없으나 정상 이벤트가 거부된다. 저장 키는 테넌트 포함(records.ts:166). 벤더 계정을 테넌트 간 공유하면 현실화.

## 사용자 결정 (제목 [N6 전 무제한 규칙])
1. N6 잔여(사용량 과금) 미결 동안 `included`·`overage_price_krw`가 비면 "한도 없음 = 무제한, 초과 청구 0원"으로 동작(한도 점검·청구서 동일 규칙, 일관성 확인함). 선택지: (A) 이 규칙 유지, 계량은 원가 분석 전용(D-001b와 일치). (B) 한도 없음 = 차단(fail-closed). (C) 요금제 시드에 임시 한도를 넣음. 추천 A — 사용량 과금 여부가 미결이고 한도 점검이 사용자 차단으로 이어지지 않아야 함. 단 invoice는 N6 결정 전까지 draft로만 쓰고 발행 금지를 TASK-080/082에 명시. 비차단 5의 fail-open은 `invalid` 발생 시 로그·알림 의무로 보완.
2. 팩스 멱등 키가 테넌트 간에 겹칠 가능성: 선택지 (A) schema 유지(`fax:<번호>`), 벤더 계정 공유 시 문제 → (B) 키를 `fax:<tenant>:<번호>`로 schema 개정(§5 문구 수정). 추천 B(저장 키와 일관, 비용 낮음). 부가 확인: GB=10^9, 부가세 원 미만 버림은 세무 확인 후 확정.
- 사실: index.ts 1줄, kst.ts 동일 해시.

# 사용량 계량 엔진 설계 (S04)

상태: 자동 진행 규칙에 따라 추천안 채택(2026-11-18) · 브랜치 `feat/usage-metering`

## 의도
원가 분석용 사용량 계량(scope S04, D-001b: 계량은 과금 결정과 무관하게 유지)과 요금제 한도 적용을 순수 함수로 만든다. `plan/schema.md` §3-8 `app.usage_record`(append-only, `qty numeric(12,3) <> 0`, 음수 = 환불, `period` = 해당 월 1일, `idempotency_key` 유일), `ref.plan.included`·`overage_price_krw`(N6 미결이라 비어 있음), `subscription.limits_override`, §5 "fax delivered 확정 시 usage_record(fax_page, page_count), 실패 환불은 음수 행, 멱등 키 fax:<vendor_receipt_no>".

## 목표
1. 계량 행 검증·생성: 6종(`fax_page, sms, lms, alimtalk, storage_gb_day, ocr_page`), 수량(0 아님, 소수 3자리까지, numeric(12,3) 범위), 원가(numeric(10,2)), `period` = 발생 시각의 **한국 시간** 기준 월 1일, 멱등 키 필수.
2. 이벤트별 생성기: 팩스 전달(장수, `fax:<접수번호>`), 팩스 환불(음수, `fax-refund:<접수번호>`, period는 원래 전달 시각 기준, 전달 없는 환불 거부), 문자·알림톡 발송(`msg:<발송 ID>`), 저장 용량 일 계량(바이트 → GB·일, `storage:<테넌트>:<YYYY-MM-DD>` — DB 키가 전역 유일이라 테넌트 포함), OCR(`ocr:<작업 ID>`).
3. 멱등 병합: 같은 키 + 같은 내용 → 건너뜀, 같은 키 + 다른 내용 → 충돌.
4. 월 집계: 종류별 사용·환불·순사용량, 원가 합계(원 단위), 소수 오차 없는 정수(1/1000) 연산.
5. 한도 점검: `plan.included`에 `limits_override`를 덮어쓴 한도, 종류별 사용·남음·초과·80% 경고, 한도 없음 = 무제한. 좌석 한도.
6. 청구서 초안: `invoice.lines` 모양(`kind, included, used, overage, amount`), 부가세 10%(원 미만 버림 [제안]). 사용량 과금(N6) 결정 전에는 단가가 없어 0원.

## 비목표
DB 저장·잡·PG 결제, 요금 금액 결정(N6), 저장 용량 측정 자체.

## 반목표
- 같은 이벤트가 두 번 계량되는 것(멱등 키 누락·충돌 무시).
- 부동소수 오차로 합계가 틀리는 것(0.1+0.2).
- 한도 정보가 없는데 "한도 초과"로 막는 것, 반대로 한도가 있는데 무시하는 것.

## 결정 (추천안 자동 채택)
- GB = 10^9 바이트(GiB 아님) [제안], 저장 계량은 하루 1행.
- 월 경계는 한국 시간(같은 순간이 UTC로는 전달 말일이어도 한국 날짜 기준 월).
- 부가세는 공급가액 × 10% 원 미만 버림 [제안].

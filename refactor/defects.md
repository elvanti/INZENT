# R03c 결함 처리 방침

> 작성: Master, 2026-11-20. 근거 문서: review/R03b_recheck.md, review/R02b-A_review.md, review/R02b-B_review.md, review/R03a_review.md
> 구분: **오픈 전**(P6 오픈 게이트 전에 해소) / **오픈 후**(P2·P3 또는 별도 TASK) / **격리**(incubating, D-040 승격 조건)

## 1. 오픈 전

| ID | 결함 | 위치 | 처리 | TASK |
|---|---|---|---|---|
| A-5 ✅ R03d | 공개 서명 제출이 토큰·상태를 확인하기 전에 객체를 저장한다. 그래서 임의 토큰으로 익명 쓰기가 가능하다(요청당 약 750KB, 정리 잡 없음) | apps/api signing `publicSignSubmit` | put 전에 토큰 존재와 opened·verified 상태를 DB에서 확인한다. 특성화 테스트의 A-5 고정 단언을 "put 0회"로 바꾼다 | R03d |
| B-1(1차) ✅ R03e | registerClaimDocuments가 2번째 tx에서 실패해도(404·400·409) DEK 행이 남는다 | apps/api sensitive index.ts:400-402 | 제안 1: 청구·대상 검증을 DEK 삽입 앞으로 옮긴다(tx 수·순서 불변). 404·400 경로는 완전히 막힌다. 409는 경쟁 구간이 남는다 | R03e |
| R03a-1 | 미래 시각 동의 기록을 정정할 수단이 없다 | consents | 정정 CLI와 runbook | R66 |

## 2. 사용자 결정 대기

| ID | 결함 | 추천 |
|---|---|---|
| 감사 기준 | A-3 서명 링크 회수, A-6 관계·첨부 삭제, B-4 TOTP 확인 실패에 audit이 없다. B-2는 download 404인데도 audit을 남긴다 | 생성·삭제·권한·서명·민감 열람·인증 실패는 기록한다. 순서 변경·단순 수정·상태 전이는 기록하지 않는다. 일어나지 않은 동작은 기록하지 않거나 `outcome`을 표시한다. action_code 마이그레이션과 함께 오픈 전에 적용한다 |
| A-4 | 링크를 회수해도 청구가 awaiting_signature로 남는다 | 의도 확인이 필요하다 |

## 3. 오픈 후

| ID | 결함 | 처리 |
|---|---|---|
| B-1(근본) | DEK 삽입과 청구 검증이 원자적이지 않다 | 제안 2(DEK 삽입을 crypto tx로 옮김)는 R9 풀 경계와 bz_crypto 권한을 바꾼다. architect 결정과 반박 검토 후 P3에서 처리한다 |
| A-1·A-2 | 없는 청구를 목록으로 조회하면 404 대신 200 빈 목록이 온다 | P3 claim-files·signing 모듈 정리 때 404로 통일한다 |
| R03d-R1 | 확인된 링크 보유자가 실패 제출(역할 혼합·잘못된 wrap)을 반복하면 매번 고아 객체가 생긴다(상한 없음) | 사전 검사에서 roles를 받아 put 전에 역할을 검증하고, 고아 객체 정리 잡을 만든다(P4 jobs CLI와 묶음) |
| R03e-T | owner·admin이 남의 청구에 요청하면 404에 DEK 0인데, 이를 고정하는 테스트가 없다. 성공 테스트에 bad_target이 섞여 순서 의존이 생긴다 | 테스트 1건을 추가하고 분리한다(P3 sensitive 정리 전) |
| R03a-2 | 다중 인스턴스 사이 시계 오차 | R67 NTP 전제 |
| R03a-3 | OrganizationPage `me ?? ''` 일시 노출 | P3 front 정리(R39) |
| #16 N1·N3 | DEK 폐기 테스트 없음, createMemoryKeystore가 주 진입점에서 export된다 | P2 |

## 4. 격리(incubating, 앱 미연결)

#12 schedule AGE_RE, #14 messaging 야간 광고·(광고) 표기, #15 silson, #25 retention legal hold, #6 render safeSrc, #9 insurer-portal http 링크. 모두 앱 src import가 0이다. D-040에 따라 `incubating/`으로 격리하고, 처음 앱에 연결하는 TASK에서 고친 뒤 승격한다(차단 이슈 0이 승격 조건).

## 5. 결함 아님(리뷰 판정)

B-3 logout(auth_session revoke_reason으로 추적), B-5 claimDocumentReady(상태 전이는 감사 대상이 아니라는 일관된 기준), A-6 중 reorder·updatePolicy.

# D053-M3a 암호 반박 검토 — 증인 재래핑(0026, D-055 보완 3)

- 검토자: code-reviewer(별도 워커, 코드 수정 없음) / 2026-11-24
- 대상: worktree `agent-a4c7584647eaaee04`, 커밋 b957391(origin/main 35c870d 위), `git diff 35c870d b957391`
- 기준: `code/D053-M3a.md`, `plan/decisions.md` D-055 보완 3, `review/D053-M3_rereview.md`(M1·36c48bc 절 Low·Ia·Ib), `review/D053-T1-4_crypto-review.md`(H1, 승인 c·M2)
- 이전 단계의 통과 여부와 무관하게 코드와 실행 결과로만 판정했다.

## 판정: **PASS(조건부)**

차단(Critical·High) 0건, Medium 0건이다.

증인 재래핑으로 새 기기(B)가 얻는 DEK는 두 조건을 모두 만족해야 한다.
- 승인 기기 A가 이 등록에서 소지 증명(승인 c)과 함께 '열 수 없음'으로 알린 것
- 증인 C가 자기 래핑본을 가지고 있고, 사람이 C 화면에서 B 지문을 대조한 뒤 C 개인키와 증인 c로 제출한 것

등록이 rewrapping에 있다는 것은 이미 A의 사람 지문 확인(confirm)을 거쳤다는 뜻이다. 따라서 세션 탈취, `/use` dev-only 세션, 비밀번호+TOTP, assistant, 서명 링크 고객은 대상 집합을 만들 수도, 제출할 수도 없다. 남는 확대는 Low L1 하나다(A 장악 시 C에서만 열리는 키까지 넘어갈 수 있으나 C의 사람 대조가 막는다).

조건은 Low 2건(L1 한계 기록, L2 지문 불일치 감사)을 후속으로 처리하는 것이다. 머지는 막지 않는다.

## 실행 검증
| 항목 | 결과 |
|---|---|
| 회귀(`--maxWorkers=2`) | DB `m9-enroll-witness-rewrap`·`m9-enroll-skip`·`m9-enroll`·`m9-device`, API `device-enroll-witness-rewrap`·`device-enroll-skip`·`device-enrollment`·`device-revoke-pop`, `front/web/test/features/devices/**`, 교차 탐침까지 **12파일·131건 통과**, EXIT 0 |
| DB 탐침 | 임시 `back/db/test/zz-m3a-probe.test.ts`(W1~W11)와 `zz-m3a-cross.test.ts`(X1·X2·X4·X5). 실행한 뒤 삭제했다 |
| 범위 밖 변경 | 0000~0025 변경 0(0026 신규만), characterize 변경 0. 폐기 PoP 코드(`routes.ts`, `revokeChallenge`) 변경 0 |
| 확인하지 못한 것 | 실 PG 동시성(로컬 PostgreSQL 금지). 브라우저 헤드리스는 다시 돌리지 않았다(코더 보고서의 3컨텍스트 기록과 front 단위 테스트로 대신했다) |

### 탐침 결과
| # | 시나리오 | 결과 |
|---|---|---|
| W1 | `device_enroll_witness_rewrap` 위생 | DEFINER, `search_path=pg_catalog, pg_temp`, 소유자 bz_owner, PUBLIC·bz_crypto·bz_jobs·bz_operator EXECUTE 없음 |
| W2 | 취소된 지난 등록의 승인 알림으로 새 등록에서 증인 재래핑 / 취소된 등록 id로 재래핑 | `not reported unopenable by the approver in this enrollment` / `not rewrapping` |
| W3 | 지문 = 승인 기기 지문 / 다른(취소된) 등록의 새 기기 지문 | 둘 다 `fingerprint mismatch` |
| W4 | 남의 사용자(OB)가 호출 | `enrollment not found` |
| W5 | 승인 기기·새 기기를 증인으로 | `witness must be another active device` |
| W6 | 승인 기기가 알리지 않은 DEK(K2) | `not reported unopenable…`. A가 옮길 수 있는 키를 증인이 선점할 수 없다 |
| W7 | (참고, 기존 동작) bz_app이 직접 pending 새 기기 앞으로 래핑본 INSERT | 성공(0003 `submit_by_dek_owner`). M2 이후 API 게이트가 막는 기존 구조이고 0026과 무관하다 |
| W8 | 증인 재래핑 → 재시도 | `true` → `false`(멱등, 덮어쓰지 않음) |
| W9 | 재래핑 뒤 승인 기기 skip / 증인의 '열 수 없음' 알림 | skip은 `already rewrapped`. 알림은 **`true`로 기록됨**(I1) |
| W10 | 활성화와 감사 | 활성화 성공. 감사 meta `{outcome, data_key_id, enrollment_id, witness_device_key_id}`, 평문 없음 |
| W11 | 끝난 등록에 재래핑 | `not rewrapping` |
| X1·X2 | 교차 쓰레기(M3 탐침 재현): DA1 승인 시 KA, DA2 승인 시 K2 | 둘 다 `other_device`(skip 의미는 그대로) |
| X4·X5 | DA2 승인 등록에서 DA1이 K2를 증인 재래핑, KA는 승인 기기가 직접 래핑 | 재래핑 `true` → 활성화 성공. 교착이 기기 폐기 없이 풀린다 |

## 중점별 결론

### (1) 새 기기(B)가 원래 볼 수 없던 DEK를 얻는 경로
| 행위자 | 결론 |
|---|---|
| 세션 탈취 / `/use` dev-only / 비밀번호+TOTP | 증인 c는 C 공개키로 봉인된다(필드 253, scope 등록 id). C 개인키가 없으면 제출할 수 없다. 대상 집합(`approver_unopenable`)을 만들려면 A의 승인 c가 필요하다. 등록이 rewrapping이 되려면 A가 confirm(승인 c + 사람 지문)을 거쳐야 한다 → **불가** |
| XSS 1회(C) | C 장악은 C의 모든 키 장악과 같다. 그래도 B가 정상 승인된 기기가 아니면 등록이 rewrapping일 수 없다. 새 능력이 아니다 |
| XSS 1회 / 악성 승인 기기(A) | A는 S2 전권을 이미 가진다(공격자 B를 승인하고 A가 열 수 있는 키를 모두 재래핑할 수 있다). A는 모든 DEK를 거짓으로 '열 수 없음'이라 알려 C의 증인 목록을 부풀릴 수 있다. 하지만 C가 열 수 있는 키는 대개 A도 열 수 있으므로 새로 얻는 것이 없다. 새로 넘어가는 것은 **C만 열 수 있는 키**(교차 쓰레기로 생긴 키)뿐이고, 그것도 C 화면의 사람 지문 대조("새 기기를 직접 들고 있을 때만")를 통과해야 한다 → **L1** |
| assistant | 다른 user다. 모든 DEFINER가 `device_ctx_user()`·`user_id = v_user`로 막고, 0017 `data_key_wrap_check`의 pending 분기도 `d.user_id = current_user_id()`로 막는다 → 불가 |
| 서명 링크 고객 | 세션이 없다. 교차 쓰레기(원인)는 만들 수 있지만 증인 재래핑에 관여하지 못한다. 결과는 교착 해소뿐이다 |
| 대상 집합 넓히기 | `approver_unopenable`은 0025 skip(승인 c 필요)만 만든다. 표식 PK에 등록 id가 있어 지난 등록의 알림은 재사용할 수 없다(W2). 증인 측에서는 '자기 래핑본 있음'과 '자기 열 수 없음 알림 없음'을 함께 요구한다 |

### (2) 서버 공개키 바꿔치기
- 사람 대조: 증인 화면은 공개키로 **다시 계산한** 지문(`fingerprintOf`, 승인 측과 같은 함수)을 16묶음으로 보여 준다. 확인 체크 전에는 버튼이 disabled이고 `move()`도 `same`이 아니면 바로 돌아간다. 서버 fingerprint 필드는 재계산값과 다르면 `loadWitness`가 중단한다(`SERVER_FP_MISMATCH`).
- 배치마다 다시 대조: `moveOpenableKeys`는 바퀴마다 목록을 다시 받는다. `newDevice.id`가 사람이 대조한 id와 같고 공개키 재계산 지문이 대조한 지문과 같은지 확인한다. 다르면 `FingerprintMismatch`로 아무것도 보내지 않는다. 래핑에는 **방금 검사한 바로 그 `w.newDevice`** 를 쓴다(검사 객체와 사용 객체가 같다). front 테스트가 옮기는 중 공개키를 바꿔치면 POST 0건인 것을 단언한다.
- DB 대조: 본문 fingerprint(사람이 대조한 값)와 DB `public_key_sha256`을 비교한다. API 계층이 공개키를 바꿔치기한 경우의 마지막 방어다(W3). 불일치 시에는 롤백되고 감사가 남지 않는다 → **L2**.
- 래핑 문맥: 0017 `data_key_wrap_check`가 alg·pending·재래핑 중 등록을 다시 확인한다. AAD(tenant·DEK)는 crypto-core가 묶는다.

### (3) 증인 c 재사용(알림과 재래핑에 같은 c)
- c = HMAC(페퍼, `bozone/device-witness-pop/v1\0` ‖ 등록 ‖ 증인 기기 ‖ code_verified_at)이다. 등록·기기 단위로 결정적이고, 같은 증인·같은 등록 안에서 알림과 재래핑 권한을 함께 준다. 두 동작 모두 "C가 이 등록에서 C 본인으로 행동"하는 권한이고, 재래핑은 추가로 사람이 대조한 지문(본문)을 요구한다. 문맥 혼동으로 넓어지는 권한은 없다.
- 리플레이: 다른 등록 c, 승인 c, 0바이트 c, 승인 기기 세션은 API 테스트에서 403 `witness_proof_invalid`. 끝난 등록은 409다. c를 가진 자가 할 수 있는 최대치는 같은 등록 안의 알림과 재래핑이고, 재래핑은 사람이 대조한 지문(= 등록 새 기기)으로만 나간다. 증인 c가 승인·폐기 경로를 통과하지 못하는 것은 M3 탐침 A1·A2와 36c48bc 절에서 확인했고, 이번 diff로 그 경로가 바뀌지 않았다.
- 같은 DEK에 대한 모순 순서: 알림 뒤 재래핑은 거부된다(DB). 재래핑 뒤 알림은 기록된다(W9, I1).

### (4) DEFINER 위생·RLS·감사·잠금, 진행·활성화와 안전망
- 위생은 W1과 DB 테스트로 확인했다. 래핑본 INSERT는 bz_owner `internal_customer_link`(0015)를 거쳐 들어가고 `data_key_wrap_check`가 그대로 적용된다. 열람은 `own_device_wrap`(active 기기만)이라 pending B 앞 래핑본은 활성화 전까지 읽히지 않는다.
- 잠금: 세대 → 등록 FOR UPDATE는 0017 활성화, 0025 skip·증인 알림과 같은 순서다. 래핑본 FK는 KEY SHARE라 폐기의 NO KEY UPDATE와 충돌하지 않는다. 실 PG로는 확인하지 못했다(I3).
- 안전망과의 관계: 증인 재래핑 대상은 `approver_unopenable`인 키뿐이다. 그래서 A가 옮길 수 있는 키를 C가 먼저 채우는 일(T1-4 S3·M2 선점)이 생기지 않는다. A의 첫 바퀴(resumed=false)는 알림보다 앞서므로 S3 판정과 겹치지 않는다. 재래핑 뒤 A의 skip은 `already_rewrapped` → front는 moved로 세고 재래핑 재실행 → 활성화로 이어진다. 활성화와 진행이 증인 제출분을 정상 래핑본으로 세는 것은 의도대로다. `other_device_can_open` 판정(다른 기기 래핑본·증인 알림)과 충돌하지 않는다. 그 키는 새 기기 래핑본이 생겨 skip 대상에서 빠지기 때문이다.
- 감사: `device_witness_rewrap`는 새로 넣은 경우만 기록하고 meta는 id와 결과 코드뿐이다(W10).

### (5) Ia·Ib
- Ia: 두 문구(기기 키로 못 엶 + `[UNWRAP_FAILED]` 등 / 봉투 용도 불일치 + `[CONTEXT_MISMATCH]` 등)는 로컬 화면에만 표시되고 서버로 보내지 않는다(front에 오류 원격 보고 없음, grep). 실패하면 어느 쪽이든 아무것도 제출하지 않고 멈춘다. 따라서 서버나 공격자 쪽 오라클이 아니다. 코드 문자열에 키 재료나 입력값이 없다. 오류 code는 `client`로 그대로라 화면 분기에 영향이 없다.
- Ib: 서버는 증인 경로(알림·재래핑 공통 `loadWitnessEnrollment`)만 `witness_proof_invalid`를 쓰고, 폐기 PoP는 `device_proof_invalid` 그대로다. front `device_proof_invalid` 분기는 `errors.ts` 매핑(폐기용)만 남아 있고, 증인 화면은 새 코드로 분기한다(grep). characterize에 해당 단언은 없다.

### (6) 회귀
- H1 3종(폐기 PoP·T1-1·T1-2)과 M3: `device-revoke-pop`·`device-enrollment`·`device-enroll-skip`·`m9-enroll-skip` 통과. X1·X2 재현(skip 의미 유지), X4·X5로 해소 확인.

## 지적

### Critical / High / Medium
없음.

### Low
**L1. A(승인 기기) 장악 시 증인 재래핑으로 'C만 열 수 있는 키'까지 공격자 새 기기로 넘어갈 수 있다. 막는 것은 C 화면의 사람 지문 대조 하나뿐이다.**
- 근거: 0026 `device_enroll_witness_rewrap`의 대상 조건은 `approver_unopenable` 존재뿐이다. 이 알림은 A의 주장이며 서버가 검증할 수 없다.
- 시나리오: XSS가 A에서 공격자 B를 승인한다(S2). 교차 쓰레기로 A는 못 열고 C만 여는 키 k가 있다. A가 k를 skip하면 `other_device`가 되고 C의 증인 목록에 "열 수 있는 키 1개를 새 기기로 옮기기"가 뜬다. 사용자가 B를 갖고 있지 않은데도 지문을 확인했다고 체크하면 k가 B로 간다.
- 영향: S2(A 장악 = A가 여는 모든 키) 위에 C 전용 키가 더해지는 정도다. 그런 키는 교차 쓰레기로만 생기는 소수이고, UI가 "새 기기를 지금 본인이 직접 들고 있을 때만"이라고 경고한다.
- 권고: D-055 보완 3 한계에 이 확대를 한 줄로 적는다. 증인 화면에서 B의 label(공격자가 정할 수 있는 문자열)을 지문보다 덜 눈에 띄게 하거나 "기기 이름은 새 기기가 정한 값"이라고 표시하는 것을 고려한다.

**L2. 증인 재래핑의 DB 지문 불일치(`fingerprint mismatch`)는 롤백되어 감사가 남지 않는다.**
- 근거: confirm 경로는 지문 불일치를 키 바꿔치기 신호로 보고 별도 트랜잭션으로 감사한다(`enrollment.ts:592-600`, T1 L2). 증인 재래핑은 `mapRewrapError` → 409 `fingerprint_mismatch`뿐이다.
- 영향: front가 재계산 지문으로 먼저 막으므로, DB 불일치는 API 계층이 공개키를 바꿔치기했거나 클라이언트가 조작된 경우에만 생긴다. 바로 그 신호가 기록되지 않는다.
- 권고: confirm과 같은 방식으로 별도 트랜잭션 감사(`device_witness_rewrap` outcome `fingerprint_mismatch`, 또는 기존 mismatch 감사 코드)를 남긴다.

### Info
- **I1.** 증인 재래핑 뒤에도 같은 증인이 같은 DEK에 '열 수 없음'을 알릴 수 있다(W9: `true`). 0025 `device_enroll_report_unopenable`이 새 기기 래핑본을 보지 않기 때문이다. 표식만 모순되고 skip은 `already rewrapped`로 거부되므로 무해하다. 다음 마이그레이션 때 대칭 검사 추가를 권한다.
- **I2.** 증인이 넣은 래핑본의 내용은 서버가 검증할 수 없다(D-055 보완 3 한계에 기록됨). 쓰레기면 새 기기만 그 필드를 못 연다.
- **I3.** 동시성은 PGlite라 확인하지 못했다. B 폐기와 증인 재래핑이 경합하면 폐기 트리거가 래핑본을 지운 뒤 커밋된 B 앞 래핑본이 남을 수 있다. 다만 `own_device_wrap`이 active 기기만 열람하게 하므로 무해하다. 승인 기기 재래핑 제출에도 있는 기존 경합이다.
- **I4.** W7: bz_app 역할은 DB 수준에서 pending 새 기기 앞 래핑본을 직접 넣을 수 있다(0003 정책). M2 이후 API 게이트(승인 c)가 막는 기존 구조이고 0026과 무관하다. 기록만 한다.
- **I5.** 증인 c 하나로 같은 등록 안의 알림과 재래핑을 모두 할 수 있다. 설계상 의도이고(위 3), 재래핑에는 추가로 사람이 대조한 지문이 필요하다.

## 결론
- 차단 0, **PASS(조건부)**. 조건은 L1(한계 기록, 기기 이름 표시 주의)과 L2(지문 불일치 감사)를 후속으로 처리하는 것이다.
- Info는 다음 관련 변경 때 함께 처리한다.

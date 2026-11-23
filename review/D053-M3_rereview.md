# D-053 T1-4 M3 반박 검토 반영분 재검토(범위 한정, 적대적) — 0025 증인 경로·L1·L2·L3·I1·I8

- 검토자: code-reviewer(별도 워커, 코드 수정 없음) / 2026-11-24
- 대상: 브랜치 `d053-m3-review-fix`, eddeadd(origin/main) 위 cd3758a(feat) → c0f4060(반박 반영) → 6850987(docs)
- 기준: `review/D053-M3_review.md`(L1·L2·L3, I1~I8), `plan/decisions.md` D-055(+보완), `code/D053-M3.md`, `review/D053-T1-4_crypto-review.md`(H1, M2 승인 c)
- 이전 단계의 통과 여부는 보지 않았다. 스펙·코드·실행 결과로만 판정했다.

## 판정: **PASS(조건부)**

- Critical·High는 0건이다. 새 증인 경로(`GET/POST /devices/enrollments/witness`, DEFINER `device_enroll_witness_items`·`device_enroll_report_unopenable`)로 안전망(`other_device_can_open`)을 위조할 수 없다. 위조하려면 증인 기기의 개인키가 있어야 한다. 비밀번호+TOTP, 세션 탈취, `/use`로 dev만 얻은 세션, assistant, 서명 링크 고객은 모두 막힌다.
- 증인 c와 승인 c는 서로 대신 쓸 수 없다. 다른 등록, 닫힌 등록, 다른 기기 세션에서의 리플레이도 모두 거부된다(탐침 A1~A3).
- L1·L2·L3·I1·I8 반영을 확인했다. T1-4 H1 3종에 회귀가 없다. 0000~0024·characterize·`modules/sensitive`·`modules/claims` 변경은 0이다.
- 조건: **M1(교차 쓰레기 래핑본에 의한 기기 추가 교착)** 을 후속 TASK로 등록하고, D-055 한계와 front 안내에 탈출 경로를 적는다. M1은 이번 보완이 만든 회귀가 아니다. 최초 설계(cd3758a)부터 있던 공백이다. 기밀성·무결성 영향이 없고 탈출 경로도 있으므로 머지는 막지 않는다.

## 실행 검증

| 항목 | 결과 |
|---|---|
| 회귀(worktree, `--maxWorkers=2`) | `back/db/test/{m9-enroll-skip,m9-enroll,m9-device,m9-shred,invariants}`, `back/api/test/{device-enroll-skip,device-enrollment,device-revoke-pop,devices,devices-first-session}`, `front/web/test/features/devices/**` → **13파일·155건 통과**, EXIT 0 |
| DB 탐침 | 임시 `back/db/test/zz-m3re-probe.test.ts`(Q1~Q3)와 `zz-m3re-cross.test.ts`(X1~X3), PGlite·SEED_M2. 실행한 뒤 삭제했다 |
| API 탐침 | 임시 `back/api/test/zz-m3re-probe.test.ts`(`device-enroll-skip.test.ts` 복사본 마지막 케이스에 A1~A12 삽입, 실키). 실행한 뒤 삭제했다 |
| 범위 밖 변경 | `git diff eddeadd..HEAD`에서 마이그레이션은 0025만 바뀌었다. characterize·sensitive·claims 모듈 변경 0. `devices/routes.ts`(폐기 PoP) 변경 0. `enrollment.ts`에서 지워진 줄은 주석 1줄뿐이다 |
| 교체 함수 diff | 0017 `device_enroll_progress/missing/activate`, 0018 `sensitive_reentry_check`와 비교했다. 표식 조건(kind·enrollment_id)만 추가됐고 잠금·검사 순서는 같다 |
| 확인하지 못한 것 | 실 PG 동시성(로컬 PostgreSQL 금지). 잠금 순서는 코드로만 판단했다(아래 6) |
| 프로세스 | vitest 단발 실행뿐이다. 서버·브라우저는 띄우지 않았다. 임시 파일 삭제 후 `git status` 깨끗 |

### 탐침 결과
| # | 시나리오 | 결과 |
|---|---|---|
| Q1 | 증인 2함수 + skip 함수의 DEFINER 위생 | 3개 모두 `prosecdef`, `search_path=pg_catalog, pg_temp`, 소유자 bz_owner, PUBLIC·bz_crypto·bz_jobs·bz_operator EXECUTE false, bz_app만 true. 컨텍스트 없는 bz_app 호출은 `requires user context` |
| Q1 | 표 `data_key_unrecoverable` | RLS ENABLE+FORCE, 소유자 bz_owner. bz_app은 INSERT·UPDATE·DELETE 권한 없음. 다른 앱 역할은 SELECT도 없음. 정책은 `self_read`(bz_app SELECT, 본인), `internal_skip`(bz_owner ALL) 두 개뿐 |
| Q2 | code_verified 단계에서의 증인 목록·알림 | 목록 `[]`, 알림 `enrollment is not rewrapping` |
| Q2 | 승인 기기가 알리기 전의 선제 증인 | `not reported unopenable by the approver` |
| Q2 | pending 기기(DAP)·남의 기기(DB1)를 증인으로 | `witness must be another active device` |
| Q2 | 남의 사용자(OB)가 PA 등록에 알림·목록 조회 | `enrollment not found`, 목록 `[]` |
| Q2 | 승인 기기가 아닌 기기를 approver 인자로 skip | `not rewrapping by this device` |
| Q2 | 증인 알림 → skip | `other_device` → 알림 → `skipped`. skip 뒤 같은 DEK 증인 알림은 `OK`(무해, 아래 I3) |
| Q3 | 등록 취소 뒤 새 등록(L2) | 지난 등록의 승인·증인 알림은 효력이 없어 `other_device`. 증인 목록에 다시 나타남. 닫힌 등록 id로 알리면 `not rewrapping` |
| A1 | 증인 c를 `x-approver-proof`로 사용(skip·rewrap GET·activate) | 모두 403 `approver_proof_required` |
| A2 | B의 증인 c를 A(승인 기기) 세션으로 제출 | 403 `device_proof_invalid` |
| A3 | D 등록의 증인 c를 새 등록 E에 리플레이 / 닫힌 D에 제출 | 403 `device_proof_invalid` / 409 `enroll_state` |
| A4 | 세션 dev 없이 증인 GET·POST | 403 `device_required` |
| A5 | 새(pending) 기기로 `/use` | 404 `device_not_found`. 새 기기로는 증인 세션을 만들 수 없음 |
| A7 | 증인 GET 응답 키 | `enrollmentId, challenge{dataKeyId,alg,enc,wrappedDek,envelope}, items[{dataKeyId,tenantId,wrap}]`만. 본인 데이터 id와 그 기기 앞 암호문뿐이고 평문·타인 정보 없음. `cache-control: no-store` |
| A10 | 승인 기기가 알리지 않은 DEK를 증인으로 알림 | 409 `bad_data_key` |
| A10b | **B가 열 수 있는 키(x3)를 증인 c로 알림(UI 우회)** | **200 `recorded: true`**. 서버는 열 수 있는지 검증할 수 없다(I2) |
| A12 | 감사 meta 전체 | `outcome·enrollment_id·data_key_id·approver_device_key_id|witness_device_key_id·reentries·deferred`만 있음. 증명 실패 403은 DB에 닿지 않아 행이 없음. 같은 등록·같은 DEK의 `other_device` 반복은 1행(L3) |
| X1~X3 | **교차 쓰레기**: DA1은 KA를, DA2는 K2를 열 수 없음(서로 상대 것은 열 수 있음) | DA1 승인 시 KA는 `other_device`, DA2 승인 시 K2는 `other_device`(교착). DA2를 폐기한 뒤 DA1 승인 시 KA는 `skipped`(탈출) → M1 |

## 중점별 결론

### 1) 증인 경로(새 공격 표면)
- **c 분리**: 증인 c = HMAC(페퍼, `bozone/device-witness-pop/v1\0` ‖ 등록 ‖ `\0` ‖ 증인 기기 ‖ `\0` ‖ code_verified_at)이고, 승인 c는 라벨이 `device-approve-pop/v1`이다. 두 라벨 모두 `\0`으로 끝나고 uuid·시각도 `\0`으로 구분돼 접두 모호성이 없다. 대조는 `timingSafeEqual`이고 길이를 먼저 확인한다. 상호 대체·리플레이가 거부되는 것은 A1~A3과 기존 API 테스트가 확인한다.
- **위조 시도(행위자별)**:
  - 비밀번호+TOTP, 세션 탈취, XSS가 다른 기기에서 1회 일어난 경우: `/use`로 dev=C 세션은 만들 수 있다. 그러나 증인 GET은 c를 **C 공개키로** 봉인한다(`device_key where id = dev and status='active'`). C 개인키가 없으면 열 수 없다. 새 기기(pending)는 `/use`가 거부되고(A5), DB도 증인에서 제외한다.
  - 승인 기기 A의 XSS 1회: A의 승인 c와 A 세션으로 건너뛰기를 시도할 수 있다. 그러나 C에 래핑본이 있으면 C의 증인 c가 필요하다. A는 C 봉인을 열 수 없다. 단, A 장악은 이미 S2(기기 추가) 전권과 같다. A는 T1-4 H1에 따라 자기 PoP로 C를 폐기할 수도 있다. 새 능력은 아니다.
  - assistant: 다른 user다. 모든 함수가 `device_ctx_user()`와 `x.user_id = v_user`로 막는다(Q2 OB).
  - 서명 링크 고객: 세션이 없다. 쓰레기 래핑본을 만들 수는 있다. 이것이 안전망을 거꾸로 이용하는 M1이다.
  - 건너뛰기의 효과는 "새 기기가 그 DEK를 받지 않음"뿐이다. 새(공격자) 기기의 열람 범위를 늘리는 방향은 없다. 활성화에는 여전히 승인 c가 필요하다.
- **증인 GET 노출 범위**: 열린 등록의 존재, 승인 기기가 열지 못한 DEK id·tenant id, 그 기기 앞 래핑본(암호문)이다. 모두 본인 데이터이고 다른 경로(등록 조회·민감 조회)로도 얻을 수 있다. 확인할 것이 없으면 404를 낸다. 같은 사용자 세션에만 보이므로 존재 오라클 문제는 없다. MFA 신선도 게이트(approverGate)를 거친다.
- **봉인 범위**: 증인 봉투의 문맥은 승인 challenge와 같다(scope = 등록 id, 필드 255). 승인 challenge는 승인 기기에만, 증인 challenge는 승인·새 기기가 아닌 기기에만 봉인된다. 그래서 한 기기가 같은 등록에서 두 봉투를 함께 받을 수 없다. 값도 라벨로 갈린다. 실 민감 필드는 필드 유형이 달라 복호화 오라클이 되지 않는다(I1).
- **DEFINER 위생**: Q1 참고. 본문 객체는 모두 스키마를 붙여 썼다. `REVOKE … FROM PUBLIC` 뒤에 bz_app에만 GRANT한다. 소유자 블록이 bz_owner로 맞춘다.
- **감사**: 증인은 `device_rewrap_skip` outcome `witness`로 기록되고, 새로 남긴 경우에만 쓴다. meta에 평문이 없다(A12).

### 2) L1·L2·L3·I1·I8
- **L1**: 청구 values·account, 당사자, 청구 첨부를 draft 청구로 한정했다. 비-draft(awaiting_signature·signed·document_ready)는 `deferred` 수로만 남긴다. 파일이 draft와 비-draft 청구에 함께 붙어 있으면 표시하고 보류에서는 뺀다(중복 집계 없음). 전송 이후 상태는 0018과 같이 대상이 아니다. 기존 DB 테스트(CLD 표시, CLA 보류 1)로 확인했다.
- **L2**: PK가 (DEK, 기기, 등록)이고, 안전망은 같은 등록의 `witness_unopenable`만 인정한다. 다른 등록에서는 안전망이 다시 적용된다(Q3, 기존 API 테스트 E).
- **L3**: 승인·증인 알림과 `enroll_skipped` INSERT의 `ROW_COUNT`가 0이면 감사를 생략한다(A12, 기존 DB 테스트).
- **I1**: progress·missing·activate에 `kind='enroll_skipped' AND enrollment_id = e.id`가 추가됐다(diff로 확인).
- **I8**: front `skipUnrecoverable`은 막힌 키를 모으면서 모든 키를 보낸다. "앞서 N개 항목은 이미…" 안내, 다시 시도, 등록 취소 버튼이 있다. 증인 화면은 열 수 있는 키를 알리지 않는다. 증명·래핑본이 store에 남지 않는 것은 기존 front 테스트 `expectStoreClean`으로 확인했다.

### 3) 회귀
- T1-4 H1(폐기 PoP)·T1-1 H1·T1-2 H1: 관련 코드 변경 0, `device-revoke-pop`·`device-enrollment` 테스트 통과.
- characterize, 0000~0024, `modules/sensitive`, `modules/claims` 변경 0.

## 지적

### Critical / High
없음.

### Medium
**M1(조건, 비회귀). 교차 쓰레기 래핑본이 안전망과 증인 규칙을 거꾸로 이용해 기기 추가를 교착시킨다.**
- 근거: `0025:177-189`(다른 active 기기에 래핑본이 있고 증인 알림이 없으면 거부), `EnrollWitnessView`·`checkUnopenable`(열 수 있는 키는 알리지 않고 "그 기기에서 승인"으로 안내).
- 시나리오: 서명 링크 고객(0015 `sigreq_submit`은 기기별 래핑본을 검증 없이 넣음)이나 배정 assistant가 DEK k1을 A에는 정상·C에는 쓰레기로, k2를 C에는 정상·A에는 쓰레기로 만든다. 고객이 DEK를 직접 만들므로 기기마다 정상과 쓰레기를 골라 줄 수 있다.
  - A에서 승인하면 k2가 막힌다. C는 k2를 열 수 있어 증인 UI가 알리지 않는다.
  - C에서 승인하면 k1이 막힌다. A가 k1을 열 수 있기 때문이다.
  - 정직한 UI로는 어느 쪽으로도 끝낼 수 없다. M3가 풀려던 "외부 행위자가 기기 추가를 영구히 막는다"(D-055 문제 정의)가 기기 2대 이상인 사용자에게 다시 생긴다.
- 재현: 탐침 X1·X2(DB, 위 표). 실키로는 기존 API 테스트의 x3 구성(A 쓰레기·B 정상)에 그 반대 DEK 하나를 더하면 된다.
- 탈출: 한쪽 기기를 폐기하면 풀린다(X3). 그 기기만 열 수 있던 필드는 잃고 재입력 대상이 된다. 정직하지 않은 클라이언트로 A10b처럼 직접 알려도 풀린다. 어느 쪽도 현재 UI가 안내하지 않는다.
- 영향: 가용성만 해당한다(기밀성·무결성 영향 없음, 기존 기기는 계속 연다). 기존 기기 분실 시 파기 위험이 커진다.
- 권고(택1 이상, 후속 TASK):
  - (a) **증인 재래핑**: 증인 기기가 자기가 열 수 있는 키를 새 기기에 재래핑해 제출한다. 증인 c로 게이트하고, 증인 쪽에서도 사람이 새 기기 지문을 대조해야 한다. 서버가 공개키를 바꿔치기할 위험 때문이다.
  - (b) 최소한 D-055 한계에 "교차 쓰레기 시 기기 폐기로만 해소"를 적는다. 증인 화면·승인 화면의 blocked 안내에 "두 기기가 서로 다른 키를 열 수 있으면 …" 분기를 둔다.
  - 근본 원인(고객·assistant 래핑본 무검증)은 D-055가 범위 밖으로 둔 잔여 위험이다. 이 공격 경로를 그 잔여 위험 항목에 추가한다.

### Low
**L1. 재입력 표시는 등록 범위가 아니다. 등록이 취소돼도 열린 채로 남고, 취소된 등록의 `enroll_skipped`도 `sensitive_reentry_check` 허용 근거가 된다.**
- 위치: `0025:60-64`(DEK 단위 `enroll_skipped` 존재만 봄), `0025:199-239`.
- 보완으로 표식은 "그 등록 안에서만 유효"해졌는데, 재입력 표시(데이터 측 효과)는 등록 결과(done·cancelled)와 무관하게 남는다. 이전 검토 P4와 같은 현상이 이번 원칙 변경으로 비대칭이 됐다.
- 예: 단일 기기 사용자가 일시 오류로 정상 DEK를 건너뛴 뒤 등록을 취소하면, 모든 active 기기가 여전히 여는 필드에 "다시 입력" 표시가 남는다.
- 권고: 재입력 UI TASK에서 (i) 표시를 만든 등록이 done이 아니면 숨기거나 자동으로 닫는다, 또는 (ii) 현재 기기가 그 DEK를 열 수 있으면 "복구 가능"으로 닫는다. 재입력 표시에 원인 등록 id를 남길지도 함께 정한다.

### Info
- **I1.** 증인 봉투는 승인 challenge와 같은 봉인 문맥(scope 등록 id, 필드 255)을 쓴다. 두 용도의 분리는 HMAC 라벨에만 의존한다. 지금은 대체가 불가능하다(A1·A2, 한 등록에서 한 기기가 두 봉투를 함께 받지 않음). 방어 심층화로 별도 필드 유형(예: 253)을 권한다. front `openApproverChallenge`의 실패 문구 "승인 확인 값"도 증인 경로에서는 맞지 않는다.
- **I2.** 서버는 증인이 "열 수 없다"는 주장을 검증하지 않는다(A10b: 열 수 있는 키도 `recorded: true`). 보호는 정직한 클라이언트 UI에 의존한다. 악용하려면 두 번째 기기(C)의 개인키나 XSS가 필요하다. D-055 한계 문구("서버는 승인 기기의 주장을 검증할 수 없다")를 증인으로 넓혀 적길 권한다.
- **I3.** `device_enroll_report_unopenable`은 증인 기기에 그 DEK 래핑본이 있는지, 이미 `enroll_skipped`됐는지 보지 않는다(Q2: skip 뒤 알림 OK). 안전망은 래핑본을 가진 기기만 보므로 무해하다.
- **I4.** 증인 GET은 membership이 없는 테넌트의 DEK를 응답에서 조용히 뺀다(`enrollment.ts` 5-2 `roles.get`). 전부 빠지면 200 + `items: []` + challenge가 나간다. front는 `checked` 상태에서 두 목록이 모두 비어 아무 안내도 그리지 않는다(빈 화면). 안전 방향(알림 불가 → 건너뛰기 계속 거부)이다. 404 또는 "확인할 키 없음" 안내로 맞추길 권한다(이전 I6과 같은 뿌리).
- **I5.** 보류(deferred) 수는 응답·감사 meta에만 있고 DB에 상태로 남지 않는다. `enroll_skipped` 표식과 청구 상태로 다시 계산할 수 있으므로 0024 후속 L2 때 재계산하면 된다.
- **I6.** 잠금: skip·증인 알림·활성화는 모두 세대 → 등록 순서다. 폐기(0017 `device_revoke`)는 device_key 갱신 → 트리거로 등록 갱신 순서이고 세대를 잠그지 않는다. 표식 INSERT의 FK 검사(KEY SHARE)는 폐기의 NO KEY UPDATE와 충돌하지 않으므로 순환 대기가 없다고 판단했다. 실 PG로는 확인하지 못했다. 40P01이 나도 기존 503 재시도로 흡수된다.
- **I7.** 증인 증명은 본문(`proof`)으로, 승인 증명은 헤더로 받는다. 본문 로깅이 금지돼 있고(`logging.ts`) 폐기 PoP와 같은 방식이라 문제는 없다. front도 `track:false`로만 보낸다.

## 결론
- 차단 0, **PASS(조건부)**. 조건은 M1을 후속 TASK로 등록하고, D-055 한계와 front blocked 안내에 교차 쓰레기와 폐기 탈출 경로를 적는 것이다. 오픈 전 처리를 권한다.
- L1은 재입력 UI TASK 착수 전에 정한다. Info는 다음 관련 변경 때 함께 처리한다.

## 36c48bc 범위 확인(2026-11-24, `git diff 6850987 36c48bc`만)

### 판정: **PASS**(조건 M1(b) 충족, M1(a)는 `plan/tasks.md` D053-M3a로 등록됨)
차단 0. 아래 Low 1건과 Info 2건은 문구·진단 개선이고 머지를 막지 않는다.

### 실행
- `npx vitest run back/api/test/{device-enroll-skip,device-enrollment,device-revoke-pop}.test.ts front/web/test/features/devices --maxWorkers=2` → **6파일·78건 통과**, EXIT 0(HEAD 36c48bc).
- typecheck·lint는 다시 돌리지 않았다(Master·coder 검증에 맡김).

### 중점 1. 253 분리
- 서버 `seal(..., WITNESS_CHALLENGE_FIELD_TYPE)`과 front `openWitnessChallenge(…, 253)`가 짝을 이룬다. 상수는 서버·front 양쪽에 253으로 같다.
- crypto-core `decryptField`는 두 겹으로 막는다. 먼저 헤더의 field_type_id를 문맥과 비교해 다르면 `CONTEXT_MISMATCH`로 거부한다(`envelope.ts:78`). 다음으로 AAD = `bz1 ‖ tenantId ‖ dekId ‖ fieldTypeId`에도 들어가 있다.
  - 승인(255)과 증인(253): scope는 둘 다 등록 id지만 필드 유형이 달라 서로 열리지 않는다. API 테스트가 255로 증인 봉투를 열면 거부되는 것을, front 테스트가 255로 봉인한 증인 봉투가 증인 문구로 중단되고 POST 0건인 것을 단언한다.
  - 폐기(254): scope(대상 기기 id)와 필드 유형이 모두 달라 이중으로 분리된다.
- `ENC_FIELD_TYPE_IDS`는 1~7이다. 253은 `assertFieldType`의 허용 범위(1~255) 안이면서 실 필드와 겹치지 않는다. 코드베이스의 다른 253 사용은 없다(grep).
- HMAC 라벨 분리(재검토 1차)와 함께 이중 분리가 됐다. 서버 대조는 그대로 라벨 기반이다.

### 중점 2. openSealed 변경(범위 초과분)
- `decryptField`의 `CryptoCoreError`만 `new Error(경로 문구, { cause })`로 바꾸고, 다른 오류는 그대로 다시 던진다. 32바이트 길이 검사는 catch 밖이라 영향이 없다.
- 호출자 3곳(`verifyEnrollmentCode`, 재개 `loadEnrollmentForResume`, `revokeDevice`)은 `describeError` → `errorOf`를 거친다. 변경 전에도 `CryptoCoreError`는 `instanceof Error`라 code `client`였고 지금도 `client`다. 그래서 `enrollErrorView`의 action(`rerequest` 등)과 화면 분기가 바뀌지 않는다. features에서 `instanceof CryptoCoreError`로 분기하는 곳도 없다(grep).
- **S3 suspicious·N1 분류에는 영향이 없다.** 그 판정은 `runRewrap`과 `rewrapForNewDevice`(unwrap 실패 → unrecoverable)에 있고, 이 커밋의 crypto.ts diff는 openSealed 한 곳뿐이다.
- 진단: `cause`에 원 오류가 남는다. 화면 문구에서는 "unwrap 실패(기기 키 불일치)"와 "봉투 문맥 불일치(서버 봉투 이상)"를 더는 구분하지 않는다(Info Ia).

### 중점 3. 안내 문구(폐기 탈출)
- 세 곳(승인 blocked, `other_device_can_open`, 증인 화면의 열 수 있는 키 안내) 모두 조건부다. "그 기기에서 승인해도 다른 키 때문에 막히면"을 붙여, 단순 사례(그 기기에서 승인하면 해결)에서 곧바로 폐기하지 않게 순서를 둔다. 손실 범위(폐기한 기기만 열던 항목은 재입력)도 적었다.
- 서버 측 안전장치는 그대로다. 마지막 active 기기 폐기 거부, 자기 기기 폐기 불가, active 폐기에는 남는 기기의 PoP와 최근 MFA가 필요하다. 승인 기기가 아닌 C를 폐기하면 A의 열린 등록은 유지되므로(0017 `device_key_revoke_cleanup`은 승인·새 기기만 취소) "다시 시도"로 이어 갈 수 있다. 증인 화면(C)에서 A를 폐기하면 등록이 취소되고 C에서 다시 요청해야 한다.

### 지적
- **L(Low). 폐기 안내가 "어느 쪽을" 폐기할지, 되돌릴 수 없다는 점을 말하지 않는다.**
  - 위치: `EnrollApproveView.tsx` blocked, `EnrollWitnessView.tsx` openable 안내, `model/errors.ts` `other_device_can_open`.
  - 문제: "한쪽 기기"가 모호하다. 기기가 3대일 때나, 사용자가 더 많은 키를 여는 기기를 폐기해 손실을 키우는 경우를 막지 못한다. 폐기는 래핑본 삭제·세션 폐기가 따르는 비가역 조치다.
  - 권고: "폐기는 되돌릴 수 없습니다. 열 수 있는 키가 더 적은(또는 덜 쓰는) 기기를 폐기하세요" 한 줄과, 증인 화면에서 A를 폐기하면 등록이 취소된다는 점을 덧붙인다. 위험한 행동으로 직접 유도하지는 않으므로(조건부·마지막 순서) Low.
- **Ia(Info).** openSealed가 unwrap 실패와 봉투 문맥 불일치를 같은 문구로 보여 준다. 봉투 문맥 불일치는 기기 키 문제가 아니라 서버 봉투 이상(용도 혼동·변조)의 신호다. 문구 끝에 코드(`cause.code`)를 붙이거나, 봉투 실패는 "서버가 보낸 확인 값의 형식이 다릅니다"로 나누길 권한다. 보안 판단은 바뀌지 않는다.
- **Ib(Info).** 증인 증명 불일치는 서버(`witnessProofInvalid`)와 front(`EnrollWitnessView`, 코드 `device_proof_invalid`면 고정 문구 후 idle)가 각각 문구를 정한다. 폐기 PoP와 코드를 공유하므로, 나중에 코드를 분리하면(예: `witness_proof_invalid`) 문구 분기를 없앨 수 있다. 기능상 문제는 없다.

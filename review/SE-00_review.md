# SE-00 검수 — 폐지 기능 선삭제 (D-060, schema v1.3 §11-3 1차)

- 검수일: 2026-11-27 / 검수자: reviewer(독립 판정)
- 대상: 미커밋 SE-00 변경 93개 파일 + 신규 `back/db/migrations/0029_m9_se00_remove_retired_key_features.sql`, `front/web/src/platform/api/operationError.ts`
- 기준: `plan/tasks.md` SE v2 SE-00 행·done_when(480행), `plan/schema.md` §11-3 1차 행, D-060, `ARCHITECTURE.md` §0·§4.2

## 판정: 조건부 PASS

차단 결함은 없다. 조건 2개(C1·C2)를 커밋 전 또는 SE-21 전까지 처리한다.

## 실행한 검증
| 명령 | 결과 |
|---|---|
| `pnpm verify` | exit 0 — Test Files 183 passed / 5 skipped, Tests 2303 passed / 17 skipped. erd·nginx·openapi·codegen 일치 |
| `npx vitest run back/db/test` (PGlite) | 25 passed / 1 skipped(실 PG), 384 passed / 6 skipped |
| `pnpm --filter @bozone/web build` | exit 0 (sw.js 생성) |
| 임시 PGlite 조사(검수 뒤 삭제) | 아래 1-4 |

## 1. 마이그레이션 0029 안전성

1-1 되돌린 함수 (확인됨)
- `signature_immutable`: 정의 이력 0007 → 0018 → 0029뿐. 0029 본문은 0007과 글자 단위로 같다(diff로 확인). 0019~0028은 이 함수를 고치지 않았다. 0023·0024는 0007판의 "bz_owner의 invalidated_at 한 번 표시"만 쓴다.
- `device_enroll_progress·missing·activate`: 정의 이력 0017 → 0025 → 0029. 0017↔0025 차이는 `data_key_unrecoverable` 표식 조건뿐이다. 0029는 0017과 같다. 협업자 변경이나 다른 기능을 함께 되돌리지 않았다.
- `CREATE OR REPLACE`는 OWNER·GRANT를 유지한다. 시그니처도 같다.

1-2 DROP 순서·의존·권한·RLS (확인됨)
- 함수 → 정책·인덱스 → 표 → 트리거 함수 순서다. `sensitive_reentry_check`는 표와 함께 트리거가 사라진 뒤 DROP한다. CASCADE를 쓰지 않아 숨은 의존이 있으면 마이그레이션이 실패한다(안전한 쪽).
- 남은 `app` 함수의 prosrc에 지운 객체 이름(`sensitive_reentry`·`key_loss_token`·`data_key_unrecoverable`·`file_slot_live`·`dek_unrecoverable`·`key_shred_`)이 남아 있지 않다. `shredding` 문자열은 `key_generation_transition`·`signature_request_key_guard`에만 있다(2차 대상 상태값).
- 지운 정책 7개(+표와 함께 2개)는 모두 bz_owner용 PERMISSIVE `USING (true)`다. 지우면 접근 범위가 좁아질 뿐 열리지 않는다. RESTRICTIVE 정책을 지운 것은 없다(`sensitive_reentry`의 restrictive는 표와 함께 사라짐). 남은 bz_owner 정책은 customer·data_key·file_object의 internal_read·internal_customer_link뿐이다. 0019~0028 DEFINER 함수 가운데 claim_party·customer·bank_account·file_object를 UPDATE·SELECT하면서 이 정책에 기대던 것은 없다(grep, 테스트 통과).
- `key_generation`: bz_app은 0017에서 UPDATE를 회수했다. 전이 함수가 사라져 `loss_pending`·`shredding`으로 갈 경로가 없다.

1-3 기존 데이터가 있는 DB — [C1]
- 데이터를 잃는 것은 의도한 대로다: `sensitive_reentry`, `key_loss_token`, `data_key_unrecoverable` 행.
- 그런데 0029 적용 시점에 `key_generation.status IN ('loss_pending','shredding')`인 사용자는 **영구히 멈춘다**. 취소(`key_loss_cancel*`)와 파기(`key_shred_*`)가 모두 사라졌고, `device_first_setup`(0018판)은 세대가 모두 `shredded`여야 다시 시작할 수 있다. 민감 쓰기는 'under loss declaration' 423으로 계속 막힌다. 막는 쪽이라 보안 구멍은 아니지만 출구가 없다.
- 건너뛰기 표식이 있던 `rewrapping` 등록은 0017판 함수가 그 DEK를 다시 누락으로 센다. 활성화할 수 없지만 등록 취소는 된다(출구 있음).
- 운영 데이터 0, SE-21 스테이징 초기화라는 전제(tasks.md)로는 실제 영향이 없다. 다만 그 전제를 0029가 강제하지 않는다.
- **C1(조건)**: 0029 맨 앞에 사전 검사 `DO $$ … IF EXISTS (key_generation status IN ('loss_pending','shredding')) THEN RAISE EXCEPTION … $$`를 넣는다. 아니면 SE-21 런북에 "0029 전 해당 행 0 확인"을 명시한다. 앞쪽을 권장한다(조용히 갇히는 대신 크게 실패).

## 2. 감사 체인·불변식·권한 매트릭스
- 감사: DB 감사 코드(0004 CHECK)는 그대로 두었다. api `AuditAction` 타입에서는 신규 기록용 4개만 뺐다. 체인 해시 계산은 행 기준이라 영향이 없다. verify의 audit 테스트도 통과했다.
- 불변식: 서명 불변(0007판)과 0023·0024 무효화 테스트가 통과한다. 0029 객체 부재 테스트(`m9-enroll.test.ts` 330~)도 있다.
- [Minor] 삭제된 `m9-enroll` 테스트 "bz_app은 세대 상태를 직접 바꿀 수 없다"는 남은 권한 불변식(0017 REVOKE)을 지키던 테스트다. 분실 describe와 함께 빠졌다. SE-20에서 `key_generation`이 사라질 때까지 한 줄 단정으로 남기기를 권장한다.
- [Minor] 0029 객체 부재 테스트의 참조 검사는 `device_enroll_%` × `data_key_unrecoverable`만 본다. 남은 전 함수 × 지운 이름 전체(1-2의 조사 쿼리)로 넓히면 회귀를 막는다.

## 3. 남긴 것
| 항목 | 판단 |
|---|---|
| rbac `key.loss_declare`(catalog·matrix) | 이 권한을 검사하는 경로(api·DB)가 0이다. 아무것도 허가하지 않는 죽은 권한일 뿐 구멍이 아니다. 다만 권한 목록 UI·문서에 보이면 혼란을 준다 → SE-20 또는 shared 담당 TASK에서 제거하도록 등록한다(Minor) |
| jobs `object-store.ts`·`s3-object-store.ts`·`loadObjectStore` | CLI에서 import하는 곳이 0이고 진입점이 없다. SE-13 재사용 근거가 있어 유지해도 된다. key:shred를 언급하는 주석만 정리한다(Info) |
| `keys_loss_pending` 423·`mapKeyError`·`key_generation` 상태값 | DB 가드가 남아 있어 더 막는 쪽이다. 구멍이 아니다. 다만 `back/api/src/keys.ts`의 `keysLossPending` 문구 "선언을 취소하거나 새 키를 설정해 주세요"는 이제 할 수 없는 행동을 안내한다 → "관리자에게 문의" 등으로 바꾼다(Minor, C1과 함께) |

## 4. front
- 지운 라우트 5개를 가리키는 링크·메뉴는 grep으로 0건이다(`/security/key-loss`, `/key-loss/*`, `/security/devices/witness`). SecurityPanel 링크와 EnrollApprove의 `key_loss` 액션 링크도 제거됐다. 빌드도 통과한다.
- `operationError`를 `platform/api/operationError.ts`로 옮긴 것은 UI 비의존 순수 함수라 §0·§4.2에 맞는다.
- `ClaimEdit`의 `reentry` 상태는 이 기기 복호 실패 시 로컬 재입력 UX다. 서버 재입력 표시와는 무관하므로 남겨도 된다.
- **C2(조건)**: `EnrollApproveView.tsx:410-419`의 "이 기기로 열 수 없는 암호 키 N개가 있어 새 기기를 활성화할 수 없습니다" 뒤에는 [등록 취소] 버튼만 있다. 사용자가 다음에 무엇을 할지 모른다(막다른 곳). SE-16 재작성 전까지 다음 할 일을 한 문장으로 안내한다. 예: "다른 활성 기기에서 다시 승인하거나, 해결되지 않으면 관리자에게 문의하세요".

## 5. OpenAPI·codegen·docs/api
- `verify:openapi`·`verify:codegen` 일치, docs-api 테스트 99개(109→99)와 일치한다. `openapi.json`에 `keys_loss_pending` 0건이다(공통 매핑이라 경로별 선언 없음, 이전과 같은 방식인지는 미확인). docs/api README·claims.md의 423 행은 코드에 남은 매핑과 일치한다. `devices.md` 변경 이력의 witness 언급은 이력이라 유지해도 된다.

## 미검증
- done_when "스테이징에서 로그인·기기 목록·고객 화면이 열린다" — 스테이징 실점검은 하지 않았다(web-tester 대상).
- 실 PG(BZ_PG_URL) 테스트 — PGlite 결과만으로 판단했다.

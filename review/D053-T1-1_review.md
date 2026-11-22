# D-053 T1-1 반박 검토 — 기기 등록·승인 API(FN-056)

- 대상(미커밋): `back/api/src/modules/devices/{enrollment,routes}.ts`, `modules/sensitive/index.ts`(`ownDeviceWraps`), `audit.ts`, `rate-limit.ts`, `app.ts`, `auth/config.ts`, `config.ts`, `server.ts`, `back/api/test/{device-enrollment,config}.test.ts`·`support.ts`, `back/api/openapi.json`, `docs/api/{devices,README,environment}.md`, `tooling/docs-api-check/docs-api.test.mjs`, `front/web/src/platform/api/generated.ts`, `code/D053-T1-1.md`. 같은 트리의 front/web/src/features/{customers,claims}·pages 변경(R39a)은 범위 밖이다.
- 기준: D-053(N29 1~5, N31, G1~G5), D-024, D-028, AGENTS §8, `0017_m9_device_enrollment.sql`, `review/D053-T0-2_review.md`(M1·L9·재검토 N1·N4)
- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용) / 2026-11-22

## 판정: **FAIL** (High 1건. 원인은 M1 대응이 `dev` 클레임을 '기기 소지'로 간주한 것이다)

## 실행 검증
- `npx vitest run back/api --testTimeout=60000 --hookTimeout=180000`: 40파일 통과·2 skipped, **278 통과**·3 skipped. 신규 device-enrollment 14건과 config 페퍼 1건 포함.
- `pnpm --filter @bozone/api typecheck`, `npx eslint back/api tooling/docs-api-check front/web/src/platform/api/generated.ts`, `npx prettier --check back/api/src back/api/openapi.json front/web/src/platform/api/generated.ts tooling/docs-api-check docs/api`: 모두 통과.
- `npx vitest run tooling/docs-api-check`: 8/8.
- codegen 일치: 스크래치에서 `rtk-query-codegen-openapi`로 다시 생성해 공백·따옴표를 정규화하고 비교했다. 커밋본 `generated.ts`와 같다(G4).
- characterize `back/api/test/characterize/**`: 변경 없음(git status, G3).
- 공격 재현: 스크래치 임시 vitest(PGlite, `startTestApp`·crypto-core 실키)로 돌렸고, 끝난 뒤 삭제했다. 결과는 각 항목에 적었다.
- 확인하지 못한 것: 실 PG의 동시성(M1 폐기 경합, 40P01)은 로컬 금지라 재현하지 않았다. PGlite는 연결 하나에서 트랜잭션을 직렬화한다. 이 두 항목은 코드와 잠금 의미론으로 추론했다.

## 지적

### High
**H1. 승인 기기 위조(M1)가 실제로는 막히지 않는다. 비밀번호+TOTP만 가진 공격자가 쓰레기 래핑본으로 자기 기기를 활성화하고, 실기기를 폐기해 기존 데이터를 유예 없이 영구 파괴한다.** `enrollment.ts:109-114`(approverGate), `devices/routes.ts:109-128`(`useDevice`), 0012 `auth_session_bind_device`
- 원인: 승인 기기 = access 토큰 `dev`이다. 그런데 `dev`는 `POST /devices/:id/use`가 **본인 active 기기 id만 맞으면** 아무 세션에나 붙여 준다. 개인키 소지는 증명하지 않는다. 기기 id는 `GET /devices`로 볼 수 있다. 따라서 "본문·다른 세션 dev 무시" 테스트는 통과하지만, 공격자는 자기 세션을 A에 다시 붙이기만 하면 된다. N29 A의 "기존 기기가 승인한다"는 사실상 "TOTP 보유자가 승인한다"가 된다.
- 재현(스크래치, 전 단계 200): 공격자 브라우저에서 login + login/mfa(기기 없음) → 자기 키쌍으로 `requestDeviceEnrollment`(코드를 직접 받음) → `POST /devices/{A}/use`(200, dev=A) → `verify`(자기 코드) → `confirm`(자기 지문) → `listEnrollmentRewrap` → 항목마다 **난수 enc·wrappedDek**로 `submitEnrollmentRewrap` → `activate` **200**. 그 결과 다음 두 가지가 확인됐다.
  1. `GET /recipient-keys`에 공격자 기기가 들어간다. 이후 정상 클라이언트가 만드는 모든 새 DEK가 공격자 기기로도 래핑된다(미래 민감 데이터 열람).
  2. 공격자가 `/devices/{공격자}/use` 후 `POST /devices/{A}/revoke {reason:'lost'}`를 보내면 **200**이다. 공격자 기기가 남아 있어 `last_device` 검사를 통과한다. A 래핑본은 0003 트리거로 삭제되고, 남은 래핑본은 공격자 기기 앞 쓰레기 48바이트 하나뿐이다. `key_generation`은 `active` 그대로다. **N31 (a) B(TOTP + 메일 링크 + 24시간 유예)가 막으려던 "비밀번호·TOTP 동시 탈취에 의한 데이터 파괴"가 메일 확인도 유예도 없이 성립한다.**
- T0-2 M1은 "D-024가 API 게이트(토큰 dev = 요청 기기)로 맡는다"는 전제로 Medium이었다. 하지만 D-024의 암호학적 요소는 "기기 소지"이고, 지금 `dev`는 소지를 증명하지 않는다. 그 전제가 성립하지 않으므로 이 경로를 차단 사유로 본다.
- 수정 제안(마이그레이션 없이 가능):
  - (권장) **승인 기기 소지 증명.** `verify` 성공 응답에 `approverChallenge`를 싣는다. 서버가 `c = HMAC(페퍼, 'bozone/device-approve-pop/v1' ‖ enrollment_id ‖ dev ‖ code_verified_at)`를 만들고, dev 기기 공개키로 HPKE seal한 값이다(crypto-core `wrapDek` 계열, AAD에 enrollment_id). `confirm` 본문은 A가 개인키로 연 `c`를 받아 상수시간 비교한다. 상태 없이 구현할 수 있다. confirm은 DB가 강제하는 rewrapping 진입 관문이고 rewrap·activate는 `approver = dev`로 묶여 있으므로, 이 관문 하나로 체인 전체가 소지 증명에 묶인다. 클라이언트 단계(T1-3)가 하나 늘어난다.
  - (대안·근본) `useDevice` 자체에 같은 방식의 소지 증명을 넣는다. 범위가 넓고(front keystore·characterize devices 단언 교체, G3) 다른 dev 게이트에도 영향이 있다. Master가 정할 사항이다.
  - 테스트: "기기 없는 세션이 `/use`로 dev=A를 얻어도 소지 증명 없이는 confirm 거부"를 추가하고, 위 재현을 회귀 테스트로 고정한다.

### Medium
**M1. 마지막 active 기기 검사가 동시 폐기 두 건에 뚫린다. 모든 기기가 폐기되면 데이터가 유예 없이 사라진다.** `enrollment.ts:525-544`
- 실 PG(READ COMMITTED)에서 active 2대(A, C)에 대한 revoke 두 요청이 동시에 들어오면, 두 트랜잭션 모두 select 시점에 "active 2대"를 본다. 각자 다른 행을 UPDATE하므로 서로 막지 않는다. 결국 둘 다 커밋되어 active가 0대가 된다. 비밀번호+TOTP 보유자가 요청 두 개를 병렬로 보내기만 하면 되므로, H1과 같은 위협 모델에서 N31 유예를 우회하는 두 번째 경로다(H1을 고쳐도 남는다). coder는 "보고만"으로 남겼고, 그 이유는 마이그레이션이 필요하다는 판단이었다.
- 수정 제안(마이그레이션 없이 가능): revoke 트랜잭션 첫 문장에서 `select pg_advisory_xact_lock(hashtextextended('bz:device-revoke:' || ${a.sub}, 0))`로 사용자 단위 직렬화를 한다. pg_catalog 함수라 bz_app이 호출할 수 있고, 0007:428에 선례가 있다. READ COMMITTED에서는 잠금 뒤의 select가 새 스냅샷으로 앞선 폐기를 본다. DB 강제(`device_revoke` 안의 세대 잠금과 마지막 검사)는 후속 마이그레이션으로 해도 된다.

### Low
- **L1. 재래핑 재제출이 조용히 무시된다.** `enrollment.ts:456-458`. `on conflict do nothing` 때문에 잘못된 래핑본이 먼저 들어가면 고친 래핑본을 올려도 200이고 `rewrapDone`도 그대로다(재현: 첫 제출 바이트가 남음). bz_app에는 UPDATE·DELETE가 없어, 복구하려면 등록을 다시 요청해야 한다. 수정 제안: insert 결과의 `rowCount`로 건너뛴 dataKeyId를 응답(`skipped`)에 실어 클라이언트가 알 수 있게 한다. RETURNING은 SELECT 권한이 없어 쓸 수 없다.
- **L2. 지문 불일치가 감사에 남지 않는다.** `enrollment.ts:323-340`. `device_enroll_confirm`이 P0001로 트랜잭션을 롤백하므로 `fingerprint_mismatch`(키 바꿔치기 신호) 기록이 사라진다. 코드 오입력은 남는 것과 대조된다. 수정 제안: 실패 시 별도 `deps.db.user` 트랜잭션에서 `device_approve {outcome:'fingerprint_mismatch'}`를 남긴다.
- **L3. 40P01·40001이 500으로 나가고, 로그에 쿼리 파라미터가 남는다.** `mapEnrollError`의 마지막 `throw e`에서 생긴다. 롤백되므로 무결성 문제는 없고, verify 시도 횟수도 소모되지 않는다. 영향은 사용자가 보는 500과 재시도 UX다. 다만 500일 때 `errors.ts`가 `err.message`를 로그에 남기는데, drizzle `DrizzleQueryError` 메시지에는 `params:`가 들어 있다. 그래서 code_hash나 재래핑 enc·wrapped_dek(평문 DEK는 아님)가 로그에 찍힐 수 있다(이 문제는 전 경로 공통이다). 수정 제안: 40P01·40001을 `503 retry`로 매핑하거나 한 번 자동 재시도한다. 로그 직렬화기에서 drizzle 메시지의 params를 잘라 내는 일은 별도 TASK로 한다.
- **L4. 재래핑 제출의 오류 문구가 맞지 않는다.** 알 수 없는 DEK나 알고리즘 불일치는 `mapKeyError`가 먼저 잡아 "암호화 키가 담당자의 현재 키가 아닙니다."로 나간다(재현함). 같은 `bad_data_key`의 42501 문구는 "이 기기 등록으로 옮길 수 있는 키가 아닙니다."다. 수정 제안: 재래핑 경로에서는 `mapKeyError`보다 먼저 'wrap target'을 등록용 문구로 매핑한다.
- **L5. verify의 해시 대상 등록과 함수가 잠그는 등록이 다를 수 있다.** `enrollment.ts:245-264`. 열린 등록을 따로 읽은 뒤 함수가 잠그므로, 그 사이에 새 요청이 끼면 이전 공개키로 만든 해시를 새 등록에 대조해 시도 1회를 소모한다. 본인끼리의 경합이라 위험은 낮다. 수정 제안: 응답 `enrollmentId`가 `open.id`와 다르면 안내 문구로 구분한다.

### Info
- **편차 ① L9 해시 입력: 타당.** (user_id, 새 기기 공개키 sha256)은 `public_key_sha256`이 전역 UNIQUE라 등록 하나를 유일하게 가리키므로 enrollment_id 바인딩과 효력이 같다. 라벨·NUL 구분자와 고정 길이 필드라 입력 경계가 모호하지 않다. 페퍼 없이 DB만 유출되면 역산할 수 없다. 코드는 `randomInt`(CSPRNG)로 만든다. 0017 컬럼 주석이 없는 것은 docs/api로 보완했다.
- **편차 ② docs-api 하드코딩 77 → 85: 타당.** 77+8개 operation이고 드리프트 집합 비교는 그대로다. 장기적으로는 숫자 대신 집합 비교만 남기는 편이 낫다.
- 페퍼: 운영 필수(fail-closed, 오류에 값 미노출 테스트)이고 개발용 파생은 용도 라벨로 도메인 분리되어 안전하다. 배포 시크릿과 docs/infra에 반영해야 한다(coder 보고와 같음).
- M1 기본 경로: 본문 기기 필드는 zod가 버리고, 헤더 경로는 없으며(dev는 서명된 JWT에만 있다), dev=B 세션은 409다. 확인함. 다른 사용자의 기기 id로 `/use`하면 404다(재현함). 문제는 H1의 본인 기기 재바인딩뿐이다.
- 코드 무차별 대입: 실패 시도는 트랜잭션 밖에서 오류를 내므로 커밋된다(5회 잠금 테스트). MFA 실패는 시도를 소모하지 않는다. 새 요청은 횟수를 초기화하지만 요청자는 코드를 이미 알므로 이득이 없다. 레이트 리밋 우회의 실익도 없다.
- 재래핑 덮어쓰기·선점: 다른 테넌트나 남의 DEK는 409 `bad_data_key`, 없는 DEK도 409다(재현함). 대상 기기는 등록 행에서 정하고 슬롯은 소유자만 채운다(0017 H1 수정). 덮어쓰기는 불가능하다(L1의 반대 면).
- 비밀 노출: 코드는 응답에만 있고(`no-store`), 감사 meta는 outcome과 reason뿐이다. 요청·응답 본문은 로거 허용 목록 밖이다(log-leak 공통 테스트). `listEnrollmentRewrap`은 `no-store`다. front의 `keepUnusedDataFor: 0`은 T1-3에서 한다(G5 ②).
- 존재 여부 오라클: 남의 등록·기기, 없는 것, 이미 폐기된 것 모두 같은 404다. 409 `duplicate`는 공개키 전역 UNIQUE라 "이 공개키가 어딘가에 등록됨"을 드러내지만 공개키라 영향이 없다. 실패하거나 만료된 뒤 재요청하려면 **새 키쌍이 필요하다**는 점을 T1-3 keystore에 반영해야 한다.
- step-up: `isMfaFresh`(5분, 시계 차이 방어)이고 `/use`가 재발급할 때 `mfa_at`을 이어받는다. 재래핑 페이지와 제출마다 MFA 5분을 다시 요구하므로, DEK가 많으면 도중에 `mfa_required`가 나올 수 있다. T1-3 재개 흐름에서 처리해야 한다.
- `revokeDevice`는 본문이 없으면 400이다(문서상 필수와 일치). 클라이언트 편의를 위해 본문을 선택으로 둘지 검토한다.
- IP 축 리밋(`req.ip`, trustProxy 미설정): 리버스 프록시 뒤에서는 모든 사용자가 한 IP로 합산된다. 로그인 리밋과 같은 기존 문제다. 배포 구성을 확정할 때 함께 다룬다.
- `getDeviceEnrollment`(GET)은 진행 수를 다시 세면서 UPDATE를 한다(0017 함수). 해롭지는 않다.
- N1(풀 수 없는 DEK) 보고와 null 고정 테스트는 적절하다. 처리 정책은 T1-3과 마이그레이션에서 정한다.
- 구조: 기존 devices 모듈에 국소적으로 추가했고 래핑본 조회는 `modules/sensitive`(db.crypto, R9)에 두어 D-053 P2·P3 비목표 원칙에 맞는다. `'../sensitive'`처럼 확장자 없이 import하는 것은 app.ts의 기존 관례와 같다.

## 기준별 확인 (통과 항목)
- N29-1: 코드 HMAC(L9), 5회 잠금·10분 만료·지문 필수 단계가 API에서 올바른 상태 코드(400/423/410/404/409)로 나간다. 확인함.
- N29-2: 진행·누락 페이지(`nextAfter`)와 멱등 재제출로 재개된다. 확인함.
- N29-3·4: 활성화와 상한은 DB에 맡기고, `rewrap_incomplete`·`device_limit` 매핑 테스트가 있다.
- N29-5: 폐기하면 래핑본·세션이 제거되고 열린 등록이 취소된다(테스트). 단 M1 경합이 남아 있다.
- G3: characterize 변경 없음. G4: openapi와 codegen이 일치한다. G5: ① 코드가 감사와 로그에 없음, ② no-store(서버), ③ `mfa_required`(verify·revoke 테스트).
- 오류 매핑: 알 수 없는 P0001은 409 `enroll_state`, 42501은 409이고 5xx로 새지 않는다(L3의 40P01 제외).

## 수정 요청 요약 (재검토 범위)
1. (필수) H1: 승인 기기 소지 증명(verify 응답 challenge HPKE seal → confirm 검증). 또는 Master 결정으로 `useDevice` 소지 증명. 위 재현을 회귀 테스트로 고정한다.
2. (필수 권장, 같은 커밋) M1: revoke 트랜잭션에 사용자 단위 advisory xact lock을 건다.
3. (권장) L1 건너뛴 항목 응답, L2 지문 불일치 감사, L3 40P01·40001 매핑. L4·L5는 선택.
4. (Master 확인) H1의 방식 선택(enrollment 한정 PoP와 `useDevice` PoP 중 어느 쪽인지)과 T1-3 클라이언트 단계 추가.

## 재검토 — 2026-11-22

- 검토자: code-reviewer(opus, 별도 워커, 읽기 전용). 근거: `code/D053-T1-1.md`의 "반박 검토 반영 — 2026-11-22" 절과 현재 미커밋 트리
- 범위: 1차 지적 H1·M1·L1~L4와 Master 편차(소지 증명 실패 = 등록 종료). front/web/src/{features,pages}·baseQuery·front/web/test(R39a)는 범위 밖이다.

### 판정: **PASS** (차단 이슈 없음)

### 실행 검증
- `npx vitest run back/api --testTimeout=60000 --hookTimeout=180000`: 40파일 통과·2 skipped, **281 통과**·3 skipped. device-enrollment 15건과 error-log-5xx 추가 2건 포함.
- `pnpm --filter @bozone/api typecheck`, eslint(back/api·tooling/docs-api-check·generated.ts), prettier(back/api/src·openapi.json·generated.ts·docs/api·tooling/docs-api-check·error-log-5xx.test.ts): 모두 통과.
- `npx vitest run tooling/docs-api-check`: 8/8. codegen은 스크래치에서 다시 생성해 비교했고(정규화) 커밋본과 같다. characterize 변경 없음.
- 확인하지 못한 것: 실 PG에서 advisory 잠금의 실제 대기와 40P01 발생. 로컬 금지라 돌리지 않았다. 잠금 보유는 탐침 트리거 테스트로 확인했다.

### 항목별 확인
- **H1 해결. ① 봉인 조합은 소지 증명으로 건전하다.**
  - c는 `HMAC(코드 페퍼, 라벨 ‖ enrollment_id ‖ dev ‖ code_verified_at µs)`이고 서버만 계산할 수 있다. 저장하지 않으며 confirm에서 다시 계산해 `timingSafeEqual`로 비교한다(길이 32바이트 고정).
  - 봉인은 임시 DEK로 한다. crypto-core `wrapDek`의 HPKE info·AAD는 `"bzw1"|tenant_id|data_key_id|device_key_id`이고(`data-key.ts:84-93`), tenant_id 자리에 enrollment_id, data_key_id 자리에 난수 uuid, device_key_id 자리에 dev가 들어간다. 봉투 AAD는 `"bz1"|enrollment_id|dek_id|255`다. 실제 민감 필드와 섞이지 않는 근거는 다음과 같다. tenant id는 DB가 만들어 enrollment id와 겹칠 수 없다. 255는 `ENC_FIELD_TYPE_IDS` 밖이다. 따라서 이 봉투를 실제 테넌트 문맥으로 열거나, 실제 래핑본을 이 문맥으로 여는 것은 모두 UNWRAP·DECRYPT 실패다. 공격자가 c를 얻으려고 A 클라이언트에 이 봉투를 "고객 필드"로 열게 해도 AAD 불일치로 실패하고, 연다 해도 평문은 A 화면에만 있다.
  - 리플레이: c는 enrollment_id와 code_verified_at(pending → code_verified 1회 전이)에 묶여 등록마다 다르다. 다른 등록에서 A가 연 값으로는 403이 난다(회귀 테스트).
  - `/use` 재바인딩: dev=A를 얻어도 challenge는 A 공개키로 봉인돼 있어 공격자 키로는 `UNWRAP_FAILED`다(회귀 테스트). 1차 재현 경로(쓰레기 래핑본 활성화 → 실기기 폐기)는 confirm에서 끊긴다. rewrap·activate는 DB의 rewrapping 상태와 `approver = dev`로 confirm 뒤에 묶여 있어 우회로가 없다.
  - 검사 순서(dev·MFA → approver = dev → code_verified → 증명 → 지문)가 맞다. 상태가 틀리면 증명 검사 전에 409를 내므로 등록을 종료하지 않는다.
- **② 편차(실패 = 등록 종료)는 DoS 경로가 아니다.** confirm은 `loadEnrollment`가 `user_id`로 거르고, 세션 dev가 그 등록의 approver여야 하며, 최근 MFA가 필요하다. 그래서 남의 등록은 404이고, 종료시킬 수 있는 사람은 본인(dev=승인 기기)뿐이다. 그 권한이면 이미 새 요청(MFA 불필요)으로 등록을 취소할 수 있으므로 새 이득이 없다. 정상 기기는 결정적으로 맞추므로 오탐이 없다. 형식이 틀린 증명은 400으로 끝나고 등록을 유지한다. 실패 기록(`device_revoke(새 기기)` + 감사 `proof_mismatch`)은 커밋된 뒤 403이 나간다(테스트).
- **③ 503 retry는 중복 처리를 일으키지 않는다(이번 범위).** 40P01·40001은 그 쿼리의 트랜잭션을 중단시키고, drizzle `transaction`이 롤백한 뒤 reject한다. 등록 경로를 하나씩 보면 다음과 같다.
  - request·verify·activate·revoke: 트랜잭션 하나라 재시도가 안전하다. verify는 시도 횟수도 롤백된다.
  - confirm: 본 트랜잭션 하나. 지문 불일치 감사의 별도 트랜잭션은 실패해도 warn만 남긴다.
  - submit: 조직별 트랜잭션이라 앞 조직은 커밋돼 있지만 `on conflict do nothing`이라 멱등이다(`skipped`로 드러난다).
  - 공통 경로에서 메일 발송(초대·재설정)은 커밋 뒤이고, 파일 PUT은 멱등이며, refresh 회전은 catch-all로 401이 되므로 503에 닿지 않는다.
- **④ L3: 5xx 로그 경로를 모두 덮는다.** `errors.ts`에서 err 객체를 로그에 넣는 곳은 5xx(`loggableErr`), 503 retry(`loggableErr`), 검증 실패(고정 문자열), 응답 직렬화 실패(method·url)뿐이다. back/api/src 다른 곳에는 err 객체 로깅이 없다(grep). drizzle 메시지의 `\nparams:` 이후를 버리고, cause(pg 오류)의 message·detail은 로그에 넣지 않는다. 바인드 값이 남지 않는 것은 테스트로 고정했다.
- **M1 해결.** revoke 트랜잭션 첫 문장이 `pg_advisory_xact_lock(hashtextextended('bz:device-revoke:'||user,0))`이고, 그 뒤의 select는 READ COMMITTED 새 스냅샷이다. 탐침 트리거가 UPDATE 시점에 잠금이 granted임을 확인하고, 변이(잠금 제거) 시 실패한다고 기록돼 있다.
- **L1 해결**(`skipped`, rowCount·affectedRows). **L2 해결**(지문 불일치 감사를 별도 트랜잭션으로, 테스트). **L4 해결**(`mapRewrapError`). L5는 메모만 남겼다(합의대로).
- **⑤ 회귀·약화 없음.** 기존 14건의 단언을 유지한 채 confirm 본문에 증명이 추가됐다. characterize와 마이그레이션 변경 없음. crypto-core는 바뀌지 않았고 공개 API만 썼다.

### 새 지적 (모두 Info, 비차단)
- **R1.** `loggableErr`가 cause의 SQLSTATE를 버려 5xx 원인 분류가 어려워졌다. `pgCode: cause.code`처럼 값이 아닌 코드만 평면 필드로 남길 것을 권장한다.
- **R2.** README의 "트랜잭션은 롤백됐으니 같은 요청을 다시 보내면 된다"는 **실패한 트랜잭션**에만 맞다. 트랜잭션이 여러 개인 핸들러는 멱등이어야 재시도가 안전하다는 점을 한 줄 덧붙이길 권한다. 기존 catch-all(`useDevice` → 404, refresh → 401 등)은 40P01을 503으로 올리지 못한다(기존 동작).
- **R3.** verify는 커밋한 뒤 봉인한다. 봉인이 예외를 내면(현실적으로 드묾) 등록은 code_verified로 남고 클라이언트는 challenge를 받지 못해 재요청해야 한다. c가 결정적이므로 T1-3에서 재봉인 GET을 추가하면 해소된다(coder 메모와 같음).
- **R4.** `useDevice` 전체 소지 증명은 T1-4 안건으로 남긴다. 등록 이외의 dev 게이트(revoke는 dev가 필요 없음, 민감 조회는 개인키가 없으면 쓸모없음)에 대해서는 현재 새로 생기는 위험이 없다고 본다.
- **R5.** 사용자를 속여 공격자 화면의 코드를 A에 입력하게 하는 사회공학은 짝짓기 방식 자체의 한계다. 지문 대조 UI(T1-3)에서 완화한다.

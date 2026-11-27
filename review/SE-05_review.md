# SE-05(= SE-07 마이그레이션 0031) 인증 보안 반박 검토

- 검수일: 2026-11-27 / 검수자: reviewer(독립 판정)
- 대상(미커밋): `back/db/migrations/0031_m9_se07_auth_session_device.sql`, `back/db/test/auth-session-device.test.ts`, `back/db/test/{m9-auth,isolation}.test.ts`, `back/db/test/fixtures-m9.ts`, `tooling/erd/groups.json`, `docs/erd/*`, 메모 `code/TASK-SE-05.md`
- 기준: `plan/decisions.md` D-061(①④⑤⑥, B1·B2·S3·K4·K5·7일·복구 코드 10개), `plan/schema.md` v1.3 §11-2·§11-3, `plan/tasks.md` SE v2 SE-07 행·done_when(482행)

## 판정: 조건부 PASS

새 함수 자체의 1회용·잠금·RLS 설계는 양호하다. 다만 **옛 경로가 새 세션에 그대로 작동해 B1·S3를 DB 수준에서 우회**하고(C1), **K5를 증명 전 단계에 걸어 방치·미증명 세션이 증명된 세션을 밀어낸다**(C2). 둘 다 0031이 미커밋이라 같은 파일에서 작게 고칠 수 있다. C1·C2는 0031 커밋 전, C3·C4는 0031 또는 SE-07 API 전환 전에 반영하고 debugger 테스트로 확인한다.

## 실행한 검증
| 명령 | 결과 |
|---|---|
| `pnpm verify` | exit 0 — Test Files 190 passed / 5 skipped, Tests 2377 passed / 17 skipped, erd:check·openapi·codegen 일치 |
| 임시 PGlite PoC(`back/db/test/` 임시 파일, 실행 후 삭제) | A·B·C·D 아래 결과 |

PoC 결과(실측):
- A: `auth_session_admit`로 만든 pending 세션의 refresh를 **2인자 `auth_refresh_rotate`** 로 보냄 → `rotated`, state `pending_device` 그대로.
- B: 바인딩된(active, refresh challenge 있음) 세션을 2인자판으로 증명 없이 회전 → `rotated`.
- C: 기기 D1로 증명된 active 세션 S1 → 기기 미지정 로그인 P(방치) → 새 로그인 N. 결과 **S1 = `concurrent_limit` 폐기, P(미증명 pending) 생존**.
- D: 0012 `auth_session_bind_device`로 pending 세션에 증명 없이 `device_key_id` 연결 성공.

## 조건(반드시 처리)

### C1 [Major] 옛 경로가 새 세션의 B1·S3를 우회 — 0031:3-4, 0010:70-97, 0012:42-53
- 2인자 `auth_refresh_rotate`는 state·절대 상한·challenge를 보지 않는다(PoC A·B). SE-07 전환기에 refresh 라우트 하나라도 2인자판을 부르면 pending 세션이 소지 증명 없이 access를 얻고, active 세션의 S3가 무력화된다. D와 결합하면 미증명 세션이 `dev` 클레임까지 얻는다.
- schema §11-2·§11-3는 "`auth_session_bind_device` EXECUTE는 0031에서 회수", "`auth_refresh_rotate` 교체"라고 적었는데, 구현은 오버로드를 추가하고 회수를 미뤘다. 메모의 "schema와 다른 점 5개"에 없는 **6번째 차이**다.
- 개선: 0031에서 (a) 2인자판을 `CREATE OR REPLACE`해 `s.state <> 'active' OR EXISTS (auth_device_challenge where session_id = s.id)`이면 거부(옛 `auth_session_create` 세션만 통과), `absolute_expires_at` 검사 추가 (b) `auth_session_bind_device`는 `state = 'pending_device'` 세션을 거부하거나 bz_app EXECUTE를 지금 회수. 테스트: PoC A·B·D가 거부되는지.

### C2 [Major] K5를 admit(증명 전)에 거는 것 — 0031:123-135, 137
- 판정: **DoS 가능**. 비밀번호 + 유효한 TOTP 1회분(실시간 피싱 릴레이로 충분, 시크릿 불필요)만 있으면 기기 증명 없이 정상 사용자의 증명된 세션을 끊을 수 있다. 같은 기기 `device_replaced`도 클라이언트가 **주장한** `p_device`로 판단해, 피해자 기기 id를 대면 그 기기 세션이 끊긴다.
- 공격자 없이도 결함이다: pending 세션의 `expires_at`가 7일(137행)이라 방치된 pending(탭 닫기, 미승인 새 기기 로그인)이 상한 계산에 남고, `created_at DESC` 정렬 때문에 오래된 active가 먼저 밀려난다(PoC C).
- 장점(현 방식): 로그인 직후 상한이 바로 지켜지고 구현이 단순하다. 단점: 증명이 없는 쪽이 증명된 쪽을 이긴다. B1 취지와 어긋난다.
- 권고: (a) pending 세션 `expires_at = now() + 15분`(bind challenge 5분 + 여유), bind_proven에서 7일로 올린다(`absolute_expires_at`는 7일 유지) (b) admit는 **pending끼리만** 정리(사용자당 pending 최대 2, 오래된 것 폐기) (c) `concurrent_limit`·`device_replaced`는 `auth_session_bind_proven`에서 active 세션만 대상으로 한다(bind_proven은 이미 device_replaced를 한다, 183행) (d) 반환 배열(감사·알림)은 bind_proven 쪽으로 옮긴다. D-061 ⑤ 문구("세 번째 기기 로그인은 가장 오래된 세션 종료")는 "기기 증명이 끝난 세 번째 세션"으로 해석하면 그대로 충족한다 — architect 확인 필요.

### C3 [Medium] 관리자 초기화 호출자 세션이 미증명이어도 통과 — 0031:310-311
- `totp_admin_check`는 `state = 'active'`·`absolute_expires_at`를 보지 않는다. 기기 증명이 없는 pending 세션(비밀번호+TOTP만)으로 다른 사람의 TOTP 초기화·일회성 코드 발급이 가능하다. 같은 이유로 0010 `auth_session_active`·`auth_session_mfa`도 pending을 구분하지 않는다(SE-08a "pending 세션 = 승인 API 외 403"이 API에만 의존).
- 개선: 310행 조건에 `a.state = 'active' AND a.absolute_expires_at > now()` 추가. `auth_session_active`의 pending 처리는 SE-07에서 결정(API가 pending을 거르는 테스트 필수).

### C4 [Medium] B2 재등록 경로를 DB가 강제하지 않음 — 0010 `totp_begin`·`totp_accept`
- 초기화된 사용자는 `user_totp`가 없어서 사용자 컨텍스트만 있으면 `totp_begin`·`totp_accept(confirm)`로 바로 재등록된다. 일회성 코드(redeem)나 기존 기기 증명은 확인하지 않는다. schema §11-2는 "재등록 경로는 아래 함수가 강제"라고 했다. 지금은 API만 지킨다(done_when ⑤).
- 개선: 관리자 초기화 상태를 나타내는 표식(예: `totp_reset_ticket` 존재·미완료, 또는 별도 열)이 있으면 `totp_begin`이 "30분 안에 redeem된 내 티켓" 또는 "증명된 active 세션"을 요구한다. `email_approval_locked`는 복구 코드 재등록과 겸용이라 그대로 쓰기 어렵다 — architect 결정.

## 기타 지적
| # | 심각도 | 위치 | 내용·개선 |
|---|---|---|---|
| m1 | Minor | 0031:389-395 | `totp_recovery_reenroll`은 EXISTS 다음 DELETE라 동시 두 요청이 둘 다 true. `DELETE ... WHERE code_hash = p AND used_at IS NULL RETURNING`으로 원자화. 기존 세션은 유지된다(D-061이 요구하진 않음) — 복구 코드 사용 시 다른 세션 폐기 여부 architect 확인 권고 |
| m2 | Minor | 0031:51, 356 | 티켓 코드는 DB가 32바이트만 확인. 코드가 짧으면 비솔트 sha256은 DB 유출 시 즉시 역산된다. 복구 코드처럼 서버 페퍼 HMAC + 엔트로피 50비트 이상을 SE-07 API 규약·테스트로 고정 |
| m3 | Minor | 0031:271 | pending 기기 3대 상한인데 pending 기기 만료·정리가 없다. 쌓이면 새 기기 등록이 막힌다(비밀번호+TOTP 필요). 만료 또는 가장 오래된 pending 취소 |
| m4 | Info | 0031:178, 243, 356 | 해시 비교 `<>`는 상수 시간이 아니지만 서버가 계산한 SHA-256끼리 DB 내부 비교이고 원문이 256비트라 타이밍 공격 실효 없음. 수용 |
| m5 | Info | 0031:144-188 | bind 실패 횟수 제한이 없다. nonce 256비트라 무차별 대입 불가. API rate limit으로 충분 |
| m6 | Info | 0031:105, 348 | `admit`·`redeem`은 API가 넘긴 `p_user`를 믿는다(0010 모델과 같음). bz_app 탈취 = 전체 탈취 전제라 수용 |

## 항목별 판정
1. **토큰·코드 저장**: 평문 없음(nonce·refresh·티켓·이메일 토큰 모두 32B 해시, sealed는 기기 공개키 봉인본). 1회용: bind challenge = 원자적 `UPDATE ... RETURNING`(174-176), refresh = 토큰 행 `FOR UPDATE` 직렬화 + challenge 닫기, 티켓 redeem = `FOR UPDATE` + 재확인, `device_approve_by_ticket` = 원자적 UPDATE(`approved_device_key_id IS NULL`). 경쟁 조건 문제는 m1뿐. 해시 방식은 m2.
2. **refresh challenge**: 재사용 탐지 유지(10초 뒤 reuse → 폐기). `superseded`는 새 토큰·challenge를 주지 않아 **재생 공격 창이 아니고**, 유예 중 증명 우회도 없다. 누락 = 변경 없음, 불일치 = 폐기로 D-061 S3와 같다. 단 C1 때문에 2인자판으로 S3 전체를 우회할 수 있다.
3. **K5 at admit**: C2 — DoS 가능, bind_proven 이동 권고.
4. **TOTP 초기화 티켓**: 조직 테넌트 owner·admin만, 자기 자신·admin→owner 불가(테이블 CHECK도 있음), 30분 만료, 해시 저장, 5회 틀리면 취소, 1회용, 1기기 승인, 초기화 시 전 세션 `totp_reset`·`email_approval_locked = true`. 감사는 API 몫(코드만 등록). 미흡: C3(호출자 세션 미증명 허용), C4(재등록 강제가 DB에 없음).
5. **RLS·GRANT**: 새 표 3개 FORCE RLS + bz_app 정책·GRANT 없음(isolation 테스트 `NO_APP_SELECT` 반영 확인). `auth_session`은 bz_app에 `state`·`absolute_expires_at` SELECT만(self_read 정책), UPDATE GRANT에 `state` 없음. 복구 코드는 bz_app이 `code_hash`를 못 읽음(0002 열 GRANT). bz_app이 남의 세션·티켓·복구 코드를 읽거나 바꿀 경로 없음 — PASS.
6. **schema와 다른 점 5개**: ① refresh challenge를 `auth_device_challenge`에 두고 sealed 보관 — 동등 이상(세션·용도당 열린 것 1개 unique) ② 인자 추가 — bind_proven에서 첫 refresh challenge를 같은 트랜잭션으로 저장해 더 낫다. 관리자 함수의 `p_session`은 좋으나 C3 ③ `attempts`·`canceled_at`·`approved_device_key_id` — 더 낫다 ④ `device_register_pending`·`device_approve_by_ticket` — 동등 ⑤ 감사 API 몫 — 0010 관례와 같아 동등(SE-07 done_when에서 감사 행 검증 필요). **문서에 없는 6번째 차이**(2인자 rotate 오버로드 유지·`bind_device` 회수 연기)는 C1로 보안상 열등.

## 산출 위치에 대한 메모
- PoC 임시 파일은 실행 직후 삭제했다(작업 트리 변경 없음). 코드 주석은 달지 않았다(조건부 PASS).

---

## 재검토 (2026-11-27, C1~C4 반영본)

### 판정: PASS

C1~C4가 모두 해소됐다. 남은 것은 Minor 1건(r1)과 1차의 m2·m3(SE-07 API에서 처리)이다.

### 실행한 검증
| 명령 | 결과 |
|---|---|
| `pnpm verify` | exit 0 — Test Files 190 passed / 5 skipped, Tests 2382 passed / 17 skipped(+5건), erd·openapi·codegen 일치 |
| 1차 PoC A·B·D·C 대응 테스트 | `auth-session-device.test.ts` 180·186·192행(A·B·D 거부), 159행(DoS 재현: 피해 기기 id를 주장한 pending 로그인이 active를 밀어내지 못함), 170행(만료 pending 제외) — verify에 포함돼 통과 |

### 조건별 확인
- **C1 해소**: `auth_session.policy_version`(1 = 0010 옛 경로, 2 = admit)을 둔다. 2인자 `auth_refresh_rotate`는 `policy_version <> 1`과 절대 상한 초과를 거부하고(0031:458-459), `auth_session_bind_device`는 `policy_version = 1`에만 동작한다(487). bz_app에는 `policy_version` UPDATE GRANT가 없어 값을 바꿀 수 없다. 반대 방향(옛 세션 + 5인자판)은 refresh challenge가 없어 거부된다. 옛 함수 회수는 SE-07 릴리스로 미뤘는데, 지금 상태로도 새 세션에는 우회 경로가 없으므로 수용한다.
- **C2 해소**: admit는 pending끼리만 정리하고(최대 2개), 만료는 15분이며 `p_device` 주장값으로는 폐기하지 않는다. `device_replaced`·`concurrent_limit`는 증명이 끝난 bind_proven 안에서 active 세션에만 적용하고, 사용자 행 잠금으로 동시 바인딩을 직렬화한다. 바인딩 뒤에는 만료를 절대 상한까지 올린다. 남은 영향: 비밀번호와 TOTP를 가진 공격자가 피해자의 **진행 중인 pending 로그인**은 밀어낼 수 있다. 증명된 세션에는 영향이 없고 재로그인하면 복구되므로 수용한다.
- **C3 해소**: `totp_admin_check`에 `state = 'active'`와 `absolute_expires_at`를 넣었다(326). 테스트 335-336행이 pending 세션 거부를 확인한다. 0010 `auth_session_active`는 여전히 pending을 구분하지 않는다. SE-08a의 "pending = 403"을 API 테스트로 고정해야 한다(SE-07·08a done_when).
- **C4 해소**: `app_user.totp_reset_pending`을 추가했다. 관리자 초기화가 true로 켜고, `totp_begin`은 30분 안에 redeem한 내 코드가 있어야 시작되며(502-505), `totp_accept(confirm)`이 false로 내린다. 테스트 355행이 redeem 전 거부를 확인한다. 기존 기기 경로 ①은 아직 없다. 실패 시 닫히는 방향(코드 없이는 재등록 불가)이라 안전하고, SE-07에서 추가한다.
- **m1 해소**: `totp_recovery_reenroll`이 코드 1개를 먼저 원자적으로 DELETE한다.

### 남은 지적
| # | 심각도 | 위치 | 내용·개선 |
|---|---|---|---|
| r1 | Minor | 0031:502-505 | `totp_begin`의 티켓 조건은 "30분 안에 redeem된 내 티켓이 하나라도 있음"이라서, 직전 초기화 때 redeem한 티켓이 30분 안에 다시 초기화되면 새 코드 없이 재등록할 수 있다. `k.used_at > (최근 초기화 시각)` 조건을 넣거나, `totp_admin_reset`에서 대상의 기존 티켓을 무효화한다. 악용하려면 초기화 직후 30분 안이어야 하고 비밀번호도 있어야 한다 |
| m2·m3 | Minor | 1차와 같음 | 티켓 코드는 HMAC 페퍼와 엔트로피 기준으로, pending 기기는 정리하는 쪽으로 SE-07·08a에서 처리 |

PASS 판정이므로 핵심 지점(0031 admit·bind_proven 머리 주석)에는 이미 의도가 적혀 있어 추가 주석은 달지 않았다.

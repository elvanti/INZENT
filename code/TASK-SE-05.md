# TASK-SE-05 — 마이그레이션 0031(확장): 인증·세션·기기 승인

> tasks.md SE v2 표에서 SE-05는 "SE-07에 합침"이다. 이 작업은 SE-07 행의 **마이그레이션 0031 부분**(Master 디스패치)이다. API는 건드리지 않았다(SE-07에서 연결).

## 변경 파일
- `back/db/migrations/0031_m9_se07_auth_session_device.sql` (신규)
- `back/db/test/auth-session-device.test.ts` (신규, 18건)
- `back/db/test/m9-auth.test.ts` — `auth_login_lookup` 반환 열 추가 반영(1줄)
- `back/db/test/isolation.test.ts` — `NO_APP_SELECT`에 `app.totp_reset_ticket` 추가
- `back/db/test/fixtures-m9.ts` — `totp_reset_ticket` A·B 격리 시드, `TB` import
- `tooling/erd/groups.json` — 새 표 3개 묶음 배정, `docs/erd/{schema.dbml,tenancy-auth.mmd,keys.mmd}` 재생성

## 0031 내용
| 객체 | 요점 |
|---|---|
| `auth_session.state`(`pending_device`/`active`, 기본 active), `absolute_expires_at`(NOT NULL, 기존 행 = created_at+7일) | 기본값 active는 옛 `auth_session_create` 호환용 |
| `revoke_reason` CHECK | + `device_replaced`·`concurrent_limit`·`totp_reset`·`pop_failed` |
| `app_user.email_approval_blocked_until`, `email_approval_locked` | 재설정 +24h(⑥), B2 잠금 |
| `auth_device_challenge` | bind·refresh 공용, nonce 해시(32B)+봉인본(`sealed`), 세션·용도당 열린 것 1개, 1회용 |
| `totp_reset_ticket` | 코드 해시만, 30분, 1회용, `attempts`(5회 틀리면 취소), `canceled_at`, `approved_device_key_id`(기기 1대) |
| `device_email_approval` | 표만(함수는 SE-08b) |
| `auth_session.policy_version`(1 = 옛 `auth_session_create`, 2 = admit) | C1: 옛 경로 봉쇄 표식 |
| `app_user.totp_reset_pending` | C4: 관리자 초기화 뒤 true, `totp_accept(confirm)`이 false |
| `auth_session_admit` | TOTP 필수, 사용자 행 잠금, 항상 pending_device·policy 2, **만료 15분**(절대 7일), refresh 1일. 상한은 **pending끼리만 2개**(C2) |
| `auth_bind_challenge_issue` / `auth_session_bind_proven` | B1. 반환 `(ok, device_replaced[], concurrent_revoked[])`. 불일치·누락 = ok false(challenge 닫힘, pending 유지). 일치 = active+기기 연결+만료 = 절대 상한+첫 refresh challenge, **K5는 여기서 active 세션에만**: 같은 기기 device_replaced, 다른 active 2개 이상이면 최신 1개만 남김(C2) |
| `auth_session_current_challenge` | S3 재조회(본인 세션만) |
| `auth_refresh_rotate(5인자)` | 0010 2인자판 옆 오버로드. outcome에 `proof_required`(누락, 변경 없음)·`pop_failed`(불일치, 폐기) 추가. superseded 10초 유지, pending·절대 상한 거부 |
| `device_register_pending` | pending만, active 3대·pending 3대 상한 |
| `device_approve(p_session, p_pending)` | 승인자 = active(증명된) 세션 + TOTP 5분, 잠금 해제 |
| `totp_admin_check`(내부) / `totp_admin_reset` / `totp_reset_ticket_issue` / `totp_reset_ticket_redeem` / `device_approve_by_ticket` | 조직 테넌트만, owner·admin, 자기 자신·admin→owner 불가, 호출자 세션 = **증명된 active**(C3) + TOTP 5분. 초기화 = TOTP·복구 코드 삭제+세션 전부 totp_reset+`email_approval_locked`+`totp_reset_pending` |
| `totp_begin`·`totp_accept`(0010 CREATE OR REPLACE) | C4: `totp_reset_pending`이면 30분 안에 redeem한 내 티켓 없이는 `totp_begin` 거부. confirm이 표식을 내린다. 그 전에는 TOTP가 없어 admit 불가 → 민감 작업 불가, `email_approval_locked`로 이메일 승인 불가(SE-08b가 확인) |
| 2인자 `auth_refresh_rotate`·`auth_session_bind_device`(CREATE OR REPLACE) | C1: policy 2 세션 거부(+2인자 refresh에 절대 상한 검사). 옛 판 세션은 그대로 동작 |
| `totp_recovery_reenroll` | 복구 코드 1개(원자적 DELETE, 반박 m1) → 시크릿·남은 코드 삭제+잠금 |
| `auth_login_lookup` | `email_approval_locked` 열 추가(DROP+CREATE) |
| `password_reset_consume` | `email_approval_blocked_until = now()+24h` 추가 |

RLS·GRANT: 새 표 3개 모두 RLS+FORCE, bz_app 정책·GRANT 없음(DEFINER 전용). `totp_reset_ticket`은 tenant_isolation + bz_owner 읽기·수정 내부 정책(로그인 중 컨텍스트 없는 redeem 때문). bz_app에는 `auth_session(state, absolute_expires_at)` SELECT만 추가.

## 결정·schema §11-2와 다른 점(architect 반영 요청)
1. `auth_session.pop_nonce_hash`·`pop_issued_at`은 만들지 않았다. refresh challenge도 `auth_device_challenge`(purpose refresh)에 두고 봉인본을 `sealed`에 저장해 재조회한다(§11-2 "착수 시 결정" 항목을 이 방식으로 정함).
2. `bind_proven`에 첫 refresh challenge 인자 2개, `totp_admin_reset`·`ticket_issue`에 호출자 세션 인자(TOTP 5분 확인용)를 더했다.
3. `totp_reset_ticket`에 `attempts`·`canceled_at`·`approved_device_key_id` 추가, open 인덱스 조건에 `canceled_at IS NULL`.
4. 새 함수 `device_register_pending`, `device_approve_by_ticket`(§11-2에 이름 없음, SE-08a가 migration 영역이 없어 여기 둠). `device_approve` 인자는 `(p_session, p_pending)`.
5. 감사 기록은 0010과 같이 API(SE-07) 몫. DB는 코드만 등록.
6. (C1) schema는 "0031에서 `auth_session_bind_device` EXECUTE 회수·`auth_refresh_rotate` 교체"였으나, api(SE-07 전)가 옛 함수를 쓰므로 회수하지 않고 `auth_session.policy_version`으로 새 판(2) 세션만 옛 함수에서 거부한다. 새 refresh는 5인자 오버로드. 회수는 SE-07 릴리스에서.
7. (C2) K5를 admit이 아니라 bind_proven(증명 뒤, active만)에 건다. pending 만료 15분. D-061 ⑤ "세 번째 기기 로그인"을 "기기 증명을 마친 세 번째 세션"으로 해석 — architect 확인 요청.
8. (C4) `app_user.totp_reset_pending` 열 신설(`email_approval_locked`는 복구 재등록과 겸용이라 따로 둠).
9. (r1) 재초기화·코드 발급은 대상의 이전 티켓을 redeem 여부와 무관하게 모두 취소(`canceled_at`). `totp_begin`·`device_approve_by_ticket`은 취소 안 된(= 가장 최근) 티켓만 인정. 테스트 `r1: 다시 초기화하면…`.
10. 테스트 헬퍼 `admit`은 2ms 간격을 둔다(PGlite 시계가 ms 단위라 created_at 동률 → K5 순서 시험이 흔들림).

## 감사 코드
§11-2 목록만 추가(새로 만든 것 없음): `session_bind_proof_failed`, `session_concurrent_revoke`, `refresh_pop_failed`, `totp_reset`, `totp_reset_ticket_issue`, `totp_reenroll`, `device_email_approval_request`, `device_email_approval_confirm`, `sensitive_full_view`. (`back/api/src/audit.ts`의 `AuditAction`은 SE-07에서 추가)

## SE-07 done_when에 넣을 것(planner·Master 반영 요청)
- api를 새 경로(admit·bind_proven·5인자 refresh)로 바꾸는 **같은 릴리스(0031 다음 SE-07 마이그레이션)**에서 옛 함수 3개를 회수한다: `auth_session_create`, 2인자 `auth_refresh_rotate`, `auth_session_bind_device` (bz_app EXECUTE REVOKE 또는 DROP). 같은 때 `CHECK (state <> 'active' OR device_key_id IS NOT NULL)` 추가, 남은 policy 1 세션 폐기.
- 회수 뒤 테스트: bz_app이 세 함수를 부르면 42501(또는 42883).
- 기존 기기 증명 경로 ①(비밀번호 + 기기 증명으로 재등록)을 `totp_begin` 검사에 추가(세션 없는 기기 증명 수단 필요). 그 전까지 관리자 초기화 대상은 관리자 코드 경로로만 재등록된다.
- `auth_session_active`·`auth_session_mfa`의 pending 처리(반박 C3 후반), 티켓 코드 페퍼 HMAC·엔트로피(반박 m2).

## 남은 이슈
- pending 세션 15분: 다른 기기의 승인을 기다리다 만료되면 다시 로그인해야 한다.
- pending 기기 정리 없음(반박 m3) — 3대 쌓이면 등록이 막힌다.
- `device_key_active_cap`·`device_register_pending`이 `key_generation`에 기댄다. 0035에서 세대를 지울 때 함께 바꿔야 한다.
- `sensitive_full_view`는 SE-06 용도지만 §11-2 목록이라 여기서 등록했다.

## 검증
- 반박 반영 후 `pnpm verify` exit 0 (Tests 2382 passed·17 skipped, erd:check 일치). 새 테스트: K5 증명 뒤 적용·DoS 재현·만료 pending 제외·C1 PoC A·B·D·C3 pending 관리자 세션·C4 redeem 전 totp_begin 거부. 실 PG 잡은 미실행(PGlite).
- `pnpm erd:write` → 8개 파일 기록, 이후 `erd:check` 일치.

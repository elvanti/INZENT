# 계정 수정·탈퇴 규정과 구현 현황 (조사)

- 작성: tester, 2026-11-21. 읽기 전용 조사이며 코드는 바꾸지 않았다.
- 표기: 파일:줄은 사실이다. **[추정]**은 코드·문서를 읽고 추론한 것, **[확인 필요]**는 법률 판단이 필요한 것이다. 법률 판단은 하지 않았다.
- API 경로는 모두 `/v1` 접두어 아래에 있다(`back/api/src/app.ts:61-81`). auth 모듈은 `/v1/auth`(`app.ts:65`)이다.

## 1. 요약

1. **회원정보 수정·탈퇴 규정(결정)이 없다.** decisions.md에 "탈퇴" 결정은 없다(grep 0건). 계정 관련 결정은 로그인 계정 복구(D-002a), MFA(D-002b), 키 분실(D-024), 역할 변경·마지막 owner 보호(D-030)뿐이다. 해지·파기는 범위(scope S08)와 TASK-084만 있고, **N41(보관 기간·legal hold) 법률 검토 대기로 착수 금지**다.
2. **구현된 것**: 로그아웃(현재 세션 1개), 비밀번호 재설정(이메일, 전 세션 폐기), TOTP 등록, 구성원 역할 변경, 초대, 고객·청구·증권 soft delete, 고객 동의 철회.
3. **없는 것**: 내 정보 수정(이름·전화·이메일), 로그인 상태의 비밀번호 변경, TOTP 해제, 기기 폐기, 분실 선언, 전체 세션 로그아웃, 조직 탈퇴, 구성원 제거, 계정 삭제(탈퇴), 소유권 이전, 테넌트 해지·반출·파기. 해당 API·화면이 없다.
4. **DB는 일부 준비돼 있다.** `app_user.status`에 `deleted`·`deleted_at`, `membership.status`에 `left`·`left_at`, `tenant.status`에 `closing/closed`·`purge_after`가 있다. 마지막 owner 이탈을 막는 트리거도 있다. 하지만 이 값을 쓰는 함수·API가 없다. user·tenant를 참조하는 FK 54개는 모두 기본값(NO ACTION)이라, 행을 물리 삭제하면 막힌다.
5. **감사 로그는 불변이다.** UPDATE·DELETE·TRUNCATE가 모두 차단된다. `actor_id`(FK 없음)·`ip`·`user_agent`가 남는다. 탈퇴자의 감사 행을 지우거나 익명화할 수단이 없고, 해시 체인 때문에 고칠 수도 없다. 개인정보 삭제 요구와의 관계는 [확인 필요]다.

## 2. 기능 표

상태 표기: **있음** = API와 화면이 모두 있음. **일부** = 둘 중 하나나 DB만 있음. **없음** = 어느 층에도 없음.

### 2-1. 설계사 계정(app_user)

| 기능 | 규정(결정·문서) | 구현(API · 화면 · DB) | 상태 |
|---|---|---|---|
| 내 정보 조회 | 없음 | `GET /v1/me`(`tenants/routes.ts:27`, 응답 `user{id,email,name}`·소속·보안 상태 `:35,54-65`). 화면은 AppLayout·SecurityPage가 사용 | 있음 |
| 내 정보 수정(이름·전화·회사·부서·직무) | 없음 | API **없음**(라우트 목록 77개 중 없음). DB는 `GRANT UPDATE (name, phone, company, dept, duty) ON app.app_user TO bz_app`(`0002:313`)로 준비. 화면 없음 | 일부(DB만) |
| 이메일 변경 | 없음 | 없음. `email`에 UPDATE 권한도 없다(`0002:313`). `email citext UNIQUE`(`0002:21`) | 없음 |
| 비밀번호 변경(로그인 상태) | 없음 | 없음. `password_hash`는 bz_app이 읽을 수 없고 DEFINER 함수로만 바뀐다(`0002:23` 주석). 변경 함수는 재설정용(`password_reset_consume`)뿐 | 없음 |
| 비밀번호 재설정(분실) | **D-002a**(`decisions.md:103-109`): 이메일 링크, 1회 토큰 30분, 전 세션 폐기, 알림 메일, 감사. "이메일 재설정은 TOTP를 해제하지 않는다" [제안] | `POST /v1/auth/password-reset/request`(`auth/routes.ts:345`), `/confirm`(`:390`). DB `password_reset_request`(`0010:119`)는 `status='active' AND deleted_at IS NULL`만 대상, `password_reset_consume`(`0010:134-149`)는 전 세션 폐기(`:147`). 감사 `password_reset_request`·`password_reset`. 화면 ForgotPasswordPage·ResetPasswordPage | 있음. 결정의 **"알림 메일(재설정 완료 통지)"은 없음** [사실: confirm 핸들러 `:398-411`에 메일 발송 없음] |
| TOTP 등록 | **D-002b**(`decisions.md:111-117`): 권장(선택), TOTP 먼저 | `POST /v1/auth/totp/setup`·`/confirm`·`/verify`(`auth/routes.ts:416,444,472`). 화면 SecurityPage `TotpSection`(`SecurityPage.tsx:22-`) | 있음 |
| TOTP 해제·재설정 | D-002b 감사 코드 `totp_disable` 예정. scope §5-8(`scope-draft.md:284`): "백업 코드 또는 운영자 본인확인으로 재설정" | 해제 API **없음**. DB 함수는 `totp_reject`(`0010:202`, 등록 중 취소로 보임 [추정])뿐 | 없음 |
| 로그아웃(이 세션) | 없음(관례) | `POST /v1/auth/logout`(`auth/routes.ts:333`) → `app.auth_logout`(`0010:100-109`) 현재 refresh 세션 1개 폐기. 화면 AppLayout 로그아웃 버튼(`AppLayout.tsx:25-58`) | 있음 |
| 전체 기기 로그아웃 | 없음 | API 없음. 전 세션 폐기는 비밀번호 재설정 경로에만 있다(`0010:147`) | 없음 |
| 기기(키) 목록·폐기 | **D-024**(`decisions.md:136-`), TASK-038(`tasks.md:163`, **N29 결정 대기**) | `GET /v1/devices`(`devices/routes.ts:133`), 첫 기기 등록 `POST /v1/devices/first`(`:57`). **폐기 API 없음.** DB는 `device_key.status 'revoked'` 전이와 래핑 삭제 트리거(`0003:150-157`), `GRANT UPDATE (status, revoked_at, revoke_reason)`(`0003:274`) 준비. 화면: "새 기기 추가는 준비 중"(`SecurityPage.tsx:170`) | 일부(DB만) |
| 키 분실 선언·덮어쓰기 | **D-024** 원칙 2, scope §5-8, TASK-039(`tasks.md:164`) | API 없음. DB `key_generation.status loss_pending/shredding/shredded`(`0003:9`)·UPDATE 권한(`0003:267`) | 일부(DB만) |
| 계정 삭제(탈퇴) | **없음.** scope S08(`scope-draft.md:90`)은 테넌트 해지만 다룬다. "퇴사·해지(개인): 해지 전 반출 → 유예 후 파기"(`scope-draft.md:287,443`) | API·화면 없음. DB `app_user.status IN ('active','locked','deleted')`·`deleted_at`(`0002:29,33`). bz_app에 status·deleted_at UPDATE 권한이 없다(`0002:313`). 상태를 바꾸는 함수 없음 | 일부(칸만) |
| 약관·처리방침 동의(가입 시) | scope S07(`scope-draft.md:89`), TASK-083(`tasks.md:253`) "선행 대기" | 없음(`modules/legal` 디렉터리 없음, `back/api/src/modules` 목록) | 없음 |

### 2-2. 조직 구성원(membership)·테넌트

| 기능 | 규정 | 구현 | 상태 |
|---|---|---|---|
| 구성원 역할 변경 | **D-030** 2(`decisions.md:300-306`): owner는 소유권 이전으로만, 자기 역할 변경 금지, admin은 planner/assistant만 | `PATCH /v1/tenant/members/:userId`(`tenants/routes.ts:171-228`), shared `canChangeMemberRole` 선검사 + 트리거 `app.membership_guard`(`0002:246-288`). 감사 `role_change`. 화면 OrganizationPage(`OrganizationPage.tsx:38-`) | 있음 |
| 초대·수락 | D-026 | `POST /v1/tenant/invitations`(`tenants/routes.ts:232`), `POST /v1/auth/invitations/accept`(`auth/routes.ts:513`), DB `accept_invitation`(`0002:372-`)은 `left` 상태 재가입도 처리(`0002:399-400`) | 있음 |
| 구성원 제거(관리자가 내보내기) | 권한 `member.manage`(`0004:163`). 별도 결정 없음 | API 없음. DB `GRANT UPDATE (role, status, left_at) ON app.membership`(`0002:319`), 트리거가 마지막 owner 이탈을 막음(`0002:279-284`) | 일부(DB만) |
| 조직 탈퇴(본인 나가기) | 없음 | API 없음(위와 같은 DB 준비) | 일부(DB만) |
| 마지막 owner 탈퇴·강등 | **D-030** 2: 금지(DB 트리거, 2026-11-18 확정) | `membership_guard`(`0002:279-284`), `membership_one_owner` 유일 인덱스(`0002:48`) | 있음(DB) |
| 소유권 이전 | D-030 2 "`tenant.transfer_ownership` 경로로만". 권한 행 존재(`0004:165`, MFA 필요) | **함수·API 없음**(migrations에 `transfer_ownership` 함수 0건). 트리거 주석은 "bz_owner(DEFINER 함수)" 예외로 이전 함수를 상정(`0002:244-251`) | 없음 |
| 보조자 배정·회수 | 기존 설계 | `POST /v1/tenant/assistant-assignments`(`members/routes.ts:74`), `/revoke`(`:118`) | 있음 |
| 테넌트 해지 요청·취소·파기 | scope **S08**(`scope-draft.md:90`), TASK-084(`tasks.md:254`, **N41 결정 전 착수 금지**), REFACTOR_PLAN §7(`REFACTOR_PLAN.md:623`) "N41 결정 전에는 retention·파기 비활성" | API·잡 없음(`back/jobs/src/tasks`: audit-verify·bootstrap·migrate·outbox-dispatch·seed-import). DB `tenant.status closing/closed`·`closing_requested_at`·`purge_after`(`0002:11-15`), bz_jobs 읽기 권한(`0002:308`). 엔진 `packages/shared/src/retention/tenant.ts`(요청·상태·취소·파기, 60줄)는 **앱 import 0** [사실: back·front src grep 0건] | 일부(DB·엔진만) |
| 테넌트 반출(export) | S08 "본인 기기 브라우저에서 생성"(v0.6) | 권한 `tenant.export`(`0004:164`)만. API·화면 없음 | 없음 |

### 2-3. 고객(피보험자) 데이터

| 기능 | 규정 | 구현 | 상태 |
|---|---|---|---|
| 고객 정보 정정 | 없음(일반 CRUD) | `PATCH /v1/customers/:id`(`customers/routes.ts:249`), 민감 필드 `PUT /v1/customers/:id/sensitive`(`sensitive/index.ts:114`) | 있음 |
| 고객 삭제 | schema 원칙: "사용자 삭제 대상(고객·증권·청구·첨부·파일)은 `deleted_at`. 보관기간 경과 시 파기 잡이 hard delete + DEK 파기"(`plan/schema.md:46`) | `DELETE /v1/customers/:id` = soft delete(`customers/routes.ts:295-327`, 감사 `delete`). 청구 `DELETE /v1/claims/:id`(`claims/routes.ts:448`), 증권 `DELETE /v1/policies/:id`(`customer-records/routes.ts:377`)도 soft delete. **물리 파기 잡 없음** | 일부(soft delete만) |
| 고객 동의 철회 | PR-017 N2(`review/PR-017_consents.md:11`): "철회 이력(누가·언제·방법)은 모델에 없다. 철회 접수 증빙은 TASK-044 설계에서", N42(구버전·보유기간, 법률 검토 대기) | `POST /v1/consents/:id/revoke`(`consents/routes.ts:203-226`)가 `revoked_at`만 기록한다. **감사 행 없음·철회 방법 없음** [사실: 핸들러에 `audit(` 호출 없음] | 일부 |
| 청구건 보관·파기 | scope §4-2 "청구건 3년 후 파기 후보(bocare 관측) [법률·보안 검토]"(`scope-draft.md:184`), schema `claim.retention_until` "기본 생성+3년"(`schema.md:734`), **N41**(`decisions.md:525`) | 칸만 있음(`file_object.retention_until`·`purged_at`, `0005:57,62`). 엔진 `retention/claims.ts`는 앱 import 0, **legal hold 없음**(defects #25, `review/PR-025_retention.md` 차단 1) | 일부(칸·엔진만) |
| 퇴사자의 고객 승계 | scope §5-8(`scope-draft.md:288`) "조직도 열람 불가 [가정 N30=A], 후임자는 고객에게 재수집", **N30 미결**(`decisions.md:502`) | `tenant.escrow_enabled` "[N30 대기] 결정 전 사용 금지"(`0002:12`) | 없음(결정 대기) |

## 3. 공백·위험

### 3-1. 규정은 있는데 구현이 없다

1. **D-030 소유권 이전**: 규정은 "owner는 이전으로만 바뀐다"인데 이전 함수가 없다. 그래서 지금은 owner를 바꿀 정상 경로가 없다. 마지막 owner 이탈 금지와 합치면, owner 1명인 테넌트에서 owner는 조직을 떠날 수 없다(트리거 `0002:279-284`). 의도와 맞는 제약이지만, 이전 경로가 생기기 전까지는 운영자 SQL 말고는 탈출구가 없다 [추정].
2. **D-002a 알림 메일**: 결정은 "재설정 시 전 세션 폐기·알림 메일·감사"인데 완료 알림 메일이 없다(`auth/routes.ts:390-412`). 요청 메일은 있다(`:372-385`).
3. **D-002b `totp_disable`**·scope §5-8 TOTP 재설정: 감사 코드는 계획돼 있지만 해제·재설정 경로가 없다. TOTP 기기를 잃은 사용자는 복구 코드(`mfa_recovery_code_use`, `0010:213`) 말고 수단이 없다. 운영자 본인확인 절차는 문서·코드 모두 없다.
4. **D-024 기기 폐기·분실 선언**: DB 전이·래핑 삭제 트리거는 있지만 API가 없다(TASK-038·039, N29 결정 대기).
5. **scope S08 해지·반출·파기**: 엔진과 칸만 있다. N41 전 착수 금지가 명시돼 있어 **의도된 공백**이다.
6. **PR-017 N2 동의 철회 증빙**: 철회에 감사 행이 없다. 누가 언제 철회를 입력했는지는 `revoked_at` 시각 외에 남지 않는다.

### 3-2. 구현(준비)은 있는데 규정이 없다

1. `app_user.status='deleted'`·`deleted_at`(`0002:29,33`): 탈퇴를 상정한 칸이지만, 탈퇴 규정(유예·재가입·이메일 재사용)이 없다. `email`이 UNIQUE(`0002:21`)이고 `signup_solo`(`0002:349-366`)는 상태를 보지 않고 INSERT하므로, `deleted` 계정의 이메일로는 다시 가입할 수 없다(유일성 위반).
2. `app_user.status='locked'`: 잠금 주체·해제 규정이 없다.
3. `membership.status='suspended'/'left'`·`left_at`: 탈퇴·제거 규정이 없다. 재초대 시 `left` → `active` 복귀만 정의돼 있다(`0002:399-400`).
4. 내 정보 수정 권한(`0002:313`): 이름·전화·회사·부서·직무 수정이 열려 있지만, 어떤 칸을 본인이 바꿀 수 있는지 규정이 없다(조직 테넌트에서 소속 표기 등).

### 3-3. 이용자 권리와 보존 의무가 부딪치는 곳 [확인 필요]

법률 판단은 하지 않는다. 아래는 문서에 이미 기록된 쟁점과 코드 사실을 맞춰 둔 것이다.

1. **감사 로그 vs 삭제 요구**: 감사 행은 불변이다(`audit.deny_mutation`, `0004:76-80`, anchor도 `0004:89-90`). `actor_id`·`ip`·`user_agent`가 남고 해시에 포함된다(`0011:33-39`). 탈퇴자의 삭제 요구가 감사 기록에 미치는지, 접속기록 보관 의무가 얼마인지는 [확인 필요]다. 근거 문서: `info/2026-11-04_deploy-lightsail-and-poc.md:93`("접속기록 보관 기간은 이번 조사에서 확인 불가"), scope S03(`scope-draft.md:85`).
2. **청구 보관 기간 vs 해지 즉시 파기**: N41 선택지 "(A) 법정 보관분 분리 보관 후 만료 파기 (B) 해지 30일 후 전부 파기"(`decisions.md:525`). 3년 근거는 "bocare 관측"뿐이다. 상법 소멸시효 3년과의 연관은 리뷰어 기억에 의한 추정이며 미검증이다(`review/PR-025_retention.md` "법령 가정의 출처"). 보험업법 보관 조항은 인용되지 않았다.
3. **legal hold 부재**: 분쟁·수사 중인 청구가 만료 다음 날 파기 후보가 된다(defects #25, `REFACTOR_PLAN.md:53`). 파기 잡이 없으니 지금 당장의 위험은 없지만, TASK-084의 선행 조건이다.
4. **물리 삭제가 FK에 막힌다**: `app.app_user.id`를 참조하는 FK 27개와 `app.tenant.id`를 참조하는 FK 27개가 모두 기본값(NO ACTION)이다(`docs/erd/schema.dbml`, `delete: cascade`는 claim 하위 6개뿐). 계정·테넌트 파기를 하려면 익명화(값 덮어쓰기)로 갈지, 참조 행을 먼저 지울지 정해야 한다. 앞의 경우 `app_user.name`·`email` 등을 누가 덮어쓰는지, 뒤의 경우 불변 테이블(`signature`·`claim_status_history`·`claim_document`, `0007:478-490`, `0008:66`)의 "파기 잡 예외"(`schema.md:827`)를 어떻게 여는지가 아직 없다.
5. **정정권**: 설계사 본인 정보 정정 API가 없다(2-1 "내 정보 수정"). 고객 정보 정정은 있다. 잘못 기록된 동의의 정정은 R66 `consent:correct` CLI가 계획돼 있다(`REFACTOR_PLAN.md:628`, defects R03a-1).
6. **처리정지 요구**: 문서·코드에 개념이 없다(grep 0건).
7. **위탁·재위탁 처리 종료**: 팩스·문자 벤더의 보관 기간과 파기가 [확인필요]로 남아 있다(`scope-draft.md:430,507`).

### 3-4. 설계사 계정과 고객 정보의 차이

- **설계사 계정**(app_user·membership·auth_session·device_key·user_totp): 플랫폼 전역 개체다. 여러 테넌트에 동시에 소속될 수 있다(D-001a, `decisions.md:94-95`). 그래서 "탈퇴"는 (a) 조직 탈퇴(membership `left`)와 (b) 계정 삭제(app_user `deleted`)가 다른 일이다. 규정은 둘 다 없다.
- **고객 정보**(customer·policy·claim·consent·file): 테넌트 소속이고 `owner_user_id`(등록자)가 있다. 민감 필드는 등록자의 기기 키로 암호화된다(D-024). 등록자가 탈퇴하거나 키를 잃으면 조직도 민감 필드를 열람할 수 없다(scope §5-8, N30=A 가정). 고객의 삭제 요구는 지금은 soft delete로 처리되고, 물리 파기는 N41 이후다.
- 고객 데이터에는 고객 본인의 권리(동의 철회·삭제)와 설계사(처리자)·플랫폼(수탁자)의 보존 의무가 겹친다. 위·수탁 관계는 [법률 검토 필요]로 남아 있다(`info/2026-11-04_deploy-lightsail-and-poc.md:94`).

### 3-5. 마지막 owner 탈퇴, 조직 해지 시 데이터

- 마지막 활성 owner는 강등·이탈·정지할 수 없다(D-030, `0002:279-284`). 이전 함수가 없어서, 지금은 owner가 1명이면 그 사람이 조직을 떠날 정상 경로가 없다.
- 개인 테넌트(solo)는 owner 1명이 전부다. 개인 설계사의 "탈퇴"는 사실상 테넌트 해지(S08)다. 이 등식을 명시한 결정은 없다 [추정].
- 조직 해지 시: 엔진은 요청 → 유예 30일(근거 없음, PR-025) → `purge_due`(반출 불가) → `closed`로 본다(`retention/tenant.ts`). 법정 보관분을 어떻게 다룰지는 N41 (A)/(B)로 미결이다.
- 해지 전 반출은 "본인 기기 브라우저에서 생성"이다(scope S08 v0.6). 그래서 조직 owner가 다른 구성원의 민감 필드를 반출할 수 없다 [추정: D-024 등록자 한정 원칙에서 따라 나옴].

## 4. 결정이 필요한 질문 (선택지만, 추천 없음)

1. **계정 삭제(탈퇴) 방식**: (A) soft delete(`status='deleted'`) + 유예 N일 후 익명화 (B) soft delete만, 파기는 테넌트 해지에 묶음 (C) 탈퇴 기능 없이 운영자 요청 처리
2. **탈퇴 후 이메일 재사용**: (A) 즉시 재가입 허용(익명화로 email 해제) (B) 유예 기간 동안 금지 (C) 영구 금지
3. **개인(solo) 테넌트 owner의 탈퇴**: (A) 탈퇴 = 테넌트 해지(S08 흐름) (B) 계정 탈퇴와 테넌트 해지를 따로 요청
4. **조직 탈퇴·구성원 제거 시 그 사람이 등록한 고객**: (A) 조직에 남고 민감 필드는 열람 불가(N30=A) (B) 탈퇴 전 승계 필수(N30=B 선행) (C) 등록자 고객을 함께 soft delete
5. **소유권 이전 규칙**: 받는 사람 조건 (A) 기존 admin만 (B) 아무 활성 구성원 / 수락 (A) 받는 사람 수락 필요 (B) 즉시 / MFA (A) 양쪽 (B) 주는 쪽만
6. **내 정보 수정 범위**: 이메일 변경 (A) 허용(새 주소 확인 메일) (B) 불허 / 로그인 상태 비밀번호 변경 (A) 현재 비밀번호 확인 (B) 현재 비밀번호 + TOTP / 변경 시 다른 세션 (A) 전부 폐기 (B) 유지
7. **TOTP 분실 시 재설정**: (A) 복구 코드만 (B) 복구 코드 + 운영자 본인확인 절차 (C) 이메일 확인 + 유예 시간
8. **감사 기록의 탈퇴자 식별 정보**: (A) 그대로 보관(보존 의무 기간 [확인 필요]) (B) 기간 경과 후 체인 밖 매핑만 파기(행의 `actor_id`는 남김) (C) 법률 검토 후 결정
9. **고객 동의 철회 증빙**: (A) 감사 행 추가(`consent_revoke`) (B) consent_record에 철회 방법·입력자 칸 추가 (C) 둘 다
10. **N41 해지 시 보관분**: (A) 법정 보관분 분리 보관 후 만료 파기 (B) 해지 30일 후 전부 파기(약관 고지). 기존 미결 그대로, 법률 검토 대기.

# DB 스키마 설계 (초안 v0.1)

| 버전 | 일자 | 변경 요약 | 작성 |
|---|---|---|---|
| v0.1 | 2026-11-04 | 최초 작성: scope-draft v0.2 §4·§5 개념 모델 → PostgreSQL 기준 테이블·DDL·RLS·감사 해시 체인·상태 전이·시드·마이그레이션 순서 | 아키텍트 |
| v0.2 | 2026-11-04 | N9(PostgreSQL 확정)·N13(하이브리드 청구 필드 모델 + AAD/DEK 수정안 승인) 반영: §0-1을 '승인됨'으로 전환, 봉투 형식의 버전 필드 운용 규칙 추가(§1-2), 청구 필드 모델 결정 확정 표기(§3-5). 확장 규칙은 `plan/extensibility.md` 참조 | 아키텍트 |
| v0.3 | 2026-11-04 | D-012 반영: 호스팅 표기를 "RDS 보류, 같은 서버 운영 후 분리"로 정정(DDL 변경 없음, 분리 대비 규칙은 stack-proposal §5-1). §3-7은 D-003 재검토로 **개정 대기** 표기, §9에 전달 채널 일반화 쟁점 추가 | 아키텍트 |
| v0.4 | 2026-11-11 | 사용자 답변 반영. **D-006a(V2 획일화)**: `app.claim_mode` ENUM·`claim.mode`·`claim_template.mode`·`claim.accident_category_code` 및 모드 CHECK 제거, 대상 수 1~3 단일 규칙, V1 사고구분 코드는 선택 템플릿 필드용 `claim_item`으로 개명, `simple_v1` 시드·플래그 제거. **D-001a(개인+조직 테넌트)**: A5 확정. **D-001b(개인 월 구독/조직 계약형)**: `ref.plan.billing_kind`, `subscription.contract_no`·`limits_override` 추가, 사용량 과금 칼럼은 미결 표기. **D-002a/b(이메일 계정 복구, TOTP 로그인 MFA)**: `password_reset_token`, `user_totp`, `mfa_recovery_code` 추가, KMS 용도 `totp_secret`, 감사 코드 추가. 복호화 키 계층은 **N24 결정 대기**(A2·A4 재표기, `server_kms` 래핑은 주석만) | 아키텍트 |
| v0.5 | 2026-11-11 | **D-024(기기 보관 키 + 복구 없음 + 토큰·MFA 문지기)** 반영. `user_key_pair`·`key_wrap`·`app.wrap_type` 제거 → `app.device_key`(기기 공개키, 세대), `app.key_generation`(분실 선언·유예·폐기), `app.device_enrollment`(기존 기기 승인), `app.data_key_wrap`(DEK를 기기별 래핑), `app.sensitive_reentry`(덮어쓰기 후 재입력 표시), `app.enc_dek_id()` 함수 추가. `data_key`에서 단일 래핑 칼럼 제거·세대/폐기 상태 추가. `auth_session`에 기기·MFA 시각, `app.refresh_token`(회전·재사용 탐지) 추가. `server_kms`/`server_wrap` 주석 삭제, `pepper_hmac` 용도 축소, `webauthn_credential`은 로그인 전용(PRF 비사용). RLS·열 권한·감사 코드·M2 목록·§9-5·§9-8 갱신. 다중 기기(N29)·조직 에스크로(N30)는 미결로 잠정 구조 표기. **§7 RLS 적용을 M9 일괄 → 마이그레이션별 증분으로 변경(planner Q-P1)** | 아키텍트 |
| v0.6 | 2026-11-11 | Q-P7(N38 미결): `bz_crypto` 역할 유지, 사용 주체를 api 내 `modules/sensitive` 풀로 정정(§3-0 주석, §4-1). DDL 변경 없음 | 아키텍트 |
| v0.8 | 2026-11-18 | 협업자 PR 검토 결정 반영. **D-026** §4 권한 부여 테이블 공통 원칙(쓰기 owner/admin, invited→active는 수락 DEFINER만, member_read는 active만, self_read 예외 §4-2). **D-027** `tenant_feature_flag` 쓰기 = 운영자·시드만(§0 A1, §3-2). **D-030** `support_access_grant` 24h 상한·자기 승인 금지 CHECK, 역할 변경 규칙. **D-031** `signature_request.locked_until` 삭제·`verified_at` 추가·만료 선행 갱신(§3-5, §5-2). **D-032** 감사 해시 v2(`jsonb_build_array`) + `hash_version`, S1(`chain_head` 초기값 bytea) 수정(§3-9). **D-033** `premium_krw` 월 가정(N40 대기). **D-034** 팩스 멱등 키 `fax:<tenant>:<번호>`, invoice draft 전용(§3-8, §5-2). **D-028/D-029** §7 M2 → 0002/0003 분할, 마이그레이션 실행 역할. **D-025** §4-2 격리 테스트 실행 환경 | 아키텍트 |
| v0.7 | 2026-11-11 | TASK-101 반영: `device_key.alg`·`data_key_wrap.alg` 값을 HPKE 스위트 문자열(`hpke-p256-sha256-aes256gcm`, X25519는 옵션)로 통일, 래핑 info·AAD에 tenant_id 결합 [제안], §1-1에 `alg` 서술 추가 | 아키텍트 |
| v0.9 | 2026-11-20 | 2026-11-20 R10 경로 표기 정정: §3-0 주석(158행)·§4-1 본문(1134행)의 `apps/api` → `back/api`. DDL·설계 변경 없음 | 아키텍트 |
| v1.1 | 2026-11-26 | §10 변경 초안(D-057·D-058·D-059, 반박 검토 대기): 조직 색인 키·주민번호 blind index·동의 DB 강제, 고객 동의 요청·청구 제출 동의 게이트, 보장분석 결과 표·field type 8. 마이그레이션 미작성 | 아키텍트 |
| v1.3 | 2026-11-27 | SE-02 반박 반영: §11-0 번호 재배정(제거 1차 0029 선행, 0035 제거 2차), 옛 분기 제거, §11-2 기기 바인딩 증명(`auth_device_challenge`·`auth_session_bind_proven`)·관리자 일회성 코드(`totp_reset_ticket`)·`email_approval_locked`·절대 상한 7일·refresh 누락/불일치 구분, §11-3 누락 객체(0018 `internal_key_shred*` 정책 등)·오기 정정·1차/2차 구분, §11-4 회전 중 advisory lock·`in_person` CHECK | 아키텍트 |
| v1.4 | 2026-11-27 | 구현 반영(문서 동기화, 새 설계 없음): 실제 번호 0029 SE-00·0030 SE-04·0031 SE-07a(SE-05), 남은 번호 재배정(0032 SE-07b 옛 함수 회수 신설 → 0033~0036), §11-1 0030 실구현 차이(`tenant_kek` 단일 용도·열 GRANT·`assert_dek_owner` 전환기 분기·감사 `tenant_key_status`), §11-2 0031 실구현 차이(challenge 저장 위치·`policy_version`·pending TTL 15분·K5 bind_proven 시점·티켓 무효화 규칙) | 아키텍트 |
| v1.2 | 2026-11-27 | §11 변경 초안(D-060 서버 측 암호화·D-061 인증·세션, 사용자 결정 반영): 테넌트 DEK·색인 키(KMS 래핑), 제거 객체 목록(기기 래핑·세대·분실·D-055 계열), 세션 정책·이메일 기기 승인·refresh challenge·TOTP 초기화, D-057 서버판(§10-1 대체)·D-058/059 서버판 변경분. 마이그레이션 미작성. §1-2 "소유자 구속 = 기기 래핑"·§4-1 "서버는 복호화하지 않음"·§9-8 덮어쓰기는 §11로 대체 | 아키텍트 |
| v1.0 | 2026-11-21 | D-049 A1: §2를 손그림 단일 mermaid에서 migrations 기준 묶음별 5장 요약 + `docs/erd/*.mmd` 링크로 교체, 휴면·0016 제거 예정 표기, 테이블·FK 대조 기록(§2-6). §3 이하 DDL 설계는 변경 없음 | 아키텍트 |

- 상태: **초안**. DB 엔진 **PostgreSQL 확정(D-009)**, 버전 17 기준. 호스팅은 **D-012: RDS 보류, 같은 서버에서 운영 후 추후 분리**(분리 대비 규칙 `plan/stack-proposal.md` §5-1: 연결 문자열 외부화, 슈퍼유저·호스트 결합 기능 금지, 확장은 pgcrypto·citext·pg_trgm만). 청구 필드 모델·암호문 형식은 **D-013으로 승인**. 나머지 테이블 세부는 구현 중 조정 가능(변경 규칙: `plan/extensibility.md` §4).
- 표기: **[추정]** 관측이 아닌 추론 / **[확인필요]** 추가 조사 / **[법률·보안 검토]** 전문가 검토 / **[가정 Nx]** 미결 N1~N6의 추천안을 잠정 적용한 부분.

---

## 0. 잠정 가정 (미결 사항을 추천안으로 가정)

| # | 미결 | 이 문서가 가정한 추천안 | 가정이 뒤집히면 바뀌는 곳 |
|---|---|---|---|
| A1 | N1 주민번호 저장 근거 | 주민번호 13자리는 **청구건(`claim_party.rrn_enc`)에만** 암호화 저장. 고객 DB 저장(`customer.rrn_enc`)은 컬럼은 두되 테넌트 기능 플래그 `customer_rrn_storage`가 켜진 경우에만 DB 트리거가 허용. 플래그 쓰기는 운영자·시드만(**D-027**, 테넌트 admin 불가) | §3-3 `guard_customer_rrn` 트리거, 자동 채움 흐름 |
| A2 | N2 복구 수단 | **로그인 계정 복구 = 이메일(D-002a), 복호화 키 복구 = 없음(덮어쓰기, D-024)**. 조직 에스크로는 **N30 미결**: MVP DDL에 넣지 않고 `app.wrap_recipient`에 `'org_escrow'` 값 추가 + 에스크로 키 테이블 1개로 확장 가능하게만 둔다 | `tenant.escrow_enabled/escrow_quorum`(N30 결정 전 미사용), `data_key_wrap.recipient` |
| ~~A3~~ | ~~N3 V1/V2 수용~~ | **확정(D-006a)**: V2형 단일 모델·단일 UI. 모드 개념 없음 | - |
| A4 | N4 MFA·키 재료 | **로그인 MFA = 권장(선택), 1단계 TOTP(D-002b)**. 키 재료 = **기기 보관 non-extractable 개인키(D-024)**, TOTP는 `mfa_at` 정책 게이트. 열람·전송 시 TOTP 필수 여부는 **N25 미결**(DB 영향 없음, API 정책). 다중 기기는 **N29 미결**: 이 문서는 추천안 A(기기별 키쌍 + DEK 다중 래핑)를 잠정 가정 | N29에서 B(사용자 키쌍 전달) 채택 시 `data_key_wrap` 수신자가 기기 → 사용자 키쌍으로 바뀌고 기기별 개인키 래핑 테이블 추가 |
| ~~A5~~ | ~~N5 테넌트 단위~~ | **확정(D-001a)**: 개인 테넌트(`kind='solo'`, 1인 조직) + 조직 테넌트(`kind='org'`) 둘 다 | - |
| A6 | N6 과금 | **부분 확정(D-001b)**: 개인 = 월 구독, 조직 = 솔루션 계약형(`ref.plan.billing_kind`). 팩스·문자 사용량 과금 여부는 **미결**(계량 `usage_record`는 원가 분석용으로 유지) | `plan.included`/`overage_price_krw`, `invoice.lines` |

### 0-1. scope-draft §5 대비 수정 사항 — **2026-11-04 사용자 승인(D-013)**, scope-draft v0.3 §5에 반영 완료
1. **AAD 구성 변경**: scope-draft L5의 `AAD = tenant_id | owner_user_id | 필드 유형 | key_version` → **`AAD = "bz1" | tenant_id | dek_id | field_type`**. 이유: (a) 퇴사 승계(에스크로) 시 DEK만 후임자 공개키로 재래핑하면 되는데, AAD에 owner_user_id가 있으면 본문 재암호화가 필요해진다. (b) 사용자 키쌍 회전은 DEK 재래핑만 하므로 key_version이 AAD에 있으면 같은 문제가 생긴다. 소유자 구속은 "누가 DEK를 풀 수 있는가"로 이미 보장된다.
2. **DEK 단위 변경**: "레코드 1개당 DEK 1개" → **"쓰기 배치 1회당 DEK 1개, 암호문이 자기 dek_id를 내장"**. 이유: 자동 채움은 고객 암호문을 청구 당사자 행에 **복호화 없이 복사**하는데, 같은 행에 새로 입력된 필드(신분증 등)는 해제 세션 없이 기존 DEK로 암호화할 수 없다. 암호문마다 dek_id를 품으면 한 행 안에 서로 다른 DEK의 암호문이 공존할 수 있다.
3. **KMS HMAC 키는 자동 회전을 지원하지 않는다**(AWS 문서, 확인일 2026-11-04). scope-draft §5-3의 "KMS 키는 자동 회전"은 HMAC 페퍼 키에는 해당하지 않으므로, `kms_key_version` 테이블로 수동 버전을 관리하고 새 버전 도입 시 다음 해제 때 `key_wrap`을 재생성한다.

---

## 1. 설계 원칙

| 항목 | 규칙 |
|---|---|
| 엔진 | PostgreSQL 17 (**확정**, D-009). 호스팅은 같은 서버 운영 후 분리(D-012). 스키마 3개: `ref`(플랫폼 마스터·코드), `app`(테넌트·도메인), `audit`(감사) |
| PK | `uuid`. 애플리케이션에서 **UUIDv7**(시간 정렬) 생성, DB 기본값은 `gen_random_uuid()` 폴백 |
| 시간 | 모든 시각 `timestamptz`, 서버 UTC. 날짜(생년월일·사고일)는 `date` |
| 멀티테넌시 | 모든 도메인 테이블에 `tenant_id uuid NOT NULL` + **RLS ENABLE + FORCE**. API는 트랜잭션마다 `SET LOCAL app.tenant_id / app.user_id / app.role` |
| soft delete | 사용자 삭제 대상(고객·증권·청구·첨부·파일)은 `deleted_at`. 조회 인덱스는 `WHERE deleted_at IS NULL` 부분 인덱스. 보관기간 경과 시 파기 잡이 **hard delete + DEK 파기(crypto-shred)** |
| 암호화 컬럼 | 접미사 `_enc`, 타입 `app.enc_blob`(봉투 형식 §1-1). 평문 대응 컬럼을 두지 않는다. 마스킹 표시용 평문은 별도 컬럼(`rrn_front6`, `rrn_back1`)만 [법률·보안 검토] |
| 낙관적 잠금 | 편집 대상 테이블에 `version int` |
| 금액 | 원 단위 `bigint` |
| 코드값 | 자주 바뀌는 업무 코드는 `ref.code` 테이블(FK), 시스템 상태는 PostgreSQL `ENUM` |

### 1-1. 암호문 봉투 형식 (`app.enc_blob`, bytea)
```
offset  len  내용
0       2    magic "BZ" (0x42 0x5A)
2       1    fmt_version (=1)
3       1    alg_id (1 = AES-256-GCM)
4       1    field_type_id (ref.enc_field_type, AAD에도 포함)
5       16   dek_id (app.data_key.id, uuid 바이트)
21      12   nonce (랜덤 96bit)
33      n    ciphertext
33+n    16   GCM tag
AAD = "bz1" | tenant_id | dek_id | field_type_id
```
- 본문 봉투의 `alg_id`는 데이터 암호(AES-256-GCM)이고, DEK 래핑 스위트는 `device_key.alg`·`data_key_wrap.alg`(문자열, 예 `hpke-p256-sha256-aes256gcm`)가 식별한다. 래핑 봉투 헤더 = `alg` + `enc`(캡슐화 값) + `wrapped_dek`. 곡선 교체 시 본문은 불변이고 기기 키쌍·`data_key_wrap`만 새 `alg`로 재생성한다(TASK-101).
- 파일(첨부·PDF)은 S3 객체에 같은 헤더 + 64KiB 청크 단위 GCM(청크별 nonce = 기본 nonce ‖ 청크 번호, 마지막 청크 플래그) [제안]. DB의 `file_object`가 `data_key_id`를 가진다.
- `data_key` 행의 FK는 암호문 내부에 있으므로 DB가 강제하지 못한다. 대신 (a) `data_key`는 앱에서 삭제하지 않고, (b) 파기 잡이 참조 스캔 후 고아 키만 삭제한다.

### 1-2. DEK 단위·버전 운용 규칙 (D-013)
- **DEK 단위 = 쓰기 배치 1회**(한 API 요청/잡 안에서 암호화하는 필드·파일 묶음). 레코드당 1개가 아니다. 한 행 안에 서로 다른 dek_id의 암호문이 공존할 수 있다(예: 고객에서 복사한 `rrn_enc` + 새로 입력한 `id_card_enc`).
- **AAD에 넣지 않는 것**: `owner_user_id`, `key_version`, `record_id`. 소유자 구속은 "DEK를 누구의 기기 공개키로 래핑했는가(`data_key_wrap.device_key_id`, v0.5 D-024)"로 보장한다. 따라서 기기 추가·기기 폐기·(N30 채택 시) 승계는 `data_key_wrap` 행 추가·삭제만 하고 본문은 재암호화하지 않는다. 전 기기 분실(덮어쓰기)은 래핑 행 삭제 + `data_key.status='shredded'` + 해당 암호문 NULL 처리(§9-8).
- **알고리즘·형식 변경**: `fmt_version`·`alg_id`로 판별한다. 새 버전 도입 시 복호화는 구·신 버전을 모두 지원하고, 쓰기만 신 버전으로 전환한다(병행 기간). 구 버전 암호문 재암호화는 해제 세션 중 지연 처리하거나 하지 않는다. 상세는 `plan/extensibility.md` §4-3.
- **KMS HMAC 페퍼 키**: AWS KMS HMAC 키는 자동 회전을 지원하지 않으므로 `ref.kms_key_version`으로 **수동 버전 관리**. ~~새 버전 활성화 후 다음 해제 때 `key_wrap` 재생성~~ → v0.5(D-024): 페퍼는 사용자 키 래핑에 쓰지 않으므로 이 규칙은 MFA 백업 코드 해시(선택)에만 해당한다.
- **v0.5 '해제 세션' 용어**: 이 문서의 '해제 세션'은 D-024 이후 "MFA 신선 access 토큰(`mfa_at` 5분 이내) + 기기 키를 가진 브라우저"를 뜻한다. 서버 메모리 UnlockSession은 없다.

---

## 2. ERD (migrations 기준 묶음별 5장, D-049 A1)

**원천은 `back/db/migrations/0000~0016`** 하나다. 상세 ERD(컬럼·FK·RLS/정책/트리거 주석)는 `docs/erd/`의 자동 생성물이 가진다(`pnpm erd:write`, 생성기 설명 `docs/erd/README.md`, 묶음 정의 `tooling/erd/groups.json`). 이 절은 **장별 요약과 링크만** 두고 ERD를 복붙하지 않는다(원천 이중화 금지). 전체 그림은 [`docs/erd/schema.dbml`](../docs/erd/schema.dbml). 이전의 손으로 그린 mermaid(핵심 컬럼만, 한 장)는 migrations와 어긋나 삭제했다.

- 기준 시점: 0015 적용 시 **59개** 테이블, 0016(`0016_m9_schema_cleanup.sql`)이 2개를 DROP해 **57개**(app 37·audit 4·ref 16, 아래 §2-6 집계 참조). `docs/erd/*`는 0016 반영 재생성 완료, 대조 결과 테이블 57·FK 107 일치(검수 카탈로그 조회).
- 표기: **대기** = 오픈 범위 외 휴면 테이블(D-049 D4, 테이블은 유지하고 기능만 끈다. 오픈 범위는 decisions D-049 "오픈 범위" 항목) / **사용처 0** = 오픈 범위에는 들지만 현재 api·jobs 코드가 쓰지 않음(`groups.json` `dormant`, 근거 `refactor/schema-review.md` §1-2) / **제거 예정** = 0016이 DROP.
- 아직 migrations에 없는 설계상 테이블(`fax_sender`·`fax_transmission`·`message_dispatch`·`vendor_event`(M7, §3-7), `webauthn_credential`)은 ERD에 없다. 생성되면 해당 장에 더한다.
- RLS 공통: 모든 `app` 도메인 테이블은 ENABLE+FORCE RLS, `tenant_isolation`(§4). 장별 문단은 그 위의 **추가 요점**만 적는다. 정책·트리거 수는 각 .mmd의 `%% <테이블>: RLS · 정책 · 트리거` 주석이 정본이다.

### 2-1. 장 1 테넌시·인증 (14개) — [`docs/erd/tenancy-auth.mmd`](../docs/erd/tenancy-auth.mmd)

| 구분 | 테이블 |
|---|---|
| 테넌시 | `app.tenant`, `app.app_user`, `app.membership`, `app.assistant_assignment`, `app.invitation`, `app.support_access_grant`, `app.tenant_feature_flag`, `app.tenant_counter`(청구 번호 카운터, tenant 1:1) |
| 인증 | `app.auth_session`, `app.refresh_token`, `app.password_reset_token`, `app.user_totp`(app_user 1:1), `app.mfa_recovery_code` |
| 대기 | `app.platform_staff` (운영자 콘솔 대기, 오픈 범위 외, D-049 D4) |

- 핵심 FK: `membership`(tenant, app_user) / `assistant_assignment`(tenant, app_user×2) / `invitation`·`support_access_grant`(tenant, app_user) / `auth_session`(app_user, tenant, `device_key` — 0003에서 ALTER로 추가한 장 2 참조) / `refresh_token`(auth_session, 자기 부모) / `user_totp`(app_user, `ref.kms_key_version`) / `tenant_feature_flag`(tenant, `ref.feature_flag`).
- RLS 요점: 권한 부여 테이블(`membership`·`assistant_assignment`·`invitation`·`support_access_grant`·`tenant_feature_flag`)은 §4-0(D-026·D-027·D-030) — 쓰기 owner/admin, `invited→active`는 수락 DEFINER만, 열람은 active만, `membership.self_read` 예외(§4-2). 토큰류(`refresh_token`·`password_reset_token`·`mfa_recovery_code`)는 SECURITY DEFINER 경유가 기본.

### 2-2. 장 2 키·감사 (9개) — [`docs/erd/keys.mmd`](../docs/erd/keys.mmd), [`docs/erd/audit-events.mmd`](../docs/erd/audit-events.mmd)

| 구분 | 테이블 |
|---|---|
| 키(D-024) | `app.key_generation`, `app.device_key`, `app.data_key`, `app.data_key_wrap` |
| 제거 예정 | `app.device_enrollment`(N29), `app.sensitive_reentry`(N31): **0016에서 제거 예정(D-049 D3·A3), TASK-038·039 착수 시 재설계** |
| 감사·이벤트 | `audit.chain_head`, `audit.action_code`, `audit.audit_log`(해시 체인 v2, D-032), `audit.anchor`(WORM 앵커), `app.outbox_event` |

- 핵심 FK: `device_key`→`key_generation(user_id, generation)`, 자기 승인 기기 / `data_key`→(tenant, app_user, `key_generation`) / `data_key_wrap`(data_key, device_key) 복합 PK / `audit_log.action`→`action_code`. `audit_log`·`chain_head`·`anchor`는 tenant FK 없음(체인 독립), `outbox_event`→tenant.
- RLS 요점: 기기·세대는 본인만(`self_only`). `data_key_wrap`은 `bz_crypto`만 SELECT하고 요청 기기 앞 행만(`own_device_wrap`, §4). 감사는 `deny_mutation` 트리거로 UPDATE/DELETE 불가, 열람은 owner/admin 전체·그 외 본인 행위(`audit_read`). 0016이 `app.fax_status` enum도 DROP(M7에서 재정의).
- 장 묶음 근거: A1이 말한 5장 구분에 감사가 없어 보안 경계로 같이 다루는 키 장에 붙였다(schema-review §3 "감사·키 묶음 일체").

### 2-3. 장 3 고객·계약 (7개) — [`docs/erd/customers.mmd`](../docs/erd/customers.mmd)

| 구분 | 테이블 |
|---|---|
| 사용 | `app.file_object`(암호화 파일 메타, 공통), `app.customer`, `app.customer_relation`, `app.consent_record`(0013 증거 트리거), `app.policy` |
| 대기 | `app.customer_bank_account`(기능 플래그 `customer_account_storage` 기본 off), `app.excel_import_job` — 오픈 범위 외(D-049 D4·"오픈 범위") |

- 핵심 FK: 대부분 (tenant_id, …) 복합 FK로 테넌트 일치를 강제. `customer`·`file_object`→`membership(tenant, owner_user)` / `policy`→`customer`×3·`ref.insurer`·`file_object` / `consent_record`→`customer`·`ref.consent_document`·`file_object`·`signature`(0007에서 ALTER 추가) / `file_object`→`data_key`.
- RLS 요점: `owner_scope`(소유자·owner/admin·배정된 assistant, §4). `*_enc`는 bz_app SELECT 불가(§4-1). `customer.rrn_enc`는 플래그 `customer_rrn_storage` 트리거(A1 가정). 0016이 `customer_bank_account.internal_read` 정책을 DROP하고 `customer_bump_version`·`policy_bump_version`을 `app.bump_version()` 하나로 통합(동작 동일).

### 2-4. 장 4 청구·문서·서명 (8개) — [`docs/erd/claims.mmd`](../docs/erd/claims.mmd)

| 구분 | 테이블 |
|---|---|
| 사용 | `app.claim`, `app.claim_target`(1~3), `app.claim_attachment`, `app.signature_request`, `app.signature`(불변), `app.claim_status_history`(append-only), `app.claim_document`(불변·대체) |
| 사용처 0 | `app.claim_party`(당사자 스냅숏) — 오픈 범위에 드는 테이블이며 대기 아님(D-049 D4 목록에 없음) |

- 핵심 FK: `claim`→(tenant, `membership` owner, `customer`, `ref.claim_template`, 자기 `reclaim_of`) / 자식(`claim_party`·`claim_target`·`claim_attachment`·`signature_request`·`claim_status_history`)→`claim(tenant, id)` ON DELETE CASCADE(`signature`는 CASCADE 아님) / `claim_target`→`ref.insurer`·`ref.claim_form_layout` / `claim_document`→`claim_target`·`file_object`·자기 `superseded_by`(DEFERRABLE) / `signature`→`signature_request`·`file_object`.
- RLS 요점: `claim.owner_user_id` 기준 `owner_scope` 동일 패턴을 자식에 상속. 상태 전이는 `ref.claim_status_transition`·`claim_target_transition` 표와 트리거로 강제(§5). `document_ready` 전이는 `bz_crypto`만(§4-1). `signature`·`claim_document`·`claim_status_history`는 불변 트리거.

### 2-5. 장 5 과금·ref (19개) — [`docs/erd/billing.mmd`](../docs/erd/billing.mmd), [`docs/erd/ref.mmd`](../docs/erd/ref.mmd)

| 구분 | 테이블 |
|---|---|
| 대기(과금) | `app.subscription`, `app.usage_record`, `app.invoice`(draft 전용, D-034), `ref.plan` — 구독 과금 오픈 범위 외(D-049 D4). 단 `usage_record` 계량 기존 경로(원가 분석용)는 유지 |
| 대기(코드) | `ref.code_group`, `ref.code`, `ref.code_map` — 시드 M10 전, 사용처 0(D-049 D4) |
| 사용처 0 | `ref.enc_field_type`(문서·대조용), `ref.permission`, `ref.role_permission`(E3, `role_can` 호출 0, D5 시드 대조 테스트 대상) — 대기 표기 대상 아님 |
| 사용 | `ref.kms_key_version`, `ref.feature_flag`, `ref.consent_document`, `ref.insurer`, `ref.insurer_line`, `ref.claim_template`, `ref.claim_form_layout`, `ref.claim_status_transition`, `ref.claim_target_transition` |

- 핵심 FK: `subscription`→tenant·`ref.plan` / `usage_record`·`invoice`→tenant / `insurer_line`→`insurer` / `claim_form_layout`→`claim_template`·`insurer` / `code`→`code_group`, `code_map`→`code`×2 / `role_permission`→`permission`.
- RLS 요점: `ref.*`는 tenant_id가 없는 플랫폼 마스터로 쓰기는 마이그레이션·시드 전용(정책 수는 .mmd 주석 참조). 과금 3개는 테넌트 격리 + `usage_record` append-only, `invoice` draft 가드. `claim_template`·`claim_form_layout`은 게시본 freeze 트리거.

### 2-6. 대조 기록 (2026-11-21, 0000~0016)

수단: 실행 환경에 셸이 없어 스크립트 대신 grep(ripgrep)과 수기 합산으로 셌다. 생성기 테스트(`npx vitest run tooling/erd`)는 Master가 0016 반영 후 재생성과 함께 돌려 교차 확인할 것.

| 항목 | 방법 | 수치 |
|---|---|---|
| 테이블, 0015 시점 | `CREATE TABLE` 행을 마이그레이션별로 합산(0001 2 + 0002 13 + 0003 7 + 0004 7 + 0005 10 + 0006 3 + 0007 12 + 0008 1 + 0009 4). 0010~0015는 CREATE TABLE 0건 | **59** |
| 교차 확인 | `docs/erd/schema.dbml`의 `Table` 행 수(0016 이전 생성물) | 59 일치 |
| 테이블, 0016 후 | 59 − DROP 2(`device_enrollment`, `sensitive_reentry`) | **57** (app 37·audit 4·ref 16) |
| 묶음 합산 | `groups.json` 7묶음: 14 + 키 4(0016 후) + 감사 5 + 고객 7 + 청구 8 + 과금 4 + ref 15. 장 구성: 14 + 9 + 7 + 8 + 19 | 57 일치, 누락·중복 0 |
| FK, 0015 시점 | migrations에서 `REFERENCES`·`FOREIGN KEY` 포함 행 112 + 한 행에 2개(0002:142) 1 | **113** |
| 교차 확인 | `schema.dbml`의 `Ref` 행 수 | 113 일치 |
| FK, 0016 후 | 113 − DROP 테이블 소속 6(0003의 `device_enrollment` 3, `sensitive_reentry` 3) | **107** |
| 장별 FK(자식 테이블 기준, 0016 후) | dbml `Ref`를 자식 테이블로 분류: 장1 25, 장2 11(키 9 + 감사 2), 장3 29, 장4 31, 장5 11(과금 4 + ref 7) | 합 107 일치 |

- 보조 사실: 0016은 정책 1개(`internal_read`)·enum 1개(`app.fax_status`)·함수 2개(`*_bump_version`)를 지우고 `app.bump_version()` 1개를 만든다. 테이블·FK 수에는 영향이 없다.
- `docs/erd/*`·`groups.json`은 0016 반영 재생성 완료, 대조 결과 테이블 57·FK 107 일치(검수 카탈로그 조회).

---

## 3. DDL (PostgreSQL 17)

> 실제 마이그레이션 파일은 코더가 작성한다. 아래는 구조 합의용 기준 DDL이며 이름·제약을 그대로 옮기는 것을 목표로 한다.

### 3-0. M0 기반: 확장·스키마·역할·헬퍼
```sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- digest(): 감사 해시 체인
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS pg_trgm;    -- 이름 부분 검색
CREATE SCHEMA ref; CREATE SCHEMA app; CREATE SCHEMA audit;

-- DB 역할 (BYPASSRLS 금지)
CREATE ROLE bz_owner    NOLOGIN;              -- 모든 객체 소유, 마이그레이션 전용
CREATE ROLE bz_app      LOGIN NOBYPASSRLS;    -- 웹 API
CREATE ROLE bz_crypto   LOGIN NOBYPASSRLS;    -- v0.5(D-024): 서버 복호화 없음. '민감 경로' 전용 역할 = MFA 신선 게이트를 통과한 API 모듈만 사용하는
                                              -- 별도 커넥션 풀. 유일하게 암호문·data_key_wrap SELECT 가능(브라우저로 전달만, 복호화 불가)
                                              -- v0.6(Q-P7, N38 미결): 사용 주체 = back/api 의 modules/sensitive (crypto-worker 프로세스 없음).
                                              -- 역할은 유지: bz_app 의 암호문 SELECT 불가(§4-1)를 지키고, 서버 렌더 복귀 시 프로세스 분리 비용을 줄임
CREATE ROLE bz_jobs     LOGIN NOBYPASSRLS;    -- 배치(팩스 폴링·계량·파기). 테넌트별로 컨텍스트 설정 후 처리
CREATE ROLE bz_operator LOGIN NOBYPASSRLS;    -- 운영자 콘솔 API. 고객·청구 테이블 권한 없음

CREATE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.tenant_id', true), '')::uuid $$;
CREATE FUNCTION app.current_user_id() RETURNS uuid LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;
CREATE FUNCTION app.current_role() RETURNS text LANGUAGE sql STABLE AS
  $$ SELECT NULLIF(current_setting('app.role', true), '') $$;

CREATE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

CREATE DOMAIN app.enc_blob AS bytea
  CHECK (octet_length(VALUE) >= 49 AND substring(VALUE FROM 1 FOR 2) = '\x425a'::bytea);

-- 시스템 상태 ENUM
CREATE TYPE app.insurance_line AS ENUM ('non_life','life','pet','liability');
-- app.claim_mode 제거(D-006a, V2 획일화). 모드 재도입 시 ENUM 추가 + nullable 컬럼 expand(extensibility §1)
CREATE TYPE app.tenant_role    AS ENUM ('owner','admin','planner','assistant');
-- app.wrap_type 제거(D-024: 개인키 래핑 경로 없음). DEK 수신자 구분은 §3-2 app.wrap_recipient
CREATE TYPE app.claim_status   AS ENUM ('draft','awaiting_signature','signed','document_ready',
                                        'sending','sent','partially_failed','failed','canceled');
CREATE TYPE app.target_status  AS ENUM ('pending','document_ready','queued','sending','delivered','failed','canceled');
CREATE TYPE app.fax_status     AS ENUM ('queued','submitting','submitted','sending','delivered',
                                        'failed','cancel_requested','canceled');
CREATE TYPE app.sigreq_status  AS ENUM ('pending','opened','submitted','expired','revoked','locked');
CREATE TYPE app.party_role     AS ENUM ('insured','guardian_father','guardian_mother','contractor',
                                        'beneficiary','reward_recipient','claimant','account_holder','vet');
CREATE TYPE app.file_purpose   AS ENUM ('claim_attachment','claim_document','policy_certificate',
                                        'consent_evidence','id_card','signature_image','excel_import','thumbnail');
CREATE TYPE app.usage_kind     AS ENUM ('fax_page','sms','lms','alimtalk','storage_gb_day','ocr_page');
```

### 3-1. M1 키 관리 기반 (플랫폼, 사용자 비의존)
```sql
CREATE TABLE ref.kms_key_version (            -- KMS HMAC 페퍼 키 버전 (자동 회전 미지원 → 수동 버전)
  id           smallint PRIMARY KEY,
  purpose      text NOT NULL CHECK (purpose IN ('pepper_hmac','backup_symmetric','totp_secret')),
                                              -- totp_secret: TOTP 시크릿 봉투용 대칭 키(D-002b, 자동 회전 가능)
                                              -- pepper_hmac: D-024 이후 MFA 백업 코드 해시용(선택)만. 사용자 키 래핑·파생에는 쓰지 않음
                                              -- 'server_wrap'은 D-024로 불필요(서버는 개인키를 보관·래핑하지 않음)
  kms_key_arn  text NOT NULL,                 -- 키 ARN(비밀 아님)
  status       text NOT NULL CHECK (status IN ('active','retiring','retired')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX kms_one_active ON ref.kms_key_version(purpose) WHERE status = 'active';

CREATE TABLE ref.enc_field_type (             -- 봉투 field_type_id, AAD 구성요소
  id smallint PRIMARY KEY, code text UNIQUE NOT NULL, description text
);  -- 1 rrn, 2 bank_account, 3 id_card, 4 medical_note, 5 claim_values, 6 signature_stroke, 7 file
```

### 3-2. M2 테넌트·계정·사용자 키
```sql
CREATE TABLE app.tenant (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL DEFAULT 'solo' CHECK (kind IN ('solo','org')),  -- D-001a: solo = 개인(1인 조직), org = GA/지점
  name           text NOT NULL,
  status         text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closing','closed')),
  escrow_enabled boolean NOT NULL DEFAULT false,            -- [N30 대기] 조직 에스크로 결정 전 사용 금지(항상 false)
  escrow_quorum  smallint NOT NULL DEFAULT 1 CHECK (escrow_quorum BETWEEN 1 AND 3),
  closing_requested_at timestamptz,
  purge_after    timestamptz,                               -- 해지 유예 종료 → 파기
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.app_user (                   -- 플랫폼 전역(여러 테넌트 소속 가능)
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email           citext NOT NULL UNIQUE,
  email_verified_at timestamptz,
  password_hash   text,                       -- argon2id. 키 재료로 쓰지 않음(§5-8 원칙)
  name            text NOT NULL,
  phone           text,
  company         text, dept text, duty text,
  status          text NOT NULL DEFAULT 'active' CHECK (status IN ('active','locked','deleted')),
  key_setup_done_at timestamptz,              -- 첫 기기 키 등록 + '분실 시 복구 불가' 고지 확인 시각 (온보딩 게이트, D-024)
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);

CREATE TABLE app.membership (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id  uuid NOT NULL REFERENCES app.tenant(id),
  user_id    uuid NOT NULL REFERENCES app.app_user(id),
  role       app.tenant_role NOT NULL,
  status     text NOT NULL DEFAULT 'active' CHECK (status IN ('invited','active','suspended','left')),
  invited_by uuid REFERENCES app.app_user(id),
  joined_at  timestamptz, left_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, user_id)
);
CREATE UNIQUE INDEX membership_one_owner ON app.membership(tenant_id) WHERE role = 'owner' AND status = 'active';
-- D-026: bz_app INSERT는 status='invited'만. invited→active 전이는 BEFORE UPDATE 트리거가 current_user = 'bz_owner'
--   (본인 수락 SECURITY DEFINER 함수 app.accept_invitation, TASK-015)일 때만 허용. joined_at은 bz_app UPDATE GRANT에서 제외.
-- D-030 역할 변경: role='owner'는 소유권 이전 DEFINER 함수로만 들어가고 빠진다. 자기 행의 role 변경 금지.
--   admin은 현재·다음 role이 모두 planner/assistant인 행만 바꾼다. 마지막 활성 owner의 강등·이탈 금지(D-030, 트리거로 강제)

CREATE TABLE app.assistant_assignment (       -- assistant가 대리 입력할 수 있는 planner (복호화 불가)
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  assistant_user_id uuid NOT NULL REFERENCES app.app_user(id),
  planner_user_id   uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz,
  PRIMARY KEY (tenant_id, assistant_user_id, planner_user_id)
);

CREATE TABLE app.invitation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  email citext NOT NULL, role app.tenant_role NOT NULL CHECK (role <> 'owner'),
  token_hash bytea NOT NULL UNIQUE,           -- sha256(token), 원문 미저장
  expires_at timestamptz NOT NULL, accepted_at timestamptz, created_by uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE app.platform_staff (             -- 운영자. 테넌트 멤버십과 분리
  user_id uuid PRIMARY KEY REFERENCES app.app_user(id),
  role text NOT NULL CHECK (role IN ('operator','support')),
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.support_access_grant (       -- 대리 접속: 테넌트 승인 + 기간 제한
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  staff_user_id uuid NOT NULL REFERENCES app.app_user(id),
  approved_by uuid NOT NULL REFERENCES app.app_user(id),
  reason text NOT NULL, starts_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
  revoked_at timestamptz, CHECK (expires_at > starts_at),
  CHECK (expires_at <= starts_at + interval '24 hours'),   -- D-030: 최대 24시간
  CHECK (approved_by <> staff_user_id)                      -- D-030: 자기 승인 금지
);
-- D-030: approved_by는 해당 테넌트의 active owner/admin이어야 한다(쓰기 정책 WITH CHECK 또는 트리거로 확인)

CREATE TABLE app.auth_session (               -- 로그인 세션 = refresh 토큰 계열(family) 1개 (D-024 문지기)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  active_tenant_id uuid REFERENCES app.tenant(id),
  device_key_id uuid,                         -- FK app.device_key(id)는 device_key 생성 후 ALTER로 추가(M2 내 순서). access 토큰 dev 클레임의 원천. NULL = 키 없는 기기(민감 API 불가)
  mfa_verified_at timestamptz,                -- 마지막 TOTP 검증(로그인 또는 step-up) → access 토큰 mfa_at 클레임. 정책 게이트, 키 재료 아님
  mfa_method text CHECK (mfa_method IN ('totp','recovery_code')),   -- amr 클레임
  ip inet, user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,            -- 계열 절대 만료(예: 30일 [제안])
  revoked_at timestamptz,
  revoke_reason text CHECK (revoke_reason IN ('logout','password_reset','refresh_reuse','device_revoked','key_loss','admin'))
);
CREATE INDEX auth_session_user ON app.auth_session(user_id) WHERE revoked_at IS NULL;

CREATE TABLE app.refresh_token (              -- 1회용 회전. 이미 used인 토큰 재제시 = 탈취 의심 → 세션(계열) 전체 revoke
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  uuid NOT NULL REFERENCES app.auth_session(id),
  token_hash  bytea NOT NULL UNIQUE,          -- sha256(256bit). 원문은 HttpOnly·Secure·SameSite 쿠키에만
  parent_id   uuid REFERENCES app.refresh_token(id),
  issued_at   timestamptz NOT NULL DEFAULT now(),
  expires_at  timestamptz NOT NULL,           -- 14일 [제안]
  used_at     timestamptz                     -- 회전 시 기록. 경합 대비 유예 수 초 [제안]
);
CREATE UNIQUE INDEX refresh_one_live ON app.refresh_token(session_id) WHERE used_at IS NULL;
-- access 토큰(JWT, 10분 [제안])은 저장하지 않는다. 클레임: sub, sid, tid, dev, mfa_at, amr, exp.
-- 민감 API 게이트(D-024): now() - mfa_at <= 5분 [제안] AND dev = 요청 래핑본의 device_key_id AND device_key.status='active'.
-- step-up(TOTP 재검증) 성공 시 auth_session.mfa_verified_at 갱신 후 새 access 토큰 발급.

-- D-002a 계정(로그인) 복구 = 이메일. 비밀번호만 재설정하며 복호화 키·TOTP에는 영향 없음
CREATE TABLE app.password_reset_token (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES app.app_user(id),
  token_hash   bytea NOT NULL UNIQUE,           -- sha256(256bit 토큰), 원문은 메일 링크에만
  expires_at   timestamptz NOT NULL,            -- 30분 [제안]
  used_at      timestamptz,
  requested_ip inet,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX pwreset_one_open ON app.password_reset_token(user_id) WHERE used_at IS NULL;
-- 재설정 완료 시: 해당 사용자 auth_session 전부 revoke, 감사 password_reset, 알림 메일 발송
-- 비밀번호 재설정은 device_key·data_key_wrap에 영향 없음(키 재료 아님, D-024). 기존 기기에서 재로그인하면 그대로 열람 가능

-- D-002b 로그인 MFA 1단계 = TOTP(권장, 선택). 서버가 시크릿을 알아야 하므로 키 재료가 아님(정책 게이트)
CREATE TABLE app.user_totp (
  user_id         uuid PRIMARY KEY REFERENCES app.app_user(id),
  secret_kms_enc  bytea NOT NULL,             -- KMS(purpose='totp_secret') 봉투 암호화. 사용자 키 계층(enc_blob)과 무관
  kms_key_version smallint NOT NULL REFERENCES ref.kms_key_version(id),
  algorithm       text NOT NULL DEFAULT 'SHA1', digits smallint NOT NULL DEFAULT 6, period smallint NOT NULL DEFAULT 30,
  last_used_step  bigint,                     -- 같은 코드 재사용(replay) 차단
  confirmed_at    timestamptz,                -- 첫 코드 검증 전에는 미활성
  created_at      timestamptz NOT NULL DEFAULT now(), disabled_at timestamptz
);
CREATE TABLE app.mfa_recovery_code (          -- TOTP 기기 분실 대비 1회용 백업 코드(로그인 전용, 복호화 키 복구 아님)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  code_hash bytea NOT NULL,                   -- argon2id 또는 HMAC(pepper) [제안]
  used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
-- 규칙: 이메일 비밀번호 재설정은 TOTP를 해제하지 않는다(메일 탈취 = MFA 우회 방지). TOTP 분실은 백업 코드 또는 운영자 본인확인 절차(감사 기록)

CREATE TABLE app.webauthn_credential (        -- D-024 이후: 후속 단계 '로그인 패스키' 전용. PRF는 쓰지 않음(prf_* 칼럼은 M2에서 생략 가능)
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES app.app_user(id),
  credential_id  bytea NOT NULL UNIQUE,
  public_key     bytea NOT NULL,              -- COSE
  sign_count     bigint NOT NULL DEFAULT 0,
  transports     text[] NOT NULL DEFAULT '{}',
  aaguid         uuid,
  backup_eligible boolean, backup_state boolean,   -- 동기화 패스키 여부 판단
  prf_supported  boolean NOT NULL DEFAULT false,
  prf_salt       bytea,                       -- 32B 고정 salt(비밀 아님). PRF 지원 시 필수
  nickname       text,
  rp_id          text NOT NULL,               -- RP ID 변경 시 PRF 출력이 달라져 키 복구 불가 → 기록
  created_at timestamptz NOT NULL DEFAULT now(), last_used_at timestamptz, revoked_at timestamptz,
  CHECK (NOT prf_supported OR prf_salt IS NOT NULL)
);

-- D-024: user_key_pair·key_wrap(PRF/복구 코드/보안 암호/서버 래핑)은 제거. 개인키는 서버에 존재하지 않는다.
CREATE TABLE app.key_generation (             -- 사용자 키 세대. 전 기기 분실 선언 = 세대 종료 + 그 세대 DEK 폐기(덮어쓰기)
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES app.app_user(id),
  generation       int  NOT NULL,             -- 1부터 증가
  status           text NOT NULL DEFAULT 'active'
                   CHECK (status IN ('active','loss_pending','shredding','shredded')),
  loss_declared_at timestamptz,               -- N31(a): TOTP + 이메일 확인 후 기록
  loss_cooldown_until timestamptz,            -- [N31 추천] 24h 유예. 유예 중 남은 기기·이메일 링크로 취소 → status 'active'
  shredded_at      timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, generation)
);
CREATE UNIQUE INDEX keygen_one_current ON app.key_generation(user_id) WHERE status IN ('active','loss_pending');

CREATE TABLE app.device_key (                 -- 기기(브라우저 프로필/PWA/앱 웹뷰)별 키쌍의 공개키. 개인키는 기기 IndexedDB에 non-extractable
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES app.app_user(id),
  generation    int  NOT NULL,
  alg           text NOT NULL DEFAULT 'hpke-p256-sha256-aes256gcm' CHECK (alg IN ('hpke-p256-sha256-aes256gcm','hpke-x25519-sha256-aes256gcm')),  -- HPKE base 모드 스위트(TASK-101). X25519는 지원 확인 후 [확인필요]. 곡선 교체 = 새 alg 키쌍 + 재래핑(본문 불변)
  public_key    bytea NOT NULL,               -- raw(P-256 비압축 65B / X25519 32B)
  public_key_sha256 bytea NOT NULL UNIQUE,    -- 승인 화면 지문 비교용
  platform      text NOT NULL CHECK (platform IN ('browser','pwa','ios_webview','android_webview')),
  label         text,                         -- 사용자 표시명(예: "사무실 PC Chrome"), 개인정보 금지
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','revoked')),
  approved_by_device_id uuid REFERENCES app.device_key(id),   -- NULL = 해당 세대 첫 기기
  approved_at   timestamptz,
  storage_persisted boolean,                  -- 클라이언트 navigator.storage.persisted() 보고값(진단용)
  last_seen_at  timestamptz,
  revoked_at    timestamptz,
  revoke_reason text CHECK (revoke_reason IN ('user_revoked','lost','storage_cleared','generation_shred','admin_suspend')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (user_id, generation) REFERENCES app.key_generation(user_id, generation),
  CHECK (status <> 'active' OR approved_at IS NOT NULL)
);
CREATE INDEX device_key_active ON app.device_key(user_id) WHERE status = 'active';
-- 기기 상한(활성 3대 [제안], N29)은 트리거 app.enforce_device_limit 로 검사

CREATE TABLE app.device_enrollment (          -- N29 추천 A: 새 기기 '대기' 등록 → 기존 활성 기기가 승인하며 DEK 재래핑
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          uuid NOT NULL REFERENCES app.app_user(id),
  new_device_key_id uuid NOT NULL UNIQUE REFERENCES app.device_key(id),
  code_hash        bytea NOT NULL,            -- QR/6자리 코드 해시(원문은 새 기기 화면에만)
  attempts         smallint NOT NULL DEFAULT 0,
  expires_at       timestamptz NOT NULL,      -- 10분 [제안]
  approver_device_key_id uuid REFERENCES app.device_key(id),
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','approved','rewrapping','done','expired','rejected')),
  rewrap_total     int, rewrap_done int NOT NULL DEFAULT 0,   -- 브라우저 배치 재래핑 진행(재개 가능)
  created_at       timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);
-- 첫 기기(세대 시작) 등록은 enrollment 없이 device_key(status='active', approved_by_device_id NULL)로 생성.
-- 승인 API는 approver 기기의 access 토큰(dev 클레임 = approver, mfa_at 신선)을 요구(D-024 게이트).

CREATE TABLE app.data_key (                   -- DEK: 쓰기 배치 1회당 1개 (D-013, §1-2). 래핑본은 data_key_wrap(기기별)
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),   -- 클라이언트가 UUIDv7 생성 가능(암호문에 먼저 내장)
  tenant_id        uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id    uuid NOT NULL REFERENCES app.app_user(id),
  generation       int  NOT NULL,              -- 생성 시점 소유자 키 세대 (key_generation.generation)
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','shredded')),
  created_by       text NOT NULL CHECK (created_by IN ('planner_device','customer_link','assistant_device')),
  created_at timestamptz NOT NULL DEFAULT now(), shredded_at timestamptz,
  FOREIGN KEY (owner_user_id, generation) REFERENCES app.key_generation(user_id, generation)
);
CREATE INDEX data_key_owner ON app.data_key(tenant_id, owner_user_id) WHERE status = 'active';
CREATE INDEX data_key_gen   ON app.data_key(owner_user_id, generation) WHERE status = 'active';  -- 덮어쓰기 대상 조회

CREATE TYPE app.wrap_recipient AS ENUM ('device');
  -- [N30 대기] 조직 에스크로 채택 시 'org_escrow' 값 + app.org_escrow_key 테이블 추가. 결정 전 추가 금지

CREATE TABLE app.data_key_wrap (              -- DEK를 수신자(기기) 공개키로 래핑한 사본. 기기 수만큼 행
  data_key_id    uuid NOT NULL REFERENCES app.data_key(id),
  recipient      app.wrap_recipient NOT NULL DEFAULT 'device',
  device_key_id  uuid NOT NULL REFERENCES app.device_key(id),
  alg            text NOT NULL,                -- device_key.alg와 일치. 예 'hpke-p256-sha256-aes256gcm'
  enc            bytea NOT NULL,               -- 임시 공개키(캡슐화 값)
  wrapped_dek    bytea NOT NULL,               -- HPKE base(DHKEM P-256/HKDF-SHA256/AES-256-GCM) seal(DEK). info·AAD = "bzw1"|tenant_id|data_key_id|device_key_id [제안, scope-draft §5]
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (data_key_id, device_key_id)
);
CREATE INDEX dkw_device ON app.data_key_wrap(device_key_id);   -- 기기 폐기 시 일괄 삭제, 기기 추가 시 재래핑 원본 조회
-- 규칙: 기기 폐기·분실 선언 시 해당 행은 UPDATE가 아니라 DELETE(crypto-shred). 백업 속 사본은 해당 기기 개인키가
--       없으면 무용이며, 개인키는 서버에 존재한 적이 없으므로 KMS 키 삭제 같은 추가 조치가 필요 없다.
-- 쓰기 규칙: 새 DEK는 소유자의 '현재 세대 active 기기 전부'에 래핑되어야 한다(검증: 트리거 또는 API 트랜잭션 검사 [제안]).

CREATE FUNCTION app.enc_dek_id(v app.enc_blob) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT encode(substring(v FROM 6 FOR 16), 'hex')::uuid $$;   -- 봉투 offset 5..20 = dek_id (§1-1)
-- 덮어쓰기 잡과 고아 DEK 판정에 사용. 필요 시 표현식 인덱스: CREATE INDEX ... ON app.customer (app.enc_dek_id(rrn_enc))

CREATE TABLE app.sensitive_reentry (          -- 덮어쓰기(DEK 폐기)로 비워진 민감 필드의 재입력 표시 (N31 추천 B: 지연 재수집)
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id uuid NOT NULL REFERENCES app.app_user(id),
  entity_type   text NOT NULL CHECK (entity_type IN ('customer','customer_bank_account','claim','claim_party','file_object')),
  entity_id     uuid NOT NULL,
  field         text NOT NULL,                 -- 'rrn_enc','account_enc','values_enc','id_card_enc','medical_note_enc','file'
  lost_data_key_id uuid NOT NULL REFERENCES app.data_key(id),
  lost_generation  int NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  resolved_at   timestamptz,                   -- 재입력(새 세대 DEK로 암호화) 완료
  UNIQUE (entity_type, entity_id, field)
);
CREATE INDEX reentry_open ON app.sensitive_reentry(tenant_id, owner_user_id) WHERE resolved_at IS NULL;

CREATE TABLE ref.feature_flag (key text PRIMARY KEY, default_enabled boolean NOT NULL, description text);
CREATE TABLE app.tenant_feature_flag (
  tenant_id uuid NOT NULL REFERENCES app.tenant(id), key text NOT NULL REFERENCES ref.feature_flag(key),
  enabled boolean NOT NULL, changed_by uuid REFERENCES app.app_user(id), changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);
-- D-027: bz_app은 SELECT만(INSERT/UPDATE/DELETE GRANT 없음, admin_write 정책 없음). 쓰기는 bz_operator(운영자 콘솔, 감사 flag_change)와 마이그레이션 시드만
CREATE FUNCTION app.feature_enabled(p_tenant uuid, p_key text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE((SELECT enabled FROM app.tenant_feature_flag WHERE tenant_id=p_tenant AND key=p_key),
                  (SELECT default_enabled FROM ref.feature_flag WHERE key=p_key), false) $$;
```

### 3-3. M3 고객·동의·파일
```sql
CREATE TABLE ref.code_group (code text PRIMARY KEY, name text NOT NULL, description text);
CREATE TABLE ref.code (
  group_code text NOT NULL REFERENCES ref.code_group(code),
  code       text NOT NULL,
  label      text NOT NULL,
  parent_code text,                            -- 계층(예: claim_item 실비 > 입원)
  sort_order smallint NOT NULL DEFAULT 0,
  active     boolean NOT NULL DEFAULT true,
  PRIMARY KEY (group_code, code)
);
CREATE TABLE ref.code_map (                    -- 예: 고객 직업 15종 → 청구 직업 13종 기본값
  from_group text, from_code text, to_group text, to_code text,
  PRIMARY KEY (from_group, from_code, to_group),
  FOREIGN KEY (from_group, from_code) REFERENCES ref.code(group_code, code),
  FOREIGN KEY (to_group, to_code) REFERENCES ref.code(group_code, code)
);

CREATE TABLE app.file_object (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id uuid NOT NULL REFERENCES app.app_user(id),
  purpose       app.file_purpose NOT NULL,
  storage_key   text NOT NULL UNIQUE,          -- S3 키(무작위, 의미 정보 없음)
  mime          text NOT NULL,
  size_bytes    bigint NOT NULL,               -- 평문 크기(계량용)
  cipher_bytes  bigint NOT NULL,
  data_key_id   uuid NOT NULL REFERENCES app.data_key(id),
  enc_format    smallint NOT NULL DEFAULT 1,
  sha256_cipher bytea NOT NULL,                -- 저장 무결성
  page_count    smallint,
  retention_until date,
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz, purged_at timestamptz
);
CREATE INDEX file_tenant_purpose ON app.file_object(tenant_id, purpose) WHERE deleted_at IS NULL;
CREATE INDEX file_retention ON app.file_object(retention_until) WHERE purged_at IS NULL;

CREATE TABLE app.customer (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id      uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id  uuid NOT NULL REFERENCES app.app_user(id),   -- 등록자 = 복호화 주체
  created_by_user_id uuid NOT NULL REFERENCES app.app_user(id),-- assistant 대리 입력 구분
  customer_type  text NOT NULL DEFAULT 'managed',             -- ref.code customer_type
  name           text NOT NULL,
  phone          text,                                        -- 숫자만 정규화(01012345678)
  birth_date     date,
  gender         char(1) CHECK (gender IN ('M','F')),
  rrn_front6     char(6),                                     -- 평문 [법률·보안 검토]
  rrn_back1      char(1),                                     -- 평문 [법률·보안 검토]
  rrn_enc        app.enc_blob,                                -- 13자리. [가정 A1] 플래그 ON일 때만
  job_code       text,                                        -- ref.code job_customer
  job_text       text,                                        -- '직접입력'
  workplace_name text,
  home_address   text, home_address_detail text,
  office_address text, office_address_detail text,
  is_driver      boolean,
  medical_note_enc app.enc_blob,                              -- 병력 메모(민감정보)
  memo           text CHECK (char_length(memo) <= 4000),      -- 비민감 특이사항
  created_via    text NOT NULL CHECK (created_via IN ('manual','excel','untact_link','ocr')),
  version        int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  FOREIGN KEY (tenant_id, owner_user_id) REFERENCES app.membership(tenant_id, user_id),
  CHECK (rrn_front6 IS NULL OR rrn_front6 ~ '^[0-9]{6}$'),
  CHECK (rrn_back1  IS NULL OR rrn_back1  ~ '^[0-9]$')
);
CREATE INDEX customer_owner_name ON app.customer(tenant_id, owner_user_id, name) WHERE deleted_at IS NULL;
CREATE INDEX customer_name_trgm  ON app.customer USING gin (name gin_trgm_ops) WHERE deleted_at IS NULL;
CREATE INDEX customer_phone      ON app.customer(tenant_id, phone) WHERE deleted_at IS NULL;
CREATE INDEX customer_dedup      ON app.customer(tenant_id, owner_user_id, name, birth_date, phone)
  WHERE deleted_at IS NULL;                                   -- 중복 '경고'용(유니크 아님, §5-6)
-- 주민번호 블라인드 인덱스는 만들지 않는다 (scope-draft §5-6)

CREATE FUNCTION app.guard_customer_rrn() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.rrn_enc IS NOT NULL AND NOT app.feature_enabled(NEW.tenant_id, 'customer_rrn_storage') THEN
    RAISE EXCEPTION 'customer_rrn_storage disabled for tenant (N1)' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER customer_rrn_guard BEFORE INSERT OR UPDATE OF rrn_enc ON app.customer
  FOR EACH ROW EXECUTE FUNCTION app.guard_customer_rrn();

CREATE TABLE app.customer_relation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL REFERENCES app.customer(id),
  related_customer_id uuid NOT NULL REFERENCES app.customer(id),
  relation_code text NOT NULL,                 -- ref.code relation: "customer 기준 related는 ~이다"
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (customer_id, related_customer_id), CHECK (customer_id <> related_customer_id)
);

CREATE TABLE app.customer_bank_account (       -- 옵션: 플래그 customer_account_storage
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL REFERENCES app.customer(id),
  bank_code text NOT NULL, account_enc app.enc_blob NOT NULL,  -- {number, holder_name, holder_rrn}
  label text, created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);

CREATE TABLE ref.consent_document (            -- 동의서·위임장 템플릿 버전 (S07)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_type text NOT NULL CHECK (consent_type IN
    ('collect_use','unique_id','sensitive','third_party','claim_delegation','planner_terms','privacy_policy','processing_entrustment')),
  version text NOT NULL, body_sha256 bytea NOT NULL, body_object_key text NOT NULL,
  effective_at timestamptz NOT NULL, retired_at timestamptz,
  UNIQUE (consent_type, version)
);

CREATE TABLE app.consent_record (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL REFERENCES app.customer(id),
  consent_document_id uuid NOT NULL REFERENCES ref.consent_document(id),
  granted boolean NOT NULL,
  method text NOT NULL CHECK (method IN ('in_person_signature','untact_link','paper_upload')),
  signature_id uuid,                            -- FK는 M5에서 추가
  evidence_file_id uuid REFERENCES app.file_object(id),
  collected_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  granted_at timestamptz NOT NULL, expires_at timestamptz, revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX consent_customer ON app.consent_record(tenant_id, customer_id, consent_document_id);

CREATE TABLE app.excel_import_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  file_id uuid NOT NULL REFERENCES app.file_object(id),   -- 원본도 업로드 즉시 암호화
  status text NOT NULL CHECK (status IN ('queued','validating','ready','importing','done','failed')),
  row_total int, row_ok int, row_error int,
  report jsonb NOT NULL DEFAULT '[]',          -- [{row, code}] 행 번호·오류 코드만, 개인정보 금지
  created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
);
```

### 3-4. M4 보험사·증권
```sql
CREATE TABLE ref.insurer (
  id smallint PRIMARY KEY, code text UNIQUE NOT NULL, name text NOT NULL, short_name text NOT NULL,
  logo_key text, active boolean NOT NULL DEFAULT true
);
CREATE TABLE ref.insurer_line (                -- 업권별 청구 접수 정보 (F07)
  insurer_id smallint NOT NULL REFERENCES ref.insurer(id),
  line app.insurance_line NOT NULL,
  claim_fax_number text,                        -- 미확인이면 NULL (리서치 미완)
  is_virtual_fax boolean NOT NULL DEFAULT false,
  fax_unsupported_since date,                   -- 이후 팩스 미지원
  supports_group_insurance boolean NOT NULL DEFAULT false,
  claim_limit_note text,
  source_url text, verified_at date,            -- 데이터 출처·검증일 필수 관리
  PRIMARY KEY (insurer_id, line)
);

CREATE TABLE app.policy (                       -- 보험내역(증권). D-005: 보장 항목 하위 테이블은 후순위
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL REFERENCES app.customer(id),
  insurer_id smallint REFERENCES ref.insurer(id),
  line app.insurance_line,
  product_name text NOT NULL,
  policy_number text,
  contractor_customer_id uuid REFERENCES app.customer(id), contractor_name text,
  insured_customer_id    uuid REFERENCES app.customer(id), insured_name text,
  premium_krw bigint CHECK (premium_krw >= 0),   -- D-033: 월 보험료로 가정(UI 라벨 "월 보험료" 필수). 납입 주기 칸 premium_cycle은 N40 대기
  contract_date date,
  end_term_code text, end_term_text text,       -- ref.code policy_end_term
  payment_term_code text, payment_term_text text,  -- ref.code policy_payment_term
  certificate_file_id uuid REFERENCES app.file_object(id),
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE INDEX policy_customer ON app.policy(tenant_id, customer_id) WHERE deleted_at IS NULL;
```

### 3-5. M5 청구 (템플릿·청구·당사자·대상·첨부·서명)

#### 청구 필드 모델 결정 — **F-c 하이브리드 확정(D-013, 2026-11-04)**
| 안 | 내용 | 장점 | 단점 |
|---|---|---|---|
| F-a 고정 컬럼 | 4업권 × V1/V2 필드를 모두 컬럼으로 | 타입·제약 명확 | 업권별 희소 컬럼 100개 이상, 양식 변경마다 마이그레이션, 배상책임 필드 미확정 |
| F-b EAV(`claim_field_value` 행 저장) | 필드 1개 = 행 1개 | 극도로 유연 | 조회·검증·암호화 단위가 쪼개져 복잡, 성능·가독성 나쁨 |
| **F-c 하이브리드 (확정)** | **업무 흐름이 쓰는 공통 필드는 고정 컬럼**(상태·업권·모드·사고일·사고유형·계좌 유형·지급액), **당사자는 `claim_party` 행**(역할 enum), **업권 고유 필드는 템플릿 정의 + `values jsonb`(비민감) / `values_enc`(민감, 암호화 JSON)** | 템플릿 버전으로 검증(JSON Schema/zod 공유), 업권 추가 시 DB 변경 없음, 민감·비민감 분리 명확 | jsonb 내부는 DB 제약이 약함 → 앱의 템플릿 검증 + `template_id` 고정으로 보완 |

- **V2 획일화(D-006a, v0.4)**: 청구 모드는 하나(V2형: 최대 3사, 업권별 템플릿, 서명 역할 내장)다. V1의 '단일 보험사'는 대상 1건인 V2 청구로, V1 사고구분(실비·진단금·골절 등)은 필요한 업권 템플릿에서 **선택 필드**(`claim_item`, codeGroup `claim_item`, 다중 선택, `values` jsonb)로 흡수한다 [확인필요: V2 실제 양식의 청구 항목 체크 유무, blockers의 V2 write 렌더]. V1 전용 서명 흐름은 없으며 서명 대상은 템플릿 `parties[].signature`가 정한다(`signature` 테이블 변경 없음).
- 규칙: 목록 필터·정렬·집계·상태 전이에 쓰이는 값은 반드시 고정 컬럼. 템플릿은 **게시 후 불변**(새 버전 발행), 청구는 작성 시점의 `template_id`를 고정한다.
- 민감 여부는 템플릿 스키마의 필드 속성(`sensitive: true`)으로 정의하고, 저장 시 `values_enc` 쪽으로 분리한다(예: 펫 진단명·진료내용은 민감정보로 분류 [법률·보안 검토]).
- **필드 승격 규칙**: jsonb 안의 템플릿 필드가 목록 필터·집계·상태 전이에 쓰이게 되면 고정 컬럼으로 승격한다(expand → backfill → 앱 전환 → jsonb 키 제거, `plan/extensibility.md` §4-2). 민감 필드(`values_enc` 내부)는 서버가 평문 없이 backfill할 수 없으므로 승격 대상에서 제외한다.

```sql
CREATE TABLE ref.claim_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  line app.insurance_line NOT NULL,
  version int NOT NULL,                          -- mode 컬럼 제거(D-006a)
  status text NOT NULL CHECK (status IN ('draft','published','retired')),
  schema jsonb NOT NULL,     -- {fields:[{key,type,label,sensitive,required_when,codeGroup,maxLength}],
                             --  parties:[{role,required_when,signature:true}], attachments:{maxPages:50},
                             --  sections:[...] }
  published_at timestamptz,
  UNIQUE (line, version)
);
CREATE TABLE ref.claim_form_layout (            -- 보험사별 PDF 양식 오버레이 (F12)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES ref.claim_template(id),
  insurer_id smallint REFERENCES ref.insurer(id),  -- NULL = 범용(자체 서식)
  version int NOT NULL,
  base_pdf_key text,                             -- 보험사 원본 양식 PDF(공개 서식). NULL = 자체 렌더
  base_pdf_sha256 bytea,
  field_map jsonb NOT NULL,                      -- [{field|party.role.field, page, x, y, w, size, kind:'text'|'check'|'signature'|'digits'}]
  status text NOT NULL CHECK (status IN ('draft','published','retired')),
  UNIQUE NULLS NOT DISTINCT (template_id, insurer_id, version)
);

CREATE TABLE app.tenant_counter (tenant_id uuid PRIMARY KEY REFERENCES app.tenant(id), claim_seq bigint NOT NULL DEFAULT 0);

CREATE TABLE app.claim (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id        uuid NOT NULL REFERENCES app.tenant(id),
  owner_user_id    uuid NOT NULL REFERENCES app.app_user(id),
  created_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  claim_no         bigint NOT NULL,             -- 테넌트 내 표시 번호
  line             app.insurance_line NOT NULL,  -- mode 컬럼 제거(D-006a)
  template_id      uuid NOT NULL REFERENCES ref.claim_template(id),
  status           app.claim_status NOT NULL DEFAULT 'draft',
  sign_mode        text NOT NULL CHECK (sign_mode IN ('in_person','untact')),
  source           text NOT NULL DEFAULT 'planner' CHECK (source IN ('planner','reclaim','untact_link','webzine')),
  reclaim_of_id    uuid REFERENCES app.claim(id),
  insured_customer_id uuid REFERENCES app.customer(id),   -- 고객상세 청구이력(A07)
  insured_name     text NOT NULL,                -- 목록 표시용 스냅샷
  -- accident_category_code 제거(D-006a): V1 사고구분은 템플릿 선택 필드 claim_item(values jsonb)로 흡수
  accident_type    text CHECK (accident_type IN ('disease','injury','traffic')),  -- 손해·생명. 펫은 템플릿 pet_accident_type
  accident_date    date,
  values           jsonb NOT NULL DEFAULT '{}',  -- 템플릿 비민감 값
  values_enc       app.enc_blob,                 -- 템플릿 민감 값(JSON 암호화)
  payment_type     text CHECK (payment_type IN ('existing','general','auto_transfer')),
  bank_code        text,
  account_enc      app.enc_blob,                 -- {number, holder_name, holder_rrn, holder_relation}
  notice_recipient text CHECK (notice_recipient IN ('insured','contractor','beneficiary','agent')),
  commitment_hash  bytea,                        -- 비대면 서명 시 묶인 commitment (§5-4 d)
  memo             text CHECK (char_length(memo) <= 4000),
  paid_amount_krw  bigint CHECK (paid_amount_krw >= 0),
  paid_at          date,
  submitted_at timestamptz, completed_at timestamptz,
  retention_until  date,                         -- 기본 생성+3년 [법률·보안 검토]
  version int NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz,
  UNIQUE (tenant_id, claim_no)
  -- 모드별 CHECK 2건 제거(D-006a)
);
CREATE INDEX claim_list   ON app.claim(tenant_id, owner_user_id, status, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX claim_insured ON app.claim(tenant_id, insured_customer_id) WHERE deleted_at IS NULL;
CREATE INDEX claim_retention ON app.claim(retention_until);

CREATE TABLE app.claim_party (                  -- 작성 시점 스냅샷
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  claim_id      uuid NOT NULL REFERENCES app.claim(id) ON DELETE CASCADE,
  role          app.party_role NOT NULL,
  same_as_role  app.party_role,                 -- "피보험자와 동일" 토글
  customer_id   uuid REFERENCES app.customer(id),
  name          text,
  rrn_front6    char(6), rrn_back1 char(1),
  rrn_enc       app.enc_blob,                   -- 고객 암호문 그대로 복사 가능
  phone         text,
  job_code      text,                           -- ref.code job_claim (13종)
  job_text      text,
  workplace     text,
  address       text,
  relation_code text,                           -- 피보험자 기준 관계
  id_card_type  text CHECK (id_card_type IN ('resident_card','driver_license')),
  id_card_enc   app.enc_blob,                   -- {issuer, issued_on, license_no}
  extra         jsonb NOT NULL DEFAULT '{}',    -- 수의사 연락처 등 역할별 비민감 값
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (claim_id, role),
  CHECK (same_as_role IS NULL OR same_as_role <> role)
);

CREATE TABLE app.claim_target (                 -- 보험사별 전송 단위 (1..3, D-006a 단일 규칙)
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id     uuid NOT NULL REFERENCES app.tenant(id),
  claim_id      uuid NOT NULL REFERENCES app.claim(id) ON DELETE CASCADE,
  seq           smallint NOT NULL CHECK (seq BETWEEN 1 AND 3),
  insurer_id    smallint NOT NULL REFERENCES ref.insurer(id),
  form_layout_id uuid REFERENCES ref.claim_form_layout(id),
  fax_number_snapshot text,                     -- 작성 시점 접수 팩스(가상팩스 포함)
  is_group_insurance boolean NOT NULL DEFAULT false,
  status        app.target_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (claim_id, insurer_id), UNIQUE (claim_id, seq)
);
-- 대상 수 상한 3은 CHECK(seq BETWEEN 1 AND 3) + UNIQUE(claim_id, seq)로 충분. 모드별 트리거 app.enforce_target_count 제거(D-006a)
-- 업권별 상한이 달라지면 E9 대체안 ref.claim_line_policy를 참조하는 트리거로 추가(extensibility §2-1 E9)

CREATE TABLE app.claim_attachment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_id uuid NOT NULL REFERENCES app.claim(id) ON DELETE CASCADE,
  file_id uuid NOT NULL REFERENCES app.file_object(id),
  kind text NOT NULL DEFAULT 'document' CHECK (kind IN ('document','fax_memo','id_card')),
  page_order int NOT NULL,
  image_mode text NOT NULL DEFAULT 'original' CHECK (image_mode IN ('original','scan')),
  page_count smallint NOT NULL DEFAULT 1,
  uploaded_by text NOT NULL CHECK (uploaded_by IN ('planner','customer')),
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz
);
CREATE UNIQUE INDEX attach_order ON app.claim_attachment(claim_id, page_order) WHERE deleted_at IS NULL;
-- 합계 50장 제한: 트리거 app.enforce_attachment_pages (SUM(page_count) <= 50)

CREATE TABLE app.signature_request (            -- 비대면 서명 링크 (F16)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_id uuid NOT NULL REFERENCES app.claim(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE,             -- sha256(256bit 토큰). 원문은 링크에만
  roles app.party_role[] NOT NULL,              -- 서명 요청 대상 역할
  second_factor text NOT NULL DEFAULT 'birth_date',
  attempts smallint NOT NULL DEFAULT 0, max_attempts smallint NOT NULL DEFAULT 5,
  -- D-031: locked_until 삭제. max_attempts 도달 = 영구 locked(종착), 설계사가 새 링크 발송
  verified_at timestamptz,                      -- D-031: 2차 확인 통과 시각. 재발송(token_hash 교체) UPDATE에서 NULL로 되돌림
  status app.sigreq_status NOT NULL DEFAULT 'pending',
  recipient_phone_last4 char(4),
  sent_count smallint NOT NULL DEFAULT 0, last_sent_at timestamptz,
  expires_at timestamptz NOT NULL,              -- 기본 72h [제안]
  opened_at timestamptz, submitted_at timestamptz,
  created_by uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'submitted' OR verified_at IS NOT NULL)   -- D-031: 통과 기록 없는 제출 금지
);
CREATE UNIQUE INDEX sigreq_one_open ON app.signature_request(claim_id) WHERE status IN ('pending','opened');
-- D-031 규칙:
--  1) 새 링크 생성 전, 같은 트랜잭션에서 같은 claim의 expires_at <= now() 인 pending/opened 행을 'expired'로 갱신한다
--     (sigreq_one_open 정합). attempts >= max_attempts 인데 pending/opened로 남은 행도 같은 자리에서 'locked'로 갱신.
--     한도에 도달시킨 실패 시도의 UPDATE에서도 status='locked'로 함께 바꾼다
--  2) 2차 확인 결과 저장은 조건부 UPDATE: WHERE id=$id AND attempts=$prev AND status='opened' (0행이면 재조회·재검증, #18 T1)
--  3) 제출은 verified_at IS NOT NULL AND token_hash 일치 AND status='opened' 인 행만

CREATE TABLE app.signature (                    -- 불변 (UPDATE/DELETE 차단 트리거, 파기 잡 예외)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_id uuid NOT NULL REFERENCES app.claim(id),
  party_role app.party_role NOT NULL,
  signer_name text NOT NULL,
  method text NOT NULL CHECK (method IN ('in_person','untact')),
  signature_request_id uuid REFERENCES app.signature_request(id),
  image_file_id uuid NOT NULL REFERENCES app.file_object(id),   -- PNG, 암호화
  stroke_enc app.enc_blob,                       -- 벡터 획 데이터(필압·시간), 선택
  preview_sha256 bytea NOT NULL,                 -- 서명 시 보여준 (마스킹) 미리보기 문서 해시
  commitment_sha256 bytea,                       -- 민감 필드 암호문 해시 묶음 (untact)
  consent_document_ids uuid[] NOT NULL DEFAULT '{}',
  ip inet, user_agent text, device jsonb NOT NULL DEFAULT '{}',
  signed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (claim_id, party_role)
);
ALTER TABLE app.consent_record ADD FOREIGN KEY (signature_id) REFERENCES app.signature(id);

CREATE TABLE app.claim_status_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL, claim_id uuid NOT NULL REFERENCES app.claim(id) ON DELETE CASCADE,
  from_status app.claim_status, to_status app.claim_status NOT NULL,
  actor_user_id uuid, db_role text NOT NULL DEFAULT current_user, reason text,
  at timestamptz NOT NULL DEFAULT now()
);
```

### 3-6. M6 문서 생성
```sql
CREATE TABLE app.claim_document (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_target_id uuid NOT NULL REFERENCES app.claim_target(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('fax_bundle','claim_form','consent','delegation')),
  file_id uuid NOT NULL REFERENCES app.file_object(id),    -- 새 DEK로 암호화 저장 (§5-4 e)
  form_layout_id uuid REFERENCES ref.claim_form_layout(id),
  page_count smallint NOT NULL,
  pdf_sha256 bytea NOT NULL,                     -- 평문 PDF 해시 (전송본 동일성 증빙)
  commitment_verified boolean,                   -- untact: 생성 시 commitment 일치 여부
  generated_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  generated_at timestamptz NOT NULL DEFAULT now(),
  superseded_by uuid REFERENCES app.claim_document(id)
);
CREATE INDEX claim_doc_target ON app.claim_document(claim_target_id) WHERE superseded_by IS NULL;
```

### 3-7. M7 팩스·메시지 전송
> **개정 대기(D-003 재검토, N19)**: `fax_transmission`을 채널 독립 `claim_transmission`(+ `delivery_agent`, `delivery_assignment`, `data_key_grant`)으로 일반화하는 안이 `plan/scope-draft.md` §9-2에 있다. N19 결정 전까지 아래 DDL은 구현 기준으로 쓰지 않는다. `message_dispatch`·`vendor_event`는 영향 없음.
```sql
CREATE TABLE app.fax_sender (                   -- 발신번호 등록·인증 (F14)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  number text NOT NULL,
  vendor text NOT NULL DEFAULT 'popbill',
  vendor_member_ref text,                        -- 팝빌 연동회원 ID 등 [확인필요]
  status text NOT NULL CHECK (status IN ('pending','verified','revoked')),
  verified_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, number)
);

CREATE TABLE app.fax_transmission (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  claim_target_id uuid NOT NULL REFERENCES app.claim_target(id),
  claim_document_id uuid NOT NULL REFERENCES app.claim_document(id),
  fax_sender_id uuid NOT NULL REFERENCES app.fax_sender(id),
  vendor text NOT NULL,
  request_no text NOT NULL UNIQUE,               -- 멱등 키(팝빌 요청번호로 사용)
  vendor_receipt_no text UNIQUE,                 -- 팝빌 접수번호(18자리)
  receiver_number text NOT NULL,
  page_count smallint NOT NULL,
  reserve_at timestamptz,                        -- 예약 전송(취소는 예약 10분 전까지, 팝빌)
  status app.fax_status NOT NULL DEFAULT 'queued',
  attempt smallint NOT NULL DEFAULT 1,
  retry_of_id uuid REFERENCES app.fax_transmission(id),
  vendor_result_code text, vendor_result_message text,
  next_poll_at timestamptz,
  submitted_at timestamptz, completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX fax_poll ON app.fax_transmission(next_poll_at) WHERE status IN ('submitted','sending');
CREATE INDEX fax_target ON app.fax_transmission(claim_target_id, created_at DESC);

CREATE TABLE app.message_dispatch (             -- 문자·알림톡 단건 (F17). 본문 개인정보 금지
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  channel text NOT NULL CHECK (channel IN ('sms','lms','alimtalk')),
  template_code text NOT NULL,                   -- 승인된 알림톡 템플릿 코드
  ref_type text NOT NULL, ref_id uuid NOT NULL,  -- signature_request 등
  recipient_phone_last4 char(4) NOT NULL,        -- 전화번호 원문은 저장하지 않음(원천에서 조회)
  vendor text NOT NULL, request_no text NOT NULL UNIQUE, vendor_receipt_no text,
  status text NOT NULL CHECK (status IN ('queued','submitted','delivered','failed','fallback_sms')),
  created_at timestamptz NOT NULL DEFAULT now(), completed_at timestamptz
);

CREATE TABLE app.vendor_event (                 -- 웹훅/폴링 결과 멱등 처리
  vendor text NOT NULL, external_id text NOT NULL,
  tenant_id uuid, payload_redacted jsonb NOT NULL,  -- 번호 등 마스킹 후 저장
  received_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz,
  PRIMARY KEY (vendor, external_id)
);
```

### 3-8. M8 과금·계량
```sql
CREATE TABLE ref.plan (
  id text PRIMARY KEY,                           -- 'trial','solo_monthly','org_solution' 등 (금액 미정)
  name text NOT NULL,
  billing_kind text NOT NULL CHECK (billing_kind IN ('monthly_subscription','solution_contract')),
                                                 -- D-001b: 개인 = 월 구독, 조직 = 솔루션(계약형)
  monthly_price_krw bigint,                      -- monthly_subscription만 필수. 계약형은 계약서 기준(NULL)
  included jsonb NOT NULL DEFAULT '{}',          -- [N6 잔여 미결] 사용량 과금 결정 전까지 비워 둠. 예 {"fax_page":300,...}
  overage_price_krw jsonb NOT NULL DEFAULT '{}', -- [N6 잔여 미결]
  seat_limit smallint, active boolean NOT NULL DEFAULT true,
  CHECK (billing_kind <> 'monthly_subscription' OR monthly_price_krw IS NOT NULL)
);
CREATE TABLE app.subscription (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  plan_id text NOT NULL REFERENCES ref.plan(id),
  status text NOT NULL CHECK (status IN ('trialing','active','past_due','canceled')),
  current_period_start date NOT NULL, current_period_end date NOT NULL,
  cancel_at date, pg_billing_key_ref text,       -- PG 연동 후 (빌링키 원문 아님, PG 측 참조). 월 구독 전용
  contract_no text,                              -- 솔루션 계약형: 계약서 번호(계약서 원본은 시스템 밖)
  limits_override jsonb NOT NULL DEFAULT '{}',   -- 계약형: 좌석·사용량 한도 등 plan 기본값 덮어쓰기
  created_at timestamptz NOT NULL DEFAULT now()
);
-- 개인 테넌트=월 구독, 조직 테넌트=계약형이 기본이나 DB로 강제하지 않는다(N6 잔여·소규모 조직 처리 미결)
CREATE UNIQUE INDEX sub_one_live ON app.subscription(tenant_id) WHERE status IN ('trialing','active','past_due');

CREATE TABLE app.usage_record (                 -- append-only
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  kind app.usage_kind NOT NULL,
  qty numeric(12,3) NOT NULL CHECK (qty <> 0),   -- 음수 = 환불(전송 실패 등)
  unit_cost_krw numeric(10,2),                   -- 벤더 원가(내부 분석용)
  ref_type text, ref_id uuid,
  period date NOT NULL,                          -- 해당 월 1일
  idempotency_key text NOT NULL UNIQUE,          -- D-034: 'fax:'||tenant_id||':'||vendor_receipt_no, 환불 'fax-refund:'||tenant_id||':'||vendor_receipt_no. 빈 번호 거부
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_period ON app.usage_record(tenant_id, period, kind);

CREATE TABLE app.invoice (                      -- PG 전 수동 청구, 이후 PG 결제 결과 기록
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  period date NOT NULL,
  lines jsonb NOT NULL,                          -- [{kind, included, used, overage, amount}]
  subtotal_krw bigint NOT NULL, vat_krw bigint NOT NULL, total_krw bigint NOT NULL,
  status text NOT NULL CHECK (status IN ('draft','issued','paid','void')),
  pg_payment_ref text, issued_at timestamptz, paid_at timestamptz,
  UNIQUE (tenant_id, period)
);
-- D-034(N6 결정 전 임시 규칙): plan.included·overage_price_krw가 비면 "한도 없음 = 무제한, 초과 0원".
--   invoice는 status='draft'로만 생성하고 'issued' 전이(발행)는 금지. 한도 값이 invalid면 무제한으로 열리므로 로그·알림 의무
```

### 3-9. 감사 로그 (해시 체인) — M2 직후 생성, 이후 모든 마이그레이션이 사용
```sql
CREATE TABLE audit.chain_head (
  chain_id uuid PRIMARY KEY,                     -- tenant_id. 플랫폼 이벤트 = 00000000-0000-0000-0000-000000000000
  last_seq bigint NOT NULL, last_hash bytea NOT NULL
);
CREATE TABLE audit.action_code (code text PRIMARY KEY, description text);
  -- login, login_failed, mfa, key_setup, key_unwrap, key_unwrap_failed, recovery_used, decrypt, view_full,
  -- download, pdf_generate, fax_send, fax_cancel, export, role_change, member_invite, delete, purge,
  -- support_access, escrow_rewrap, flag_change, sigreq_create, sigreq_open, sigreq_submit, sigreq_locked,
  -- password_reset_request, password_reset, totp_enroll, totp_disable, mfa_recovery_used   (v0.4, D-002a/b)
  -- v0.5(D-024) 추가: step_up, step_up_failed, refresh_reuse_detected, device_register, device_enroll_request,
  --   device_approve, device_rewrap_done, device_revoke, key_loss_declare, key_loss_cancel, key_shred,
  --   sensitive_fetch(암호문·래핑본 전달: 엔터티·필드·건수, 서버가 관측 가능한 마지막 지점), doc_upload, reentry_resolved
  -- v0.5 의미 변경: key_unwrap·key_unwrap_failed·recovery_used·escrow_rewrap 은 신규 기록 금지(코드는 이력 보존,
  --   escrow_rewrap은 N30 채택 시 재사용). decrypt·view_full은 '클라이언트 보고' 이벤트로만 기록(검증 불가 표시 meta.client_reported=true)

CREATE TABLE audit.audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  chain_id    uuid NOT NULL,
  chain_seq   bigint NOT NULL,
  tenant_id   uuid,
  actor_type  text NOT NULL CHECK (actor_type IN ('user','operator','system','customer_link')),
  actor_id    uuid,
  action      text NOT NULL REFERENCES audit.action_code(code),
  entity_type text, entity_id uuid, field text,
  purpose     text,
  request_id  uuid, ip inet, user_agent text,
  credential_id bytea,                           -- v0.5: 요청 기기 device_key_id(uuid 바이트) 또는 로그인 패스키 id
  meta        jsonb NOT NULL DEFAULT '{}',       -- 개인정보 금지(허용 키 목록으로 검사)
  at          timestamptz NOT NULL,
  hash_version smallint NOT NULL DEFAULT 2 CHECK (hash_version IN (2)),   -- D-032: 해시 정규화 버전. v1(concat_ws)은 운영 데이터 없이 폐기
  prev_hash   bytea NOT NULL,
  row_hash    bytea NOT NULL,
  UNIQUE (chain_id, chain_seq)
);
CREATE INDEX audit_tenant_at ON audit.audit_log(tenant_id, at DESC);
CREATE INDEX audit_entity ON audit.audit_log(entity_type, entity_id);

CREATE FUNCTION audit.append(
  p_tenant uuid, p_actor_type text, p_actor_id uuid, p_action text,
  p_entity_type text, p_entity_id uuid, p_field text, p_purpose text,
  p_request_id uuid, p_ip inet, p_ua text, p_credential_id bytea, p_meta jsonb
) RETURNS bigint LANGUAGE plpgsql SECURITY DEFINER SET search_path = audit, pg_temp AS $$
DECLARE
  v_chain uuid := COALESCE(p_tenant, '00000000-0000-0000-0000-000000000000');
  v_head audit.chain_head; v_at timestamptz := clock_timestamp(); v_hash bytea; v_id bigint;
BEGIN
  INSERT INTO audit.chain_head VALUES (v_chain, 0, decode(repeat('00',32),'hex')) ON CONFLICT DO NOTHING;   -- D-032 S1: bytea 32B 0
  SELECT * INTO v_head FROM audit.chain_head WHERE chain_id = v_chain FOR UPDATE;   -- 체인별 직렬화
  -- D-032 v2: jsonb 배열 텍스트. NULL은 null로 자리 유지, 문자열은 JSON 이스케이프(구분자 주입·칸 이동이 해시에 드러남).
  --   첫 원소 = hash_version(버전 칸도 해시에 묶음). meta는 중첩 jsonb로 들어가 PG jsonb 정규 출력(키 정렬)을 따른다
  v_hash := digest(v_head.last_hash || convert_to(jsonb_build_array(
              2, v_chain, v_head.last_seq + 1, p_tenant, p_actor_type, p_actor_id, p_action,
              p_entity_type, p_entity_id, p_field, p_purpose, p_request_id, host(p_ip), p_ua,
              encode(p_credential_id,'hex'), COALESCE(p_meta,'{}'::jsonb),
              to_char(v_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US'))::text, 'UTF8'), 'sha256');
  INSERT INTO audit.audit_log(chain_id, chain_seq, tenant_id, actor_type, actor_id, action, entity_type,
         entity_id, field, purpose, request_id, ip, user_agent, credential_id, meta, at, hash_version, prev_hash, row_hash)
  VALUES (v_chain, v_head.last_seq + 1, p_tenant, p_actor_type, p_actor_id, p_action, p_entity_type,
         p_entity_id, p_field, p_purpose, p_request_id, p_ip, p_ua, p_credential_id, COALESCE(p_meta,'{}'),
         v_at, 2, v_head.last_hash, v_hash) RETURNING id INTO v_id;
  UPDATE audit.chain_head SET last_seq = last_seq + 1, last_hash = v_hash WHERE chain_id = v_chain;
  RETURN v_id;
END $$;

CREATE FUNCTION audit.deny_mutation() RETURNS trigger LANGUAGE plpgsql AS
  $$ BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$;
CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE OR TRUNCATE ON audit.audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION audit.deny_mutation();

CREATE TABLE audit.anchor (                      -- 일 1회 체인 헤드를 외부 WORM 저장소에 고정
  chain_id uuid NOT NULL, chain_seq bigint NOT NULL, row_hash bytea NOT NULL,
  s3_object_key text NOT NULL,                   -- S3 Object Lock(compliance) 버킷
  anchored_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (chain_id, chain_seq)
);
REVOKE ALL ON audit.audit_log, audit.chain_head FROM PUBLIC;
GRANT SELECT ON audit.audit_log TO bz_app, bz_operator;      -- 열람은 RLS로 테넌트 제한
GRANT EXECUTE ON FUNCTION audit.append TO bz_app, bz_crypto, bz_jobs, bz_operator;
```
- 검증 잡: 체인을 처음부터 재계산해 `row_hash`·`anchor` 일치 확인, 불일치 시 경보. 재계산은 `hash_version`별 정규화로 한다(D-032). 검증 잡은 `meta::text`와 `to_char(at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US')||'Z'`로 읽는다(#23 비차단 1).
- 위 DDL은 실제 PG 통합 테스트(append 기록 → 엔진 검증)로 확인한다(#23 S1은 SQL 조각만 돌린 골든이 지나친 결함).
- 한계: DB 소유자(bz_owner) 권한이 있으면 체인 전체를 다시 쓸 수 있다. 외부 앵커(S3 Object Lock)가 그 재작성을 탐지하는 장치다.

---

## 4. RLS 정책 초안

```sql
-- 모든 tenant_id 보유 테이블에 공통 적용 (마이그레이션 헬퍼로 반복 생성)
ALTER TABLE app.customer ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.customer FORCE  ROW LEVEL SECURITY;          -- 소유자도 우회 불가
CREATE POLICY tenant_isolation ON app.customer
  USING      (tenant_id = app.current_tenant())
  WITH CHECK (tenant_id = app.current_tenant());           -- 다른 테넌트로 이동·삽입 차단

-- 테넌트 내부 가시성 (RESTRICTIVE = 위 정책과 AND)
CREATE POLICY owner_scope ON app.customer AS RESTRICTIVE
  USING (
    owner_user_id = app.current_user_id()
    OR app.current_role() IN ('owner','admin')                -- 관리자는 비민감 열람 가능, 복호화 불가
    OR (app.current_role() = 'assistant' AND EXISTS (
         SELECT 1 FROM app.assistant_assignment a
         WHERE a.tenant_id = customer.tenant_id AND a.assistant_user_id = app.current_user_id()
           AND a.planner_user_id = customer.owner_user_id AND a.revoked_at IS NULL)));
-- claim, policy(→customer 소유자), claim_* 자식 테이블은 claim.owner_user_id 기준 동일 패턴

-- 기기·세대 테이블: 본인만 (테넌트 무관). 단 공개키 조회는 쓰기 암호화용으로 넓게 허용(아래 함수)
CREATE POLICY self_only ON app.device_key       USING (user_id = app.current_user_id());
CREATE POLICY self_only ON app.key_generation   USING (user_id = app.current_user_id());
CREATE POLICY self_only ON app.device_enrollment USING (user_id = app.current_user_id());
-- 래핑본: 민감 경로(bz_crypto)에서, 요청 기기(app.device_id = 토큰 dev 클레임) 앞으로 된 행만
CREATE POLICY own_device_wrap ON app.data_key_wrap FOR SELECT TO bz_crypto USING (
  device_key_id = NULLIF(current_setting('app.device_id', true), '')::uuid
  AND EXISTS (SELECT 1 FROM app.device_key d WHERE d.id = data_key_wrap.device_key_id
              AND d.user_id = app.current_user_id() AND d.status = 'active'));
-- 쓰기 암호화용 공개키 목록: SECURITY DEFINER 함수 app.recipient_keys(owner_user_id) → 현재 세대 active 기기 (id, alg, public_key)
--   호출 허용: 같은 테넌트 구성원(assistant 대리 입력), 비대면 링크 토큰 검증된 고객 페이지(bz_app), 본인
--   [N30 대기] org_escrow 채택 시 조직 에스크로 공개키를 결과에 추가
-- mfa 신선도는 DB가 아닌 API 게이트가 강제. 심층 방어로 bz_crypto 풀은 SET LOCAL app.mfa_at 을 설정하고
--   app.mfa_fresh() (now()-mfa_at <= 5분) 를 위 정책에 AND 하는 안 [제안]

-- 감사 로그 열람: 테넌트 owner/admin 전체, 그 외 본인 행위만
CREATE POLICY audit_read ON audit.audit_log FOR SELECT TO bz_app USING (
  tenant_id = app.current_tenant() AND (app.current_role() IN ('owner','admin') OR actor_id = app.current_user_id()));

-- 운영자: 테넌트·구독·사용량만 교차 테넌트 조회. 고객·청구 테이블에는 GRANT 자체가 없음
CREATE POLICY operator_read ON app.tenant FOR SELECT TO bz_operator USING (true);

-- D-026: 구성원 정보 열람은 같은 테넌트의 active 구성원만 (invited·suspended·left 제외)
CREATE POLICY tenant_member_read ON app.app_user FOR SELECT TO bz_app USING (
  id = app.current_user_id()
  OR EXISTS (SELECT 1 FROM app.membership m
             WHERE m.user_id = app_user.id AND m.tenant_id = app.current_tenant() AND m.status = 'active'));
-- D-026 예외(§4-2): 본인 멤버십은 테넌트 무관하게 보인다(테넌트 전환 목록)
CREATE POLICY self_read ON app.membership FOR SELECT TO bz_app USING (user_id = app.current_user_id());
```

### 4-0. 권한 부여 테이블 공통 원칙 (D-026·D-027·D-030, 2026-11-18)
대상: `membership`, `assistant_assignment`, `invitation`, `support_access_grant`, `tenant_feature_flag`.
1. **쓰기는 테넌트 owner/admin만** 한다(INSERT/UPDATE/DELETE를 명령별 RESTRICTIVE 정책으로 분리해 SELECT 정책을 깨지 않게 한다, #26 확인 패턴). planner·assistant는 자기 배정·멤버십을 만들거나 고칠 수 없다.
2. **활성화는 본인 수락 SECURITY DEFINER 함수만** 한다. `membership` `invited → active`는 트리거가 `current_user = 'bz_owner'`(수락 함수)일 때만 허용하고, `joined_at`은 bz_app UPDATE GRANT에 넣지 않는다. bz_app INSERT는 `status='invited'`만.
3. **열람 정책은 active만 본다.** `tenant_member_read` 계열(구성원의 `app_user`·연락처 등)은 `membership.status='active'`로 제한한다. 초대 대상은 `invitation.email`로 표시한다.
4. **역할 변경**(D-030): owner는 소유권 이전 함수로만, 자기 역할 변경 금지, admin은 planner/assistant만 다룬다.
5. **대리 접속**(D-030): 최대 24시간, 승인자는 그 테넌트의 owner/admin, 자기 승인 금지(§3-2 CHECK).
6. **기능 플래그는 1보다 좁다**(D-027): owner/admin도 쓰지 않는다. bz_app은 SELECT만, 쓰기는 bz_operator·마이그레이션 시드만.
### 4-1. 열 단위 권한 (심층 방어, 추천)
- `bz_app`: `*_enc` 컬럼은 **INSERT/UPDATE만 허용, SELECT 불가**. 자동 채움 복사는 `SECURITY DEFINER` 함수 `app.copy_party_from_customer(claim_id, role, customer_id)`로 DB 안에서 수행한다. 웹 API 프로세스가 암호문조차 읽지 않으므로 API 침해 시 노출면이 줄어든다.
- `bz_crypto`: 암호문 SELECT 가능. `claim.status`를 `document_ready`로 바꾸는 유일한 역할(§5 트리거에서 `current_user` 검사). v0.5(D-024): 이 역할도 **복호화하지 않는다**. 브라우저가 생성·암호화해 올린 문서를 MFA 신선 게이트 경로에서 등록할 때 `document_ready` 전이를 수행한다. v0.6(N38 미결): 이 역할의 커넥션 풀은 `back/api/src/modules/sensitive`에서만 만든다(별도 crypto 워커 프로세스 없음). §5 트리거 오류 문구의 'crypto worker'는 이 민감 경로를 뜻한다.
- v0.5: 쓰기는 브라우저가 암호화한 `enc_blob`과 `data_key`·`data_key_wrap` 행을 **한 트랜잭션**으로 제출한다. API는 봉투 헤더 검사(magic, fmt, dek_id 존재, 래핑이 현재 세대 active 기기 전부를 덮는지)만 하고 내용은 볼 수 없다.
- 부작용: `SELECT *`가 실패하므로 ORM 쿼리는 컬럼을 명시해야 한다.

### 4-2. 운영 규칙
- 커넥션 풀 사용 시 **세션 `SET` 금지, 트랜잭션마다 `SET LOCAL`** (풀 재사용 시 컨텍스트 누수 방지). 설정 해제 후 값이 빈 문자열이 되므로 `NULLIF(...,'')` 헬퍼를 쓴다.
- 앱 역할에 `BYPASSRLS` 부여 금지. 배치(`bz_jobs`)도 테넌트를 순회하며 컨텍스트를 설정한다.
- **테넌트 격리 자동 테스트**: 테넌트 A 컨텍스트에서 B의 모든 테이블 SELECT/UPDATE/DELETE/INSERT가 0행·오류인지 CI에서 검사(테이블 목록은 `information_schema`에서 자동 수집해 누락 방지).
  - **명시적 예외(D-026)**: `membership` `self_read`로 A 컨텍스트에서도 **본인의 B 멤버십 행과 B 테넌트의 id·name**이 보인다(테넌트 전환 목록). 이 외의 B 행은 0행이어야 한다. 격리 테스트는 이 예외를 허용 목록으로 두고, 본인 아닌 B 멤버십·B 테넌트의 다른 칸이 보이면 실패한다.
  - **실행 환경(D-025)**: 로컬·단위는 PGlite. CI에는 `postgres:17` 서비스 컨테이너 잡에서 같은 테스트를 **실제 LOGIN 역할 + node-postgres 풀**로 돌린다(풀 재사용 누수, `session_user` 검사 포함). 이 잡 초록이 TASK-014 착수 전 게이트.
---

## 5. 상태 enum과 전이 규칙

### 5-1. claim_status
```
draft ──(대면 서명 완료)──────────────> signed
draft ──(비대면 링크 발급)────────────> awaiting_signature ──(고객 제출)──> signed
awaiting_signature ──(링크 취소·수정)──> draft
signed ──(수정: 서명 무효화)──────────> draft
signed ──(MFA 신선 + 브라우저 생성 문서 업로드, bz_crypto 경로만)──> document_ready
document_ready ──(수정: 문서 무효화)──> draft
document_ready ──(전송 시작)──────────> sending
sending ──> sent | partially_failed | failed | canceled(예약 전량 취소)
partially_failed | failed ──(재시도)──> sending
draft | awaiting_signature | signed ──> canceled
sent: 종단(메모·지급액만 수정). 재청구는 새 claim(reclaim_of_id)
삭제: 상태가 아닌 deleted_at (sending 중 삭제 금지)
```
| 화면 탭 | 상태 |
|---|---|
| 청구 완료 | sent |
| 비대면 대기 | awaiting_signature |
| 실패 | failed, partially_failed |
| 작성 중(신규) | draft, signed, document_ready |

```sql
CREATE TABLE ref.claim_status_transition (
  from_status app.claim_status NOT NULL, to_status app.claim_status NOT NULL,
  crypto_only boolean NOT NULL DEFAULT false, PRIMARY KEY (from_status, to_status)
);
CREATE FUNCTION app.enforce_claim_transition() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t ref.claim_status_transition;
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    SELECT * INTO t FROM ref.claim_status_transition WHERE from_status = OLD.status AND to_status = NEW.status;
    IF NOT FOUND THEN RAISE EXCEPTION 'illegal claim transition % -> %', OLD.status, NEW.status; END IF;
    IF t.crypto_only AND current_user <> 'bz_crypto' THEN RAISE EXCEPTION 'transition requires crypto worker'; END IF;
    INSERT INTO app.claim_status_history(tenant_id, claim_id, from_status, to_status, actor_user_id)
    VALUES (NEW.tenant_id, NEW.id, OLD.status, NEW.status, app.current_user_id());
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER claim_transition BEFORE UPDATE OF status ON app.claim
  FOR EACH ROW EXECUTE FUNCTION app.enforce_claim_transition();
```
- claim 상태는 대상(`claim_target`) 상태의 집계로 갱신: 모두 delivered → sent / 일부 failed → partially_failed / 모두 failed → failed.

### 5-2. target_status / fax_status / sigreq_status
```
target: pending → document_ready → queued → sending → delivered | failed ; queued(예약) → canceled ; failed → queued(재시도)
fax:    queued → submitting → submitted → sending → delivered | failed
        submitted(예약, reserve_at-10분 이전) → cancel_requested → canceled
        failed → (새 행, retry_of_id, attempt+1)  ※ 즉시 전송은 취소 불가(팝빌)
        재시도 정책: 해제 세션 TTL 내 자동 최대 2회, 이후 수동(재인증) 또는 벤더 재전송(접수 후 60일 내)
        ※ v0.5(D-024): 서버는 PDF를 재생성할 수 없다. 자동 재시도는 벤더 측 보관 문서 재전송만, 그 외는 브라우저 재업로드(재 step-up). M7은 N19 결정 후 재작성
sigreq: pending → opened → submitted ; pending|opened → expired(시간) | revoked(설계사) | locked(2차 확인 5회 실패, 종착)
        ※ D-031: 시간 만료는 저장된 상태로 남긴다 — 새 링크 생성 전 같은 트랜잭션에서 expired로 갱신. submitted는 verified_at 필수
```
- 계량: fax `delivered` 확정 시 `usage_record(fax_page, page_count)`, 실패 환불이 필요하면 음수 행. 멱등 키 = **`fax:<tenant_id>:<vendor_receipt_no>`**, 환불 = `fax-refund:<tenant_id>:<vendor_receipt_no>`(D-034: 벤더 계정 공유 시 테넌트 간 접수번호 충돌 방지, 저장 키와 일관).

---

## 6. 코드 테이블 (bocare 관측 근거)

| group_code | 값 (관측 원문) | 근거 |
|---|---|---|
| `customer_type` | managed(관리고객), prospect(가망고객) | 보고서 §1-2 regist_type |
| `job_customer` (15) | 주부, 학생, 교직원, 농업·광업·축산업, 운송업, 사무직, 전문직, 개인사업자, 법인사업자, 보험설계사, 금융업, 제조업, 건설업, 공무원, 직접입력 | §1-2 job |
| `job_claim` (13) | 사무직, 영업직, 관리직, 생산직, 서비스직, 자영업, 전문직, 공무원, 군인, 주부, 학생, 무직, 기타 | §4-2 insuredJobSelect |
| `relation` | 본인, 배우자, 부, 모, 부모, 자녀, 형제자매, 기타(직접입력) | §4-2 생명 수익자 관계 + 친권자(아버지/어머니) |
| `guardian_mode` | joint(공동), single(단독) | §4-2 guardianMode |
| `claim_item` (계층, 구 `accident_category_v1`) | 실비 > {공통, 입원, 통원} / 진단금 > {공통, 암, 뇌질환, 심질환} / 골절·수술·깁스·치아 / 태아 / 장해 / 사망. D-006a로 고정 컬럼이 아니라 템플릿 선택 필드용 | §4-1 accidentCategory |
| `accident_type_v2` | disease(질병), injury(상해), traffic(교통) | §4-2 |
| `pet_accident_type` | 질병, 상해, 재물, 배상 | §4-2 펫 |
| `pet_claim_collateral` | 진료비, 진단, 수술, 사망, 양육, 배상책임 대인, 직접입력 | §4-2 펫 claimCollateral |
| `pet_claim_kind` | 신규, 추가 | §4-2 펫 claimType |
| `payment_type` | existing(기지급), general(일반), auto_transfer(자동이체) | §4-2 계좌 |
| `notice_recipient` | 피보험자, 계약자, 수익자, 설계사 | §4-2 |
| `id_card_type` | 주민등록증, 운전면허증 | §4-2 생명 |
| `bank` | 금융결제원 은행 코드 [확인필요: 공식 코드표] | §4-2 bankNameSelect |
| `policy_end_term` | 1~30년, 50~100세, 종신, 직접입력 | §1-7 endDate |
| `policy_payment_term` | 일시납, 전기납, 1~30년, 50~100세, 직접입력 | §1-7 paymentTerm |
| `consult_kind` (후순위, 테이블 없음) | 전화상담, 초회상담, 정보수집, 상품제안, 계약체결, 증권전달, 기타상담 | §3-2. 상담 기능은 MVP 범위 밖이라 코드만 예약 |
| `interest` (후순위) | 투자, 저축, 대출, 부동산, 세금, 여행, 독서, 운동, 건강, 동물, 창업, 은퇴 | §1-2 customized_title |

**`code_map` 직업 15→13 기본 매핑 (제안, 자동 채움 후 사용자 확인 필수 [추정])**
| 고객 직업 | 청구 직업 | | 고객 직업 | 청구 직업 |
|---|---|---|---|---|
| 주부 | 주부 | | 법인사업자 | 관리직 |
| 학생 | 학생 | | 보험설계사 | 영업직 |
| 교직원 | 전문직 | | 금융업 | 사무직 |
| 농업·광업·축산업 | 생산직 | | 제조업 | 생산직 |
| 운송업 | 서비스직 | | 건설업 | 생산직 |
| 사무직 | 사무직 | | 공무원 | 공무원 |
| 전문직 | 전문직 | | 직접입력 | 기타(직접입력 텍스트 복사) |
| 개인사업자 | 자영업 | | | |

---

## 7. 마이그레이션 순서

| 순서 | 이름 | 내용 | 선행 |
|---|---|---|---|
| M0 | base | 확장, 스키마, DB 역할, 헬퍼 함수, enc_blob 도메인, ENUM | - |
| M1 | key_infra | `ref.kms_key_version`, `ref.enc_field_type` (사용자 비의존 키 관리 기반) | M0 |
| M2 (`0002`) | tenancy_auth | **D-028 분할 1/2(TASK-012)**: tenant, app_user, membership, assistant_assignment, invitation, platform_staff, support_access_grant, auth_session(`device_key_id`는 FK 없이), password_reset_token, user_totp, mfa_recovery_code, feature_flag(ref.feature_flag·tenant_feature_flag·feature_enabled), `signup_solo`. webauthn_credential(로그인 전용)은 후속 단계에 생성해도 됨 | M1 |
| M2 (`0003`) | keys_tokens | **D-028 분할 2/2(TASK-036)**: key_generation, device_key, device_enrollment, data_key, data_key_wrap, `enc_dek_id()`, refresh_token, `auth_session.device_key_id` FK 추가(ALTER), sensitive_reentry(data_key 참조) | `0002` |
| M2a | audit | audit 스키마 전체(체인·append 함수 v2·불변 트리거·anchor). 이후 모든 기능이 사용 | M2(`0003`) |
| M3 | customers | code_group/code/code_map, file_object, customer(+N1 가드), customer_relation, customer_bank_account, consent_document, consent_record, excel_import_job | M2a |
| M4 | insurers_policies | insurer, insurer_line, policy | M3 |
| M5 | claims | claim_template, claim_form_layout, tenant_counter, claim, claim_party, claim_target, claim_attachment, signature_request, signature, claim_status_history, 전이 표·트리거, 장수 트리거(대상 수 트리거는 D-006a로 제거) | M4 |
| M6 | documents | claim_document | M5 |
| M7 | transmission | fax_sender, fax_transmission, message_dispatch, vendor_event | M6 |
| M8 | billing | plan, subscription, usage_record, invoice | M7 |
| ~~M9~~ | ~~rls_grants~~ | v0.5: **폐지(증분 적용으로 변경, 아래 규칙)**. M9에는 교차 테이블 정책 보강·`copy_party_from_customer` 함수·격리 테스트 전수 확인만 남긴다 | M8 |
| M10 | seed | 아래 §8 (환경별: dev는 가짜 테넌트 추가) | M9 |

- "키 관리 → 테넌트/계정" 순서 요청과의 차이: 사용자 키 테이블(v0.5: key_generation·device_key 등)은 `app_user`를 참조하므로 M2에 함께 둔다. 사용자에 의존하지 않는 키 기반만 M1으로 분리했다.
- ~~RLS를 M9에 모으는 이유: 정책이 다른 테이블을 참조하므로 마지막에 한 번에 적용~~ → **v0.5(planner Q-P1 판단): RLS는 마이그레이션마다 증분 적용한다.** 일괄 M9는 "초기부터 RLS 적용 상태로 개발"과 충돌한다(M3~M8을 순서대로 개발하는 동안 M9가 아직 없으므로 RLS 없이 개발하게 됨). 규칙:
  1. **테이블을 만드는 마이그레이션 안에서** `ENABLE`+`FORCE ROW LEVEL SECURITY`, `tenant_isolation` 정책, 열 단위 GRANT까지 함께 적용한다(extensibility §4-1 체크리스트와 동일).
  2. 다른 테이블을 참조하는 정책(예: `owner_scope`의 `assistant_assignment` 참조)은 참조 대상이 이미 존재하므로(M2에서 생성) 해당 테이블의 마이그레이션에 함께 둔다. 아직 없는 테이블을 참조해야 하면 그 테이블이 생기는 마이그레이션에서 `CREATE POLICY`를 추가한다.
  3. 테넌트 격리 자동 테스트(§4-2)는 **매 마이그레이션 적용 후** CI에서 돈다. `tenant_id` 보유 테이블에 RLS가 꺼져 있으면 실패.
  4. M9는 교차 정책 보강과 전수 재확인만 담당하며, 새 테이블의 RLS를 M9로 미루는 것은 금지.
- 파일 번호: M2는 `0002`/`0003`(D-028). 그 앞(`0001`)과 M2a 이후 파일 번호는 구현이 순서대로 부여한다(위 '순서' 열이 기준).
- **실행 역할(D-029)**: 마이그레이션은 슈퍼유저 또는 `bz_owner` 구성원 연결로만 실행한다. 앱 역할(bz_app·bz_crypto·bz_jobs·bz_operator)로 실행 금지. 배포 runbook(N34)에 같은 내용을 둔다.
- 역방향 마이그레이션(down)은 dev 전용. 운영에서는 전진 수정(forward fix)만 허용 [제안].

---

## 8. 시드 데이터

| 대상 | 내용 | 출처·상태 |
|---|---|---|
| `ref.enc_field_type` | rrn, bank_account, id_card, medical_note, claim_values, signature_stroke, file | 본 문서 |
| `ref.kms_key_version` | 환경별 1행(dev는 로컬 목 키) | 데브옵스 |
| `ref.feature_flag` | `customer_rrn_storage`(false, N1), `customer_account_storage`(false), `org_escrow`(false), `untact_signature`(true), `liability_line`(false: 템플릿 미완). `simple_v1_mode`는 D-006a로 삭제 | 본 문서 |
| `ref.code_group/code/code_map` | §6 전체 | bocare 관측 |
| `ref.insurer` | 손보: 삼성화재, 현대해상, DB손보, KB손보, 메리츠, 한화손보, 롯데손보, 흥국화재, NH농협손보, AIG, 하나손보, 예별손보 등 / 생보: 삼성생명, 한화생명, 교보생명, 라이나생명, 카디프생명 등 / 우체국. **약 60사 전체 목록은 리서치로 확정** [확인필요] | 보고서 §1-2 자동차보험 select, §4-3(약 60개), info/2026-11-04 |
| `ref.insurer_line` | 업권별 행만 생성, `claim_fax_number = NULL`, `verified_at = NULL`. 팩스번호는 검증 완료분만 채움 | info/2026-11-04 §2-1: 전 사 미확인 |
| `ref.claim_template` | non_life v1(published), life v1, pet v1, **liability v0(draft: 필드 미추출)**. simple_v1 템플릿 4종은 D-006a로 삭제(V1 사고구분은 손해·생명 템플릿의 선택 필드 `claim_item`) | 보고서 §4-1, §4-2 |
| `ref.claim_form_layout` | 업권별 범용(insurer_id NULL) 자체 서식 1종씩. 보험사별 오버레이는 양식 PDF 확보 후 추가 | F12 리스크 |
| `ref.consent_document` | collect_use, unique_id, sensitive, third_party, claim_delegation, planner_terms, privacy_policy, processing_entrustment 각 v0(초안, 법률 검토 전) | S07 |
| `ref.plan` | trial(14일 [제안], monthly_subscription), solo_monthly(개인 월 구독), org_solution(조직 계약형) — 금액 미정, 포함량·초과 단가는 **N6 잔여(사용량 과금) 결정 후** | D-001b, N6 |
| `ref.claim_status_transition` | §5-1 표 | 본 문서 |
| `audit.action_code` | §3-9 목록 | 본 문서 |

---

## 9. 남은 설계 쟁점
1. `rrn_front6`/`rrn_back1` 평문 유지 여부 [법률·보안 검토]. 제거 시 마스킹 표시용으로 생년월일·성별만 사용.
2. 배상책임 템플릿 필드(리서치 선행), 보험사별 `field_map` 좌표 수집 방식(운영자 콘솔에서 PDF 위 드래그 편집 도구 필요 여부).
3. 비대면 링크 2차 확인값: 생년월일은 평문 컬럼과 비교 가능하나 추측 가능성이 높다 → 시도 제한 + 휴대폰 뒷4자리 병행 검토. (2026-11-18 D-031: 5회 실패 = 영구 잠김, 시간 잠금 없음)
6. 파기 대상 legal hold 칸·보관 기간·기산일(N41), 동의 보유기간(N42), 보험료 납입 주기(N40)는 미결. 결정 후 칼럼 추가(expand 규칙).
4. 감사 로그 보관기간과 파티셔닝(월 단위)은 데이터량 확인 후.
5. 파기 잡의 `data_key` 고아 판정(암호문 내부 dek_id 스캔) 성능: v0.5에서 `app.enc_dek_id(enc_blob)` 함수를 추가했다. 덮어쓰기 잡도 같은 스캔을 쓰므로, 고객 수백 명 × 필드 수 규모에서는 순차 스캔으로 충분할 것으로 본다 [추정]. 느리면 `_enc` 칼럼별 표현식 인덱스를 추가.
6. 확장성 문서(`plan/extensibility.md` §2-1, N16 승인 대기)가 MVP 포함으로 제안한 추가 항목: `app.outbox_event`(트랜잭션 아웃박스, M2a 직후), `ref.role_permission` + `app.role_can()`(RLS·코드가 역할명 대신 권한명 검사, M2), ~~`ref.claim_mode_policy`(모드별 대상 수 상한, `enforce_target_count` 트리거가 참조, M5)~~ → D-006a로 모드가 없어져 **E9 대상 조정 제안**(extensibility §2-1 E9: 업권별 정책 `ref.claim_line_policy` 또는 제외, Master 확인 대기), `ref.claim_template.schema`의 `schemaVersion` 키 필수화 + 게시본 UPDATE 차단 트리거(M5). 승인 시 해당 마이그레이션에 편입.
7. 전달 채널 일반화(N19): `fax_status` → `delivery_status`, `fax_transmission` → `claim_transmission(channel, ...)`, 대행자 채널 시 `data_key_grant`(DEK를 소유자 외 수신자에게 기한부 래핑)가 키 계층에 추가된다. 결정 후 M7 재작성.
8. ~~복호화 키 계층의 보안 단계(N24, v0.4): P1 채택 시 server_kms 래핑·승격 절차~~ → **v0.5: D-024로 결정, P1 절차는 불필요**. 현 구조와 덮어쓰기 절차(N31 추천안 기준, 결정 시 조정):
   - 키 계층: 기기 키쌍(`device_key`, 개인키는 기기에만) → 쓰기 배치 DEK(`data_key`) → 기기별 래핑(`data_key_wrap`) → 데이터(`enc_blob`, AAD 불변).
   - **기기 1대 폐기·분실**(다른 active 기기 있음): `device_key.status='revoked'` → 그 기기의 `data_key_wrap` DELETE → 그 기기에 묶인 `auth_session` revoke. 데이터 손실 없음.
   - **전 기기 분실(덮어쓰기)**: ① 분실 선언(TOTP + 이메일 확인) → `key_generation.status='loss_pending'`, 유예 24h [제안] ② 유예 만료 → `status='shredding'`, 해당 세대 `device_key` 전부 revoke, `data_key_wrap` 전부 DELETE, `data_key.status='shredded'` ③ 잡이 `app.enc_dek_id(col)`가 폐기 DEK인 `_enc` 칼럼을 NULL로 바꾸고 `sensitive_reentry` 행 생성, 폐기 DEK로 암호화된 `file_object`는 객체 삭제 + `purged_at` ④ 진행 중 청구는 draft 복귀(N31 c) ⑤ `status='shredded'`, 새 세대 `generation+1` 행 생성 → 새 기기 첫 등록 ⑥ 감사 `key_loss_declare`·`key_shred`.
   - 백업 속 옛 래핑본·암호문은 해당 기기 개인키가 서버에 존재한 적이 없으므로 별도 KMS 삭제 없이 무용이다(백업 보관기간 경과 후 자연 소멸).
   - N29에서 B(사용자 키쌍 전달) 채택 시: `data_key_wrap`의 수신자를 '세대 키쌍' 1개로 바꾸고, 세대 개인키를 기기별로 래핑하는 `generation_key_wrap(generation_id, device_key_id, ...)` 테이블 추가. 덮어쓰기 절차는 동일.
   - N30에서 조직 에스크로 채택 시: `wrap_recipient`에 `'org_escrow'`, `app.org_escrow_key(tenant_id, public_key, ...)` + 에스크로 키의 관리자 기기별 래핑 테이블. 사용 범위는 후임자 기기로의 재래핑만.
9. **테넌트 간 데이터 이동(N26, v0.4)**: AAD에 `tenant_id`가 들어 있으므로(D-013) 개인 테넌트 → 조직 테넌트로 고객·청구를 옮기려면 해제 세션(v0.5: 본인 기기 브라우저)에서 복호화 후 재암호화가 필요하다(암호문 복사 불가). 이관 기능 채택 여부에 따라 `app.tenant_transfer_job` 추가 검토.

---

## 10. 변경 초안 (2026-11-26, D-057·D-058·D-059) — **초안, 반박 검토 대기** → **2026-11-27: §10-1은 §11-4로 대체, §10-2·§10-3은 §11-4 변경분을 더해 유효**

> 마이그레이션 파일은 아직 만들지 않는다. 번호는 착수 때 Master가 정한다(현재 0028까지, 협업자와 충돌 주의). 적용 순서: §10-2(D-058) → §10-1(D-057) → §10-3(D-059). 모든 새 함수는 기존 관례(`SET search_path = pg_catalog, pg_temp`, bz_owner 소유, PUBLIC EXECUTE 회수)를 따른다. 아래 DDL은 설계 의도를 보이는 초안이며 열 GRANT·정책 이름은 구현 때 기존 파일과 맞춘다.

### 10-1. 주민번호 13자리·조직 색인 키 (D-057)

```sql
-- 테넌트 색인 키(원문은 기기에만). 버전 = 행
CREATE TABLE app.tenant_index_key (
  id          uuid PRIMARY KEY,                      -- 클라이언트가 정함(래핑 문맥에 들어가므로)
  tenant_id   uuid NOT NULL REFERENCES app.tenant(id),
  purpose     text NOT NULL DEFAULT 'rrn_bidx' CHECK (purpose IN ('rrn_bidx')),
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active','retiring','retired','lost')),
  created_by_user_id   uuid NOT NULL REFERENCES app.app_user(id),
  created_by_device_id uuid NOT NULL REFERENCES app.device_key(id),
  created_at timestamptz NOT NULL DEFAULT now(), retired_at timestamptz,
  UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX tik_one_active ON app.tenant_index_key(tenant_id, purpose) WHERE status = 'active';

-- 기기별 래핑본. HPKE info = AAD = "bzi1" | tenant_id | index_key_id | device_key_id
CREATE TABLE app.tenant_index_key_wrap (
  tenant_id     uuid NOT NULL,
  index_key_id  uuid NOT NULL,
  device_key_id uuid NOT NULL REFERENCES app.device_key(id),
  alg           text NOT NULL CHECK (alg IN ('hpke-p256-sha256-aes256gcm','hpke-x25519-sha256-aes256gcm')),
  enc bytea NOT NULL, wrapped_key bytea NOT NULL,
  wrapped_by_device_id uuid NOT NULL REFERENCES app.device_key(id),   -- 생성 기기 또는 보유 기기
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (index_key_id, device_key_id),
  FOREIGN KEY (tenant_id, index_key_id) REFERENCES app.tenant_index_key(tenant_id, id)
);

ALTER TABLE app.customer
  ADD COLUMN rrn_bidx        bytea CHECK (rrn_bidx IS NULL OR octet_length(rrn_bidx) = 32),
  ADD COLUMN rrn_bidx_key_id uuid,
  ADD CONSTRAINT customer_bidx_pair CHECK ((rrn_bidx IS NULL) = (rrn_bidx_key_id IS NULL)),
  ADD CONSTRAINT customer_bidx_key_fk FOREIGN KEY (tenant_id, rrn_bidx_key_id) REFERENCES app.tenant_index_key(tenant_id, id),
  ADD CONSTRAINT customer_rrn_prefix_consistent CHECK (app.rrn_prefix_consistent(rrn_front6, rrn_back1, birth_date, gender)) NOT VALID;
CREATE UNIQUE INDEX customer_rrn_bidx_owner ON app.customer(tenant_id, owner_user_id, rrn_bidx_key_id, rrn_bidx)
  WHERE deleted_at IS NULL AND rrn_bidx IS NOT NULL;                -- U-1a 추천 A. B면 owner_user_id 제거
CREATE INDEX customer_rrn_bidx_tenant ON app.customer(tenant_id, rrn_bidx_key_id, rrn_bidx)
  WHERE deleted_at IS NULL AND rrn_bidx IS NOT NULL;                -- 다른 담당자 경고용
```

- `app.rrn_prefix_consistent(front6, back1, birth_date, gender)` IMMUTABLE: 넷 중 하나라도 NULL이면 true. 아니면 세기 규칙(1·2·5·6 → 19, 3·4·7·8 → 20, 9·0 → 18)으로 만든 날짜 = `birth_date`, 홀짝 = `gender`. 기존 행이 어긋날 수 있어 `NOT VALID`로 붙이고, 스테이징 데이터 점검 후 `VALIDATE`한다.
- 트리거 `customer_rrn_guard` 교체(`app.guard_customer_rrn`):
  - `rrn_enc` 또는 `rrn_bidx`가 NULL이 아닌 값으로 바뀌면: 플래그 `customer_rrn_storage` AND `app.customer_consent_valid(NEW.id, 'unique_id')`. 아니면 `check_violation` `unique_id_consent_required`.
  - `rrn_enc`가 바뀌어 NULL이 아니면 `rrn_bidx`도 같은 문장에서 바뀌어 NULL이 아니어야 한다(`rrn_bidx_required`). 기존 행은 건드리지 않으면 검사하지 않는다.
  - `rrn_bidx_key_id`는 그 테넌트의 `active` 또는 `retiring` 키여야 한다.
- 열 권한: bz_app은 `rrn_bidx` SELECT 불가(INSERT·UPDATE만), `rrn_bidx_key_id`는 SELECT 허용. bz_crypto는 기존대로.
- DEFINER 함수
  - `app.tenant_index_key_create(p_id, p_device, p_alg, p_enc, p_wrapped)`: 호출자 역할 owner·admin, 세션 기기 = `p_device`(active, 본인), 그 테넌트에 active 키 없음 → 키 행 + 생성 기기 래핑본. 분실 재생성(`p_replace_lost := true`): active 키의 래핑본을 가진 active 기기가 0일 때만 옛 키를 `lost`로 바꾸고 새로 만든다.
  - `app.tenant_index_key_pending_wraps(p_key)`: 호출자 기기가 그 키 래핑본을 가졌을 때만, 테넌트 active 구성원(`membership` active)의 active 기기 중 래핑본이 없는 것 `(device_key_id, alg, public_key, public_key_sha256)`. 같은 사용자의 기기는 제외하지 않는다(재래핑 경로가 실패한 경우 대비) [검토].
  - `app.tenant_index_key_wrap_submit(p_key, p_recipient, p_alg, p_enc, p_wrapped)`: 호출자 기기 = 보유 기기, 수신 기기 = 같은 테넌트 active 구성원의 active 기기, alg = 수신 기기 alg, 기존 래핑본 없으면 INSERT(멱등).
  - `app.customer_rrn_dedup(p_items jsonb)`: `[{key_id, bidx}]` 최대 1,000개 → 항목마다 `{visible_ids uuid[], other_owner boolean}`. 호출자 역할 admin이면 거부. `visible_ids`는 `owner_visible` 범위 안의 살아 있는 고객. `other_owner`는 볼 수 없는 고객 중 일치가 있으면 true. 감사·속도 제한은 api.
- 기기 폐기·세대 파기(0018)·멤버십 종료 경로에서 그 기기들의 `tenant_index_key_wrap`을 DELETE한다(각 함수 교체).
- 기기 등록 재래핑(0017 `device_enroll_*`)에 색인 키 래핑 제출을 추가한다. 활성화 누락 검사에 넣을지는 [검토](넣으면 키가 없는 기기의 등록이 막히고, 빼면 자동 배포가 맡는다. 초안: 넣지 않는다).
- RLS: 두 새 표 모두 `tenant_isolation`. `tenant_index_key`는 같은 테넌트 구성원 SELECT 허용(상태만), 쓰기는 DEFINER만. `tenant_index_key_wrap`은 bz_app이 **자기 세션 기기 행만** SELECT(`device_key_id` = 세션 기기, 세션 기기를 읽는 기존 헬퍼 이름은 [확인필요]), 쓰기는 DEFINER만. 래핑본 조회 API는 민감 게이트(`mfa_at`·`dev`)를 탄다.
- 감사 코드(추가): `tenant_index_key_create`, `tenant_index_key_wrap`(meta: key_id·recipient device id), `tenant_index_key_lost`, `customer_rrn_dedup_cross`(api, meta: `{other_owner:true}`), `customer_rrn_purged`(meta: reason).
- crypto-core: `index-key.ts`(키 생성·래핑·언래핑·재래핑, 원문 WeakMap 보관·폐기), `rrnBlindIndex(key, tenantId, rrn13)`. shared: `customers/rrn.ts`(정규화·세기·파생·검증, 순수 함수). front: `platform/keystore`만 crypto-core를 부른다(ARCHITECTURE §0).

### 10-2. 동의 요청·청구 제출 게이트 (D-058)

```sql
CREATE TABLE app.consent_request (                 -- 고객 단위 동의 링크(청구와 무관)
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL,
  consent_document_ids uuid[] NOT NULL CHECK (cardinality(consent_document_ids) >= 1),
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  second_factor text NOT NULL DEFAULT 'birth_date',
  attempts smallint NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  max_attempts smallint NOT NULL DEFAULT 5 CHECK (max_attempts BETWEEN 1 AND 10),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','opened','completed','expired','canceled','locked')),
  recipient_phone_last4 char(4) CHECK (recipient_phone_last4 IS NULL OR recipient_phone_last4 ~ '^[0-9]{4}$'),
  sent_count smallint NOT NULL DEFAULT 0, last_sent_at timestamptz,
  verified_at timestamptz, opened_at timestamptz, completed_at timestamptz,
  expires_at timestamptz NOT NULL,
  created_by uuid NOT NULL REFERENCES app.app_user(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'completed' OR verified_at IS NOT NULL),
  CHECK (expires_at > created_at),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id)
);
CREATE UNIQUE INDEX consent_request_one_open ON app.consent_request(customer_id) WHERE status IN ('pending','opened');

ALTER TABLE app.consent_record ADD COLUMN consent_request_id uuid REFERENCES app.consent_request(id);  -- 링크로 받은 기록의 출처
```

- RLS: `tenant_isolation` + 고객 가시성(`via_customer_read`)·쓰기(`owner_writable`, 생성·취소). 공개 경로(링크 열람·확인·제출)는 0015와 같은 DEFINER 함수 묶음: `consent_request_open(token)`, `consent_request_verify(token, second_factor)`(실패 시 attempts+1, 한도 도달 `locked`, 만료 선행 갱신 D-031), `consent_request_submit(token, items jsonb, evidence_file …)`.
- `consent_request_submit`: 상태 `opened`·`verified_at` 있음·미만료 → 증빙 파일(`consent_evidence`, 담당자 DEK, `created_by='customer_link'`) 등록 → `consent_document_ids`의 각 문서에 대해 `consent_record(granted = 항목값, method='untact_link', collected_by_user_id = created_by, consent_request_id, evidence_file_id, granted_at = now())` → `completed`. 요청에 없는 문서 id는 거부.
- 판정 함수
  - `app.customer_consent_valid(p_customer uuid, p_type text) RETURNS boolean` STABLE DEFINER: D-057 ④ 바닥 규칙(가장 최근 기록 기준).
  - `app.claim_consents_ready(p_claim uuid) RETURNS boolean` STABLE DEFINER: D-058 ③ 표. 당사자(`claim_party`)마다 `same_as_role`을 따라 실제 고객을 정하고, `customer_id`가 NULL인 당사자가 있으면 false. 역할별 필수 종류를 `customer_consent_valid`로 확인.
  - 역할별 표는 SQL 안 상수(CASE)로 두고 shared `CLAIM_CONSENT_REQUIREMENTS`와 같은 픽스처 시험으로 맞춘다. 표를 ref 테이블로 뺄지는 [검토](법률 답변에 따라 바뀔 수 있음).
- 트리거 `app.claim_consent_gate`: `claim` BEFORE UPDATE OF status(`NEW.status = 'sending' AND OLD.status <> 'sending'`), `claim_transmission` BEFORE INSERT(청구는 `claim_target_id`로 찾는다) → `claim_consents_ready` false면 `check_violation` `consent_required`.
- `consent_record`의 `unique_id` 행 `revoked_at` UPDATE 뒤(AFTER) 트리거: `customer_consent_valid(customer, 'unique_id')`가 false면 그 고객의 `rrn_enc`·`rrn_bidx`·`rrn_bidx_key_id` = NULL(DEFINER, `customer_rrn_guard`는 NULL 쓰기를 막지 않음) + 감사. 만료분은 jobs 일일 작업.
- 감사 코드(추가): `consent_request_create`·`consent_request_cancel`·`consent_request_submit`·`consent_request_lock`, `claim_send_blocked`(api).
- shared: `validateConsentRecord`의 대면 서명 근거 규칙 완화(signature_id 또는 consent_evidence 파일), `checkClaimConsents`를 역할별 표로 교체. 0013 증빙 검사 트리거는 그대로.

### 10-3. 보장분석 결과 (D-059)

```sql
INSERT INTO ref.enc_field_type (id, code, description) VALUES (8, 'coverage_result', '보장분석 결과');

CREATE TABLE app.coverage_analysis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  customer_id uuid NOT NULL,
  owner_user_id uuid NOT NULL REFERENCES app.app_user(id),        -- = customer.owner_user_id (트리거 강제)
  created_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  analyzer_version text NOT NULL CHECK (char_length(analyzer_version) BETWEEN 1 AND 32),
  policy_count smallint NOT NULL CHECK (policy_count BETWEEN 0 AND 100),
  result_enc app.enc_blob NOT NULL CHECK (octet_length(result_enc) <= 262144),
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz, purged_at timestamptz,
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, customer_id) REFERENCES app.customer(tenant_id, id),
  FOREIGN KEY (tenant_id, owner_user_id) REFERENCES app.membership(tenant_id, user_id)
);
CREATE INDEX coverage_customer ON app.coverage_analysis(tenant_id, customer_id, created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX coverage_owner    ON app.coverage_analysis(tenant_id, owner_user_id, created_at DESC) WHERE deleted_at IS NULL;
```

- 트리거: BEFORE INSERT — `owner_user_id` = 고객의 현재 담당자, `assert_dek_owner(enc_dek_id(result_enc), tenant, owner, 'coverage_analysis.result_enc')`, `created_by_user_id = current_user`. 결과는 수정하지 않는다(UPDATE는 `deleted_at`만, 파기 경로는 DEFINER가 `purged_at`·`result_enc` 처리). `result_enc NOT NULL`이므로 파기는 행 삭제 또는 `result_enc`를 NULL 허용으로 두는 것 중 구현 때 정한다(초안: 파기 = 행 DELETE + 감사, 이력 보존 필요 없음).
- RLS: `tenant_isolation`, `owner_scope_read`(bz_app, `owner_visible`), `owner_scope_ins`(bz_app, `owner_writable` AND `created_by_user_id = current_user`), `owner_scope_upd`(`deleted_at`만), `owner_only_crypto`(bz_crypto, 담당자 본인).
- 열 권한: bz_app SELECT는 `result_enc`를 뺀 열, INSERT는 id·tenant_id·customer_id·owner_user_id·created_by_user_id·analyzer_version·policy_count·result_enc, UPDATE는 `deleted_at`. bz_crypto SELECT 전체.
- 파기·덮어쓰기: 0018 파기 배치·0025 건너뛰기 대상에 추가하되 `sensitive_reentry`는 만들지 않는다(행 파기). `sensitive_reentry.entity_type` CHECK는 바꾸지 않는다.
- shared: `ENC_FIELD_TYPE_IDS.coverage_result = 8`(공유 파일, AGENTS §6.1), 결과 JSON 스키마(zod)와 "주민번호 패턴 없음" 검사.
- 감사 코드(추가): `coverage_analysis_create`·`coverage_analysis_delete`(meta: id만).

---

## 11. 변경 초안 (2026-11-27, D-060 서버 측 암호화·D-061 인증·세션) — **사용자 결정 반영, 마이그레이션 미작성, 반박 검토(SE-02) 대기**

> 근거: `plan/decisions.md` D-060·D-061·D-057~059 서버판, `plan/impact/2026-11-27_server-side-encryption.md` §4.2, `review/server-side-encryption_rebuttal.md` M5·M8. 이 절이 §1-2(소유자 구속 = 기기 래핑)·§4-1 v0.5 문단(서버는 복호화하지 않음)·§9-8(덮어쓰기)·§10-1을 대체한다. 함수 관례(`SET search_path = pg_catalog, pg_temp`, bz_owner 소유, PUBLIC EXECUTE 회수)는 같다. 아래 열·함수 이름은 설계 의도이며 기존 파일 정의와 맞춰 조정한다. [확인필요]는 기존 마이그레이션에서 정확한 정의를 확인해야 하는 곳이다.

### 11-0. 적용 순서(확장 → 전환 → 제거, K10)

main 일자 운영이라 커밋마다 CI가 초록이어야 하고, 스테이징은 main마다 자동 배포된다. 그래서 **옛 객체를 먼저 지우지 않는다.** 새 구조를 더하고(expand) api·front·테스트를 옮긴 뒤 마지막에 지운다(contract).

> **2026-11-27 SE-02 반영 개정**: 폐지 기능을 먼저 지우고(제거 1차), `assert_dek_tenant`에 옛 기기 래핑 분기를 두지 않는다(운영 데이터 0·스테이징 초기화). 번호가 아래처럼 바뀐다.

> **v1.4(2026-11-27) 실제 번호.** 0029·0030·0031은 적용 완료(커밋됨), 나머지는 [제안].

| 번호 | 내용 | TASK | 성격 | 상태 |
|---|---|---|---|---|
| 0029 | 제거 1차(§11-3 "1차" 행: 키 분실·D-055·M3a·파기 잡·재입력 표시) | SE-00 | 제거 | 완료 |
| 0030 | 테넌트 DEK·색인 키, DEK 테넌트 검사 함수, field type 추가, `sigreq_submit` 서버 암호화 경로 | SE-04 | 확장 | 완료 |
| 0031 | 세션 정책·기기 바인딩 증명·refresh challenge·TOTP 초기화·관리자 일회성 코드·절대 상한(이메일 승인은 표만) | SE-07a(= SE-05) | 확장 | 완료 |
| 0032 | SE-07 릴리스 회수: 옛 `auth_session_create`·2인자 `auth_refresh_rotate`·`auth_session_bind_device` 회수, `state<>'active' OR device_key_id IS NOT NULL` CHECK, policy 1 세션 폐기 | SE-07b(api 전환과 같은 릴리스) | 제거 | [제안] |
| 0033 | D-058 동의 요청(§10-2 + §11-4 변경분) | UX-42 | 확장 | [제안] |
| 0034 | D-057 서버판(§11-4) | SE-11 | 확장 | [제안] |
| 0035 | D-059(§10-3 + §11-4 변경분) | UX-44 | 확장 | [제안] |
| 0036 | 제거 2차(§11-3 "2차" 행: 기기 래핑·세대·enrollment, `data_key` 옛 열, `assert_dek_owner` 기기 래핑 분기) | SE-20 | 제거 | [제안] |
| (착수 시) | 이메일 승인 함수(`device_email_approval_request`·`_confirm`) | SE-08b | 확장 | 번호 미정 |
아래 본문의 "0029·0030·…" 표기는 내용 묶음 이름으로 읽는다: §11-1 = 0030, §11-2 = 0031(+회수 0032), §11-4 D-057 = 0034, D-058 = 0033, D-059 = 0035, §11-3 = 0029(1차)·0036(2차).

번호는 착수 시점의 마지막 번호 다음으로 Master가 확정한다(협업자 충돌 주의).

### 11-1. 키 구조 (0030)

```sql
-- KMS 용도 추가: ref.kms_key_version.purpose 의 CHECK(또는 코드 표)에 'tenant_dek','tenant_index' 추가 [확인필요: 0001 정의 형태]

-- data_key 를 '테넌트 키' 표로 재사용한다(enc_dek_id·file_object.data_key_id 참조를 그대로 살리기 위해)
ALTER TABLE app.data_key
  ALTER COLUMN owner_user_id DROP NOT NULL,
  ALTER COLUMN generation    DROP NOT NULL,
  ADD COLUMN scope   text NOT NULL DEFAULT 'legacy_device' CHECK (scope IN ('legacy_device','tenant')),
  ADD COLUMN purpose text CHECK (purpose IS NULL OR purpose IN ('field','index')),
  ADD COLUMN wrapped_kek     bytea,                                   -- KMS(또는 로컬 KEK)로 래핑한 DEK
  ADD COLUMN kms_key_version smallint REFERENCES ref.kms_key_version(id),
  ADD COLUMN retired_at timestamptz,
  ADD CONSTRAINT data_key_tenant_shape CHECK (
    scope <> 'tenant' OR (purpose IS NOT NULL AND wrapped_kek IS NOT NULL AND kms_key_version IS NOT NULL
                          AND owner_user_id IS NULL AND generation IS NULL));
-- status CHECK 교체: ('active','retiring','retired','shredded')   (retiring·retired = 색인 키 회전, D-057 ⑨)
-- created_by CHECK 교체: 기존 3값 + 'server'
CREATE UNIQUE INDEX data_key_tenant_active ON app.data_key(tenant_id, purpose)
  WHERE scope = 'tenant' AND status = 'active';
-- UNIQUE (tenant_id, id) 가 없으면 추가(customer.rrn_bidx_key_id 복합 FK용) [확인필요]

INSERT INTO ref.enc_field_type (id, code, description) VALUES
  (9,   'file_key',    '서버 발급 파일 키(테넌트 DEK로 봉인)'),
  (252, 'refresh_pop', 'refresh 소지 증명 challenge 봉투 문맥(저장 안 함)');   -- 253~255 기존 기기 증명과 분리
```

- KMS EncryptionContext = `{tenant_id, dek_id, purpose}`. 로컬 KEK도 같은 문맥을 AAD로 쓴다.
- `app.tenant_key_ensure(p_tenant, p_purpose, p_id, p_wrapped, p_kms_ver)` DEFINER: active가 없을 때만 INSERT(동시 호출은 부분 UNIQUE로 하나만 이김, 진 쪽은 다시 읽음). 호출 주체는 api `modules/sensitive`(bz_crypto 풀) 또는 jobs. bz_app은 `wrapped_kek`를 SELECT하지 못한다(열 GRANT).
- **DEK 검사 함수 교체**: `app.assert_dek_tenant(p_dek, p_tenant, p_col)` — DEK가 `scope='tenant'`·`purpose='field'`·`status='active'`(쓰기)이고 `tenant_id` = 행 테넌트. 0005·0007·(D-059) 트리거의 `assert_dek_owner(... owner ...)` 호출을 이것으로 바꾼다. ~~전환 기간에는 `scope='legacy_device'`면 옛 규칙을 그대로 적용~~ → **(SE-02 반영) 옛 분기를 두지 않는다.** 기기 래핑 DEK로의 새 쓰기는 거부된다(스테이징은 SE-21로 초기화).
- (SE-02 S6) `ref.kms_key_version`은 0001에서 CHECK가 아니라 `kms_one_active (purpose) WHERE active` 부분 UNIQUE로 용도를 나눈다. 테넌트 DEK·색인 키는 `data_key` 행이고 KEK 버전 행은 KEK 하나(purpose 예: `tenant_kek`)면 충분하다 — `tenant_dek`·`tenant_index` 두 용도를 따로 둘지는 SE-03 착수 시 정한다([확인필요] 유지).
- 파일: `file_object`에 `file_key_enc app.enc_blob`(field type 9, 테넌트 DEK 봉투) 추가. 파일 본문은 파일 키로 브라우저가 암호화. `data_key_id`는 테넌트 DEK id. `(data_key_id, sha256_cipher)` 중복 판정은 그대로(K11: 재암호화 없음) [확인필요: 현재 파일 봉투가 DEK를 직접 쓰는지, `files/routes.ts:115`].
- `sigreq_submit`(0015) 교체: 고객 제출물은 api가 암호화한 봉투를 넘긴다. `sigreq_recipient_keys` 호출 경로는 쓰지 않는다(0035에서 DROP). commitment는 api가 계산한 값을 0023 트리거가 그대로 검증.

> **v1.4 구현 반영 — 0030(SE-04) 실제와 다른 점**: ① KEK 버전 용도는 `tenant_kek` 하나(field·index는 `data_key.purpose`, 문맥 purpose `tenant_dek`·`tenant_index`로 구분). ② `data_key`·`file_object` bz_app SELECT를 열 단위로 전환(`wrapped_kek`·`file_key_enc` 제외). ③ 감사 코드 `tenant_key_status` 추가(상태 전이용, `tenant_key_audit` 트리거가 `tenant_key_create`·`_rewrap`·`_status`를 테넌트 체인에 기록). ④ `assert_dek_owner`는 **전환기 분기**(tenant면 `assert_dek_tenant` 위임, 아니면 0017 규칙)를 유지 — SE-06 전환 뒤 위임만 남기도록 제거(SE-06 done_when, 늦어도 SE-20). `assert_dek_tenant` 자체는 기기 래핑 DEK를 거부한다. 옛 `sigreq_submit(5인자)`도 유지.

> **v1.4 구현 반영 — 0031(SE-07a) 실제와 다른 점**: ① **challenge 저장 위치**: `auth_session.pop_nonce_hash`·`pop_issued_at`은 만들지 않았다. bind·refresh 모두 `auth_device_challenge`(purpose 구분, nonce 해시 32B + 봉인본 `sealed`, 세션·용도당 열린 것 1개, 1회용)에 두고 `auth_session_current_challenge`가 봉인본을 재조회한다. ② **`auth_session.policy_version`**(1 = 옛 `auth_session_create`, 2 = `auth_session_admit`): 옛 2인자 `auth_refresh_rotate`·`auth_session_bind_device`는 policy 2 세션을 거부한다(0032에서 함수 회수 전까지의 봉쇄 표식). 새 refresh는 5인자 오버로드(outcome에 `proof_required`·`pop_failed`). ③ **pending TTL**: admit 세션 만료 15분(절대 상한 7일), refresh 1일, 상한은 pending끼리만 2개. ④ **K5 적용 시점**: admit이 아니라 `auth_session_bind_proven`(증명 뒤)에서 active 세션에만 — 같은 기기 `device_replaced`, 다른 active 2개 이상이면 최신 1개만 남김(`concurrent_limit`). bind_proven은 첫 refresh challenge 인자를 받는다. ⑤ **티켓 무효화**: `totp_reset_ticket`에 `attempts`(5회 오류 시 취소)·`canceled_at`·`approved_device_key_id` 추가. 재초기화·재발급은 이전 티켓을 redeem 여부와 무관하게 모두 취소하고, `totp_begin`·`device_approve_by_ticket`은 취소되지 않은 가장 최근 티켓만 인정한다. ⑥ `app_user.totp_reset_pending`(관리자 초기화 뒤 true, `totp_accept(confirm)`이 false) 신설, `email_approval_locked`와 분리. ⑦ `totp_admin_reset`·`totp_reset_ticket_issue`는 호출자 세션 인자를 받고 그 세션이 증명된 active + TOTP 5분이어야 한다. ⑧ 새 함수 `device_register_pending`(pending·active 각 3대 상한)·`device_approve(p_session, p_pending)`·`device_approve_by_ticket`을 0031에 둠. `device_email_approval`은 표만(함수는 SE-08b). ⑨ 감사 기록은 API 몫(DB는 코드만 등록). `device_key_active_cap`·`device_register_pending`은 `key_generation`에 기대므로 세대 제거(0036) 때 함께 바꾼다. ⑩ 옛 `auth_session_create`·2인자 refresh·`bind_device` 회수는 0031이 아니라 **SE-07 릴리스(0032)**로 미룸.

### 11-2. 인증·세션·기기 (0031)

```sql
ALTER TABLE app.auth_session
  ADD COLUMN state text NOT NULL DEFAULT 'active' CHECK (state IN ('pending_device','active')),
  ADD COLUMN pop_nonce_hash bytea CHECK (pop_nonce_hash IS NULL OR octet_length(pop_nonce_hash) = 32),
  ADD COLUMN pop_issued_at  timestamptz,
  ADD COLUMN absolute_expires_at timestamptz;                       -- N-SE4 결정 전까지 NULL 허용
-- revoke_reason CHECK 교체: 기존 값 + 'device_replaced','concurrent_limit','totp_reset','pop_failed'  ('key_loss'는 신규 사용 금지, 0036에서 제거)
-- active 세션은 device_key_id NOT NULL (CHECK (state <> 'active' OR device_key_id IS NOT NULL)) — 기존 행 때문에 NOT VALID 후 VALIDATE

ALTER TABLE app.app_user
  ADD COLUMN email_approval_blocked_until timestamptz;             -- 비밀번호 재설정 + 24시간 (D-061 ⑥). TOTP 초기화는 email_approval_locked(아래)

CREATE TABLE app.device_email_approval (                           -- K6 이메일 대체 승인
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES app.app_user(id),
  device_key_id uuid NOT NULL REFERENCES app.device_key(id),       -- 승인 대상 = 대기 중인 그 기기
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  expires_at timestamptz NOT NULL,                                 -- 생성 + 15분
  used_at timestamptz, canceled_at timestamptz,
  requested_ip inet, requested_user_agent text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (expires_at > created_at)
);
CREATE UNIQUE INDEX device_email_approval_open ON app.device_email_approval(device_key_id)
  WHERE used_at IS NULL AND canceled_at IS NULL;
```

- (SE-02 반영 추가 DDL, 0031)
```sql
CREATE TABLE app.auth_device_challenge (                         -- B1: 바인딩용 1회 challenge
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES app.auth_session(id),
  device_key_id uuid NOT NULL REFERENCES app.device_key(id),
  nonce_hash bytea NOT NULL CHECK (octet_length(nonce_hash) = 32),
  purpose text NOT NULL CHECK (purpose IN ('bind','refresh')),
  expires_at timestamptz NOT NULL, used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE app.totp_reset_ticket (                             -- B2: 초기화한 관리자의 일회성 코드
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES app.tenant(id),
  target_user_id uuid NOT NULL REFERENCES app.app_user(id),
  issued_by_user_id uuid NOT NULL REFERENCES app.app_user(id),
  code_hash bytea NOT NULL CHECK (octet_length(code_hash) = 32),
  verified_method text NOT NULL CHECK (verified_method IN ('in_person','phone')),
  expires_at timestamptz NOT NULL,                                -- 발급 + 30분 [제안]
  used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (issued_by_user_id <> target_user_id)
);
CREATE UNIQUE INDEX totp_reset_ticket_open ON app.totp_reset_ticket(target_user_id) WHERE used_at IS NULL;
ALTER TABLE app.app_user
  ADD COLUMN email_approval_locked boolean NOT NULL DEFAULT false;   -- B2: TOTP 초기화·복구 재등록 뒤 true, 기존 기기·관리자 경로로 기기 1대 승인 시 false
-- auth_session.absolute_expires_at: NOT NULL, 기본 created_at + 7일(N-SE4 종결). 기존 행 백필 후 NOT NULL
-- totp_reenroll_requires_email 열은 만들지 않는다(초판 폐기). 재등록 경로는 아래 함수가 강제
```
- DEFINER 함수
  - `app.auth_session_admit(p_user, p_device, p_refresh_hash, p_mfa_method, p_ip, p_ua)`: 사용자 행 `FOR UPDATE`로 직렬화 → 같은 기기 활성 세션 폐기(`device_replaced`) → 다른 기기 활성 세션이 2개 이상이면 가장 오래된 것 폐기(`concurrent_limit`) → 생성. **세션은 항상 `pending_device`로 만든다**(B1). 기존 `auth_session_create`(0010)를 대체.
  - `app.auth_session_bind_proven(p_session, p_challenge_id, p_nonce_hash)` (B1): challenge(purpose `bind`)가 그 세션·그 기기·미만료·미사용이고 nonce 해시가 일치하며 기기가 본인 active일 때만 `state='active'`·`device_key_id` 설정. **0012 `auth_session_bind_device`(기기 id만으로 바인딩)는 0031에서 이 함수로 교체**하고 bz_app EXECUTE를 회수한다.
  - `app.auth_refresh_rotate` 교체(정의 위치 **0010**): `pending_device`·절대 상한 지난 세션 거부, 직전 토큰 유예(약 10초, `superseded`) 유지, 제출 nonce 해시를 DB가 비교 — **불일치 = 세션 폐기(`pop_failed`), 누락 = 거부만(폐기 안 함)**(S3), 회전 시 새 nonce 해시 저장. `GET /auth/session`용 `app.auth_session_current_challenge(p_session)`은 저장된 sealed challenge를 다시 내준다(API가 봉인본을 세션 행에 보관하거나 재봉인 — 착수 시 결정).
  - `app.totp_reset_ticket_issue(p_target, p_code_hash, p_method)` / `app.totp_reset_ticket_redeem(p_code_hash)`: 발급자는 `totp_admin_reset`을 한 사람(또는 같은 규칙의 owner·admin), 사용 시 등록 모드 허용 + 그 세션의 첫 기기 승인 허용. 감사 `totp_reset_ticket_issue`·`totp_reenroll`.
  - `app.device_email_approval_request(p_device)`(단계 2, SE-08b): 본인 pending 기기, `email_approval_blocked_until` 지남, **`email_approval_locked = false`**(B2), 사용자가 **조직 테넌트의 owner·admin이 아님**(N-SE6 추천 기준), active 기기 상한 미만.
  - `app.device_email_approval_confirm(p_token_hash)`: 미만료·미사용 → 기기 active, `approved_by_device_id` NULL·승인 수단 `email` 기록. TOTP 확인은 API가 같은 트랜잭션에서 `totp_accept`로.
  - `app.totp_admin_reset(p_target)`: 호출자 = 같은 조직 테넌트 owner·admin, 자기 자신 불가, admin → owner 불가, 호출자 세션 `mfa_verified_at` 5분 이내 → `user_totp`·`mfa_recovery_code` 삭제, 대상 세션 전부 폐기(`totp_reset`), `email_approval_locked = true`, 감사 + 본인 알림(API). 재등록은 기존 active 기기 증명 로그인 또는 `totp_reset_ticket_redeem`으로만(B2).
  - `app.totp_recovery_reenroll(p_code_hash)`: 복구 코드 1개 사용 → 기존 시크릿·남은 코드 폐기 → `email_approval_locked = true`(B2 추가) → 등록 모드 시작(세션은 confirm 뒤 생성).
  - `app.auth_login_lookup`(0010) 반환에 `totp_enabled`·`email_approval_locked` 포함. TOTP 미등록이면서 초기화·미등록 상태면 등록 모드 진입에 기기 증명 또는 관리자 코드를 요구.
- 0017 기기 함수: `device_key_active_cap`(3대)·`device_revoke`·`device_ctx_user` 유지. 새 기기 승인은 `app.device_enrollment` 표를 쓰지 않고 `device_key.status pending → active`를 DEFINER `app.device_approve(p_pending, p_approver, ...)`(기존 기기 소지 증명 + TOTP 5분) 또는 `totp_reset_ticket_redeem` 경로로 한다. `device_enrollment`와 `device_enroll_*`는 제거 2차(0036)에서 지운다(SE-08a가 새 경로로 옮긴 뒤).
- 감사 코드(SE-02 추가): `session_bind_proof_failed`, `totp_reset_ticket_issue`.
- 감사 코드(추가): `totp_reset`, `totp_reenroll`, `session_concurrent_revoke`, `device_email_approval_request`, `device_email_approval_confirm`, `refresh_pop_failed`, `sensitive_full_view`(field type·엔티티, 값 없음), `tenant_key_create`, `tenant_key_rewrap`(KEK 회전 잡).

### 11-3. 제거 목록 (1차 = 0029 SE-00, 2차 = 0036 SE-20) — SE-02 S6 반영(누락·오기 정정, 2026-11-27 `back/db/migrations` grep 대조)

| 차수 | 출처 | 객체 | 처리 |
|---|---|---|---|
| 1 | 0017·0018 | `app.key_loss_token`(+`key_loss_token_live`), `key_loss_request`·`key_loss_declare`(0017·0018판)·`key_loss_cancel`·`key_loss_cancel_for`·`key_loss_cancel_by_token`(0017·0018판) | DROP |
| 1 | 0018 | `key_shred_due`·`key_shred_begin`·`key_shred_batch`·`key_shred_finish`·`key_shred_objects`·`key_shred_object_purged`(초판의 `key_shred_purged`는 오기), **`internal_key_shred`·`internal_key_shred_read` RLS 정책 9개**(bz_owner `USING (true)` — customer·claim_party·bank_account·file_object 등, 반드시 제거), `file_unpurged_dek` 인덱스, 0018판 `signature_immutable`의 파기 예외 분기(원래 판으로 교체) | DROP·교체. 테넌트 해지 파기(SE-13)는 새로 만든다(재사용 안 함) |
| 1 | 0003·0017·0018·0025 | `app.sensitive_reentry`(0003 정의, 0017 재정의 확인), `sensitive_reentry_check`(0017·0018·0025판), `reentry_open`·`reentry_one_open` 인덱스 | DROP |
| 1 | 0025 | `app.data_key_unrecoverable`, `device_enroll_skip_unrecoverable`, `device_enroll_report_unopenable`, `device_enroll_witness_items` | DROP. **0025판 `device_enroll_progress`·`device_enroll_missing`·`device_enroll_activate`는 표식을 참조하므로 0017판 정의로 되돌린다**(2차에서 enrollment 전체 제거 전까지 동작 유지) |
| 1 | 0026 | `device_enroll_witness_rewrap`, witness_items 교체본 | DROP |
| 1 | 0028 | `dek_unrecoverable`, 파일 재입력 검사 트리거. `file_slot_live`는 재입력 외 용도가 있는지 SE-00에서 확인 후 결정 [확인필요] | DROP(검사)·판단(`file_slot_live`) |
| 1 | 0004 감사 코드 | `key_loss_*`, `key_shred`, `device_rewrap_skip`, `device_witness_rewrap` | 코드는 이력 보존(체인 검증), 신규 기록 금지 |
| 2 | 0003 | `app.key_generation`, `key_generation_transition`, `device_key.generation` 열, `device_key_transition` 함수·트리거, `device_key.revoke_reason`의 `generation_shred` 값 | DROP·CHECK 교체 |
| 2 | 0003 | `app.data_key_wrap`, `data_key_wrap_check`, `data_key_check_wrapped`, `device_key_shred_wraps`, `recipient_keys`, `app.wrap_recipient` 타입 | DROP |
| 2 | 0003 | `app.data_key`의 `owner_user_id`·`generation`·그 FK, `data_key_generation_check` 함수·트리거, `data_key_gen`·`data_key_owner` 인덱스, `created_by` 옛 3값 | DROP·CHECK 교체(`scope`=tenant만, `wrapped_kek`·`kms_key_version`·`purpose` NOT NULL) |
| 2 | 0003·0017 | `app.device_enrollment`(0003 정의·0017 재정의), `device_enrollment_one_open`, `device_enrollment_transition`·`device_enrollment_closed` 함수·트리거, `device_enroll_request`·`device_enroll_verify_code`·`device_enroll_confirm`·`device_enroll_progress`·`device_enroll_missing`·`device_enroll_activate` | DROP(새 승인 경로 `device_approve`로 대체 뒤) |
| 2 | 0005·0007 | `assert_dek_owner` | DROP(`assert_dek_tenant`만) |
| 2 | 0012 | `device_first_setup`(0012·0018판), `key_setup_ack`, `auth_session_bind_device` | 교체(첫 기기 = 이메일 확인 + TOTP 등록, 바인딩 = `auth_session_bind_proven`). `auth_session_bind_device`는 0031에서 이미 EXECUTE 회수 |
| 2 | 0015 | `sigreq_recipient_keys` | DROP |
| 2 | 0017 | `signature_request_key_guard` | DROP |
| 2 | 0002 | `auth_session.revoke_reason`의 `key_loss` | CHECK에서 제거(기존 행 없음 확인 후) |
| 2 | 0004 감사 코드 | `key_unwrap*` | 신규 기록 금지 |

정정: 초판의 "유지" 목록에 있던 `auth_session_bind_device`는 **교체 대상**이다(B1). `auth_refresh_rotate`·`auth_session_create`·`auth_login_lookup`·`totp_accept`의 정의는 0010이다.
검증(SE-20): 목록 대조가 아니라 **역방향**으로 — "0003·0012·0015·0017·0018·0025·0026·0028에서 만든 객체 중 아래 유지 목록 밖의 것 0개".

유지: `ref.kms_key_version`, `ref.enc_field_type`(1~8 + 9·252), `auth_session`, `refresh_token`, `user_totp`, `mfa_recovery_code`, `device_key`(ECDH 공개키·지문, `alg` hpke CHECK 그대로 — M5), `device_key_active_cap`, `device_key_revoke_cleanup`(래핑 삭제 부분만 제거), `device_revoke`, `device_ctx_user`, ~~`auth_session_bind_device`~~(교체), `enc_dek_id`, 0015 `sigreq_public_ctx/lock/open/verify`, 0023 commitment, 0024 서명 무효화, 암호문 열 전부.
테스트 영향(같은 TASK에서 고침): `back/db/test/{fixtures-m2.ts,m2-keys.test.ts,m9-device.test.ts,support/schema/app.ts}`, `device-enroll-*`·`key-loss`·`sensitive-reentry`·`m9-enroll*`·`m9-shred`.

### 11-4. D-057 서버판(§10-1 대체)·D-058/059 변경분

```sql
-- D-057 서버판 (0034). 색인 키 = app.data_key(scope='tenant', purpose='index'). tenant_index_key·_wrap 표는 만들지 않는다
ALTER TABLE app.customer
  ADD COLUMN rrn_bidx        bytea CHECK (rrn_bidx IS NULL OR octet_length(rrn_bidx) = 32),
  ADD COLUMN rrn_bidx_key_id uuid,
  ADD CONSTRAINT customer_bidx_pair CHECK ((rrn_bidx IS NULL) = (rrn_bidx_key_id IS NULL)),
  ADD CONSTRAINT customer_bidx_key_fk FOREIGN KEY (tenant_id, rrn_bidx_key_id) REFERENCES app.data_key(tenant_id, id),
  ADD CONSTRAINT customer_rrn_prefix_consistent CHECK (app.rrn_prefix_consistent(rrn_front6, rrn_back1, birth_date, gender)) NOT VALID;
CREATE UNIQUE INDEX customer_rrn_bidx_owner ON app.customer(tenant_id, owner_user_id, rrn_bidx_key_id, rrn_bidx)
  WHERE deleted_at IS NULL AND rrn_bidx IS NOT NULL;          -- 보안 결정 1A
CREATE INDEX customer_rrn_bidx_tenant ON app.customer(tenant_id, rrn_bidx_key_id, rrn_bidx)
  WHERE deleted_at IS NULL AND rrn_bidx IS NOT NULL;          -- 다른 담당자 경고

CREATE TABLE app.rrn_oracle_quota (                            -- F2(b)(c)·F4: DB 안 쿼터
  tenant_id uuid NOT NULL, user_id uuid NOT NULL, day date NOT NULL,
  kind text NOT NULL CHECK (kind IN ('interactive','bulk')),
  items integer NOT NULL DEFAULT 0, calls integer NOT NULL DEFAULT 0, cross_hits integer NOT NULL DEFAULT 0,
  window_start timestamptz, window_items integer NOT NULL DEFAULT 0,   -- 분당 한도
  PRIMARY KEY (tenant_id, user_id, day, kind)
);
```

- 열 권한: bz_app은 `rrn_bidx`·`rrn_bidx_key_id` **SELECT·INSERT·UPDATE 모두 없음**(초안과 다름, F2(a)). `rrn_oracle_quota`는 bz_app 접근 없음(DEFINER만).
- DEFINER(호출 주체 = api `modules/sensitive`, bz_crypto 풀)
  - `app.customer_rrn_set(p_customer, p_rrn_enc, p_items_by_version jsonb, p_kind)`: **`pg_advisory_xact_lock(hash(tenant, owner))` 아래에서** 살아 있는 전 색인 키 버전(active·retiring)의 bidx로 같은 담당자 중복을 확인한 뒤 active 버전 bidx로 저장(SE-02 S4: 회전 중 UNIQUE 공백 방지). 동의·플래그 검사(초안 ④ 트리거와 같은 규칙), 쿼터 차감, UNIQUE 위반은 `rrn_duplicate_same_owner`로 바꿔 던짐(값 없음), 다른 담당자 일치는 결과로 반환.
  - `app.customer_rrn_dedup(p_items jsonb)`: 최대 20개(대화형) → `{visible_ids, other_owner}`. 호출자 역할 admin 거부, assistant는 낮은 한도. **모든 호출 집계**(`calls`·`items`·`cross_hits`). 감사는 api가 호출마다 `customer_rrn_dedup`(meta: 항목 수·cross 여부).
  - 한도 기본값 [제안]: planner 분당 20·일 300, assistant 일 100, bulk 1회 1,000·일 3,000(등록과 묶음).
- 트리거 `guard_customer_rrn`: `BEFORE INSERT OR UPDATE OF rrn_enc, rrn_bidx, rrn_bidx_key_id`, 동의·플래그·키 상태(`active`·`retiring`, purpose index) 검사, `rrn_enc` 변경 시 `rrn_bidx` 동반 필수.
- 철회 트리거(D-058 0031에 있는 것을 확장): `unique_id` 무효 시 `rrn_enc`·`rrn_bidx`·`rrn_bidx_key_id` + [제안] `rrn_front6`·`rrn_back1` = NULL, 감사 `customer_rrn_purged`(reason). `claim_party.rrn_enc`·계좌 사본은 건드리지 않음(7B).
- D-058 변경분(0031, §10-2에 더함): `consent_request.channel text NOT NULL DEFAULT 'link' CHECK (channel IN ('link','in_person'))`, `in_person`이면 `token_hash`·`second_factor`·`attempts`·`max_attempts`·`expires_at` NULL 허용(`CHECK (channel = 'in_person' OR (token_hash IS NOT NULL AND second_factor IS NOT NULL AND expires_at IS NOT NULL))`, 기존 NOT NULL·DEFAULT는 이 CHECK로 옮김, SE-02 경미)·생성 즉시 `completed`, 평문 메타 `signer_ip inet`·`signer_user_agent text`·`document_version_hash bytea`·`signed_at timestamptz`·`collected_by_role text`. 증빙 파일은 api가 테넌트 DEK로 암호화(`created_by='server'`). `consent_record` INSERT는 assistant 허용(8A).
- D-059 변경분(0035, §10-3에 더함): `assert_dek_owner` → `assert_dek_tenant`, `result_enc` SELECT는 bz_crypto만, `created_by='assistant_device'` 개념 없음. 파기 = 행 DELETE + 감사.

### 11-5. ERD 텍스트(바뀐 부분)

```
ref.kms_key_version (purpose: totp_secret | tenant_dek | tenant_index | …)
  └─< app.data_key [scope=tenant] (tenant_id, purpose field|index, status, wrapped_kek, kms_key_version)
        ├─< (enc_dek_id) customer.rrn_enc / medical_note_enc, bank_account.account_enc,
        │                 claim.values_enc / account_enc, claim_party.rrn_enc / id_card_enc, *.stroke_enc,
        │                 coverage_analysis.result_enc, file_object.file_key_enc
        ├─< file_object.data_key_id
        └─< customer.rrn_bidx_key_id  (purpose=index)

app.app_user ─< app.device_key (ECDH 공개키, status pending|active|revoked, 최대 active 3)
     │            ├─< app.device_email_approval (15분 1회용)
     │            └─< app.auth_session (state pending_device|active, pop_nonce_hash; 기기당 1, 사용자당 2)
     │                     └─< app.refresh_token (1회용 회전, 1일)
     ├── app.user_totp (필수) ─ app.mfa_recovery_code (10개)
     └─< app.rrn_oracle_quota (tenant, day, kind)
```

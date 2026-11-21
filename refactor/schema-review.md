# 스키마 파편화 검토 (architect, 2026-11-21)

> 결정: D-049(2026-11-21, 추천 채택(사용자 위임)). D1~D8 전부 추천안으로 확정, 오픈 범위(과금·계좌 제외)·보험사 팩스 구조(스키마 변경 없음)도 D-049에 있다.
>
> 요청: "ERD가 너무 파편화돼 보인다. 더 효율적으로 정규화할 수 있는지 조사하고 의견을 내라."
> 범위: `back/db/migrations/0000~0015`, `back/db/src/schema/{app,ref}.ts`, API·jobs의 SQL 사용처. **조사와 의견까지만 담았다. 결정은 확정하지 않았다.**
> 표기: **[사실]** 파일:줄로 확인한 것 / **[집계]** 손으로 센 값(±2 오차 가능) / **[추정]** 추론.

## 0. 결론 요약

| 항목 | 판정 |
|---|---|
| 과분할(정규화 과잉) 여부 | **거의 없다.** 1:1 분리는 2곳(`tenant_counter`, `user_totp`)뿐이고, 둘 다 쓰기 주체나 RLS 범위가 달라서 나눈 것이다. 같은 컬럼 묶음이 반복되는 곳은 이미 `file_object` 하나로 일반화돼 있다. |
| 파편화로 보이는 원인 | ① **휴면 테이블 16개(27%)**: 기능이나 결정을 기다리는 선행 테이블이고, API·jobs 코드 사용처가 0이다. ② **보안 경계 때문에 일부러 나눈 테이블**: 키, 토큰, 감사 로그. ③ **한 테이블의 정책·함수가 여러 마이그레이션에 흩어져 있다**: `file_object` 정책은 4개 파일에 있다. ④ **ERD 원천 문서가 낡았다**: schema.md §2에는 없는 테이블이 그려져 있고 있는 테이블 약 25개가 빠졌다. drizzle 정의에는 FK가 하나도 없다. |
| 테이블 수 | 현재 **59개**(app 39, ref 16, audit 4) → 추천안 **57개**(결정 대기 2개 보류) → 오픈 범위를 줄이면 최대 **47개** |
| 추천 전략 | **S2**: 오픈 전에 작은 전진 마이그레이션 1개와 ERD 문서를 정비한다. 스쿼시(S1)는 들이는 비용에 비해 ERD 개선 효과가 0이다. 단, 스쿼시를 할 수 있는 기간은 **처음으로 영속 DB에 migrate하는 시점(R54/R56 스테이징 또는 R61) 전까지**다(§4). |

---

## 1. 현황 지도

### 1-1. 스키마별 요약 [사실·집계]

| 스키마 | 테이블 | RLS 테이블 | 정책 수 [집계] | 트리거 수 [집계] | 비고 |
|---|---|---|---|---|---|
| app | 39 | 39 (ENABLE+FORCE) | 약 150 | 34 | 테넌트·도메인 |
| ref | 16 | 0 (GRANT SELECT만) | 0 | 2 (`freeze_published`) | 플랫폼 마스터 |
| audit | 4 | 3 (`action_code` 제외) | 9 | 2 (`deny_mutation`) | 해시 체인 |
| 합계 | **59** | 42 | 약 159 | 38 | 미생성 예정: M7 `fax_sender`·`fax_transmission`·`message_dispatch`·`vendor_event`, `webauthn_credential` (schema.md:356·878·890·913·925) |

사용처 열의 기호: **D** = api/jobs 코드에서 직접 SQL로 다룬다. **I** = DB 함수·트리거를 거쳐서만 쓰인다. **0** = 테스트 말고는 사용처가 없다(휴면). 성격 열의 기호: E 엔티티, R 관계, H 이력·append-only, K 암호 메타, A 감사, C 코드·마스터, T 토큰·자격.

### 1-2. 테이블 전체 표

| # | 묶음 | 테이블 | 목적 | 성격 | 주요 FK | 정책 | 트리거 | 사용처 | 정의 |
|---|---|---|---|---|---|---|---|---|---|
| 1 | 테넌시 | app.tenant | 테넌트(solo/org) | E | - | 5 | 1 touch | D | 0002:7 |
| 2 | 테넌시 | app.app_user | 플랫폼 사용자 | E | - | 7 | 1 touch | D | 0002:21 |
| 3 | 테넌시 | app.membership | 사용자↔테넌트·역할 | R | tenant, app_user | 5 | 1 guard | D | 0002:37 |
| 4 | 테넌시 | app.assistant_assignment | assistant→planner 배정 | R | tenant, app_user×2 | 3 | 0 | D | 0002:51 |
| 5 | 테넌시 | app.invitation | 초대(토큰 해시) | T | tenant, app_user | 4 | 0 | D | 0002:59 |
| 6 | 테넌시 | app.platform_staff | 운영자 | E(1:1 app_user) | app_user | 1 | 0 | **0** | 0002:68 |
| 7 | 테넌시 | app.support_access_grant | 대리 접속 승인 | R | tenant, app_user×2 | 4 | 0 | D | 0002:74 |
| 8 | 테넌시 | app.tenant_feature_flag | 플래그 테넌트 오버라이드 | R | tenant, ref.feature_flag | 1 | 0 | I(`feature_enabled`) | 0002:141 |
| 9 | 테넌시 | app.tenant_counter | 청구 번호 카운터 | E(1:1 tenant) | tenant | 2 | 0 | I(`claim_before_insert`) | 0007:76 |
| 10 | 인증 | app.auth_session | 로그인 세션=refresh 계열 | T | app_user, tenant, device_key | 3 | 1 revoke_final | D | 0002:86 |
| 11 | 인증 | app.refresh_token | 1회용 회전 토큰 | T | auth_session, self | 1 | 0 | I(DEFINER) | 0003:88 |
| 12 | 인증 | app.password_reset_token | 비밀번호 재설정 | T | app_user | 1 | 0 | I(DEFINER) | 0002:112 |
| 13 | 인증 | app.user_totp | TOTP 시크릿(KMS) | T(1:1 app_user) | app_user, ref.kms_key_version | 2 | 0 | D(읽기)+I | 0002:123 |
| 14 | 인증 | app.mfa_recovery_code | 백업 코드 | T | app_user | 2 | 0 | I(DEFINER) | 0002:132 |
| 15 | 키 | app.key_generation | 사용자 키 세대 | E·H | app_user | 4 | 1 transition | D | 0003:5 |
| 16 | 키 | app.device_key | 기기 공개키 | K | key_generation, self | 5 | 2 transition·shred | D | 0003:18 |
| 17 | 키 | app.device_enrollment | 새 기기 승인(N29) | K | app_user, device_key×2 | 2 | 0 | **0** | 0003:44 |
| 18 | 키 | app.data_key | DEK 메타 | K | tenant, key_generation | 4 | 2 gen_check·check_wrapped | D | 0003:58 |
| 19 | 키 | app.data_key_wrap | 기기별 DEK 래핑본 | K | data_key, device_key | 5 | 1 wrap_check | D(bz_crypto만 SELECT) | 0003:73 |
| 20 | 키 | app.sensitive_reentry | 파기 후 재입력 표시(N31) | H | tenant, data_key | 1 | 0 | **0** | 0003:99 |
| 21 | 감사 | audit.chain_head | 체인 헤드 | A | - | 2 | 0 | D(jobs)+I | 0004:5 |
| 22 | 감사 | audit.action_code | 행위 코드 | C | - | - | 0 | I(FK) | 0004:11 |
| 23 | 감사 | audit.audit_log | 해시 체인 감사 행 | A·H | action_code | 5 | 1 deny_mutation | D | 0004:26 |
| 24 | 감사 | audit.anchor | WORM 앵커 | A·H | - | 2 | 1 deny_mutation | D(jobs) | 0004:83 |
| 25 | 이벤트 | app.outbox_event | 트랜잭션 아웃박스 | H | tenant | 1 | 0 | D(jobs) | 0004:120 |
| 26 | 고객 | app.file_object | 암호화 파일 메타(공통) | K·E | tenant, membership, data_key | 8 | 1 dek_owner | D | 0005:43 |
| 27 | 고객 | app.customer | 고객 | E | tenant, membership | 6 | 3 rrn_guard·enc_owner·bump | D | 0005:65 |
| 28 | 고객 | app.customer_relation | 고객 간 관계 | R | customer×2 | 4 | 0 | D | 0005:101 |
| 29 | 고객 | app.customer_bank_account | 고객 계좌(플래그 기본 off) | E | customer | 6 | 2 guard·enc_owner | **0** | 0005:113 |
| 30 | 고객 | app.consent_record | 동의 기록 | H | customer, consent_document, signature, file_object | 4 | 1 evidence_check(0013) | D | 0005:123 |
| 31 | 고객 | app.excel_import_job | 엑셀 가져오기 작업 | H | membership, file_object | 4 | 0 | **0** | 0005:142 |
| 32 | 고객 | app.policy | 보험 증권 | E | customer×3, insurer, file_object | 4 | 1 bump | D | 0006:22 |
| 33 | 청구 | app.claim | 청구 | E | membership, customer, claim_template, self | 7 | 3 before_ins·before_upd·after_status | D | 0007:78 |
| 34 | 청구 | app.claim_party | 당사자 스냅숏 | E | claim, customer | 6 | 1 guard | **0** | 0007:120 |
| 35 | 청구 | app.claim_target | 보험사별 전송 단위 1~3 | E | claim, insurer, claim_form_layout | 5 | 1 guard | D | 0007:148 |
| 36 | 청구 | app.claim_attachment | 첨부(페이지 순서·50장) | R | claim, file_object | 5 | 1 guard | D | 0007:163 |
| 37 | 청구 | app.signature_request | 비대면 서명 링크 | T | claim, app_user | 5 | 1 transition | D | 0007:179 |
| 38 | 청구 | app.signature | 서명(불변 증거) | E·H | claim, signature_request, file_object | 6 | 2 guard·immutable | D | 0007:202 |
| 39 | 청구 | app.claim_status_history | 청구 상태 이력 | H | claim | 3 | 1 immutable | I(after_status), API 읽기 0 | 0007:227 |
| 40 | 청구 | app.claim_document | 생성 문서(불변·대체) | E·H | claim_target, file_object, self | 4 | 2 before_ins·immutable | D | 0008:12 |
| 41 | 과금 | app.subscription | 구독 | E | tenant, ref.plan | 3 | 0 | **0** | 0009:20 |
| 42 | 과금 | app.usage_record | 사용량 계량 | H | tenant | 3 | 1 append_only | **0** | 0009:34 |
| 43 | 과금 | app.invoice | 청구서(draft 전용) | E | tenant | 4 | 1 guard | **0** | 0009:52 |
| 44 | ref | ref.kms_key_version | KMS 키 버전 | C | - | - | 0 | D | 0001:2 |
| 45 | ref | ref.enc_field_type | 봉투 field_type_id 표 | C | - | - | 0 | **0**(문서·대조용) | 0001:11 |
| 46 | ref | ref.feature_flag | 플래그 기본값 | C | - | - | 0 | D | 0002:140 |
| 47 | ref | ref.permission | 권한 카탈로그(E3) | C | - | - | 0 | **0**(`role_can` 호출 0) | 0004:145 |
| 48 | ref | ref.role_permission | 역할→권한(E3) | C | permission | - | 0 | **0** | 0004:150 |
| 49 | ref | ref.code_group | 업무 코드 그룹 | C | - | - | 0 | **0**(시드 M10 전) | 0005:8 |
| 50 | ref | ref.code | 업무 코드 | C | code_group | - | 0 | **0** | 0005:9 |
| 51 | ref | ref.code_map | 코드 변환 | C | code×2 | - | 0 | **0** | 0005:18 |
| 52 | ref | ref.consent_document | 동의서 버전 | C | - | - | 0 | D | 0005:26 |
| 53 | ref | ref.insurer | 보험사 | C | - | - | 0 | D | 0006:5 |
| 54 | ref | ref.insurer_line | 업권별 접수 정보 | C | insurer | - | 0 | D | 0006:9 |
| 55 | ref | ref.claim_template | 청구 템플릿 | C | - | - | 1 freeze | D | 0007:10 |
| 56 | ref | ref.claim_form_layout | PDF 양식 배치 | C | claim_template, insurer | - | 1 freeze | D | 0007:20 |
| 57 | ref | ref.claim_status_transition | 청구 전이 표 | C | - | - | 0 | I(before_update) | 0007:56 |
| 58 | ref | ref.claim_target_transition | 대상 전이 표 | C | - | - | 0 | I(target_guard) | 0007:68 |
| 59 | ref | ref.plan | 요금제 | C | - | - | 0 | **0** | 0009:9 |

사용처 근거: `back/{api,jobs}/src`에서 `(app|ref|audit).<테이블>` 문자열을 grep했다. 코드의 SQL은 전부 drizzle `sql` 템플릿 raw SQL이고 ORM 쿼리 빌더는 쓰지 않는다(inventory-back.md:57). 앱 코드의 명시적 JOIN은 12곳뿐이다 [사실, grep]. 조인은 대부분 RLS 정책 안의 `EXISTS` 서브쿼리에 있다. migrations 안에 `FROM app.<부모> <별칭>` 형태가 86곳 있다 [집계].

### 1-3. 핵심 묶음 관계도

```mermaid
erDiagram
  tenant ||--o{ membership : has
  app_user ||--o{ membership : joins
  tenant ||--o| tenant_counter : "claim_seq (1:1)"
  app_user ||--o| user_totp : "1:1"
  app_user ||--o{ auth_session : logs_in
  auth_session ||--o{ refresh_token : rotates
  app_user ||--o{ key_generation : generations
  key_generation ||--o{ device_key : "(user,gen)"
  key_generation ||--o{ data_key : "(owner,gen)"
  data_key ||--|{ data_key_wrap : "per device"
  device_key ||--o{ data_key_wrap : receives
  membership ||--o{ customer : "(tenant,owner)"
  membership ||--o{ file_object : "(tenant,owner)"
  data_key ||--o{ file_object : encrypts
  customer ||--o{ customer_relation : from
  customer ||--o{ consent_record : gives
  customer ||--o{ policy : holds
  membership ||--o{ claim : "(tenant,owner)"
  customer |o--o{ claim : insured
  claim ||--o{ claim_party : roles
  claim ||--|{ claim_target : "1..3"
  claim ||--o{ claim_attachment : pages
  claim ||--o{ signature_request : link
  claim ||--o{ signature : signs
  claim ||--o{ claim_status_history : history
  claim_target ||--o{ claim_document : generates
  file_object ||--o{ claim_attachment : stores
  file_object ||--o{ claim_document : stores
  file_object ||--o{ signature : image
  file_object |o--o{ consent_record : evidence
  file_object |o--o{ policy : certificate
  signature |o--o{ consent_record : basis
```

---

## 2. 파편화 진단

### 2-1. 기준별 판정

| 기준 | 해당 | 판정 | 근거 |
|---|---|---|---|
| 1:1인데 분리 | `tenant_counter`(PK=tenant_id) | **정당** | 카운터는 DEFINER 트리거(bz_owner)만 쓴다(0007:260, 정책 0007:510). `tenant`에 합치면 bz_owner UPDATE 정책을 추가해야 한다. 또 청구를 만들 때마다 `tenant_touch`가 `updated_at`을 바꾼다(0002:19). 카운터처럼 자주 갱신되는 행을 따로 두는 것은 흔한 관행이다 |
| 〃 | `user_totp`(PK=user_id) | **정당** | 읽기 범위가 다르다. `app_user`는 같은 테넌트 active 구성원에게 보인다(0002:179). `user_totp`는 본인만 본다(0002:299). 합치면 잠금 상태(`locked_until`·`failed_count`)를 열 단위로 숨겨야 하고 FOR ALL 내부 정책(0010:19)도 다시 짜야 한다 |
| 〃 | `platform_staff`(PK=user_id) | 정당하지만 **휴면** | 운영자와 테넌트 사용자의 권한 경계를 나눈 것이다. 사용처는 0이다(운영자 콘솔 TASK-023은 오픈 후) |
| 같은 컬럼 세트 반복 | 문서·첨부·서명·동의 근거·증권·엑셀 원본 | **이미 일반화됨** | 6곳이 모두 `file_object`를 FK로 참조한다(0005:136·152, 0006:43, 0007:175·222, 0008:28). 연결 테이블마다 의미 컬럼이 다르다. 첨부는 순서·`image_mode`·50장 한도, 문서는 대체·PDF 해시·불변, 서명은 불변 증거다 |
| 〃 | 토큰 3종(`invitation`·`password_reset_token`·`refresh_token`) | **정당** | `token_hash`·`expires_at`·`used_at` 패턴은 같다. 부모(tenant / user / session), RLS(테넌트 격리+admin / 정책 없음 / 정책 없음), 부분 유니크(0002:121, 0003:97)가 서로 다르다. 하나로 합치면 nullable 다형 FK가 생긴다 |
| 〃 | `page_count` 3곳 | 중복이지만 **유지** | `file_object.page_count`(0005:55, nullable), `claim_attachment.page_count`(0007:171, 불변), `claim_document.page_count`(0008:19). 첨부의 50장 합계 트리거(0007:429)가 자기 테이블 값만 더한다. 한 곳으로 모으면 이 경로에 조인이 늘어난다 |
| 〃 | `customer`↔`claim_party` 인적 컬럼 | **의도된 스냅숏** | 작성 시점의 값을 보존한다(schema.md:745 "작성 시점 스냅샷"). 내용 잠금(0007:295)과 짝을 이룬다 |
| 상태·유형별 분할 | 없음 | - | 상태는 모두 한 테이블 안의 enum·CHECK다 |
| 상태 이력 분산 | `claim_status_history` 1개뿐 | **유지** | 다른 상태 기계(대상·링크·키)에는 이력 테이블이 없고 `audit_log`가 대신 기록한다. 이력 테이블을 하나로 일반화하면 FK와 `via_claim` RLS를 잃는다 |
| 전이 규칙 분산 | 표 2개(0007:56·68) + 트리거 하드코딩 4곳(0003:124·140, 0007:443, 0009:82) | **일관성 문제(작음)** | 테이블 수 문제는 아니다. 표 2개를 `machine` 컬럼으로 합치면 enum 타입을 잃는다 |
| 항상 함께 조인 | `claim_document → claim_target → claim` | **2단 조인** | RLS 3곳(0008:109·112·113)과 트리거 2곳(0008:90·94)이 매번 두 단계를 거친다. 테이블을 합치기보다 `claim_document.claim_id`를 비정규화하는 쪽이 개선 대상이다 |
| 〃 | 자식 → `claim`/`customer` (`via_*` 정책) | 설계 의도 | 자식의 가시성은 부모를 따른다(0005:279, 0007:529). 부모 테이블에도 RLS가 걸려 있어 정책이 겹으로 적용된다 |
| 미사용 테이블 | 16개(§1-2의 **0**) | **휴면** | 기능 대기: 과금 4, 코드 3, 엑셀, 계좌, 운영자, claim_party. 결정 대기: device_enrollment(N29), sensitive_reentry(N31). 설계-구현 불일치: permission·role_permission. 문서·대조용: enc_field_type |
| 미사용 타입 | `app.fax_status`(0000:66) | 고아 | M7 테이블이 아직 없다 |
| 〃 | `app.wrap_recipient`(0003:71, 값 1개) | 정당 | N30 확장 지점이다 |
| 미사용 정책 | `internal_read ON customer_bank_account`(0015:17) | 사용처 불명 [추정] | 0015 함수 본문에 이 테이블 참조가 없다 [사실, grep]. 검토가 필요하다 |
| 마이그레이션 파편 | 한 테이블의 정책이 여러 파일에 있음 | **실제 파편** | `file_object`: 0005:256-310 + 0007:506 + 0008:119 + 0015:15. `claim`: 0007 + 0015:16. `app_user`: 0002 + 0010:21-22. `data_key_wrap`: 0003 + 0015:13. 함수 재정의: `assert_dek_owner`(0005:192 → 0007:240), `claim_after_status`(0007:333 → 0008:80), `audit.append`(0004:52 → 0011:9). 소유자 이전 DO 블록이 12번 반복된다 |
| 중복 함수 | `customer_bump_version`(0005:239) = `policy_bump_version`(0006:47) | 중복 | 본문이 같다 |
| 정의 원천 3중 | migrations, drizzle `schema/*.ts`, schema.md | **원천 불일치** | drizzle 정의는 import하는 곳이 0이다(`index.ts:5-6`의 export만 있고 소비처를 grep하면 0). 테이블 약 20개가 빠져 있고 `.references()`가 하나도 없다. 그래서 drizzle 기반 ERD 도구로 그리면 관계선이 없는 상자만 나온다 [추정]. schema.md §2 ERD(78-139행)에는 없는 `webauthn_credential`·`fax_*`가 그려져 있고 있는 테이블 약 25개가 빠졌다 |

### 2-2. 정당한 분리 (손대지 말 것)

| 분리 | 이유 | 근거 |
|---|---|---|
| `data_key` / `data_key_wrap` / `device_key` / `key_generation` | 보안 경계: 래핑본은 bz_crypto만 SELECT한다. bz_app은 INSERT만 한다. 기기를 폐기하면 래핑본을 삭제한다(crypto-shred). 커밋 시점에 모든 활성 기기에 래핑했는지 검사한다 | 0003:150-202·240-251, D-024, R9(REFACTOR_PLAN.md:268) |
| `audit.*` 4개 | 불변(TRUNCATE까지 막음). 해시 v2(D-032). 앵커 쓰기는 bz_jobs만 한다 | 0004:78-110 |
| `signature`, `claim_document`, `claim_status_history`, `usage_record` | 불변·append-only 트리거가 있다. 수명주기(대체·무효화)가 부모와 다르다 | 0007:478·490, 0008:66, 0009:66 |
| 토큰·인증 테이블 | bz_app 접근 0(DEFINER 전용)과 본인 한정 접근이 섞여 있다 | 0002:301, 0003:253 |
| `customer_bank_account` | 기능 플래그 게이트와 1:N 관계 | 0005:180 |
| `claim_attachment` vs `claim_document` | 쓰기 역할(bz_app / bz_crypto), 부모(claim / claim_target), 가변성(draft에서 가변 / 불변)이 모두 다르다 | 0007:562, 0008:111 |

---

## 3. 개선안

비용 기준: 토큰은 [추정]이고 디스패치·검수를 포함한다. "정책 수"는 RLS 정책 수다.

### 3-1. 추천 (오픈 전, 작은 비용)

| ID | 안 | (a) 처리 | (b) 효과 | (c) 위험 | (d) 비용 |
|---|---|---|---|---|---|
| **A1** | ERD 문서 정비 | schema.md §2를 실제 migrations 기준으로 다시 그린다. 묶음별 ERD 5장(테넌시·인증 / 키 / 고객 / 청구 / 과금·ref)으로 나누고, 휴면 테이블은 점선이나 "대기" 표기로 구분한다 | 표면적 파편감의 주원인(낡은 ERD, 한 장에 59개)을 없앤다. DDL 변경 0 | 없음 | 3만~5만 |
| **A2** | drizzle 정의 처리 | 소비처가 0이므로 ① 삭제하거나 ② FK·누락 테이블을 넣어 완성한다(사용자 결정 D1). 추천은 ①이다. ORM 쿼리 빌더 전환은 비목표다(REFACTOR_PLAN.md:28) | 원천 3중 → 2중. "FK 없는 ERD"가 생길 여지를 없앤다 | ① 낮음: `back/db/src/index.ts` export 2줄과 typecheck. ② 마이그레이션과 맞지 않게 될 위험이 계속 남는다 | ① 1만~2만 / ② 6만~10만 |
| **A3** | 결정 대기 테이블 보류 | `device_enrollment`(N29)·`sensitive_reentry`(N31)를 전진 마이그레이션으로 DROP한다. 결정이 나서 TASK-038·039를 착수할 때 그 결정에 맞는 모양으로 다시 만든다 | 테이블 -2, 정책 -3 | 낮음. 사용처 0, 트리거 0. db 테스트 `m2-keys.test.ts` 4곳을 수정한다. D-024·D-028 설계 기록과 어긋나므로 decisions 개정이 필요하다 | 3만~5만 |
| **A4** | 고아 객체 정리 | `app.fax_status` enum DROP(M7에서 다시 만든다). `customer_bank_account`의 `internal_read`(0015:17)는 쓰는 곳을 확인한 뒤 DROP | 타입 -1, 정책 -1 | 낮음. 0015 함수가 간접적으로 쓰는지는 debugger 확인이 필요하다 | 1만~2만 |
| **A5** | 중복 함수 통합 | `customer_bump_version`·`policy_bump_version`을 `app.bump_version()` 하나로 합친다 | 함수 -1. 트리거 수는 그대로 | 낮음. 불변식 테스트(owner·PUBLIC EXECUTE)가 자동으로 잡는다 | 1만 |

A3~A5는 **전진 마이그레이션 1개**(`0016_…`)로 묶는다. 운영 데이터가 없어서 expand→contract 두 단계가 필요 없고 바로 DROP하면 된다.

### 3-2. 선택 (사용자 결정에 따라)

| ID | 안 | (a) 처리 | (b) 효과 | (c) 위험 | (d) 비용 |
|---|---|---|---|---|---|
| B1 | 오픈 범위 밖 휴면 테이블 보류 | 과금 4(`plan`·`subscription`·`usage_record`·`invoice`), 코드 3(`code_group`·`code`·`code_map`), `excel_import_job`, `customer_bank_account`, `platform_staff`를 DROP하고 기능 착수 때 다시 만든다 | 테이블 -10, 정책 약 -26, 트리거 -4 | 중간. 이미 합의·검수된 설계(D-034 등)와 테스트(`m8-billing` 10건, m3 일부)를 다시 만들어야 한다. 오픈 범위에 과금·계좌가 들어가면 바로 되살려야 한다. 설계는 schema.md에 남는다 | 6만~10만(재도입 비용은 별도, 기능당 3만~6만) |
| B2 | E3(권한 이름 인가) 정리 | ① RLS를 `role_can()`으로 바꾼다(E3 실현) ② 테이블 2개와 함수를 삭제하고 extensibility E3를 개정한다 ③ 그대로 둔다 | ① 정책의 역할명 하드코딩 제거 ② 테이블 -2, 함수 -1 | ① 높음: RLS 약 30곳을 다시 써야 하고 보안 반박 검토가 필요하다. 오픈 후 P3에서만 가능하다. ② 중간: 승인된 확장 설계(decisions.md:236, extensibility.md:57)를 되돌린다. 시드가 shared `rolePermissionSeedRows`와 이중이라 어긋날 위험은 사라진다 | ① 15만~25만 ② 2만~3만 ③ 0 |
| B3 | `claim_document.claim_id` 비정규화 | 컬럼을 추가하고 복합 FK `(claim_target_id, claim_id) → claim_target(id, claim_id)`로 정합성을 강제한다. RLS 3곳과 트리거 2곳을 1단 조인으로 바꾼다 | 조인 5곳에서 각각 1단계 감소 | 중간. bz_crypto 경로(R9)의 RLS를 다시 써야 하므로 opus 검수가 필요하다. 행 수가 적어(청구당 3~12) 성능 이득은 미미하다 [추정] | 5만~8만 |
| B4 | 자식 테이블 `owner_user_id` 비정규화 | claim·customer 자식 11개에 소유자를 복제한다. `via_*` EXISTS를 `owner_visible(owner_user_id)`로 바꾼다 | 정책 약 25개 단순화, 중첩 RLS 제거 | **높음.** 현재는 소유자가 불변이지만(GRANT UPDATE에 없음, 0005:329·0007:613) 퇴사 승계(N26·N30)가 생기면 11개 테이블을 연쇄 갱신해야 한다. RLS 전면 재작성 | 20만~30만. **오픈 후, N26·N30 결정 뒤** |

### 3-3. 그대로 둘 것 (비추천)

| 안 | 비추천 이유 |
|---|---|
| `tenant_counter` → `tenant.claim_seq` | 테이블이 1개 줄지만 bz_owner UPDATE 정책이 늘고 touch 트리거 부작용이 생긴다(§2-1) |
| `user_totp` → `app_user` | RLS 읽기 범위가 다르다(§2-1) |
| 토큰 3종 통합 | 다형 FK와 정책 분기가 생긴다 |
| 첨부·문서·서명 통합(다형 `claim_file`) | 쓰기 역할·가변성·부모가 모두 달라서 정책·트리거가 종류별 분기로 바뀐다. 공통부는 이미 `file_object`다 |
| 상태 이력 단일 테이블 | FK·RLS를 잃는다. 다른 기계의 이력은 `audit_log`가 맡는다 |
| 전이 표 2개 통합 | 테이블 -1을 얻는 대신 enum 타입 검사를 잃는다 |
| `page_count` 단일화 | 50장 한도 트리거에 조인이 하나 늘어난다 |
| `enc_field_type` 삭제 | 봉투 id의 DB 쪽 기록이다(crypto-core 테스트가 대조, field-crypto.test.ts:90). 비용은 0에 가깝다 |
| 감사·키 묶음 일체 | 보안 경계와 불변성(§2-2). 해시 체인(D-032)과 래핑 경계(D-024·R9)에 손대면 위험만 커진다 |

### 3-4. 효과 합계 [집계]

| 시나리오 | 테이블 | 정책 | 트리거 | 함수 | 타입 |
|---|---|---|---|---|---|
| 현재 | 59 | 약 159 | 38 | - | - |
| 추천(A1~A5) | **57** | 약 155 | 38 | -1 | -1 |
| + B1 | 47 | 약 129 | 34 | -1 | -1 |
| + B1 + B2② | 45 | 약 129 | 34 | -2 | -1 |

---

## 4. 적용 전략

### 4-1. 전제 [사실]

| 항목 | 내용 |
|---|---|
| 운영 데이터 | 없다. 로컬 PG·Docker가 없고(progress.md:21, baseline.md:249) 스테이징(N51)·운영 배포(R61) 전이다 |
| 러너 규칙 | 적용된 파일을 고치거나 지우면 거부한다(migrate.ts:58-60). 0000:2에는 "전진 수정만 허용"이라고 적혀 있고, 작업 규약은 "전진만, expand → contract"다(REFACTOR_PLAN.md:360) |
| 리팩터 범위 | **"DB 스키마·RLS·SQL 함수 변경"은 비목표다**(REFACTOR_PLAN.md:28). 어느 전략이든 이 비목표를 개정해야 한다(plan/log + D 번호) |
| 안전망 | API 특성화 108건(review/R02b-A_review.md:60, `back/api/test/characterize/` 12개 파일): 상태·오류 코드·audit 행·tx 원자성을 고정한다. db 테스트 약 235건(20개 파일): 트리거·RLS·불변식. `isolation.test.ts`는 테이블을 자동 수집한다. 실 PG는 CI `db-postgres` 잡에서만 돈다 |
| 일정 | D-037 J2: P0 → P1 → P4 → P5 → P6(오픈) → P2 → P3. 오픈까지 약 100만~140만 토큰. P3(back 레이어링)는 SQL을 리포지토리로 옮기는 단계라 테이블이 바뀌면 그 대상도 바뀐다 |

### 4-2. 전략 비교

| 전략 | 내용 | 장점 | 단점·위험 | J2·P3 관계 | 비용 [추정] |
|---|---|---|---|---|---|
| S1 스쿼시 | 0000~0015를 묶음별 기준선 약 8개 파일로 다시 쓴다(정책·함수를 테이블 옆에 모으고 재정의와 소유자 블록을 제거) | 마이그레이션 파편 해소(§2-1 마지막 행). 오픈 전 보안 검토(R64)가 정리된 한 벌을 본다. 오픈 후에는 기회가 없다 | **ERD는 바뀌지 않는다**(테이블 동일). 약 3,200줄의 RLS·DEFINER를 재배치한다. 동등성 증명용 카탈로그 스냅숏 비교 테스트(pg_policies·pg_proc·pg_trigger·권한·제약을 구·신 체인끼리 대조)가 필요하다. 기존 DB가 있으면 원장 불일치로 재생성해야 한다. `m0-m1.test.ts:22-36` 파일명 검사를 수정해야 한다 | 오픈 전 작업이 늘어난다(+20~35%). P3 리포지토리 작업과는 독립 | 26만~43만(비교 테스트 3만~5만, 재배치 15만~25만, opus 검수 5만~8만, 문서 3만~5만) |
| **S2 전진 마이그레이션** | A3~A5(+ 결정한 B안)를 `0016` 하나로. A1·A2는 문서·코드 | 리뷰할 diff가 작다. 러너 규칙과 기존 DB 원장을 그대로 유지한다. 특성화 108건이 회귀를 바로 잡는다(대상 테이블은 API 사용처가 0이라 영향 없음) | 마이그레이션 파편은 남는다 | 오픈 전 P4 안에서 끝난다. P3 대상 SQL이 줄어든다 | 추천안 9만~15만, B1 포함 시 15만~25만 |
| S3 오픈 후로 | 지금은 아무것도 하지 않는다 | 오픈 일정 영향 0 | 오픈 후에는 DROP도 운영 데이터와 백업을 고려해야 하고 스쿼시는 불가능하다. 휴면 테이블이 운영 DB에 그대로 남는다 | P3와 함께 진행 | 0(오픈 후 S2 비용은 비슷하고 배포·롤백 절차가 더해진다) |

### 4-3. 추천: **S2** (+ A1 문서 정비)

1. 사용자가 느낀 파편화의 원인은 정규화가 아니라 문서와 휴면 테이블이다(§0). ERD를 바꾸는 것은 A1(문서)과 A3·B1(DROP)뿐이다. 스쿼시는 ERD를 하나도 바꾸지 않는다.
2. 운영 데이터가 없으므로 S2도 expand→contract 없이 바로 DROP할 수 있다. 오픈 전이라는 이점은 S2로도 충분히 얻는다.
3. S1의 이득(마이그레이션 가독성)은 실재하지만 오픈까지의 비용을 20~35% 늘린다. 이는 J2의 취지(오픈 전 위험·비용 최소화)와 충돌한다.
4. **단, 스쿼시를 할 수 있는 기간이 있다.** 첫 영속 DB migrate(R54/R56 스테이징 또는 R61 운영) 전까지만 가능하다. 사용자가 가독성을 우선하면 S1을 고르되, 순서는 "카탈로그 동등 테스트 → 의미 불변 스쿼시 → 별도 `0001`에 A3~A5"로 한다. 동등성과 변경을 섞지 않기 위해서다.

순서(S2): A1·A2(문서·코드) ∥ debugger가 A4 정책 사용처 확인 → coder가 `0016` 작성(A3~A5) → db 테스트 수정·전체 통과 → code-reviewer(opus, RLS 영향 확인) → decisions 개정(D-024·D-028·E3 관련 기록). 파일 영역: `back/db/migrations/0016_*.sql`, `back/db/test/m2-keys.test.ts`, `plan/schema.md`, `back/db/src/{index.ts,schema/*}`. A1과 A2는 파일이 겹치지 않아 병렬로 진행할 수 있다.

---

## 5. 사용자 결정 목록

| # | 안건 | 선택지 | 추천 | 근거 |
|---|---|---|---|---|
| D1 | 적용 전략 | S1 스쿼시 / **S2 전진** / S3 오픈 후 | **S2** | §4-3. ERD 개선은 S2로 충분하고 오픈 비용 증가가 작다 |
| D2 | REFACTOR_PLAN 비목표 개정 | 개정(스키마 변경 허용, 범위 명시) / 유지(S3) | 개정(S2 범위로 한정) | REFACTOR_PLAN.md:28이 막고 있다 |
| D3 | 결정 대기 테이블(A3) | **보류(DROP 후 재도입)** / 유지 | 보류 | N29·N31 결정에 따라 모양이 바뀔 수 있다. 사용처 0 |
| D4 | 오픈 범위 밖 휴면 테이블(B1) | 보류 / **유지** / 일부만(예: 과금만 유지) | 유지(오픈 범위가 확정되면 다시 검토) | 검수된 설계와 테스트가 있다. 오픈에 과금·계좌가 들어가는지가 먼저 정해져야 한다(**질문: 오픈 범위에 구독 과금과 고객 계좌 저장이 들어가는가?**) |
| D5 | E3 권한 이름 인가(B2) | ① RLS를 role_can으로 전환(오픈 후 P3) / ② 삭제 / **③ 유지** | ③ 유지 + 시드 대조 테스트 | 승인된 확장 설계다. 오픈 전 RLS 변경은 위험하다. shared 시드와의 이중화는 테스트로 묶는다 |
| D6 | drizzle 정의(A2) | **① 삭제** / ② 완성(FK 포함) | ① | 소비처 0. ORM 쿼리 빌더 전환은 비목표다 |
| D7 | `claim_document.claim_id`(B3) | 지금 / **오픈 후** / 안 함 | 오픈 후(P3와 함께) | bz_crypto RLS를 오픈 전에 건드리지 않는다(D-037 취지) |
| D8 | 자식 owner 비정규화(B4) | **N26·N30 결정 후 재검토** / 안 함 | 재검토 | 승계 설계가 없는 상태에서는 판단할 수 없다 |

### Master에게 질문
- 사용자가 본 ERD는 어디서 만든 것인가? schema.md §2 mermaid, drizzle 기반 도구, DB 접속 도구(DBeaver 등) 중 어느 것인가. drizzle 기반이면 관계선이 전혀 없게 그려져서 "파편화"로 보였을 가능성이 크다 [추정]. 출처에 따라 A1·A2의 우선순위가 달라진다.

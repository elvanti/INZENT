# 영향 평가: D-024(기기 키 종단간) → 서버 측 봉투 암호화 + 기기 접속 통제

- 작성: architect, 2026-11-27 / 상태: **초안, 사용자 결정 전, 반박 검토 대기**
- 배경: 사용자 의향(2026-11-27) "서버사이드에서 데이터를 처리하는 쪽으로 부담하면 편할 것 같다". 동기 = D-057 FAIL(`review/D-057-059_rebuttal.md` F1~F5), 보조자 복잡도, 기기 분실 시 데이터 소실, 일괄 업로드·OCR·서버 PDF 제약.
- 이미 받은 사용자 결정: U-1a=A, U-1b=B(13자리 운영 즉시, 법률 확인 조건), 3A, 5A, 6A, 7B. 4·8(보조자)은 미정.
- `plan/decisions.md`는 고치지 않았다. 결정 뒤 D-060(가칭)으로 쓴다.
- 표기: [추정] = 확인하지 못한 판단, [확인필요] = 외부 사실 확인 필요, [미확인] = 코드에서 끝까지 따라가 보지 않음.

---

## 1. 목표 구조

### 1.1 키 계층

```
KEK (L0)  AWS KMS 키 또는 로컬 마스터키 파일 — 서버 밖(또는 파일)에만 있음, api만 사용
  └─ 테넌트 DEK (L1)  테넌트마다 active 1개 + 버전. KMS로 래핑해 app.data_key.wrapped_kek 에 저장
       └─ 필드·파일 암호문 (L2)  기존 봉투 형식(crypto-core envelope, AAD "bz1"|tenant_id|dek_id|field_type) 그대로
  └─ 테넌트 색인 키 (L1')  HMAC 전용, 같은 방식으로 KMS 래핑(목적 분리)
  └─ TOTP 시크릿 키      지금 그대로(LocalKeyProvider 'totp_secret', 0002 secret_kms_enc)
```

- 이미 있는 것을 재사용한다: `back/api/src/auth/key-provider.ts`(KeyProvider 포트, AES-256-GCM 로컬 구현), `ref.kms_key_version`(0001, purpose별 active 1개), crypto-core `encryptField`/`decryptField`(Node 22 공용이라 api에서 그대로 쓴다), `bz_crypto` DB 역할과 `modules/sensitive`(bz_crypto 풀을 그 모듈 안에서만 만든다).
- KMS 암호화 문맥(EncryptionContext) = `{tenant_id, dek_id, purpose}`. 다른 테넌트 DEK 래핑본을 바꿔 끼우면 KMS가 거부한다. CloudTrail에 테넌트 id가 남는다.
- DEK 캐시: api 메모리에 언래핑한 DEK를 짧게(예: 5분, 최대 N개 [제안]) 둔다. KMS 호출은 DEK 언래핑 때만 생기므로 비용·지연이 작다. 대신 CloudTrail 기록 단위가 "필드"가 아니라 "DEK 언래핑"이 된다(필드 단위 기록은 1.6 감사 로그가 맡는다).
- DEK 단위 추천 = **테넌트**. 지금(D-013·D-024)은 담당 설계사별 세대·쓰기 배치 DEK다. 서버가 키를 가지면 담당자별로 나눌 이유(기기 래핑 대상 한정)가 사라진다. 담당자 단위 접근은 RLS·RBAC가 맡는다. 결정 K2.

### 1.2 필드 암호화 범위(지금 암호문 열 그대로 유지)

| 대상 | 열(마이그레이션) | 비고 |
|---|---|---|
| 고객 주민번호·진료 메모 | `customer.rrn_enc`·`medical_note_enc`(0005) | field type 1·기존 |
| 고객 계좌 | `bank_account.account_enc`(0005) | |
| 청구 민감 값·계좌 | `claim.values_enc`·`account_enc`(0007) | |
| 청구 당사자 주민번호·신분증 | `claim_party.rrn_enc`·`id_card_enc`(0007) | |
| 서명 획 | `*.stroke_enc`(0007) | |
| 파일(첨부·서류·PDF) | 객체 저장소(R2) 봉투 | 1.5 |
| 보장분석 결과(D-059) | `coverage_analysis.result_enc`(예정) | field type 8 |
| TOTP 시크릿 | `user_totp.secret_kms_enc`(0002) | 변경 없음 |

평문으로 남는 것(지금과 같음): 이름, 연락처, `birth_date`·`gender`·`rrn_front6`·`rrn_back1`, 청구 메타·상태. 평문 범위를 넓히지 않는다.

### 1.3 검색과 중복 확인

- 주민번호 blind index: `rrn_bidx = HMAC-SHA-256(K_index_tenant, "bz-rrn-bidx/v1" ‖ 0x00 ‖ tenant_id ‖ rrn13)`. **api가 계산한다.** 브라우저는 13자리 평문을 TLS로 보낸다.
- D-057 반박 결과와의 관계:
  - F1(자동 래핑 = 운영자 단독 공격): 키 배포 자체가 없어져 **소멸**한다. 대신 운영자는 원래 복호화할 수 있으므로 "추가 손실 없음"이 된다(2절의 정직한 한계 참고).
  - F2(속도 제한 우회 오라클): bz_app의 `rrn_bidx` 쓰기·SELECT 회수, 13자리 저장은 DEFINER 하나, **쿼터 카운터를 DB 안에** 두는 수정은 그대로 필요하다. 오라클 공격자가 이제 "키를 가진 구성원"이 아니라 "API를 부를 수 있는 사용자"가 되기 때문이다.
  - F3(pepper): 키가 DB 밖(KMS)에 있으므로 구조적으로 이미 pepper다. 이중 HMAC 불필요.
  - F4(assistant 오라클): 남는다. 보조자를 유지하면 DB 쿼터(보조자 별도 낮은 한도)와 전 호출 집계 감사를 유지한다.
  - F5(회전 없는 MVP): 서버가 평문을 풀 수 있으므로 회전이 **잡 하나**(복호화 → 새 키로 재계산)가 된다. MVP에 넣기 쉽다.
- 결론: D-057은 폐기가 아니라 **"서버 계산판"으로 다시 쓴다**(D-057'). 스키마 §10-1의 `tenant_index_key_wrap`·래핑 대기 목록·기기 측 계산은 빠진다.
- 이름·연락처 검색: 지금처럼 평문 열 검색. 변화 없음.

### 1.4 키 회전

| 키 | 방식 | 영향 |
|---|---|---|
| KEK | AWS KMS 자동 회전(연 1회, 키 id 불변). 로컬 파일은 수동(새 버전 → DEK 재래핑 잡) | DEK 재래핑만, 데이터 재암호화 없음 |
| 테넌트 DEK | 새 버전을 active로, 새 쓰기는 새 DEK. 옛 DEK 데이터는 잡이 천천히 재암호화(선택) | **주의: 0023 서명 commitment는 암호문 바이트의 sha256이다.** 재암호화가 `values_enc`를 바꾸면 살아 있는 서명이 무효 처리된다. 재암호화 잡은 commitment 트리거를 우회하는 DEFINER 경로로 하거나, commitment를 "평문 HMAC"으로 바꿔야 한다(결정 필요, 8절 R-10) |
| 색인 키 | 새 버전 → 잡이 복호화·재계산, 중복 확인은 살아 있는 버전 전부로 | D-057 F5 해소 |

### 1.5 파일 봉투

- 지금: 브라우저가 파일 DEK를 만들어 암호화하고 R2에 직접 올린다(기기 래핑).
- 추천: **서버 발급 파일 키.** 업로드 전에 api가 테넌트 DEK 아래 파일 키를 만들어 브라우저에 평문 키(TLS)와 업로드 URL을 준다. 브라우저가 암호화해서 R2에 직접 올린다(Lightsail 대역폭을 쓰지 않음, 50건×20MB 한도 유지). 다운로드도 api가 파일 키를 내준다. 서버는 래핑된 파일 키를 가지므로 OCR·서버 PDF 병합 때 직접 열 수 있다.
- 대안: api 프록시 업로드(서버가 스트림 암호화). 단순하지만 대역폭·메모리 부담. 대용량 첨부 때문에 비추천.

### 1.6 백업과 복구

- DB 백업 = 암호문 + KMS 래핑 DEK. **KMS 키가 살아 있어야 복구된다.** KMS 키 삭제 권한은 운영 역할과 분리하고, 삭제 대기 기간은 최대(30일)로 둔다.
- 로컬 마스터키 파일을 쓰면 그 파일을 DB 백업과 **다른 곳·다른 자격**으로 따로 보관해야 한다. 같은 백업에 들어가면 "DB 유출자 단독 불가"가 깨진다. 파일을 잃으면 전체 데이터 손실.
- 기기 분실: **데이터 손실이 없어진다**(키가 기기에 없음). D-024 덮어쓰기·`sensitive_reentry`·키 분실 선언이 모두 필요 없어진다.

---

## 2. D-002(운영자 단독 열람 불가)를 서버 측에서 어떻게 지키는가

### 2.1 먼저 정직하게: 무엇이 깨지는가

- **암호학적 보장은 사라진다.** 서버가 KEK 사용 권한을 가지므로, api 런타임을 장악한 사람(운영자, 서버 RCE 공격자)은 평문을 얻는다. D-024가 세운 "운영자도 저장된 민감정보를 열 수 없다"는 대외 표기(D-024 영향·D-056 근거)를 **더 이상 쓸 수 없다.**
- D-002 원문 요소별:

| D-002 요소 | 서버 측 방식에서 | 판정 |
|---|---|---|
| 저장 시점부터 암호화 | api가 쓰기 직전에 암호화 | 충족 |
| DB 유출자 단독 복호화 불가 | KEK가 DB 밖(KMS). DB 덤프만으로는 못 푼다 | **충족**(KMS 또는 키 파일이 DB 백업과 분리될 때만) |
| 운영자 단독 복호화 불가 | KMS 권한 분리·감사로 **절차 통제** | **수정(약화)**. 1인 운영 단계에서는 분리할 두 번째 사람이 없어 사실상 "기록은 남는다" 수준 |
| 등록자 MFA 확인 시에만 복호화 | 서버 정책 게이트(`mfa_at` 신선도, 기기 등록) | 정책 수준 충족(D-024와 같은 수준) |

### 2.2 통제 수단

1. **KMS 권한 분리**: KEK의 `Decrypt`·`GenerateDataKey`는 api 런타임 IAM 주체만, 암호화 문맥 조건 필수. 운영자 개인 IAM 계정에는 `Decrypt`를 주지 않는다. 키 정책 변경·키 삭제 권한은 별도 주체(루트 MFA 보관). [한계] AWS 계정 루트는 키 정책을 바꿀 수 있다. 완화 = 키 정책 변경 CloudTrail 알림을 외부 메일로.
2. **복호화 경로를 한 곳으로**: 평문을 만드는 코드는 `back/api/src/modules/sensitive/` 하나(이미 bz_crypto 풀 경계 R9가 있다). jobs는 재암호화·회전 잡 외에는 복호화하지 않는다. lint로 crypto-core `decryptField` import를 그 모듈로 한정한다.
3. **감사 해시 체인(D-032)**: 필드·파일 복호화마다 `sensitive_view`류 감사(누가·어느 엔티티·field type·사유, 값 없음). [한계] 체인은 운영자가 가진 DB에 있다. 완화 = 체인 머리(chain head)를 주기적으로 외부(R2 Object Lock 버킷 또는 테넌트 owner 메일)에 앵커링. 테넌트 owner가 화면에서 "우리 데이터 열람 기록"을 볼 수 있게 한다.
4. **운영자 접근 승인(break-glass)**: 기존 `support_access_grant`(D-030, 최대 24시간, 테넌트 owner·admin 승인, 자기 승인 금지)를 **운영자 평문 열람의 유일한 정상 경로**로 쓴다. grant 없이 운영자 세션이 sensitive 모듈을 부르면 거부하고 감사.
5. **로그 위생**: pino redaction에 평문 필드 경로 추가, 오류 객체에 평문을 넣지 않는다, 코어 덤프 끔, DEK 캐시는 Buffer를 쓰고 만료 시 0으로 채움 [제안].

### 2.3 남는 위험(숨기지 않는다)

- 서버 RCE 하나면 **과거·현재 전체 평문**이 샌다(D-024에서는 RCE로 암호문만, 이후 열람분만 위험). 가장 큰 후퇴다.
- 운영자(현재 1인)가 마음먹으면 막을 기술 수단이 없다. 남는 것은 CloudTrail·감사 체인·외부 앵커로 "흔적이 남는다"뿐이다.
- Lightsail은 EC2 인스턴스 역할(instance profile)이 없어 [확인필요] KMS 접근에 장기 IAM 액세스 키 파일이 필요하다. 서버 장악 = 그 키 사용 가능(폐기·탐지는 가능).
- D-056 R2 근거("암호문뿐이라 사업자가 평문에 접근할 수 없다")가 약해진다. 국외 이전 고지 판단을 다시 해야 한다 [법률·보안 검토].
- 주민번호 13자리 운영 즉시(U-1b=B)는 "운영자가 풀 수 있는 키"와 결합된다. 법률 확인 조건이 더 무거워진다 [법률·보안 검토].

---

## 3. 기기 접속 통제 설계

### 3.1 기기 등록과 지문

- 기기 = 브라우저 프로필·PWA·앱 웹뷰 하나(D-024 정의 유지).
- 기기 신원 = **non-extractable ECDSA P-256 서명 키**(WebCrypto, IndexedDB). 데이터 키가 아니라 "이 기기임"을 증명하는 데만 쓴다. 기존 `app.device_key`(공개키·지문 `public_key_sha256`)와 소지 증명(0017 approver proof 패턴)을 재사용한다.
- 브라우저 지문(UA·화면·폰트 조합)은 위조·변동이 커서 **판단 기준으로 쓰지 않는다**. 이름·UA·마지막 IP는 사람이 보는 보조 정보로만 표시.
- 서명 키를 잃으면(브라우저 데이터 삭제) 그 기기를 다시 등록할 뿐, 데이터는 잃지 않는다.

### 3.2 새 기기 승인

- 흐름: 로그인(비밀번호 + 등록 사용자는 TOTP) → 미등록 기기면 "승인 대기" 세션(민감 API·쓰기 불가) → 승인 → 기기 active → 세션 승격.
- 승인 수단(결정 K6, 추천 A):
  - A) **기존 등록 기기에서 승인 우선, 기존 기기가 없거나 못 쓰면 이메일 링크**(15분, 1회용, 링크를 연 브라우저가 아니라 대기 중인 기기를 승인). 첫 기기는 가입 이메일 확인으로 갈음.
  - B) 이메일만: 단순하지만 메일 탈취 = 기기 등록.
  - C) 기존 기기만: 강하지만 전부 잃으면 운영자 지원 필요.
- 지문 16묶음 대조(0017·M3a)는 **필요 없어진다.** 대조의 목적(키 바꿔치기 방지)이 사라졌기 때문이다. 승인 화면은 "기기 이름·OS·위치(IP 대략)·요청 시각"을 보여 주는 정도로 충분하다.
- 승인·폐기·승인 거부는 감사하고 사용자 메일로 알린다.

### 3.3 등록 상한

- 지금 0017 `device_key_active_cap` = 사용자당 active 3대. 상한 N은 결정 K4(추천 3, 조직 테넌트는 계약 `limits_override`로 조정).
- 상한 도달 시 새 기기는 "기존 기기 하나를 폐기하세요" 안내. 폐기는 등록 기기 또는 이메일 확인으로.

### 3.4 동시 세션 정책(결정 K5)

| 안 | 내용 | 장점 | 단점 |
|---|---|---|---|
| A | 사용자당 활성 세션 1개. 새 로그인이 기존 세션을 끊고 알림 | 계정 공유 억제 최강, 구현 최소 | PC로 청구 작성 중 폰으로 서류 촬영·업로드하는 흐름이 막힌다 [추정: 현장에서 흔함] |
| **B(추천)** | 기기당 세션 1개 + 사용자당 동시 2개(서로 다른 등록 기기). 초과 시 가장 오래된 세션 종료·알림 | PC+폰 동시 사용 허용, 공유 억제 효과 유지 | 2대까지는 공유 가능 |
| C | 세션 제한 없음, 등록 상한만 | 가장 편함 | 공유 억제가 등록 상한에만 의존 |

- 구현: `app.auth_session`(0002, `device_key_id`·`revoked_at`·`revoke_reason`)에 정책 함수와 `revoke_reason` 값 `concurrent_limit` 추가. refresh 회전(0003)은 그대로.

### 3.5 MFA와의 관계

- 등록 기기 = 소지 요소, 비밀번호 = 지식 요소 → TOTP 없이도 기본 2요소에 가깝다(단 기기 서명 키는 XSS로 사용 가능, 추출은 불가).
- TOTP(D-002b 권장)는 유지. 서버 키 구조에서는 TOTP의 중요성이 커진다(복호화를 막는 마지막 정책 게이트이므로).
- N25 재정의 제안(결정 K7): 전체값 열람(주민번호 마스킹 해제·반출·PDF 생성)은 `now − mfa_at ≤ 5분`, MFA 미등록자는 비밀번호 재확인. owner·admin은 TOTP 필수 [제안].

---

## 4. 영향 범위 표

표기: **제거** = 지우거나 빈 함수로 대체 / **단순화** = 남기되 크게 줄임 / **유지** / **신규**.
마이그레이션은 ARCHITECTURE §0 "기존 마이그레이션 수정 금지"에 따라 0029 이후 **새 파일에서 DROP·교체**한다(결정 K10).

### 4.1 packages/crypto-core

| 파일 | 판정 | 비고 |
|---|---|---|
| `envelope.ts`, `bytes.ts`, `errors.ts` | 유지 | api에서 사용(봉투 형식·AAD 불변) |
| `field-crypto.ts` | 단순화 | 기기 keystore 의존 제거, 서버 DEK 공급자 주입형으로 |
| `data-key.ts` | 단순화 | `wrapDek`/`unwrapDek`/`rewrapDek`(HPKE 기기 래핑) 제거, DEK 생성·폐기만 |
| `hpke.ts` | 제거 | 기기 래핑 전용 |
| `device-key.ts` | 단순화 | ECDH 키쌍 → ECDSA 서명 키(기기 신원)로 |

### 4.2 back/db/migrations(관련 객체)

| 마이그레이션 | 객체 | 판정 |
|---|---|---|
| 0001 | `ref.kms_key_version`, `ref.enc_field_type` | 유지(purpose에 `tenant_dek`·`tenant_index` 추가) |
| 0002 | `auth_session`, `user_totp` | 유지(`revoke_reason` 값 추가) |
| 0003 | `key_generation` | 제거(세대 개념 소멸) |
| 0003 | `device_key` | 단순화(공개키 = 서명 키, 세대 열 제거) |
| 0003 | `data_key` | 단순화(소유자 = 테넌트, `wrapped_kek`·`kms_key_version` 추가) |
| 0003 | `data_key_wrap`, `data_key_wrap_check`, `data_key_check_wrapped`, `device_key_shred_wraps`, `recipient_keys`, `key_generation_transition` | 제거 |
| 0003·0017 | `sensitive_reentry`, `sensitive_reentry_check` | 제거(키 분실로 인한 재입력 없음) |
| 0003 | `enc_dek_id`, `refresh_token` | 유지 |
| 0005·0007 | `customer_enc_owner`, `bank_account_enc_owner`, 청구 쪽 DEK 소유 트리거 | 단순화("DEK 소유자 = 담당자" → "DEK 테넌트 = 행 테넌트") |
| 0005·0007 | 암호문 열 전부 | 유지 |
| 0012 | `device_first_setup`, `key_setup_ack` | 단순화(첫 기기 등록 = 이메일 확인) |
| 0012 | `auth_session_bind_device` | 유지 |
| 0015 | `sigreq_recipient_keys` | 제거 |
| 0015 | `sigreq_submit` | 단순화(고객이 평문 제출 → api 암호화 후 저장) |
| 0015 | `sigreq_public_ctx/lock/open/verify` | 유지 |
| 0017 | `device_enrollment`, `device_enroll_request/verify_code/confirm/activate` | 단순화(승인 상태기계만, 재래핑 단계 없음) |
| 0017 | `device_enroll_progress`, `device_enroll_missing` | 제거 |
| 0017 | `key_loss_token`, `key_loss_request/declare/cancel*` | 제거 |
| 0017 | `signature_request_key_guard` | 제거 |
| 0017 | `device_key_active_cap`, `device_key_revoke_cleanup`, `device_revoke`, `device_ctx_user` | 유지(상한 N 반영) |
| 0018 | `key_shred_*`, `device_first_setup`·`key_loss_*` 교체본 | 제거. `key_shred_objects`/`_purged`는 테넌트 해지 파기 잡으로 재사용 검토 |
| 0023 | `claim_after_values_enc`(commitment) | 유지, 단 DEK 재암호화와 충돌(1.4) |
| 0024 | 서명 무효화 | 유지 |
| 0025 | `data_key_unrecoverable`, `device_enroll_skip_unrecoverable`, `device_enroll_report_unopenable`, `device_enroll_witness_items` | 제거(D-055 전체) |
| 0026 | `device_enroll_witness_rewrap`, witness_items 교체본 | 제거(D053-M3a 전체) |
| 0028 | `dek_unrecoverable`, 파일 재입력 검사 | 제거 |
| 신규 | 테넌트 DEK·색인 키 표, 세션 정책 함수, 기기 승인(이메일 토큰) 표, DB 쿼터 카운터(D-057 F2), 감사 앵커 기록 | 신규 |

### 4.3 back/api·jobs

| 경로 | 판정 |
|---|---|
| `src/auth/key-provider.ts`, `src/keys.ts` | 단순화→확장: KeyProvider에 AWS KMS 어댑터(`adapters/`), 테넌트 DEK 서비스·캐시 |
| `src/modules/sensitive/` | **신규 확장**: 유일한 암·복호화 경로(고객·청구·당사자·파일 키·보장분석) |
| `src/modules/devices/enrollment.ts`(5-1~5-4), `routes.ts` | 단순화(재래핑·건너뛰기·증인 제거, 승인·폐기·목록만) |
| `src/modules/key-loss/**` | 제거 |
| `src/modules/claims/routes.ts`, `customers/**`, `claim-parties/**`, `files/routes.ts` | 단순화(암호문 중계 → 평문 입출력, 저장 전 sensitive 경유) |
| `src/modules/auth/routes.ts` | 변경(미등록 기기 대기 세션, 동시 세션 정책) |
| `src/rate-limit.ts` | 유지(메모리), 민감 쿼터는 DB로 |
| `jobs/src/tasks/key-shred.ts` | 제거 → 신규: DEK 재래핑·재암호화, 색인 재계산, 테넌트 해지 파기 |
| 테스트: `device-enroll-*`, `key-loss`, `sensitive-reentry`, `m9-enroll*`, `m9-shred`, `key-shred` | 제거·재작성 |

### 4.4 front

| 경로 | 판정 |
|---|---|
| `platform/keystore/index.ts` | 단순화(기기 서명 키 + 파일 키로 암·복호화만). ARCHITECTURE §0 "브라우저 암호화·키" 행은 유지 |
| `platform/keystore/enroll/{crypto,rewrap}.ts` | 제거 |
| `features/devices/**`(EnrollApproveView·EnrollWitnessView·DevicesPanel·flows) | 단순화(목록·이름·폐기·승인), Witness 화면 제거 |
| `features/key-loss/**` | 제거 |
| `features/security/{device.ts,components/SecurityPanel.tsx}` | 단순화(UX-25와 같은 파일) |
| `features/customers/{api,flows}.ts`, `CustomerForm`, `RecordPanels`, `CustomerDetail` | 단순화(평문 전송·서버 마스킹 응답, "등록한 기기에서 열람" 문구 R1-15 변경) |
| `features/claims/{api,flows,openFile}.ts`, `ClaimDetail`, `ClaimEdit`, `PartiesPanel`, `NotesPanel` | 단순화 |
| `features/claims/pdf/{flow,api}.ts` | 1단계 유지(평문을 api에서 받아 브라우저 생성), 2단계 서버 생성(결정 K8) |
| `features/sign/{api.ts,components/SignFlow.tsx}` | 단순화(고객 측 암호화 제거) |
| `features/delivery/{model,flows}.ts` | 단순화 |
| `features/org/components/OrganizationPanel.tsx` | 단순화(보조자 수신 키 관련 제거) [미확인: 정확한 사용처] |
| `state/sessionSlice.ts`, `platform/api/recovery.ts` | 단순화(키 잠금·복구 상태 제거, 대기 세션 상태 추가) |
| `features/legal/components/LegalConsentGate.tsx` | 문구 점검 [미확인] |
| `front/pdf` | 2단계에서 back이 쓰려면 위치 이동 필요(§2: back ↛ front 금지) → `packages/` 이동은 Master·ARCHITECTURE 개정 사항 |

### 4.5 결정·기능 단위

| 항목 | 판정 | 요지 |
|---|---|---|
| 기기 등록(D-024 래핑) | 단순화 | 승인만 |
| 키 분실 선언·덮어쓰기(D-024 ②, N31) | 제거 | 데이터 손실 경로 자체 소멸 |
| 서명 링크 고객 암호화 | 단순화 | 고객은 TLS 평문 제출, D-055 근본 원인(무검증 래핑본) 소멸 |
| 파일 봉투 | 단순화 | 서버 발급 파일 키(1.5) |
| 청구 PDF | 1단계 유지 → 2단계 서버 | |
| 보조자 | 단순화 | 암호 문제가 아니라 RBAC 정책. "쓰기만·열람 불가"도 서버 정책으로 그대로 표현 가능 |
| D-055·M3a(교착 처리) | 제거 | 전부 기기 래핑 전제 |
| D-057 | 재작성(서버 계산판) | F1·F3 소멸, F2·F4 수정 유지, F5 쉬워짐 |
| D-058 | 유지 | 동의 게이트는 암호와 무관. PDF 서버 생성 시 게이트를 서버에서 기술 차단 가능(반박 D-058 필수 수정 1 강화) |
| D-059 | 단순화 | 서버 암호화, assistant 쓰레기 DEK(R-16) 소멸 |
| D-056 R2 | 유지, 근거 문구 수정 | 국외 이전 재검토 |

---

## 5. 기존 데이터 이전

- 스테이징: 합성 데이터뿐이라는 전제(N21·N22 A). **초기화 추천**: DB drop → 0000~신규 마이그레이션 → 시드 재적재, R2 스테이징 버킷 객체 삭제, 스테이징 계정 재가입. 기존 암호문은 기기 래핑 DEK로 묶여 있어 서버가 풀 수 없으므로 이전 자체가 불가능하다(기기에서 풀어 다시 올리는 도구를 만들 가치가 없다).
- 운영: 아직 운영 시작 전이므로 **이전 도구 불필요** [확인필요: 운영 DB·운영 R2 버킷이 만들어졌는지, 실고객 데이터가 투입된 적 있는지 Master 확인].
- 로컬·CI: PGlite·postgres:17 잡은 마이그레이션을 처음부터 돌리므로 영향 없음. 제거되는 객체를 참조하던 테스트만 정리.
- 선택지: 운영 전이므로 0003~0028을 새 기준선으로 합치는 방법(스쿼시)도 있다. 규칙("기존 마이그레이션 수정 금지")과 협업자 충돌 위험 때문에 **추천하지 않는다**(결정 K10).

---

## 6. 작업량 추정

### 6.1 신규 TASK(가칭 SE-NN, 토큰은 읽기 포함 대략치, 모델 AGENTS §10)

| TASK | 내용 | 담당(모델) | 토큰 | 파일 영역 | 선행 |
|---|---|---|---|---|---|
| SE-01 | D-060 결정 기록, schema.md 키 계층·§10-1 개정, D-057' 재작성 | architect(O) | 150K | `plan/{decisions,schema}.md` | 사용자 결정 |
| SE-02 | KMS 어댑터(AWS·로컬 파일)·테넌트 DEK 서비스·캐시·암호화 문맥 | coder(O) + 반박(O) | 350K + 150K | `back/api/src/{adapters,auth/key-provider.ts,keys.ts}`, `config.ts`(공유) | SE-01 |
| SE-03 | 마이그레이션 0029~: 키 구조 교체·제거 객체 DROP·DEK 트리거 단순화·세션 정책·DB 쿼터 | coder(O) + 반박(O) | 450K + 150K | `back/db/migrations/**`, `back/db/test/**` | SE-01 |
| SE-04 | sensitive 단일 복호화 경로: 고객·청구·당사자·보장분석, 감사 이벤트, 마스킹 응답, OpenAPI | coder(O) | 500K | `back/api/src/modules/{sensitive,customers,claims,claim-parties}/**` | SE-02, SE-03 |
| SE-05 | 서명 링크 서버 암호화(api + `features/sign`) | coder(S) | 250K | `modules/signing*`, `front/web/src/features/sign/**` | SE-04 |
| SE-06 | 파일 서버 발급 키(업로드·다운로드·첨부) | coder(O) | 300K | `modules/files/**`, `features/claims/openFile.ts`, keystore 파일 부분 | SE-02, SE-03 |
| SE-07 | 기기 접속 통제: 서명 키 신원, 승인(기존 기기·이메일), 상한 N, 동시 세션 | coder(O) + 반박(O) | 400K + 150K | `modules/{devices,auth}/**`, `features/devices/**`, keystore 신원 부분 | SE-03 |
| SE-08 | front 정리: key-loss 제거, keystore 축소, customers·claims·delivery·org·session 평문 경로 | coder(S) | 450K | 4.4 표의 해당 파일(UX-22~25와 직렬) | SE-04, SE-06, SE-07 |
| SE-09 | jobs: key-shred 제거, 재래핑·재암호화(commitment 처리 포함)·색인 재계산·테넌트 파기 | coder(S) | 250K | `back/jobs/src/tasks/**` | SE-03 |
| SE-10 | 감사 체인 외부 앵커 + break-glass 연동 + owner 열람 기록 화면 | coder(O) | 300K | `back/jobs`, `modules/support*`, `features/audit*` | SE-04 |
| SE-11 | 테스트 정리·회귀(debugger), 실 PG 잡 | debugger(S) | 300K | `back/**/test`, `test/` | SE-04~09 |
| SE-12 | 스테이징 초기화·KMS 비밀 주입·런북 | devops(S) | 100K | `infra/**`, `docs/infra/**` | SE-02 |
| SE-13 | 스테이징 실점검(가입→기기 승인→고객→서명 링크→청구→PDF) | web-tester(S) | 200K | `test/web/**` | SE-11, SE-12 |
| SE-14 | SPECS·약관·대외 문구("운영자도 못 연다" 삭제) | doc(S) | 100K | `docs/**`, `SPECS.md`(공유, Master) | SE-01 |
| **합계** | | | **약 4.5M** [추정] | | |
| (후속) SE-15 | 서버 PDF 생성(front/pdf 이동 포함) | coder(S) | 300K | ARCHITECTURE 개정 필요 | K8 |

- 병렬: SE-02 ∥ SE-03(파일 영역 분리, `config.ts`는 SE-02만). SE-05·06·07은 SE-04 뒤 병렬 가능(모듈 분리, keystore는 SE-06·07이 하위 파일을 나눠 갖거나 직렬 — Master 지정). SE-09·SE-10은 SE-03/04 뒤 병렬.
- 상쇄: 기존 계획 UX-40(500K)·41(400K)·44(250K)·45(250K)는 각각 약 250K·150K·150K·150K로 줄어든다(약 −700K) [추정]. 남은 D-055 후속·0024 L2 비-draft 처리·N31·N29·N30 미결도 소멸.

### 6.2 진행 중 UX TASK 영향

| TASK | 영향 |
|---|---|
| UX-01a~c, UX-10~16, UX-20(완료분 포함) | 없음(공통 부품·셸) |
| UX-21 고객 목록, UX-26 보장분석 화면, UX-28, UX-30~35, UX-46~48 | 없음 |
| UX-22 고객 등록 | 작음(RrnInput 그대로, 저장 경로만 SE-08과 직렬) |
| UX-23 고객 상세 | 중간(R1-15 문구 "등록한 기기에서 열람" 폐기, 열람 흐름 변경) — SE-08 뒤 또는 같이 |
| UX-24 청구 작성 | 중간(같은 `features/claims/**` 파일) — SE-08과 직렬, **SE-08 먼저 추천** |
| UX-25 보안 화면 | 큼(기기 키 행 → 등록 기기·승인 목록) — **SE-07 뒤로 보류** |
| UX-27 일괄 업로드 | 단순화(서버 중복 확인, 행별 브라우저 암호화 없음) |
| UX-29 조직 흐름 점검 | 보조자 결정(K3) 뒤 |
| UX-40~45 | 재작성(위 상쇄) |
| UX-90 | 흐름에 기기 승인 추가 |

---

## 7. 결정이 필요한 것

| # | 질문 | 선택지 | 추천 | 근거 |
|---|---|---|---|---|
| K0 | D-024를 서버 측 암호화로 바꿀 것인가 | A) 바꾼다 B) D-024 유지하고 D-057만 고친다 | **A**(아래 위험 수용 전제) | 기기 분실 손실·보조자·서명 링크 래핑·D-055 교착이 한꺼번에 사라지고 순 작업량이 줄어든다. 대가는 2.3의 "운영자·RCE 단독 열람 가능" |
| K1 | KEK 위치 | A) 운영 AWS KMS(ap-northeast-2) + 로컬·스테이징·CI는 로컬 마스터키 파일 B) 전부 로컬 마스터키 파일 C) HashiCorp Vault | **A** | KMS는 키가 서버를 떠나지 않고 CloudTrail·키 정책 분리가 된다. 비용 월 약 $1/키 + 요청비(DEK 캐시로 미미) [확인필요: 현재 단가]. 국내 리전. B는 서버 장악 = 키 파일 탈취·흔적 없음. C는 1인 운영에 운영 부담 과다. Lightsail에서 IAM 액세스 키 파일이 필요한 점은 감수 |
| K2 | DEK 단위 | A) 테넌트 B) 테넌트×담당자 | **A** | 접근 통제는 RLS가 한다. B는 담당자 이관마다 재암호화 |
| K3 | 보조자 유지 | A) 유지(권한: 입력·마스킹 열람, 전체값 열람 불가) B) 유지 + 담당자가 허용하면 전체값 열람 C) MVP에서 제거 | **A** | 암호 복잡도가 사라져 남는 비용은 RBAC 몇 줄. 4·8번 미정 사항이 이것으로 정리된다. F4 오라클은 DB 쿼터로 |
| K4 | 기기 상한 N | 2 / **3** / 5 | **3** | 지금 0017 값. PC·폰·태블릿. 조직은 계약별 조정 |
| K5 | 동시 세션 | A) 1개 B) 기기당 1·사용자당 2 C) 제한 없음 | **B** | 3.4 |
| K6 | 새 기기 승인 수단 | A) 기존 기기 우선 + 이메일 대체 B) 이메일만 C) 기존 기기만 | **A** | 3.2 |
| K7 | 전체값 열람 MFA(N25 재정의) | A) 최근 MFA 5분(미등록자는 비밀번호 재확인), owner·admin TOTP 필수 B) 권장 유지 | **A** | 서버 키 구조에서 정책 게이트가 마지막 방어선 |
| K8 | 청구 PDF 생성 위치 | A) 1단계 브라우저 유지, 팩스 API·OCR 때 서버로 B) 지금 서버로 | **A** | 지금 코드 재사용, `front/pdf` 이동은 ARCHITECTURE 개정이 필요 |
| K9 | 대외 표기·약관 | "운영자도 열 수 없다" 삭제, "암호화 저장·접근 기록·승인 기반 지원 접근"으로 | 필수 | [법률·보안 검토] |
| K10 | 마이그레이션 방식 | A) 0029 이후 새 파일로 DROP·교체 B) 운영 전이니 기준선 스쿼시 | **A** | 규칙 유지, 협업자 충돌 회피 |
| K11 | 0023 commitment와 DEK 재암호화 | A) 재암호화 잡이 commitment 동시 갱신(DEFINER) B) commitment를 평문 HMAC(서버 키)로 변경 C) DEK 재암호화 안 함(새 쓰기만 새 DEK) | **C**(MVP), 필요 시 A | 가장 단순. KEK 회전은 재래핑만이라 무관 |

---

## 8. 위험과 반박 포인트(별도 워커 반박 검토용)

- R-1 **RCE 피해 범위**: D-024 대비 서버 장악 시 전체 평문 노출. 이 후퇴를 "기기 분실 손실·운영 복잡도 감소"와 맞바꾸는 것이 제품(주민번호·건강정보 다루는 청구 대행)에 맞는가. 대안 하이브리드(주민번호만 D-024 유지)는 복잡도를 거의 줄이지 못해 기각했는데, 그 판단이 맞는가.
- R-2 **1인 운영자 권한 분리 불가**: 2.2의 KMS 분리는 사람이 둘 이상일 때 의미가 있다. 지금 실효는 "흔적"뿐이라는 평가가 맞는가, 과장된 통제가 있는가.
- R-3 **Lightsail + KMS 장기 액세스 키**: 서버에 키 파일이 있으면 KMS의 이점이 어디까지 남는가(탐지·폐기·속도). EC2 이전(인스턴스 역할)을 운영 조건으로 둘지 [확인필요: Lightsail의 IAM 역할 지원 여부].
- R-4 **DEK 캐시·로그 평문 유입**: 메모리·로그·오류 보고·APM으로 평문이 흘러가는 경로 점검.
- R-5 **감사 체인 외부 앵커**의 실효(운영자가 앵커 전에 고칠 수 있는 창).
- R-6 **기기 서명 키**: XSS가 서명 키를 사용할 수 있으므로 기기 통제는 "다른 브라우저에서의 계정 사용" 억제지 XSS 방어가 아니다. 승인 대기 세션이 민감 API를 못 부르는지, 이메일 승인 링크가 대기 기기를 정확히 지목하는지(링크 바꿔치기).
- R-7 **동시 세션 B**: 2개 허용이 계정 공유 억제 목적에 충분한가, 세션 종료 경쟁(동시 로그인 두 건) 처리.
- R-8 **D-057' 오라클**: 서버 계산이 되면서 오라클 주체가 "API를 부르는 모든 사용자"가 됐다. DB 쿼터·보조자 한도·집계 감사가 F2·F4를 닫는가.
- R-9 **법률**: 서버 측 암호화가 개인정보 안전성 확보조치 기준(주민번호 암호화 의무)을 충족하는지, U-1b=B와 결합 시 위험, R2 국외 이전(서버가 풀 수 있는 암호문) [법률·보안 검토].
- R-10 **0023 commitment**가 암호문 해시라 재암호화와 충돌(K11). 다른 암호문 해시 의존(멱등 키·파일 해시)이 더 있는지 [미확인].
- R-11 **대량 삭제 회귀**: 리뷰 PASS를 받은 0017·0018·0025·0026 경로와 테스트를 지우면서 기기 폐기·세션 폐기 등 남는 기능의 커버리지가 줄지 않는가.
- R-12 **KMS 키 단일 의존**: KMS 키 삭제·계정 정지·리전 장애 = 전체 데이터 사용 불가. 삭제 권한 분리·대기 30일·로컬 비상 사본을 둘지(두면 R-2·R-3이 약해짐).
- R-13 **서버 발급 파일 키**: 브라우저가 평문 파일 키를 받는다. 기존(브라우저 생성)과 노출 수준이 같은가, 키 재사용·만료 규칙.

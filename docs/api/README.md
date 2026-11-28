# bozone API 명세

> 원천: back/api/openapi.json (커밋 c513d87)

이 문서는 `back/api/openapi.json`(zod 스키마에서 생성되는 계약, D-042)과 `back/api/src/**` 코드를 대조해 작성했다. 웹과 앱(React Native) 클라이언트가 같은 명세를 쓰도록 플랫폼 중립으로 적었다. 불일치가 있으면 코드와 openapi.json이 기준이다.

## 1. 기본 규칙

| 항목 | 내용 |
|---|---|
| 기본 경로 | 모든 경로는 `/v1` 아래. 운영 출처는 같은 출처 리버스 프록시(D-043)라 CORS 없이 상대 경로 `/v1/...`로 호출한다. API 서버는 CORS 헤더를 내지 않는다. |
| 형식 | 요청·응답 본문은 `application/json`(UTF-8). 예외는 `uploadFileContent`·`downloadFileContent`(`application/octet-stream`). |
| 요청 크기 | 기본 본문 한도 1MiB. 파일 본문 업로드는 20MiB(`20971520`바이트). |
| 요청 ID | 모든 응답에 `x-request-id` 헤더가 붙고 오류 본문의 `requestId`와 같다. 문의 시 이 값을 전달한다. |
| 시각·ID | 시각은 ISO 8601 문자열, ID는 UUID(예외: `listAudit`의 `id`·`before`는 정수). |
| 헬스체크 | `GET /v1/health`(인증 없음) → `{ status: "ok", version }`. |

## 2. 인증

1. **로그인**: `POST /v1/auth/login` → `{ accessToken, expiresIn }` 또는 2단계 인증 계정이면 `{ mfaRequired: true, mfaToken }`. 후자는 `POST /v1/auth/login/mfa`로 마친다.
2. **액세스 토큰**: 모든 보호 경로에 `Authorization: Bearer <accessToken>` 헤더로 보낸다. 쿠키로는 받지 않는다. TTL 10분(`expiresIn` = 600초).
3. **refresh 쿠키**: 로그인 성공 시 `__Host-rt=<opaque>; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=1209600`(14일)이 설정된다. 스크립트에서 읽을 수 없으며 `POST /v1/auth/refresh`·`logout`에만 쓰인다. 브라우저는 `credentials: 'same-origin'`(기본)으로 호출한다. 쿠키를 직접 다루는 클라이언트(앱)는 `Secure` 쿠키 규칙과 아래 Origin 검사를 따라야 한다.
4. **401 → refresh → 재시도**: 보호 경로가 `401`(`unauthorized`)이면 `POST /v1/auth/refresh`(본문 없음)로 새 액세스 토큰을 받아 원래 요청을 한 번만 재시도한다. refresh도 실패하면 로그인 화면으로 보낸다.
   - `refresh`는 쿠키가 회전된다. 같은 쿠키로 동시에 두 번 호출하면 나중 것은 `409 refresh_superseded`(다른 탭이 이미 갱신) → 잠시 뒤 다시 시도하거나 이미 갱신된 토큰을 쓴다.
   - 이미 쓴 refresh 쿠키가 재사용되면 `401 session_revoked`로 세션이 폐기되고 쿠키가 지워진다(탈취 의심).
5. **Origin 검사(CSRF)**: 쿠키만으로 동작하는 `refresh`·`logout`은 `Origin` 헤더가 허용 목록(`BZ_ALLOWED_ORIGINS`)에 없거나 **헤더가 아예 없어도** `403 origin_not_allowed`. 앱 등 비브라우저 클라이언트는 허용된 출처 값을 `Origin` 헤더로 직접 보내야 한다.
6. **MFA step-up(재인증)**: 민감 권한은 최근 5분 이내 MFA가 필요하다. 없으면 `403 mfa_required` → `POST /v1/auth/totp/verify`로 코드 확인 후 받은 새 액세스 토큰으로 재시도한다. (토큰의 `mfa_at`이 현재보다 60초 넘게 미래이면 신선하지 않은 것으로 본다.)
7. **기기 키**: 민감 경로(복호화 키 수령 등)는 세션에 기기(`dev` 클레임)가 있어야 한다. 없으면 `403 device_required` → `POST /v1/devices/{id}/use`로 기기를 선택해 새 액세스 토큰을 받는다.
8. **공개 경로**: `signup`, `login`, `login/mfa`, `password-reset/*`, `health`와 `public/sign/*`(링크 토큰을 본문으로)는 액세스 토큰이 필요 없다.

## 3. 테넌트(조직) 선택

- 한 사용자는 여러 조직에 속할 수 있다. 액세스 토큰의 `tid` 클레임이 현재 조직이다.
- 로그인 직후 `GET /v1/me`로 소속 조직 목록을 받고 `POST /v1/me/active-tenant`(`switchTenant`)로 조직을 고르면 `tid`가 든 새 액세스 토큰이 나온다. 요청마다 조직을 헤더·경로로 지정하지 않는다.
- 조직 범위 경로는 `tid`가 없으면 `403 tenant_required`, 그 조직의 active 구성원이 아니면 `403 not_member`, 시행 중 약관류 문서에 동의(재동의)하지 않았으면 `403 legal_pending`(FN-070. `/me`·`/me/legal*`·`/auth/*`·공개 `/legal/*`·`/public/sign/*`은 막지 않는다).
- **역할은 토큰에 넣지 않는다.** 매 요청마다 그 조직의 현재 active membership 역할로 인가하므로 역할 변경·정지가 다음 요청부터 바로 반영된다.
- 다른 조직의 자원은 존재 여부를 숨기려고 `404 not_found`로 응답한다.

### 역할과 권한

조직 역할은 `owner`, `admin`, `planner`, `assistant`다(권한 원천: `packages/shared/src/rbac/matrix.ts`). 각 모듈 문서의 "권한"은 아래 권한 이름이다. 역할이 권한을 갖지 않으면 `403 forbidden`.

| 권한 | 의미 | owner | admin | planner | assistant |
|---|---|---|---|---|---|
| `customer.read` | 고객 조회(비민감) | O | O | O | O |
| `customer.write` | 고객 등록·수정 | O | O | O | O |
| `customer.delete` | 고객 삭제 | O | O | O | - |
| `customer.sensitive.read`(MFA) | 주민번호·계좌 원문 열람 | O | - | O | - |
| `consent.record` | 동의·위임 기록 | O | O | O | O |
| `policy.read` / `policy.write` | 보험내역 조회 / 등록·수정 | O | O | O | O |
| `claim.read` / `claim.write` | 청구 조회 / 작성·수정·재청구 | O | O | O | O |
| `claim.delete` | 청구 삭제 | O | O | O | - |
| `claim.send`(MFA) | 청구서 전송 | O | - | O | - |
| `signing_link.send` / `signing_link.revoke` | 비대면 서명 링크 발송 / 회수 | O | O | O | - |
| `member.invite` | 구성원 초대 | O | O | - | - |
| `member.manage` | 구성원 역할 변경·보조자 배정·대리 접속 승인 | O | O | - | - |
| `audit.read` | 감사 로그 전체 | O | O | - | - |
| `audit.read_self` | 내 감사 로그 | O | O | O | O |

(MFA) 표시는 최근 5분 MFA가 필요한 권한이다. 이 표는 이 API 문서가 쓰는 권한만 추렸다. 전체 목록(`customer.import`, `claim.export`, `tenant.*` 등)은 위 원천 파일을 본다. 표는 `matrix.ts`의 규칙(admin = 소유자 전용·민감 권한 제외)에서 도출했고, 코드가 바뀌면 이 표가 낡을 수 있으니 원천 파일이 기준이다.

## 4. 오류 형식

모든 오류 응답의 본문:

```json
{
  "error": {
    "code": "validation_failed",
    "message": "요청 형식이 올바르지 않습니다.",
    "requestId": "00000000-0000-4000-8000-000000000000",
    "issues": [{ "path": "body.email", "code": "invalid_format" }]
  }
}
```

- `code`: 기계가 분기에 쓰는 안정된 식별자. `message`: 사용자에게 보여 줄 수 있는 한국어 문장(주민번호 모양은 가려진다).
- `issues`는 `400 validation_failed`일 때만 있다. `path`는 `body.`·`params.`·`querystring.` 접두어가 붙고, 입력 값 자체는 담지 않는다.
- `5xx`는 내부 메시지를 숨기고 `internal_error`만 돌려준다. 예외: DB 교착(40P01)·직렬화 실패(40001)는 `503 retry`(`Retry-After: 1`)다. 트랜잭션은 롤백됐으니 같은 요청을 잠시 뒤 다시 보내면 된다(재시도는 클라이언트 몫). 서버 로그에는 쿼리 바인드 값을 남기지 않는다.
- 없는 경로는 `404 not_found`. Fastify가 자체로 내는 오류(예: 본문 크기 초과)는 Fastify의 `code`(`FST_ERR_*`)를 그대로 `code`로 쓴다(이 경우 목록에 없는 코드가 올 수 있다).
- `409 duplicate_candidates`(`createCustomer`)만 본문에 `duplicateIds: string[]`가 추가로 붙는다.
- 멱등성(refactor/idempotency-review.md I-1~I-5): 첨부 추가·재청구·초대·파일 등록·고객 생성(클라이언트 `id`)은 같은 요청을 다시 보내면 새로 만들지 않고 첫 결과를 돌려준다. 동시 경쟁으로 DB 유일 인덱스(0019)에 걸린 경우만 위 409 코드가 나간다.

### 오류 코드 표

코드에 실제로 있는 코드만 적었다(`back/api/src/**`). "경로"는 대표 발생 위치이며 자세한 대응은 모듈 문서의 각 operationId에 있다.

| 상태 | code | 의미 | 주 발생 모듈 |
|---|---|---|---|
| 400 | `validation_failed` | 요청 스키마 검증 실패(`issues` 동반) | 전체 |
| 400 | `invalid_customer` | 고객 필드 검증 실패 | customers |
| 400 | `invalid_policy` | 보험내역 필드 검증 실패 | policies |
| 400 | `invalid_consent` | 동의 기록 검증 실패 | consents |
| 400 | `invalid_values` | 청구 양식 값 검증 실패 | claims |
| 400 | `invalid_party` | 당사자 값이 양식 규칙에 맞지 않음 | claims |
| 400 | `invalid_notes` | 메모·지급액·지급일 값이 규칙에 맞지 않음 | claims |
| 400 | `mixed_encryption` | 평문 민감 값과 옛 암호문(`*Enc`·`dataKey`)을 한 요청에 섞음(SE-06) | sensitive·claims |
| 400 | `invalid_rrn` | 주민번호 앞6(생년월일)·뒤1이 올바르지 않음 | sensitive |
| 400 | `template_unavailable` | 게시된 청구 양식 없음 | claims |
| 400 | `claim_invalid` | 청구 제약 위반 | claims |
| 400 | `duplicate_insurer` | 청구 대상에 같은 보험사 중복 | claims |
| 400 | `invalid` | 값 제약 위반(DB 제약) | claims·consents·policies·sensitive |
| 400 | `bad_file` | 이 담당자의 파일이 아님 | claims(첨부·서명) |
| 400 | `bad_order` | 첨부 순서 목록이 올바르지 않음 | claims |
| 400 | `bad_evidence_file` | 전달 증빙 파일이 이 청구 담당자의 사용 가능한 파일이 아님 | delivery |
| 400 | `receiver_invalid` | 보낸 곳 번호 형식 오류 | delivery |
| 400 | `delivery_invalid` | 전달 결과 값 제약 위반 | delivery |
| 400 | `bad_evidence` | 동의 근거 파일이 이 고객 담당자의 것이 아님 | consents |
| 400 | `not_current` | 지금 시행 중이 아닌 약관류 문서에 동의 시도 | legal |
| 400 | `bad_public_key` | 기기 공개키 형식 오류 | devices |
| 400 | `enroll_code_invalid` | 기기 등록 코드 불일치(메시지에 남은 시도) | devices |
| 400 | `bad_envelope` | 암호문 봉투 헤더 형식 오류 | files·public-sign·sensitive·claims |
| 400 | `content_mismatch` | 업로드 본문이 등록한 크기·sha256과 다름 | files |
| 400 | `bad_target` | 청구 문서 대상 오류 | sensitive |
| 400 | `nothing_to_write` | 쓸 필드가 없음 | sensitive·claims |
| 400 | `rrn_storage_disabled` | 조직이 주민번호 전체 저장을 켜지 않음 | sensitive |
| 400 | `account_storage_disabled` | 조직이 고객 계좌 저장을 켜지 않음 | sensitive |
| 400 | `bad_roles` | 보조자 배정 역할 오류 | tenant |
| 400 | `relation_self` | 자기 자신과는 관계를 맺을 수 없음 | customers(관계) |
| 400 | `relation_self_code` | 관계 코드 '본인'은 다른 고객과의 관계로 쓸 수 없음 | customers(관계) |
| 400 | `relation_duplicate` | 이미 관계가 등록된 고객(`duplicate`와 달리 400) | customers(관계) |
| 400 | `relation_cross_tenant` | 다른 조직의 고객과는 관계를 맺을 수 없음 | customers(관계) |
| 400 | `bad_grant` | 대리 접속 승인 값 오류(본인·24시간 초과) | tenant |
| 400 | `insured_birth_date_required` | 비대면 확인에 피보험 고객 생년월일 필요 | signing |
| 400 | `link_unusable` | 서명 링크 사용 불가(없음·만료·잠금·회수) | public-sign |
| 400 | `reset_invalid` | 비밀번호 재설정 토큰 만료·사용됨 | auth |
| 400 | `invitation_invalid` | 초대 만료·사용 불가 | auth |
| 401 | `unauthorized` | 액세스 토큰 없음·무효·만료, refresh 쿠키 없음·무효 | 전체 |
| 401 | `invalid_credentials` | 이메일 또는 비밀번호 불일치 | auth |
| 401 | `invalid_code` | TOTP·백업 코드 불일치 | auth |
| 401 | `mfa_expired` | `mfaToken` 만료·무효 | auth |
| 401 | `session_revoked` | refresh 재사용 감지로 세션 폐기 | auth |
| 403 | `forbidden` | 역할 권한 없음 또는 DB 정책 거부 | 조직 범위 전체 |
| 403 | `tenant_required` | 조직 미선택(`tid` 없음) | 조직 범위 전체 |
| 403 | `not_member` | 해당 조직의 active 구성원 아님 | 조직 범위 전체, switchTenant |
| 403 | `legal_pending` | 시행 중 약관·처리방침·위탁에 동의(재동의) 전 | 조직 범위 전체(legal.md) |
| 403 | `mfa_required` | 최근 5분 MFA 필요(step-up) | 민감 권한 |
| 403 | `device_required` | 세션에 기기(`dev`) 없음 | sensitive·devices(승인) |
| 403 | `full_view_forbidden` | 전체값 열람은 담당 설계사 본인만(assistant·admin·남의 고객 불가, K7) | sensitive |
| 403 | `mfa_stale` | 전체값 열람에 최근 5분 TOTP 필요(step-up 후 재시도, K7) | sensitive |
| 403 | `approver_proof_invalid` | 승인 기기 소지 증명 실패(등록이 취소됨) | devices |
| 403 | `approver_proof_required` | confirm 뒤 단계(재래핑 조회·제출·활성화)에 승인 기기 소지 증명(`x-approver-proof`)이 없거나 틀림(등록은 유지) | devices |
| 403 | `device_proof_required` | active 기기 폐기에 남는 다른 기기의 소지 증명(`proof`·`issuedAt`) 또는 세션 기기가 없음 | devices |
| 403 | `device_proof_invalid` | 폐기 소지 증명이 틀리거나 만료(5분)·세션 기기가 active가 아님 | devices |
| 403 | `origin_not_allowed` | `Origin`이 허용 목록에 없음 | auth(refresh·logout) |
| 404 | `not_found` | 자원 없음·다른 조직·경로 없음 | 전체 |
| 404 | `form_pdf_unavailable` | 보험사 원본 양식 PDF 가 서버(BZ_FORMS_DIR)에 없음 | reference |
| 404 | `device_not_found` | 사용할 수 없는 기기 | devices |
| 404 | `relation_missing_customer` | 관계 대상 고객이 없거나 삭제됨 | customers(관계) |
| 404 | `owner_not_found` | 수신자 키 대상이 조직 구성원이 아님 | devices |
| 404 | `no_pending_enrollment` | 대조할 기기 등록 요청 없음 | devices |
| 409 | `email_taken` | 이미 가입된 이메일 | auth |
| 409 | `refresh_superseded` | 다른 탭이 이미 refresh함 | auth |
| 409 | `totp_already_enabled` | 이미 TOTP 사용 중 | auth |
| 409 | `version_conflict` | `version` 불일치(낙관적 잠금) | customers·claims·policies·sensitive |
| 409 | `duplicate_candidates` | 중복 고객 후보(`duplicateIds` 동반) | customers |
| 409 | `duplicate` | 이미 등록됨 | customers(관계)·policies·devices |
| 409 | `claim_locked` | draft가 아니라 수정 불가 등 | claims·signing |
| 409 | `claim_sending` | 전송 중인 청구는 삭제 불가 | claims |
| 409 | `claim_rule` | 그 밖의 청구 규칙 위반 | claims |
| 409 | `illegal_transition` | 허용되지 않는 상태 전이 | claims·sensitive |
| 409 | `not_reclaimable` | 재청구할 수 없는 상태 | claims |
| 409 | `no_insured_customer` | 피보험자가 등록된 고객이 아니어서 자동 채움 불가 | claims |
| 409 | `paid_before_sent` | 지급액은 청구를 보낸 뒤에 적는다 | claims |
| 409 | `documents_missing` | 보험사 문서 미완비 | claims·sensitive·delivery |
| 409 | `documents_not_uploaded` | 문서·파일 본문이 아직 업로드되지 않음 | sensitive·policies |
| 409 | `too_many_pages` | 첨부 합계 50장 초과 | claims |
| 409 | `already_signed` | 이 역할의 서명이 이미 있음 | claims |
| 409 | `already_attached` | 같은 파일이 다른 설정(종류·장수·이미지 모드)으로 이미 첨부됨(같은 설정의 재전송은 201 같은 목록) | claims(첨부) |
| 409 | `attachment_conflict` | 첨부가 동시에 바뀜(순서·같은 파일 경쟁). 목록을 다시 읽는다 | claims(첨부) |
| 409 | `conflict` | 그 밖의 유일 제약 충돌 | claims(첨부·서명) |
| 409 | `reclaim_exists` | 같은 원본의 작성 중 재청구가 동시에 만들어짐(재전송은 201 같은 draft) | claims |
| 409 | `invitation_pending` | 같은 이메일 초대가 동시에 들어옴(먼저 커밋된 초대가 유효) | tenant |
| 409 | `file_conflict` | 같은 DEK·같은 암호문이 다른 정보로 이미 등록됨(같은 정보의 재전송은 201 같은 fileId) | files |
| 409 | `data_key_exists` | 새 DEK로 보낸 id 가 이미 등록된 키(파일을 새로 암호화한다) | files |
| 409 | `customer_id_conflict` | 같은 고객 id 를 다른 내용으로 다시 씀(같은 내용의 재전송은 201 첫 고객) | customers |
| 409 | `claim_not_sending` | 청구가 전송 중(sending)이 아니라 전달 결과를 기록할 수 없음 | delivery |
| 409 | `target_not_sendable` | 대상이 document_ready·failed가 아님(이미 끝났거나 문서 준비 전) | delivery |
| 409 | `delivery_in_progress` | 대상에 진행 중인 전달 기록이 있음 | delivery |
| 409 | `delivery_final` | 끝난 전달 기록은 바꿀 수 없음 | delivery |
| 409 | `delivery_rule` | 그 밖의 전달 기록 규칙 위반 | delivery |
| 409 | `request_no_conflict` | 같은 requestNo로 다른 내용·다른 대상이 이미 기록됨(멱등 충돌) | delivery |
| 409 | `rule_violation` | 청구·문서 규칙 위반 | sensitive |
| 409 | `legacy_ciphertext` | 옛 기기 암호화 값이라 서버가 열 수 없음 — 다시 입력(SE-06 재입력 정책) | sensitive |
| 409 | `wraps_incomplete` | 소유자의 모든 기기에 DEK를 래핑하지 않음 | sensitive·files·claims |
| 409 | `bad_data_key` | DEK가 소유자의 현재 키가 아님 | sensitive·files·devices(재래핑)·claims |
| 409 | `keys_already_set_up` | 이미 기기 키가 등록됨 | devices |
| 409 | `no_device` | 등록된 기기 없음 | devices |
| 409 | `no_active_keys` | 첫 기기 미등록(기기 추가 불가) | devices |
| 409 | `device_limit` | 활성 기기 3대 초과 | devices |
| 409 | `enroll_state` | 기기 등록이 이 단계에 맞지 않음·코드를 확인한 기기가 아님 | devices |
| 409 | `fingerprint_mismatch` | 새 기기 공개키 지문 불일치 | devices |
| 409 | `rewrap_incomplete` | 새 기기로 재래핑하지 않은 DEK가 남음 | devices |
| 409 | `last_device` | 마지막 active 기기는 폐기 불가 | devices |
| 409 | `self_revoke` | 세션 기기 자신은 폐기 불가(다른 기기에서 폐기) | devices |
| 409 | `already_assigned` | 이미 배정됨 | tenant |
| 409 | `link_open` | 이미 열려 있는 서명 링크 있음 | signing |
| 409 | `planner_keys_missing` | 설계사 기기 키 없음(서명 제출 불가) | public-sign |
| 410 | `enroll_expired` | 기기 등록 요청 만료(10분)·코드 대조 후 10분 경과 | devices |
| 415 | `octet_stream_required` | `application/octet-stream` 본문 필요 | files |
| 423 | `enroll_locked` | 기기 등록 코드 5회 실패로 잠김 | devices |
| 423 | `keys_loss_pending` | 소유자 키가 분실 선언 유예·파기 중이라 민감 쓰기·서명 링크 발급 불가(경로와 무관하게 공통 매핑) | sensitive·signing·files 등 |
| 429 | `rate_limited` | 요청 과다. `Retry-After`(초) 헤더 | auth·public-sign·devices |
| 429 | `totp_locked` | TOTP 실패 누적 잠금 | auth |
| 4xx | `bad_request` | `code`가 없는 4xx 오류의 기본 코드(Fastify 등 프레임워크가 낸 오류. `FST_ERR_*` 코드가 있으면 그 코드) | 전체 |
| 500 | `internal_error` | 서버 오류(내부 메시지 비공개). 응답 스키마 불일치도 이 코드 | 전체 |

## 5. 레이트 리밋

고정 창 카운터, 프로세스 메모리 보관(단일 API 인스턴스 기준). 한도를 넘으면 `429 rate_limited`와 `Retry-After`(남은 초) 헤더. 값은 코드의 `[제안]` 값이며 바뀔 수 있다.

| 대상 | 키 | 한도 |
|---|---|---|
| `login` | IP | 15분 100회 |
| `login` | email | 15분 10회 |
| `loginMfa` | IP | 15분 100회(`login`과 같은 IP 카운터) |
| `loginMfa` | 사용자 | 15분 10회 |
| `passwordResetRequest` | IP | 1시간 20회 |
| `passwordResetRequest` | email | 1시간 3회 |
| `public/sign/*` 4개 | IP | 15분 120회(경로 합산) |
| `requestDeviceEnrollment` | IP | 1시간 100회 |
| `requestDeviceEnrollment` | 사용자 | 1시간 10회 |
| `requestKeyLoss` | 사용자 | 1시간 5회 |
| `declareKeyLoss`·`cancelKeyLossByToken` | IP | 15분 30회(경로 합산) |

TOTP 코드 실패는 별도로 DB에서 계정 단위로 세고 잠기면 `429 totp_locked`.

주의: 속도 제한 키는 `req.ip`다. 리버스 프록시 뒤에서 API 서버의 `trustProxy` 설정이 없으면 모든 요청이 프록시 IP로 보일 수 있다(코드 확인 필요, 보고 사항 참조).

## 6. 모듈별 문서

| 파일 | tag | operationId 수 |
|---|---|---|
| [system.md](./system.md) | system | 1 |
| [auth.md](./auth.md) | auth | 11 |
| [me.md](./me.md) | me | 3 |
| [tenant.md](./tenant.md) | tenant | 10 |
| [customers.md](./customers.md) | customers | 8 |
| [policies.md](./policies.md) | policies | 5 |
| [claims.md](./claims.md) | claims | 18 |
| [devices.md](./devices.md) | devices | 15 |
| [delivery.md](./delivery.md) | delivery | 2 |
| [sensitive.md](./sensitive.md) | sensitive | 7 |
| [files.md](./files.md) | files | 3 |
| [consents.md](./consents.md) | consents | 4 |
| [legal.md](./legal.md) | legal | 4 |
| [signing.md](./signing.md) | signing | 3 |
| [public-sign.md](./public-sign.md) | public-sign | 4 |
| [reference.md](./reference.md) | reference | 1 |
| [environment.md](./environment.md) | (환경변수) | - |

합계 operationId 99개. 클라이언트 코드는 openapi.json에서 생성한다(D-042). 이 문서는 사람이 읽는 설명이며 계약 자체는 openapi.json이다.

## 7. 미구현(계획)

openapi.json에 없는 기능은 이 문서에 쓰지 않았다. 코드 주석에서 확인된 미구현: 서명 링크 문자 발송(설계사가 링크를 직접 전달, N35 벤더 결정 전).

## 8. 변경 이력

| 날짜 | 내용 |
|---|---|
| 2026-11-21 | 최초 작성(TASK-096). openapi.json 77개 operationId 기준 |
| 2026-11-22 | 기기 추가·폐기 8개 operation(D-053 T1-1), 오류 코드 9개·레이트 리밋 2행 추가. 합계 85개 |
| 2026-11-22 | 키 분실 선언·취소·상태 5개 operation(D-053 T1-2, key-loss.md), 오류 코드 4개(`keys_loss_pending` 423은 전 경로 공통)·레이트 리밋 2행 추가. 합계 90개 |
| 2026-11-22 | 청구서 전달 기록 2개 operation(D-053 T2-2, delivery.md: `recordDeliveryOutcome`·`getClaimDelivery`), 오류 코드 9개 추가. 합계 92개 |
| 2026-11-23 | 청구 민감 템플릿 값(D-053 T2-1): `getClaimSensitiveValues` 1개 operation(sensitive.md), `createClaim`·`updateClaim` 본문에 `valuesEnc`·`dataKey`, 청구 응답에 `hasSensitiveValues`. 기존 오류 코드(`bad_envelope`·`nothing_to_write`·`bad_data_key`·`wraps_incomplete`·`keys_loss_pending`)가 claims에서도 난다. T1-4(dfc0e54) devices 2개와 합쳐 합계 95개 |
| 2026-11-23 | 브라우저 청구 PDF 조립(D-053 T2-4): `getClaimSensitiveValues` 응답에 `signatures`(commitment 대조용) 추가. operation 수 변화 없음(합계 95개) |
| 2026-11-23 | D-053 T2-4 검토 M1: `registerClaimDocuments`·`claimDocumentReady`에 선택 `expectedVersion`(불일치 409 `version_conflict`). operation 수 변화 없음(합계 95개) |
| 2026-11-23 | 열 수 없는 DEK 건너뛰기(D-053 T1-4 M3, D-055): `skipUnrecoverableDataKey`·`getEnrollmentWitness`·`reportUnopenableDataKey` 3개 operation(devices.md), 오류 코드 3개(`already_rewrapped`·`other_device_can_open`·`witness_not_allowed`) 추가. 합계 98개 |
| 2026-11-24 | D-055 범위 재검토 I1: `getEnrollmentWitness` challenge 봉투 필드 유형 255 → 253(승인 challenge와 문맥 분리), 증인 증명 불일치 문구 분리(코드 `device_proof_invalid` 그대로). operation 수 변화 없음(합계 98개) |
| 2026-11-24 | 증인 재래핑(D053-M3a): `submitWitnessRewrap` 1개 operation(devices.md), 오류 코드 `witness_proof_invalid`(403) 추가 — 증인 증명 불일치는 이제 이 코드(재검토 Ib). 합계 99개 |
| 2026-11-24 | 재입력 표시 조회(FN-057): `listSensitiveReentries` 1개 operation(sensitive.md). 표시는 `putCustomerSensitive`·`updateClaim`이 새 키로 저장할 때 닫힌다(감사 `reentry_resolved`). 합계 100개 |
| 2026-11-24 | `updateClaim` 응답에 `effects`(무효 서명·회수 링크 수, FN-058 I9) 추가. operation 수 변화 없음(합계 100개) |
| 2026-11-24 | 청구 메모·지급액(FN-064): `setClaimNotes` 1개 operation, 청구 응답에 `paidAmountKrw`·`paidAt`. 합계 101개 |
| 2026-11-24 | 증권 파일(FN-061): `setPolicyCertificate` 1개 operation, 계약 응답에 `certificate`. 합계 102개 |
| 2026-11-24 | 청구 당사자(FN-043 1단계, 비민감): `listClaimParties`·`prefillClaimParties`·`setClaimParties` 3개 operation. 합계 105개 |
| 2026-11-25 | 약관·처리방침·위탁 동의 버전(FN-070, legal.md): `listLegalDocuments`·`getLegalDocument`(공개)·`getMyLegal`·`acceptLegalDocuments` 4개 operation, `getMe` 응답에 `legalPending`, 오류 코드 `not_current`(400) 추가. 합계 109개 |
| 2026-11-25 | FN-070 검토 M1: 조직 범위 경로에 `403 legal_pending`(동의 전 차단). operation 수 변화 없음(합계 109개) |
| 2026-11-27 | SE-00(D-060): 폐지 기능 삭제 — 키 분실 5개·`skipUnrecoverableDataKey`·`getEnrollmentWitness`·`reportUnopenableDataKey`·`submitWitnessRewrap`·`listSensitiveReentries` 10개 operation과 해당 오류 코드·레이트 리밋 제거(key-loss.md 삭제). 합계 99개 |
| 2026-11-28 | 고객 계좌(sensitive.md): `listCustomerAccounts`·`addCustomerAccount`·`deleteCustomerAccount`·`getCustomerAccountSensitive` 4개 operation, 오류 코드 `account_storage_disabled`(400). 합계 105개 |
| 2026-11-29 | SE-06(D-060 서버 암호화): `getCustomerSensitiveView`·`getClaimSensitiveView` 2개 operation(sensitive.md, 기본 마스킹·`view=full` K7), `putCustomerSensitive` 본문에 평문 `rrn`·`medicalNote`, 청구 `values` 민감 필드 평문 허용(`sensitive_values_not_supported` 삭제). 오류 코드 `mixed_encryption`·`invalid_rrn`·`full_view_forbidden`·`mfa_stale`·`legacy_ciphertext` 추가. 합계 107개 |

# 멱등성 조사·리뷰

> 작성: debugger 세션, 2026-11-21. 기준: main 작업 트리(M1·R43 미커밋 변경 포함, 그 파일들은 읽기만 했다). 제품 코드는 바꾸지 않았다.
> 재현 테스트: `back/api/test/idempotency/{claim-attachments,reclaim,invitations,files,customers}.test.ts` (5개 파일, 11개 테스트, 모두 통과)

## 0. 요약

- **위험 5건**
  - addAttachment: 같은 파일이 첨부로 2번 들어간다.
  - reclaimClaim: 재청구 draft가 여러 건 생긴다.
  - createInvitation: 초대와 메일이 중복되고, 메일이 실패해도 초대 행이 남는다.
  - registerFile: 같은 요청을 다시 보내면 500이 나거나 고아 파일 행이 쌓인다.
  - createCustomer(allowDuplicate=true): 재전송할 때마다 고객이 새로 생긴다.
  - 이 5건은 모두 재현 테스트로 확인했다.
- **부분 13건**: 주로 둘 중 하나다.
  - 재전송하면 거부되는데, 거부 응답의 의미가 틀리다(첫 요청이 성공했는데 실패처럼 보인다).
  - 감사 행만 중복된다.
- **나머지는 안전하다.** 상태 전이 가드, 버전 낙관적 잠금, UNIQUE 제약, 토큰 1회 소비가 이미 들어가 있다.
- **클라이언트의 401 재시도는 안전하다.** 401은 인증 preHandler에서만 나므로, 재시도되는 요청은 핸들러가 실행되지 않은 것이다. auth 호출(authApi)은 아예 재시도하지 않는다. 서비스워커도 API를 캐시하거나 재전송하지 않는다(`runtimeCaching: []`, `/v1/` 폴백 제외).
- **중복 도착의 실제 경로**
  - 네트워크 타임아웃이나 끊김 뒤 사용자가 다시 누르는 경우.
  - 같은 화면을 두 탭에서 쓰는 경우.
  - 버튼 더블클릭은 `Button loading`이 disabled로 바뀌어 대부분 막힌다. React 18은 클릭 이벤트의 상태 갱신을 동기로 반영하기 때문이다.
- **권고: 서버 전반에 Idempotency-Key를 넣지 않는다.** 대신 위험 5건에 엔드포인트별 자연 키나 상태 가드를 넣고, 클라이언트 규칙을 정한다(§4).

### 재현의 한계

PGlite는 연결이 하나라 트랜잭션이 직렬로 실행된다. 그래서 `Promise.all`로 보낸 동시 요청도 순차 재시도와 같은 결과가 된다. "동시" 열의 실 PG 동작은 코드를 읽고 판단한 **추정**이다. 확인하려면 db-postgres 잡에서 실 PG 테스트를 돌려야 한다.

## 1. 중복 도착 경로

| 경로 | 위치 | 판정 | 근거 |
|---|---|---|---|
| 401 → refresh → 1회 재시도(모든 메서드) | front/web/src/platform/api/client.ts:38-42 | 안전 | 401은 `requireAccess`(plugins/auth.ts:26)와 `requireTenant`(plugins/tenant.ts:30) preHandler에서만 난다. 핸들러가 실행되기 전이라 부작용이 없다. 핸들러가 401을 던지는 곳은 auth 모듈뿐이고, auth는 재시도하지 않는 `authApi`(auth.ts:46-70)로 호출한다 |
| refresh 동시 호출 | front/web/src/platform/api/index.ts:12-28, auth/routes.ts:306 | 안전 | 같은 탭에서는 inflight로 1회만 호출한다. 다른 탭과 겹치면 409 `refresh_superseded`다. 다만 클라이언트는 이 409도 refresh 실패로 보고 세션을 지운다(index.ts:20-22). 다른 탭이 이미 갱신한 경우인데도 로그아웃된다 → **부분**(R47 규칙 C3) |
| 버튼 더블클릭 | front/ui/src/Button.tsx:35(`off = disabled \|\| loading`), 각 페이지의 `busy` 상태 | 대부분 안전 | loading 중에는 disabled다. busy를 쓰지 않는 쓰기 버튼이 있는지 화면별로 전수 확인하지는 않았다(**미검증**) |
| 타임아웃이나 끊김 뒤 사용자 재시도 | client.ts에 타임아웃·재시도 정책 없음 | 엔드포인트마다 다르다(§2) | 응답을 잃은 쪽이 "실패"로 보고 다시 보낸다 |
| 서비스워커 | front/web/vite.config.ts:51-55 | 안전 | API 경로를 캐시하지 않고, 백그라운드 동기화도 없다 |

## 2. 판정표

열 설명
- **순차**: 앞 요청이 끝난 뒤 같은 요청이 다시 도착한 경우.
- **동시**: 두 요청이 거의 같은 때 도착한 경우.
- **판정 기준**
  - 안전: 같은 결과를 돌려주거나, 클라이언트가 처리할 수 있는 거부를 한다.
  - 부분: 중복 생성은 없지만 응답이 오해를 부르거나, 감사 행이 중복되거나, 고아 행이나 객체가 남는다.
  - 위험: 사용자에게 보이는 중복이 생성되거나, 행이 계속 쌓인다.

### 2.1 auth

| 기능 | operationId·위치 | 중복 도착 시 현재 동작 | 보장 장치 | 위험 | 판정 | 권고 |
|---|---|---|---|---|---|---|
| 가입 | signup auth/routes.ts:161 | 순차·동시 모두 두 번째는 409 `email_taken` | `app_user.email` UNIQUE(0002:23) | 응답을 잃으면 사용자는 가입이 됐는데도 "이미 가입" 문구를 본다 | 안전 | 409를 받으면 로그인 화면으로 보낸다 |
| 로그인 | login :190 | 매번 새 세션과 refresh 토큰 | 없음(의도) | 세션 행이 늘어난다. 마지막 쿠키만 쓰인다 | 안전 | — |
| MFA 로그인 | loginMfa :235 | 같은 코드를 다시 보내면 TOTP 재사용 방지(0010:187, matchTotp가 last_used_step 이하 거부)에 걸려 401 `invalid_code`. **failed_count +1, login_failed 감사** | replay 검사, 5회 잠금 | 응답을 잃은 사용자가 재시도할 때마다 실패로 집계된다(5회면 15분 잠금) | 부분 | 클라이언트가 같은 코드를 자동으로 다시 보내지 않게 한다. 사용자에게는 "새 코드로" 안내 |
| refresh | refresh :273 | 두 번째는 superseded 409, 오래 지난 재사용은 401과 세션 폐기 | refresh_token FOR UPDATE(0010:78-80), `refresh_one_live` UNIQUE | §1 참조 | 안전(서버) | 클라이언트 C3 |
| 로그아웃 | logout :332 | 항상 204 | 이미 폐기된 세션은 아무 일도 하지 않는다 | — | 안전 | — |
| 재설정 요청 | passwordResetRequest :344 | 요청마다 이전 링크를 무효로 하고 새 토큰을 만든다(0010:128). 메일은 요청마다 1통(비동기, M1) | `pwreset_one_open` UNIQUE, 계정·IP 한도 | 메일이 중복되지만 유효한 링크는 마지막 1개뿐이다. 발송 실패는 재시도하지 않고 경고 로그만 남는다 | 안전 | — |
| 재설정 확정 | passwordResetConfirm :389 | 두 번째는 400 `reset_invalid` | `UPDATE … WHERE used_at IS NULL`(0010:140) 원자 소비 | 응답을 잃으면 실제로는 바뀌었는데 "만료" 문구를 본다 | 안전 | 문구에 "이미 바꿨다면 로그인" 추가 |
| TOTP 설정 | totpSetup :415 | 매번 비밀키를 새로 만들어 덮어쓴다(0010:160 ON CONFLICT DO UPDATE) | 없음 | 동시 2건이면 DB에는 나중에 커밋된 비밀키가 남고 화면에는 나중에 도착한 응답이 보인다. 둘이 다르면 QR이 맞지 않아 확정에 실패한다(추정) | 부분 | 클라이언트에서 진행 중 중복 호출을 막는다. 서버는 미확정 상태면 같은 비밀키를 돌려주는 방안 |
| TOTP 확정 | totpConfirm :443 | 두 번째는 401 `invalid_code`(이미 확정했거나 replay). failed_count +1 | replay, 상태 | **첫 응답을 잃으면 복구 코드 10개를 다시 볼 방법이 없다**(백업 코드 재발급 API 없음) | 부분 | 복구 코드 재발급(step-up 필요) 또는 확정 응답을 받은 뒤에만 화면 전환 |
| step-up | totpStepUp :471 | 같은 코드를 다시 보내면 401, step_up_failed 감사, failed_count +1 | replay, 잠금 | loginMfa와 같다 | 부분 | loginMfa와 같다 |
| 초대 수락 | acceptInvitation :512 | 두 번째는 400 `invitation_invalid`(accepted_at 검사, 0002:385) | membership FOR UPDATE(0002:395), UNIQUE(tenant,user) | 응답을 잃으면 수락됐는데 "만료" 문구를 본다 | 안전 | 400이면 `/me`로 멤버십을 확인하고 이미 있으면 성공으로 처리 |

### 2.2 tenants·members·devices

| 기능 | operationId·위치 | 중복 도착 시 현재 동작 | 보장 장치 | 위험 | 판정 | 권고 |
|---|---|---|---|---|---|---|
| 조직 전환 | switchTenant tenants/routes.ts:80 | 같은 결과(새 토큰) | 세션 값 갱신 | — | 안전 | — |
| 역할 변경 | changeMemberRole :171 | 같은 역할로 다시 보내면 200이고 role_change 감사 행이 또 남는다 | membership_guard 트리거 | 감사 행 중복(변경 없는 변경 기록) | 부분 | `where role <> 새 역할` 조건으로 바꾸고, 0행이면 감사 없이 200 |
| 초대 발급 | createInvitation :231 | **2회면 초대 2건(링크 2개 모두 유효), 메일 2통, 감사 2행.** 메일 발송은 커밋 뒤 await라 실패하면 500인데 초대와 감사는 남는다 | 없음(email·대기 상태 UNIQUE 없음) | 유효 링크 중복, 메일 중복, 실패 뒤 재시도로 쌓임 | **위험(I-3, 재현)** | (tenant, email) 대기 중 초대를 1건으로 제한한다. 예: 부분 UNIQUE `where accepted_at is null and revoked…`. 재요청하면 기존 초대의 토큰을 회전해 다시 발송. 메일은 M1처럼 비동기 처리하거나 outbox로 |
| 보조자 배정 | assignAssistant members/routes.ts:73 | 두 번째는 409 `already_assigned`(PK 23505) | PK(tenant, assistant, planner) | — | 안전 | 409를 성공으로 처리 가능 |
| 배정 회수 | revokeAssistantAssignment :117 | 두 번째는 404 | `revoked_at is null` 가드 | — | 안전 | 클라이언트에서 404를 회수됨으로 처리 |
| 지원 접근 승인 | grantSupportAccess :192 | 2회면 승인 2건과 감사 2행 | 없음 | 같은 담당자에게 활성 승인이 2건 생긴다(만료는 각자) | 부분 | (tenant, staff) 활성 승인 1건으로 제한하거나, 재요청이면 연장 |
| 지원 접근 회수 | revokeSupportAccess :238 | 두 번째는 404, 감사는 1회 | `revoked_at is null` | — | 안전 | — |
| 첫 기기 등록 | registerFirstDevice devices/routes.ts:56 | 두 번째는 409 `keys_already_set_up`(0012:22) | 상태 가드 | 첫 응답(dev 토큰)을 잃으면 클라이언트 키 쌍과 DB 기기가 맞는지 모른다. useDevice로 복구 가능 | 부분 | 409면 listDevices로 공개키 해시를 대조해 useDevice로 진행 |
| 기기 사용 | useDevice :108 | 같은 결과 | 세션 바인딩 갱신 | — | 안전 | — |
| 키 설정 확인 | ackKeySetup :161 | 시각은 COALESCE로 그대로(0012:38). key_setup 감사 행은 매번 추가 | 값은 멱등 | 감사 행 중복 | 부분 | 처음 설정할 때만 감사 |

### 2.3 고객·고객 기록·민감정보

| 기능 | operationId·위치 | 중복 도착 시 현재 동작 | 보장 장치 | 위험 | 판정 | 권고 |
|---|---|---|---|---|---|---|
| 고객 생성 | createCustomer customers/routes.ts:188 | allowDuplicate=false면 순차 재전송이 409 `duplicate_candidates`(첫 고객 id 포함). **allowDuplicate=true면 매번 새 고객.** 동시 false 2건은 SELECT 검사라 실 PG에서 둘 다 통과할 수 있다(추정) | 같은 tx 안의 중복 후보 SELECT(UNIQUE 없음) | 고객 중복(PII 사본 증가) | **위험(I-5, 재현: true 경로)** | 클라이언트가 생성 요청마다 UUID를 만들어 `id`로 보내고 PK로 막는다(자연 키가 없으므로). 또는 Idempotency-Key를 이 엔드포인트에만 적용 |
| 고객 수정 | updateCustomer :248 | 두 번째는 409 `version_conflict` | version 낙관적 잠금 | 응답을 잃으면 "다른 곳에서 수정" 문구를 본다(실제로는 자기 수정) | 안전 | 409면 다시 읽어 내용이 같으면 성공으로 처리 |
| 고객 삭제 | deleteCustomer :295 | 두 번째는 404, 감사 1회 | `deleted_at is null` | — | 안전 | 404를 삭제됨으로 처리 |
| 관계 추가 | addRelation customer-records/routes.ts:180 | 순차는 checkNewRelation이 중복으로 400. 동시는 UNIQUE(0005:108)에 걸려 409 `duplicate` | UNIQUE(customer, related) | — | 안전 | — |
| 관계 삭제 | removeRelation :227 | 두 번째는 404 | 행 삭제 | — | 안전 | — |
| 보험계약 생성 | createPolicy :302 | 2회면 계약 2건 | 없음(증권번호 UNIQUE 없음) | 계약 중복 | 부분 | 고객 생성과 같은 클라이언트 UUID 방식. 테스트하지 않았다 |
| 보험계약 수정 | updatePolicy :333 | 409 `version_conflict` | version | — | 안전 | — |
| 보험계약 삭제 | deletePolicy :376 | 404 | `deleted_at is null` | — | 안전 | — |
| 민감정보 저장 | putCustomerSensitive sensitive/index.ts:113 | 두 번째는 409 `version_conflict`. 같은 dataKey를 다시 보내면 DEK PK 23505 → 400 `invalid` | version, DEK PK | — | 안전 | — |
| 문서 등록 | registerClaimDocuments :346 | 같은 dataKey로 재전송하면 1단계 DEK PK 23505 → 400 `invalid`. 새 DEK로 재전송하면 문서는 `claim_doc_live` UNIQUE(0008:34)로 거부되지만 1단계 DEK는 남는다 | 부분 UNIQUE, R03e 사전 검증 | 고아 DEK(B-1의 남은 부분). web에서 호출하지 않는다 | 부분 | B-1 수정안 2(DEK를 crypto tx로) |
| 문서 준비 완료 | claimDocumentReady :457 | 두 번째는 상태 전이 표에 막힌다(document_ready → document_ready 없음) | 상태 전이 트리거 | — | 안전 | — |

### 2.4 청구·첨부·서명·파일·동의

| 기능 | operationId·위치 | 중복 도착 시 현재 동작 | 보장 장치 | 위험 | 판정 | 권고 |
|---|---|---|---|---|---|---|
| 청구 생성 | createClaim claims/routes.ts:254 | 2회면 청구 2건(번호 2개) | 없음 | 청구 중복. draft라 삭제할 수 있다 | 부분(재현) | 고객 생성과 같은 클라이언트 UUID 방식 |
| 청구 수정 | updateClaim :289 | 409 `version_conflict` | version(0007:317 트리거) | — | 안전 | — |
| 대상 지정 | setClaimTargets :338 | 순차는 같은 결과(삭제 후 다시 삽입). 동시는 실 PG에서 두 번째 tx가 UNIQUE(claim_id, seq)에 걸려 400 `claim_invalid`가 될 수 있다(추정) | UNIQUE(claim,seq)·(claim,insurer) | 동시일 때 응답이 오해를 부른다 | 안전(순차)·부분(동시) | 청구 행 `FOR UPDATE`를 먼저 잡는다 |
| 상태 전이(서명·전송·취소) | transitionClaim :378 | 순차·동시 모두 두 번째는 409 `version_conflict` | version 가드와 전이 표 트리거(0007:277-317) | 이중 전이 없음. 응답을 잃으면 "다른 곳에서 수정" 문구 | 안전 | 409면 다시 읽어 목표 상태면 성공으로 처리 |
| 재청구 | reclaimClaim :414 | **2회면 재청구 draft 2건** | 원본 상태 검사만(원본은 sent 그대로) | 재청구 중복. 사용자에게 보인다 | **위험(I-2, 재현)** | `reclaim_of_id`에 부분 UNIQUE(`where deleted_at is null and status not in ('canceled')`). 또는 같은 원본의 살아 있는 재청구가 있으면 그것을 200으로 반환 |
| 청구 삭제 | deleteClaim :447 | 404, 감사 1회 | `deleted_at is null` | — | 안전 | — |
| 첨부 추가 | addAttachment claim-files/routes.ts:98 | **같은 fileId 2회면 첨부 2건(순서 1·2), 장수 합계 2배.** 실 PG 동시에서는 page_order 서브쿼리가 advisory lock보다 먼저 계산돼 23505가 나고 409 `already_signed`(문구가 틀림)가 될 수 있다(추정) | attach_order UNIQUE, 50장 합계, advisory lock(0007:428) | 같은 파일 중복 첨부, 전송 문서 중복, 50장 한도 소모 | **위험(I-1, 재현)** | `claim_attachment(claim_id, file_id) where deleted_at is null` 부분 UNIQUE. 중복이면 현재 목록을 200으로 반환. 23505 매핑을 제약 이름으로 나눈다 |
| 첨부 순서 | reorderAttachments :135 | 같은 결과 | 전체 id 검사 | — | 안전 | — |
| 첨부 삭제 | removeAttachment :168 | 두 번째는 404 | `deleted_at is null` | — | 안전 | — |
| 대면 서명 | addInPersonSignature :232 | 두 번째는 409 `already_signed` | `signature_live` UNIQUE(0007:224) | — | 안전 | — |
| 파일 등록 | registerFile files/routes.ts:63 | **새 dataKey를 실은 같은 본문을 다시 보내면 DEK PK 23505가 매핑되지 않아 500 `internal_error`.** dataKeyId로 다시 보내면 매번 새 fileId(고아 file_object) | 서버가 무작위로 만드는 id | 사용자에게 500이 보이고, 고아 행과 저장소 키가 쌓인다 | **위험(I-4, 재현)** | 23505(data_key_pkey)를 409나 "같은 DEK로 이미 등록"으로 매핑한다. 클라이언트가 fileId를 만들어 보내면 PK로 멱등이 된다 |
| 파일 본문 업로드 | uploadFileContent :115 | 같은 키에 같은 바이트를 덮어써 204 | 크기·해시 검사 | — | 안전(재현) | — |
| 서명 링크 발급 | issueSigningLink signing/routes.ts:52 | 두 번째는 409 `link_open` | `sigreq_one_open` UNIQUE(0007:200) | 첫 응답을 잃으면 링크 원문을 다시 받을 수 없다(해시만 저장) | 부분 | 409면 회수 후 다시 발급하도록 UI 안내(이미 문구 있음) |
| 서명 링크 회수 | revokeSigningLink :157 | 404 | 상태 가드 | — | 안전 | — |
| 공개 서명 열기·확인 | publicSignOpen :193, publicSignVerify :239 | 확인 성공은 verified_at만 다시 찍는다. 같은 틀린 생년월일을 다시 보내면 시도 횟수가 또 오른다 | FOR UPDATE(0015:30), 잠금 | 응답을 잃은 틀린 시도도 집계된다(의도에 가깝다) | 안전 | — |
| 공개 서명 제출 | publicSignSubmit :296 | 두 번째는 사전 확인에서 400 `link_unusable`(put 없음). 동시는 둘 다 저장소에 put하고 하나만 제출되며 다른 하나는 400과 고아 객체(코드 주석과 같다) | sigreq_submit FOR UPDATE와 상태 | 고객이 제출에 성공했는데 "링크를 쓸 수 없습니다" 문구를 볼 수 있다 | 부분 | 이미 submitted면 같은 토큰에 200 `{claimStatus, signedRoles}`를 돌려준다(토큰이 곧 키) |
| 동의 기록 | recordConsent consents/routes.ts:152 | 2회면 동의 기록 2건 | 없음 | 증빙 행 중복(상태 계산은 최신만 쓴다) | 부분 | (customer, document, signature) 자연 키 또는 클라이언트 UUID |
| 동의 철회 | revokeConsent :202 | 404 | `revoked_at is null` | — | 안전 | — |

### 2.5 jobs·백그라운드·외부 연동

| 기능 | 위치 | 중복·동시·중단 후 재실행 | 보장 장치 | 판정 | 권고 |
|---|---|---|---|---|---|
| migrate | back/db/src/migrate.ts:48-80, back/jobs/src/tasks/migrate.ts | 파일마다 tx 하나. advisory lock 뒤 원장을 다시 확인해 동시 실행을 직렬화한다. 중간 실패는 그 파일만 롤백되고, 재실행하면 이어서 적용 | `pg_advisory_xact_lock`, 체크섬 | 안전 | 원장 `create table if not exists`는 lock 밖이라 최초 동시 실행 때 카탈로그 충돌이 날 수 있다(추정, 경미) |
| bootstrap | back/jobs/src/tasks/bootstrap.ts:18 | `on conflict do nothing` | PK | 안전 | — |
| seed:import | back/jobs/src/tasks/seed-import.ts:38-150 | 전체가 tx 하나라 중간 실패는 전부 롤백, 재실행 멱등(inserted·updated·unchanged). 동시 2회면 SELECT 뒤 INSERT라 UNIQUE(line,version)에 걸려 한쪽이 실패하고 롤백(추정) | 단일 tx, UNIQUE, published 불변 검사 | 안전(재실행)·부분(동시) | 시작할 때 advisory lock 하나 |
| audit:verify | back/jobs/src/tasks/audit-verify.ts | 읽기 전용 | — | 안전 | — |
| outbox:dispatch --loop | back/jobs/src/tasks/outbox-dispatch.ts:49 | `FOR UPDATE SKIP LOCKED`, at-least-once. 처리기는 event.id로 멱등이어야 한다. 생산자는 0건(refactor/outbox-status.md) | 행 잠금 | 안전(현재 무부하) | 생산자를 붙일 때 처리기의 멱등을 요구 사항으로 |
| 감사 체인 append | 0004:48-62, 0011:30-31 | `chain_head` FOR UPDATE로 체인마다 직렬화. 최초 행은 ON CONFLICT DO NOTHING | 행 잠금 | 안전 | 테넌트 안의 쓰기가 체인 헤드에서 줄을 서므로 처리량 상한이 된다(멱등과는 무관) |
| 메일(재설정) | auth/routes.ts:372-384 | 요청마다 1통, 재시도 없음(실패는 경고만) | 링크는 최신 1개만 유효 | 안전 | — |
| 메일(초대) | tenants/routes.ts:267 | 커밋 뒤 동기 발송, 실패하면 500(I-3) | 없음 | 위험(I-3) | 위와 같다 |
| S3 put | files/routes.ts:150, signing/routes.ts:337 | 파일은 같은 키·같은 바이트라 멱등. 공개 서명은 무작위 키라 재시도하면 고아 객체 | 해시 검사 | 안전·부분 | 고아 객체 정리 잡(이미 주석에 명시) |

## 3. 재현 결과 (모두 현재 동작을 고정한다. 이름에 "현재 동작(결함 후보)")

| ID | 파일 | 단언 |
|---|---|---|
| I-1 | idempotency/claim-attachments.test.ts | 같은 fileId 2회(순차, Promise.all) → 201·201, 첨부 2건, totalPages 2 |
| I-2 | idempotency/reclaim.test.ts | 재청구 2회 → 201·201, reclaim_of_id 2건(Promise.all 2회 더 → 4건). createClaim 2회 → 2건 |
| I-3 | idempotency/invitations.test.ts | 초대 2회 → 초대 2건, 메일 2통, 감사 2행. 메일 실패 → 500인데 초대 1건·감사 1행이 남고, 재시도하면 초대 2건 |
| I-4 | idempotency/files.test.ts | 같은 dataKey 재전송 → 500 internal_error, 파일 행 +1만. dataKeyId 재전송 2건 → fileId 2개. 본문 PUT 2회 → 204·204(안전 대조군) |
| I-5 | idempotency/customers.test.ts | false 재전송 → 409 duplicate_candidates(안전 대조군). true 2건 → 고객 2명 추가 |

```
$ npx vitest run back/api/test/idempotency
 Test Files  5 passed (5)
      Tests  11 passed (11)
$ pnpm lint       → exit 0
$ pnpm typecheck  → exit 0
$ npx prettier --check back/api/test/idempotency → All matched files use Prettier code style!
```

미검증
- 실 PG에서의 동시 경쟁: setClaimTargets 400, addAttachment 23505→already_signed, createCustomer 이중 통과, seed:import 동시.
- createPolicy, recordConsent, grantSupportAccess의 중복(코드 확인만).
- 화면별 busy 전수 점검.

## 4. 권고

### 4.1 Idempotency-Key 전면 도입 여부: 하지 않는다(권장)

| 안 | 비용 | 효과 | 판단 |
|---|---|---|---|
| A. 서버 전반 Idempotency-Key(키·요청 해시·응답 저장 테이블, 미들웨어, TTL 정리, 키별 잠금) | 큼. 테이블 1개, 미들웨어, 응답 저장 시 PII·암호문 보관 문제(응답에 민감 필드가 섞인다), RLS·역할 설계, 키 충돌 처리, 모든 클라이언트 호출 수정 | 모든 POST에 균일하게 적용. 응답을 잃어도 같은 응답을 재생 | 지금 규모와 위험 5건에 비해 과하다. 응답 저장이 암호화 설계(서버는 민감 평문을 보관하지 않는다)와 부딪힌다 |
| B. 엔드포인트별 자연 키나 상태 가드(부분 UNIQUE, `where … is null` 가드, 클라이언트가 만든 UUID를 PK로) | 작음. 위험 5건 각각 마이그레이션 1개나 핸들러 수정 1개 | 중복 생성을 DB가 막는다. 동시성에도 강하다 | **권장.** 이미 대부분의 엔드포인트가 이 방식이다 |
| C. 클라이언트 재시도 정책(자동 재시도는 GET만, 쓰기는 사용자가 확인한 뒤) | 작음 | 자동 중복은 막지만 사용자 재시도는 못 막는다 | B와 함께 쓴다 |

B의 구체 작업(우선순위 순)
1. **I-1 첨부**: `claim_attachment(claim_id, file_id) where deleted_at is null` 부분 UNIQUE. 23505 매핑을 제약 이름으로 나눈다(`already_signed` 오매핑을 해소).
2. **I-2 재청구**: 같은 원본의 살아 있는 재청구가 있으면 그것을 200으로 반환하거나, 부분 UNIQUE를 건다.
3. **I-4 파일 등록**: 클라이언트가 `fileId`(uuidV7)를 보내고 PK 충돌이면 409 `already_registered`로 응답한다. 우선 data_key PK 23505를 4xx로 매핑해 500부터 없앤다.
4. **I-3 초대**: (tenant, email) 대기 중 1건 부분 UNIQUE와 재발송 경로. 메일은 비동기로 보내 커밋 결과와 분리한다.
5. **I-5 고객·청구·계약·동의 생성**: 클라이언트가 만든 `id`를 받아 PK로 멱등 처리한다(같은 id에 다른 본문이면 409). 이 범위만 Idempotency-Key 대신 "클라이언트 UUID"로 통일한다.
6. 감사 중복(changeMemberRole, ackKeySetup): 변경이 있을 때만 감사를 남긴다.

### 4.2 R47(RTK Query 이관) 때 넣을 클라이언트 규칙

- **C1** 자동 재시도는 GET에만. 쓰기(mutation)는 `retry: 0`. 401 → refresh → 1회 재전송은 유지한다(preHandler 401이라 안전). 다만 401의 `error.code`가 `unauthorized`일 때만 재시도하고, `invalid_code`나 `mfa_expired`는 재시도하지 않는다(auth 엔드포인트를 api 클라이언트로 옮길 때를 대비).
- **C2** mutation 진행 중에는 같은 키(엔드포인트 + 대상 id)의 중복 호출을 막는다(`isLoading`이면 disabled). 생성 계열은 폼을 열 때 `id = uuidV7()`를 만들어 재시도에도 같은 id를 보낸다(§4.1-5와 짝).
- **C3** refresh가 409 `refresh_superseded`면 세션을 지우지 않는다. 짧게 기다린 뒤 원 요청을 다시 보내거나, 다른 탭이 갱신한 토큰을 받는다(BroadcastChannel).
- **C4** 쓰기 요청에 타임아웃을 두고, 네트워크 오류나 타임아웃 뒤에는 "결과 확인 중" 상태에서 대상을 다시 읽어 결과를 판정한 다음 재시도를 제안한다.
- **C5** 재전송으로 409·404가 나면 "이미 처리됨"으로 해석한다.
  - 대상: `version_conflict` → 다시 읽어 비교. `already_assigned`, `already_signed`, `link_open`, 삭제·회수 404, `email_taken`(가입 직후), `invitation_invalid`(멤버십 확인).
- **C6** TOTP 코드는 실패하면 입력을 비우고 새 코드를 받는다. 같은 코드를 자동으로 다시 보내지 않는다(replay로 실패 집계).
- **C7** totpConfirm 응답(복구 코드)을 받기 전에는 화면을 넘기지 않는다. 응답을 잃은 경우의 복구 경로(재발급)는 서버 결정 사항이다.

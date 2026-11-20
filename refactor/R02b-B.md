# R02b B 묶음: 특성화 테스트 결과와 결함 후보

> 작성: debugger 세션, 2026-11-20. 기준: main `711b67b` 작업 트리. 제품 코드와 `apps/api/test/support.ts`는 바꾸지 않았다.
> 테스트: `apps/api/test/characterize/{auth,devices,sensitive,files,consents,members,tenants}.test.ts` (7개 파일, 53개 테스트)

## 1. operationId별 커버

번호는 baseline §6 번호다. "원자성" 열은 실패한 뒤 DB 행과 audit이 그대로인지(또는 무엇이 남는지) 단언한 내용이다.

| # | operationId | 성공 | 대표 오류(상태·error.code) | audit | 원자성·tx 구조 |
|---|---|---|---|---|---|
| 1 | loginMfa | 200 TokenOut, amr pwd+otp, refresh 쿠키, 세션 +1 | 401 invalid_code(TOTP·백업 코드), 401 mfa_expired | 성공: login{method:totp} 1행. 실패: login_failed{reason:totp\|recovery_code} 1행 | **실패해도 login_failed 행과 failed_count+1이 커밋되어 남는다. 세션은 생기지 않는다** |
| 2 | logout | 204, 쿠키 Max-Age=0, 세션 revoke_reason=logout, 이후 refresh 401. 쿠키가 없거나 모르는 값이어도 204 | 403 origin_not_allowed | 기록 없음(고정) | 403이면 세션은 살아 있다 |
| 3 | totpConfirm | 200 recoveryCodes 10개, confirmed_at 기록 | 401 invalid_code(틀린 코드, 이미 확정, setup 안 함) | totp_enroll 1행. 실패하면 audit 없음 | **실패해도 failed_count+1이 커밋되어 남는다. 미확정 유지** |
| 4 | totpStepUp | 200 새 access(mfa_at = 앱 시계), 세션 mfa_verified_at 기록 | 401 invalid_code, 429 totp_locked(5회 실패 뒤), 401 unauthorized | step_up{method:totp} 1행. 실패: step_up_failed 1행 | **실패해도 step_up_failed 행과 failed_count+1이 남는다. 세션 mfa는 그대로다** |
| 5 | registerFirstDevice | 201 {deviceId, accessToken(dev), expiresIn}, 기기 1행, 세션 바인딩 | 409 keys_already_set_up, 400 bad_public_key, 400 validation_failed | device_register{method:first_device} 1행 | 409·400이면 기기 행·audit 불변 |
| 6 | ackKeySetup | 200 {keySetupDoneAt}(ISO) | 409 no_device | key_setup 1행 | 409이면 key_setup_done_at null, audit 없음 |
| 23 | listDevices | 200 {items, keySetupDoneAt}, 본인 기기만, DeviceOut 형태 | 401 unauthorized | 해당 없음 | — |
| 7 | getFileKey | 200 {dataKeyId, alg, enc, wrappedDek} | 404 not_found, 403 device_required, 403 mfa_required | sensitive_fetch(file_object) 1행 | 오류면 audit 없음 |
| 8 | getSignatureStroke | 200 {strokeEnc, dataKeyId, alg, enc, wrappedDek} | 404 not_found(다른 청구 id·없는 서명), 403 device_required | sensitive_fetch(signature) 1행 | 오류면 audit 없음 |
| 9 | registerClaimDocuments | 201 items(targetSeq·uploadPath), 문서 2행 | 409 rule_violation(draft), 404 not_found, 400 bad_target, 403 device_required | doc_upload(claim) 1행 | **2번째 tx가 실패해도 DEK 행이 남는다(B-1)**. 403(tx 전)이면 DEK도 없다 |
| 10 | claimDocumentReady | 200 {status: document_ready}, 대상 2개 모두 document_ready | 409 documents_not_uploaded, 404 not_found | 기록 없음 | 409이면 청구 signed·대상 pending 불변 |
| 11 | downloadFileContent | 200 octet-stream, 본문 = 올린 암호문 | 404 not_found, 401 unauthorized | download(file_object) 1행 | **본문이 없어 404가 나도 download audit 1행이 남는다(B-2)** |
| 32 | listConsentDocuments | 200, 시행 중 문서만(미래 시행·폐지 제외), 동의 종류 → 시행일 내림차순 | 401 unauthorized, 403 tenant_required | 해당 없음 | — |
| 33 | customerConsents | 200 {ready:false, statuses 5종 missing}, 순서 고정 | 404 not_found, 400 validation_failed | 해당 없음 | — |
| 34 | revokeAssistantAssignment | 204, revoked_at 기록 | 404 not_found(이미 회수·없는 배정), 403 forbidden(planner) | role_change{role:assistant, outcome:revoked} 1행 | 403·404이면 배정·audit 불변 |
| 38 | listAssistantAssignments | 200 빈 목록 → 배정 형태 | 403 forbidden(planner·assistant) | 해당 없음 | — |
| 39 | listSupportAccess | 200 빈 목록 → 승인 형태(active true) | 403 forbidden(planner), 401 unauthorized | 해당 없음 | — |
| 35 | getMe | 200 {user, activeTenantId, memberships, security}. 조직을 고르지 않았으면 activeTenantId null | 401 unauthorized(없음·깨진 토큰) | 해당 없음 | — |
| 36 | listMembers | 200 이름순 active 구성원 형태 | 403 tenant_required, 401 unauthorized | 해당 없음 | — |
| 37 | listAudit | 200 id 내림차순, limit·before로 쪽 넘김, nextBefore. planner는 본인 행위만 | 400 validation_failed, 403 tenant_required | 해당 없음 | — |

### 1.1 디스패치 ①과 다른 점

- `totpConfirm`은 실패 audit을 **남기지 않는다**(routes.ts:446, 성공일 때만 totp_enroll). 이 핸들러에서 "tx를 커밋한 뒤 401" 구조로 지켜지는 것은 `checkTotp → app.totp_reject()`의 failed_count다. 그래서 이 테스트는 실패 audit 대신 failed_count가 남는지를 단언한다. 리팩터에서 tx 안 throw로 바꾸면 failed_count가 롤백되어 테스트가 깨진다. 그 결과 5회 잠금도 무력화된다.
- `loginMfa`·`totpStepUp`은 지시대로 실패 audit 행과 failed_count가 모두 남는지 단언했다.

## 2. ② registerClaimDocuments 재현 결과 (결함 B-1, 확인)

`sensitive.test.ts` 「registerClaimDocuments」 describe에서 3개 경로로 재현했다.

| 2번째 tx(crypto)의 실패 | 응답 | DEK 행(app.data_key) | 파일·문서 행 | doc_upload audit |
|---|---|---|---|---|
| draft 청구(문서 행 트리거) | 409 rule_violation | **남음** | 0 | 0 |
| 없는 청구 id | 404 not_found | **남음** | 0 | 0 |
| 없는 대상 순번(targetSeq 3) | 400 bad_target | **남음** | 0 | 0 |
| (비교) 기기 없음, tx 전 거부 | 403 device_required | 없음 | 0 | 0 |

- 원인: `sensitive/index.ts:400`에서 `deps.db.tenant(…insertDataKey…)`를 커밋한 다음 `:403`에서 `deps.db.crypto(…)`를 따로 연다. 두 번째 tx가 실패해도 첫 번째 tx는 되돌릴 수 없다.
- 영향
  - 파일·문서가 가리키지 않는 DEK와 래핑본이 남는다. 평문은 없으므로 기밀성 문제는 아니다.
  - 남는 행은 쌓인다. 클라이언트가 재시도할 때마다 새 DEK를 만들기 때문이다.
  - 같은 DEK id로 재시도하면 PK 충돌이 날 것이다(추정, 테스트하지 않음). 그러면 클라이언트는 DEK를 새로 만들어야 한다.
  - 공격 표면: 인증된 planner(기기 + 최근 MFA)만 행을 만들 수 있다. 쓰기 증폭 정도의 의미다.
- 수정 제안(결정 필요, 코드는 고치지 않았다)
  1. (권장) 청구·대상 검증을 tenant tx 앞으로 옮긴다. 청구 존재, 상태 signed 이후, targetSeq 존재를 crypto tx에서 먼저 읽기만 해서 확인한 뒤 DEK를 삽입한다. tx 수와 순서는 그대로라 리팩터 불변 조건(H2 표)을 건드리지 않는다. 다만 검증과 삽입 사이의 경쟁 구간은 남는다.
  2. DEK 삽입을 crypto tx 안으로 옮긴다. 원자적이지만 bz_crypto에 data_key INSERT 권한이 필요하고 풀 경계(R9)가 바뀐다. architect 결정 사항이다.
  3. 정리 잡: 참조 없는 DEK를 N시간 뒤 삭제한다. 데이터 모델에 삭제 경로를 추가해야 한다.
- 리팩터 중에는 이 테스트가 현재 동작(DEK 잔존)을 고정한다. 고칠 때 이 단언을 함께 바꾼다.

## 3. 결함 후보 (테스트는 현재 동작에 맞췄다. 판단은 Master·사용자 몫)

| ID | 대상 | 현재 동작 | 왜 의심스러운가 | 고정한 테스트 |
|---|---|---|---|---|
| B-1 | registerClaimDocuments | §2 | §2 | sensitive.test.ts 「결함 B-1 고정」 2건 + 성공 테스트 안 bad_target |
| B-2 | downloadFileContent | 본문을 올리지 않은 파일을 받으면 404 not_found인데, 그 전에 커밋한 `download` audit 행이 남는다 | 감사 로그에 실제로 일어나지 않은 내려받기가 기록된다. 원인은 audit tx 커밋 뒤에 objectStore.get이 오는 순서다(files/routes.ts:166-183). 수정안: get이 성공한 뒤 audit하거나, exists를 먼저 확인한다(순서 변경이라 결정 필요) | files.test.ts 「결함 B-2 고정」 |
| B-3 | logout | audit을 남기지 않는다 | login·refresh 재사용 탐지는 기록하는데 세션 종료는 기록하지 않는다. 의도인지 확인이 필요하다 | auth.test.ts 「logout 성공 … audit 기록 없음(고정)」 |
| B-4 | totpConfirm | 실패 audit이 없다(failed_count만 늘어난다) | loginMfa·totpStepUp은 실패를 audit에 남긴다. 등록 단계 대입 시도는 감사 로그에 보이지 않는다 | auth.test.ts 「totpConfirm 오류: … audit은 안 남지만」 |
| B-5 | claimDocumentReady | 핸들러에 audit 호출이 없다(코드 확인: sensitive/index.ts:461-497) | 청구 상태 전이(signed → document_ready)인데 기록이 없다. transitionClaim이 기록하는지는 확인하지 않았다 | 테스트로 단언하지 않았다(필요하면 추가) |

## 4. 실행 기록

```
$ npx vitest run apps/api/test/characterize
 Test Files  12 passed (12)      ← A 묶음 5개 + B 묶음 7개
      Tests  105 passed (105)
$ pnpm lint          → exit 0
$ pnpm typecheck     → exit 0
$ pnpm format:check  → All matched files use Prettier code style! (exit 0)
```

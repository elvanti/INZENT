# R02 기준선 (front/back 분리 리팩터 착수 전)

> 작성: tester 세션(debugger 역할), 2026-11-20. 기준 커밋 `8308899`(main). 작업 트리에는 이 작업과 무관한 변경 `M .github/pull_request_template.md`, `?? key-lifecycle.md`가 있었다(코드 변경 없음).
> 환경: macOS(Darwin 25.6.0, arm64), Node v22.23.5, vitest 5.1.0, fastify 5.12.8.
> 표기: **확인** = 실행·코드로 확인한 것, **추정** = 휴리스틱이나 해석이 들어간 것.

## 1. 검사 4종 (실제 실행 결과)

`source ~/.nvm/nvm.sh && nvm use default` 후 저장소 루트에서 순서대로 실행했다. 시간은 `date +%s` 차이(초)다.

| 명령 | 종료 코드 | 소요 | 출력 요지 |
|---|---|---|---|
| `pnpm lint` (`eslint .`) | 0 | 2초 | 경고·오류 출력 없음 |
| `pnpm format:check` (`prettier --check .`) | 0 | 2초 | `All matched files use Prettier code style!` |
| `pnpm typecheck` (`pnpm -r typecheck`) | 0 | 5초 | packages/db·crypto-core, apps/jobs·api·web 등 전부 `Done` |
| `pnpm test` (`vitest run`) | 0 | 21초 | 아래 |

`pnpm test` 출력:

```
 Test Files  89 passed | 2 skipped (91)
      Tests  1239 passed | 6 skipped (1245)
   Duration  21.08s (tests 76%, import 19%, environment 4%, transform 1%)
```

- 실패 0. 스킵 6건은 전부 환경변수 조건이다(확인, `--reporter=json` 재실행으로 목록 확인).
  - `packages/db/test/pg-real.test.ts` 5건: `BZ_PG_URL` 없음(§5).
  - `packages/pdf/test/bench.test.ts` 1건(「청구서 오버레이 + JPEG 50장 → 한 PDF」): `BENCH` 없음.
- apps/api 테스트: 22개 파일, 122개 테스트, 전부 통과(커버 계측 실행 기준). 파일별 수: auth 15, tenants 12, customers 10, claims 8, log-leak 8, customer-records 7, server 7, sensitive 6, consents 5, openapi 5, audit 4, claim-files 4, devices 4, documents 4, files 4, members 4, signing 4, health 3, rate-limit 3, mfa-fresh 2, signature-stroke 2, insurers 1.

## 2. OpenAPI 스냅숏

| 항목 | 값 |
|---|---|
| 경로 | `apps/api/openapi.json` (검사: `apps/api/test/openapi.test.ts`, 파괴 변경 판정 `apps/api/src/openapi-diff.ts`) |
| sha256 | `da394976ef32d8aa5cc4d462229e5bbe27dc0127239894bdf64ac4bf7e4c8c84` |
| 크기 | 247,012 바이트 |
| operationId 수 | 77 (operationId가 없는 operation 0) |

스냅숏 테스트는 파일 바이트가 아니라 JSON 내용을 비교한다. 따라서 P1~P3의 회귀 판정은 해시 비교보다 `openapi.test.ts` 통과를 기준으로 삼는 편이 맞다. 해시는 보조 지표로만 쓴다.

## 3. 엔드포인트별 커버 표

### 방법

1. **런타임 계측(확인)**: apps/api 테스트 22개 파일을 저장소 밖(scratchpad)의 vitest 설정과 setup 파일로 다시 돌렸다. `diagnostics_channel('fastify.initialization')`로 앱마다 `onSend` 훅을 걸어 요청 642건의 operationId, 상태 코드, `error.code`, 테스트 파일, 테스트 이름을 기록했다. 저장소 파일은 바꾸지 않았다. `beforeAll`에서 준비용으로만 부른 호출(테스트 이름 없음)은 커버에서 뺐다.
2. **단언 판정(추정이 섞임)**
   - 오류 코드 `✓`: 그 오류가 관측된 테스트 파일에 코드 문자열 리터럴(`'email_taken'` 등)이 있다. 정적으로 확인했다.
   - `(NNN 상태만·추정)`: 코드 리터럴은 없고 파일에 `toBe(NNN)`가 있다. 상태 코드만 단언했을 가능성이 높다.
   - `(관측만)`: 응답은 났지만 단언 흔적이 없다.
   - 성공 `단언`: 관측된 성공 상태에 대해 파일에 `toBe(201)` 같은 리터럴이 있다(추정). `관측만`이면 본문만 보거나 다음 호출의 준비로만 썼을 가능성이 있다.
   - audit: 테스트가 `audit.audit_log`를 조회해 해당 action을 단언하는 줄을 grep으로 찾았다(확인). 라우트가 `audit()`를 부르지 않으면 "해당 없음"이다. DB 함수 안에서 기록하는 audit(예: `sigreq_submit`)는 이 표에 반영하지 않았다(추정 누락 가능).
3. **판정**: `충분` = 성공 단언 + 오류 단언(코드 또는 상태) 1건 이상 + (audit을 쓰는 핸들러면) audit 단언. `부족` = 이 중 하나라도 빠짐. `없음` = 테스트 안 호출 0.

결과: 충분 38 · 부족 37 · 없음 2

| operationId | 메서드·경로 | 테스트 파일 | 단언(성공 상태 / 대표 오류 코드 / audit 행) | 비고 |
|---|---|---|---|---|
| getHealth | GET /v1/health | log-leak.test.ts, health.test.ts, server.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| signup | POST /v1/auth/signup | auth.test.ts, customers.test.ts, tenants.test.ts, audit.test.ts, devices.test.ts, server.test.ts | 201 단언 / email_taken(409 상태만·추정), validation_failed(400 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| login | POST /v1/auth/login | auth.test.ts, customers.test.ts, tenants.test.ts, audit.test.ts, rate-limit.test.ts, devices.test.ts, server.test.ts | 200 단언 / invalid_credentials(401 상태만·추정), rate_limited ✓ / 단언(audit.test.ts:34-36) | 충분 |
| loginMfa | POST /v1/auth/login/mfa | auth.test.ts | 200 단언 / invalid_code(401 상태만·추정), mfa_expired(401 상태만·추정), rate_limited(429 상태만·추정) / 없음 — 기록 위치 auth:264·265·111 | 부족 |
| refresh | POST /v1/auth/refresh | auth.test.ts, audit.test.ts | 200 단언 / origin_not_allowed(403 상태만·추정), refresh_superseded(409 상태만·추정), session_revoked ✓, unauthorized(401 상태만·추정) / 단언(audit.test.ts:53) | 충분 |
| logout | POST /v1/auth/logout | auth.test.ts | 204 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| passwordResetRequest | POST /v1/auth/password-reset/request | auth.test.ts, audit.test.ts, rate-limit.test.ts | 202 단언 / rate_limited ✓ / 단언(audit.test.ts:46) | 충분 |
| passwordResetConfirm | POST /v1/auth/password-reset/confirm | auth.test.ts, audit.test.ts | 204 단언 / reset_invalid(400 상태만·추정) / 단언(audit.test.ts:45) | 충분 |
| totpSetup | POST /v1/auth/totp/setup | auth.test.ts, sensitive.test.ts | 200 단언 / unauthorized(401 상태만·추정), totp_already_enabled(409 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| totpConfirm | POST /v1/auth/totp/confirm | auth.test.ts, sensitive.test.ts | 200 단언 / invalid_code(401 상태만·추정) / 없음 — 기록 위치 auth:453 | 부족 |
| totpStepUp | POST /v1/auth/totp/verify | auth.test.ts, sensitive.test.ts, documents.test.ts | 200 단언 / 없음 / 없음 — 기록 위치 auth:476·487 | 부족 |
| acceptInvitation | POST /v1/auth/invitations/accept | auth.test.ts, tenants.test.ts, audit.test.ts | 200 단언 / invitation_invalid(400 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| getMe | GET /v1/me | tenants.test.ts, members.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| switchTenant | POST /v1/me/active-tenant | customers.test.ts, tenants.test.ts, audit.test.ts, devices.test.ts, server.test.ts | 200 단언 / not_member(403 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| getFeatures | GET /v1/me/features | tenants.test.ts | 200 단언 / tenant_required ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| listMembers | GET /v1/tenant/members | tenants.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| changeMemberRole | PATCH /v1/tenant/members/{userId} | tenants.test.ts, audit.test.ts | 200 단언 / forbidden ✓, not_found(404 상태만·추정) / 단언(audit.test.ts:66) | 충분 |
| createInvitation | POST /v1/tenant/invitations | tenants.test.ts, audit.test.ts | 201 단언 / forbidden ✓ / 단언(audit.test.ts:66) | 충분 |
| listAudit | GET /v1/audit | audit.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| listCustomers | GET /v1/customers | customers.test.ts, members.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| createCustomer | POST /v1/customers | customers.test.ts | 201 단언 / invalid_customer(400 상태만·추정), duplicate_candidates(409 상태만·추정), forbidden(403 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| getCustomer | GET /v1/customers/{id} | customers.test.ts | 200 단언 / not_found(404 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| updateCustomer | PATCH /v1/customers/{id} | customers.test.ts | 200 단언 / version_conflict(409 상태만·추정), forbidden(403 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| deleteCustomer | DELETE /v1/customers/{id} | customers.test.ts | 204 단언 / forbidden(403 상태만·추정) / 단언(customers.test.ts:111) | 충분 |
| listClaims | GET /v1/claims | claims.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| createClaim | POST /v1/claims | claims.test.ts, server.test.ts | 201 단언 / invalid_values ✓, template_unavailable ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| getClaim | GET /v1/claims/{id} | claims.test.ts, claim-files.test.ts, signing.test.ts, documents.test.ts | 200 단언 / not_found(404 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| updateClaim | PATCH /v1/claims/{id} | claims.test.ts, claim-files.test.ts | 200 단언 / version_conflict ✓, claim_locked ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| deleteClaim | DELETE /v1/claims/{id} | claims.test.ts | 204 단언 / 없음 / 단언(claims.test.ts:136) | 부족 |
| setClaimTargets | PUT /v1/claims/{id}/targets | claims.test.ts | 200 단언 / duplicate_insurer(400 상태만·추정), validation_failed(400 상태만·추정), claim_locked ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| transitionClaim | POST /v1/claims/{id}/status | claims.test.ts, claim-files.test.ts, signing.test.ts, documents.test.ts | 200 단언 / mfa_required ✓, forbidden(403 상태만·추정), illegal_transition ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| reclaimClaim | POST /v1/claims/{id}/reclaim | claims.test.ts | 201 단언 / not_reclaimable ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| listRelations | GET /v1/customers/{id}/relations | customer-records.test.ts | 200 관측만 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| addRelation | POST /v1/customers/{id}/relations | customer-records.test.ts | 201 단언 / relation_self ✓, relation_self_code ✓, relation_duplicate ✓, relation_missing_customer(404 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| removeRelation | DELETE /v1/customers/{id}/relations/{relatedId} | customer-records.test.ts | 204 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| listPolicies | GET /v1/customers/{id}/policies | customer-records.test.ts | 200 관측만 / not_found(404 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| createPolicy | POST /v1/customers/{id}/policies | customer-records.test.ts | 201 단언 / invalid_policy ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| updatePolicy | PATCH /v1/policies/{id} | customer-records.test.ts | 200 관측만 / version_conflict ✓ / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| deletePolicy | DELETE /v1/policies/{id} | customer-records.test.ts | 204 단언 / 없음 / 없음 — 기록 위치 customer-records:391 | 부족 |
| registerFirstDevice | POST /v1/devices/first | sensitive.test.ts, devices.test.ts | 201 단언 / keys_already_set_up ✓, bad_public_key ✓ / 없음 — 기록 위치 devices:85 | 부족 |
| useDevice | POST /v1/devices/{id}/use | sensitive.test.ts, devices.test.ts | 200 단언 / device_not_found(404 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| listDevices | GET /v1/devices | devices.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| ackKeySetup | POST /v1/me/key-setup-ack | devices.test.ts | 200 단언 / no_device ✓ / 없음 — 기록 위치 devices:176 | 부족 |
| recipientKeys | GET /v1/recipient-keys | consents.test.ts, claim-files.test.ts, sensitive.test.ts, documents.test.ts, signature-stroke.test.ts, files.test.ts, devices.test.ts | 200 단언 / owner_not_found(404 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| putCustomerSensitive | PUT /v1/customers/{id}/sensitive | sensitive.test.ts | 200 단언 / bad_envelope ✓, rrn_storage_disabled ✓, bad_data_key(409 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| getCustomerSensitive | GET /v1/customers/{id}/sensitive | sensitive.test.ts | 200 단언 / mfa_required ✓, device_required ✓, not_found(404 상태만·추정) / 단언(sensitive.test.ts:109) | 충분 |
| getFileKey | GET /v1/files/{id}/key | signing.test.ts, files.test.ts | 200 단언 / device_required ✓ / 없음 — 기록 위치 sensitive:272 | 부족 |
| getSignatureStroke | GET /v1/claims/{id}/signatures/{signatureId}/stroke | signature-stroke.test.ts | 200 관측만 / device_required ✓, mfa_required ✓ / 단언(signature-stroke.test.ts:61) | 부족 |
| registerClaimDocuments | POST /v1/claims/{id}/documents | documents.test.ts | 201 단언 / rule_violation ✓ / 없음 — 기록 위치 sensitive:430 | 부족 |
| claimDocumentReady | POST /v1/claims/{id}/document-ready | documents.test.ts | 200 관측만 / documents_not_uploaded ✓, mfa_required ✓ / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| registerFile | POST /v1/files | consents.test.ts, claim-files.test.ts, documents.test.ts, signature-stroke.test.ts, files.test.ts | 201 단언 / validation_failed(400 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| uploadFileContent | PUT /v1/files/{id}/content | consents.test.ts, claim-files.test.ts, documents.test.ts, signature-stroke.test.ts, files.test.ts | 204 단언 / content_mismatch ✓, bad_envelope ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| downloadFileContent | GET /v1/files/{id}/content | signing.test.ts, files.test.ts | 200 단언 / 없음 / 없음 — 기록 위치 files:173 | 부족 |
| listAttachments | GET /v1/claims/{id}/attachments | 없음 | 없음 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 없음 · 테스트 호출 없음 |
| addAttachment | POST /v1/claims/{id}/attachments | claim-files.test.ts | 201 단언 / too_many_pages ✓, bad_file ✓, claim_locked ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| reorderAttachments | PUT /v1/claims/{id}/attachments/order | claim-files.test.ts | 200 관측만 / bad_order ✓ / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| removeAttachment | DELETE /v1/claims/{id}/attachments/{attachmentId} | claim-files.test.ts | 200 관측만 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| listSignatures | GET /v1/claims/{id}/signatures | claim-files.test.ts, signing.test.ts | 200 관측만 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| addInPersonSignature | POST /v1/claims/{id}/signatures | claim-files.test.ts, documents.test.ts, signature-stroke.test.ts | 201 단언 / already_signed ✓, bad_file ✓, bad_envelope ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| listConsentDocuments | GET /v1/consent-documents | server.test.ts | 200 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| customerConsents | GET /v1/customers/{id}/consents | consents.test.ts | 200 관측만 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| recordConsent | POST /v1/customers/{id}/consents | consents.test.ts | 201 단언 / invalid_consent ✓, bad_evidence ✓ / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| revokeConsent | POST /v1/consents/{id}/revoke | consents.test.ts | 204 단언 / not_found(404 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |
| issueSigningLink | POST /v1/claims/{id}/signing-links | signing.test.ts | 201 단언 / link_open ✓ / 없음 — 기록 위치 signing:101 | 부족 |
| listSigningLinks | GET /v1/claims/{id}/signing-links | 없음 | 없음 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 없음 · 테스트 호출 없음 |
| revokeSigningLink | POST /v1/signing-links/{id}/revoke | signing.test.ts | 204 단언 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| publicSignOpen | POST /v1/public/sign/open | signing.test.ts | 200 관측만 / validation_failed(400 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| publicSignVerify | POST /v1/public/sign/verify | signing.test.ts | 200 관측만 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| publicSignKeys | POST /v1/public/sign/keys | signing.test.ts | 200 관측만 / link_unusable ✓ / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| publicSignSubmit | POST /v1/public/sign/submit | signing.test.ts | 200 관측만 / validation_failed(400 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| listAssistantAssignments | GET /v1/tenant/assistant-assignments | members.test.ts | 200 관측만 / forbidden(403 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| assignAssistant | POST /v1/tenant/assistant-assignments | members.test.ts | 201 단언 / already_assigned ✓, bad_roles ✓, forbidden(403 상태만·추정) / 단언(members.test.ts:47-48) | 충분 |
| revokeAssistantAssignment | POST /v1/tenant/assistant-assignments/revoke | members.test.ts | 204 단언 / 없음 / 단언(members.test.ts:47-48) | 부족 |
| listSupportAccess | GET /v1/tenant/support-access | members.test.ts | 200 관측만 / 없음 / 해당 없음(라우트에서 audit 호출 없음) | 부족 |
| grantSupportAccess | POST /v1/tenant/support-access | members.test.ts | 201 단언 / validation_failed(400 상태만·추정), bad_grant ✓, not_found(404 상태만·추정), forbidden(403 상태만·추정) / 단언(members.test.ts:67-68) | 충분 |
| revokeSupportAccess | POST /v1/tenant/support-access/{id}/revoke | members.test.ts | 204 단언 / not_found(404 상태만·추정) / 단언(members.test.ts:67-68) | 충분 |
| listInsurers | GET /v1/insurers | insurers.test.ts, server.test.ts | 200 단언 / validation_failed(400 상태만·추정), unauthorized(401 상태만·추정) / 해당 없음(라우트에서 audit 호출 없음) | 충분 |

## 4. 핸들러별 tx 표

### 읽는 법

- 경로는 `apps/api/src/modules/` 기준이고, `plugins/`·`routes/`는 `apps/api/src/` 기준이다.
- 풀은 `DbRunner`의 네 메서드다(`apps/api/src/db.ts:13-35`). anon·user·tenant는 앱 풀(bz_app)을 쓰고, crypto는 `cryptoDb`를 쓴다. 운영에서는 bz_crypto 풀이고, 테스트에서는 같은 연결에서 `set local role bz_crypto`로 바꾼다.
- **`user(pre)`**: `requireTenant` preHandler가 핸들러 앞에서 여는 user tx다(`plugins/tenant.ts:32`, 멤버십 조회). preHandler 구성은 런타임 `onRoute` 훅으로 확인했다(requireAccess+requireTenant 55개, requireAccess만 10개, 없음 12개). `requireAccess`는 tx를 열지 않는다(확인, plugins/auth.ts에 db 호출 없음).
- `run(...)`은 모듈 안 헬퍼 `deps.db.tenant(ctxOf(req), fn).catch(mapDbError)`다(줄 번호를 괄호에 적었다).
- 수가 `1~2`처럼 범위면 분기에 따라 다르다. 순서 열에 분기를 적었다.
- tx 밖 부수효과(메일·객체 저장소)도 순서 열에 적었다. 원자성 판단에 필요해서다.

| operationId | 여는 tx 수 | 풀 | 순서 | 모듈 간 호출(tx 전달 여부) | 근거(파일:줄) |
|---|---|---|---|---|---|
| getHealth | 0 | - | - | 없음 | routes/health.ts:13 |
| signup | 1 | anon | anon | 없음 | auth/routes.ts:174 |
| login | 1~2 | anon | anon(조회 205) → [실패] anon(login_failed audit 215) | [MFA 필요] 끝 | [성공] anon(startSession 105) | 없음(같은 파일 startSession) | auth/routes.ts:205·215·231→105 |
| loginMfa | 1~2 | user, anon | user(checkTotp·audit 256) → [성공] anon(startSession 105) | 없음 | auth/routes.ts:256·269→105 |
| refresh | 1~2 | anon | anon(rotate 293) → [재사용 탐지] anon(audit 309) | 없음 | auth/routes.ts:293·309 |
| logout | 0~1 | anon | [쿠키 있음] anon | 없음 | auth/routes.ts:338 |
| passwordResetRequest | 1 | anon | anon(요청+audit) → 커밋 후 mailer.send | 없음(메일은 tx 밖) | auth/routes.ts:360·370 |
| passwordResetConfirm | 1 | anon | anon | 없음 | auth/routes.ts:392 |
| totpSetup | 1 | user | user | 없음 | auth/routes.ts:418 |
| totpConfirm | 1 | user | user(checkTotp+audit) | 없음 | auth/routes.ts:446 |
| totpStepUp | 1 | user | user(checkTotp → 실패면 step_up_failed audit 후 null 반환·커밋) | 없음 | auth/routes.ts:474-497 |
| acceptInvitation | 1 | user | user | 없음 | auth/routes.ts:515 |
| getMe | 1 | user | user | 없음 | tenants/routes.ts:53 |
| switchTenant | 1 | user | user | 없음 | tenants/routes.ts:95 |
| getFeatures | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; tenants/routes.ts:128 |
| listMembers | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; tenants/routes.ts:157 |
| changeMemberRole | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; tenants/routes.ts:188 |
| createInvitation | 2 | user(pre)+tenant | user(requireTenant) → tenant → 커밋 후 mailer.send(273) | 없음 | plugins/tenant.ts:32; tenants/routes.ts:251 |
| listAudit | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; tenants/routes.ts:327 |
| listAssistantAssignments | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; members/routes.ts:56 |
| assignAssistant | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; members/routes.ts:83 |
| revokeAssistantAssignment | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; members/routes.ts:126 |
| listSupportAccess | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; members/routes.ts:161 |
| grantSupportAccess | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; members/routes.ts:211 |
| revokeSupportAccess | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; members/routes.ts:252 |
| registerFirstDevice | 1 | user | user | 없음 | devices/routes.ts:79 |
| useDevice | 1 | user | user | 없음 | devices/routes.ts:122 |
| listDevices | 1 | user | user | 없음 | devices/routes.ts:144 |
| ackKeySetup | 1 | user | user | 없음 | devices/routes.ts:174 |
| recipientKeys | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; devices/routes.ts:209 |
| listCustomers | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customers/routes.ts:150 |
| getCustomer | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customers/routes.ts:176 |
| createCustomer | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customers/routes.ts:216 |
| updateCustomer | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customers/routes.ts:263 |
| deleteCustomer | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customers/routes.ts:308 |
| listClaims | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:223(run 199) |
| getClaim | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:248(run 199) |
| createClaim | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:268(run 199) |
| updateClaim | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:308(run 199) |
| setClaimTargets | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:360(run 199) |
| transitionClaim | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:395(run 199) |
| reclaimClaim | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:427(run 199) |
| deleteClaim | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claims/routes.ts:460(run 199) |
| listRelations | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customer-records/routes.ts:167(run 114) |
| addRelation | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customer-records/routes.ts:194(run 114) |
| removeRelation | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customer-records/routes.ts:240(run 114) |
| listPolicies | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customer-records/routes.ts:280(run 114) |
| createPolicy | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customer-records/routes.ts:316(run 114) |
| updatePolicy | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customer-records/routes.ts:347(run 114) |
| deletePolicy | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; customer-records/routes.ts:384(run 114) |
| listAttachments | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claim-files/routes.ts:89(run 67) |
| addAttachment | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claim-files/routes.ts:117(run 67) |
| reorderAttachments | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claim-files/routes.ts:149(run 67) |
| removeAttachment | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claim-files/routes.ts:181(run 67) |
| listSignatures | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; claim-files/routes.ts:213(run 67) |
| addInPersonSignature | 2 | user(pre)+tenant | user(requireTenant) → tenant | sensitive.insertInPersonSignature(tx) — 호출자 tx 전달(같은 tenant 풀, 원자적) | plugins/tenant.ts:32; claim-files/routes.ts:254(run 67); claim-files/routes.ts:264 → sensitive/index.ts:77 |
| listConsentDocuments | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; consents/routes.ts:103(run 75) |
| customerConsents | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; consents/routes.ts:128(run 75) |
| recordConsent | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; consents/routes.ts:175(run 75) |
| revokeConsent | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; consents/routes.ts:215(run 75) |
| registerFile | 2 | user(pre)+tenant | user(requireTenant) → tenant | keys.insertDataKey(tx) — tx 전달 | plugins/tenant.ts:32; files/routes.ts:96; files/routes.ts:97 |
| uploadFileContent | 2 | user(pre)+tenant | user(requireTenant) → tenant → 커밋 후 objectStore.put(154) | 없음 | plugins/tenant.ts:32; files/routes.ts:132 |
| downloadFileContent | 2 | user(pre)+tenant | user(requireTenant) → tenant(audit 173) → 커밋 후 objectStore.get(182) | 없음 | plugins/tenant.ts:32; files/routes.ts:166 |
| issueSigningLink | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; signing/routes.ts:74 |
| listSigningLinks | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; signing/routes.ts:138 |
| revokeSigningLink | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; signing/routes.ts:170 |
| publicSignOpen | 1 | anon | anon(callDb) | 없음 | signing/routes.ts:188·215 |
| publicSignVerify | 1 | anon | anon(callDb) | 없음 | signing/routes.ts:188·251 |
| publicSignKeys | 1 | anon | anon(callDb) | 없음 | signing/routes.ts:188·281 |
| publicSignSubmit | 2 | anon, anon | anon(사전 검사 sigreq_recipient_keys, 읽기 전용) → objectStore.put → anon(callDb sigreq_submit) | 없음(사전 검사 뒤 경쟁 구간에서만 고아 객체 — R03d로 축소) | signing/routes.ts (R03d 갱신, 2026-11-20) |
| putCustomerSensitive | 2 | user(pre)+tenant | user(requireTenant) → tenant | keys.insertDataKey(tx) — tx 전달 | plugins/tenant.ts:32; sensitive/index.ts:146; sensitive/index.ts:153 |
| getCustomerSensitive | 2 | user(pre)+crypto | user(requireTenant) → crypto | 없음 | plugins/tenant.ts:32; sensitive/index.ts:208 |
| getFileKey | 2 | user(pre)+crypto | user(requireTenant) → crypto | 없음 | plugins/tenant.ts:32; sensitive/index.ts:265 |
| getSignatureStroke | 2 | user(pre)+crypto | user(requireTenant) → crypto | 없음 | plugins/tenant.ts:32; sensitive/index.ts:310 |
| registerClaimDocuments | 3 | user(pre)+tenant+crypto | user(requireTenant) → tenant(insertDataKey 400, 커밋) → crypto(파일·문서 행+audit 403) | keys.insertDataKey(tx) — tx 전달. **DEK tx와 문서 tx가 분리**(2번째 실패 시 DEK 행 잔존 — 추정) | plugins/tenant.ts:32; sensitive/index.ts:400·403·430 |
| claimDocumentReady | 2 | user(pre)+crypto | user(requireTenant) → crypto(tx 안에서 objectStore.exists 468) | 없음 | plugins/tenant.ts:32; sensitive/index.ts:461 |
| listInsurers | 2 | user(pre)+tenant | user(requireTenant) → tenant | 없음 | plugins/tenant.ts:32; insurers/routes.ts:42 |

### H2 관련 관찰

- **모듈 간 tx 전달은 3곳이다.**
  - `addInPersonSignature`: `claim-files` → `sensitive.insertInPersonSignature(tx, …)`, 같은 tenant tx 안에서 돈다.
  - `registerFile`·`putCustomerSensitive`: 공용 `keys.insertDataKey(tx, …)`를 tx 안에서 부른다.
  - 이 3곳 말고 서비스가 다른 모듈의 tx를 여는 곳은 없다(확인).
- **`registerClaimDocuments`는 한 요청에서 서로 다른 풀로 tx를 2개 연다.** tenant(DEK 삽입) tx를 커밋한 뒤 crypto(문서 행·audit) tx를 연다. 두 번째 tx가 실패하면 DEK 행이 남는다(추정, 테스트로는 확인 안 함). 현재 동작이므로 리팩터 뒤에도 이 순서를 그대로 지켜야 한다. 고치려면 별도 결정이 필요하다.
- **실패 시도 audit을 별도 tx로 남기는 곳**: `login`(215), `refresh`(309). `loginMfa`·`totpStepUp`·`totpConfirm`은 실패 audit을 같은 tx에서 기록하고, 예외 없이 값을 반환해 커밋한 다음 tx 밖에서 401을 던진다. 리팩터 때 이 구조를 "tx 안에서 throw"로 바꾸면 실패 audit이 롤백된다. 특성화 테스트로 고정할 대상이다.
- **tx 밖 부수효과**
  - 객체 저장소 put이 tx 뒤에 온다: `uploadFileContent`.
  - 객체 저장소 put이 tx 앞에 온다: `publicSignSubmit`. DB가 실패하면 고아 객체가 남는다(코드 주석 `signing/routes.ts:337`).
  - tx 안에서 저장소 exists를 부른다: `claimDocumentReady`.
  - 커밋 뒤에 메일을 보낸다: `passwordResetRequest`, `createInvitation`.

## 5. 실제 PG가 필요한 테스트

| 항목 | 내용 |
|---|---|
| 대상 | `packages/db/test/pg-real.test.ts`(5건: 서버 버전 17, bz_app LOGIN 연결·assertAppRole, LOGIN 연결 테넌트 격리, 풀 2연결 재사용 시 컨텍스트 누수 없음, 슈퍼유저 SET ROLE 거부) |
| 실행 조건 | `BZ_PG_URL`(슈퍼유저 접속 URL)이 있을 때만 돈다. 없으면 `describe.skipIf(!REAL_PG)`(pg-real.test.ts:19)로 건너뛴다. `BZ_PG_URL`이 있으면 `packages/db/test/harness.ts:15-20` 실 PG 모드가 되어 packages/db 테스트 전체가 실 PG에서 테스트마다 새 데이터베이스로 돈다 |
| CI | `.github/workflows/ci.yml` 잡 `db-postgres`: `postgres:17`(digest 고정) 서비스, `BZ_PG_URL=postgres://postgres:postgres@localhost:5432/postgres`, `pnpm exec vitest run packages/db --no-file-parallelism --testTimeout=120000 --hookTimeout=120000`. 역할이 클러스터 전역이라 직렬로 돈다 |
| 로컬 실행 가능 여부 | **현재 불가(확인)**. `psql`·`postgres`·`pg_ctl`이 PATH에 없고 `docker`도 없다. Homebrew 7.0.14는 있다. `brew install postgresql@17`로 17을 설치·기동한 뒤 위 CI 명령에 `BZ_PG_URL`을 주면 돌 것으로 보인다(추정, 미검증). 설치는 공유 환경 변경이라 하지 않았다 |
| apps/api | apps/api 통합 테스트는 PGlite만 쓴다(`apps/api/test/support.ts:1-29`). 실 PG 경로(bz_crypto 별도 LOGIN 풀 포함)는 api 수준에서 검증되지 않는다 |

기타 조건부 스킵: `packages/pdf/test/bench.test.ts`는 `BENCH=1`일 때만 돈다(측정용이라 기준선과는 무관하다).

## 6. R02b 대상

커버가 `없음` 또는 `부족`인 operationId 39개다. 우선순위는 `[1]`이 가장 높다.

- 계획서에는 "오픈 경로"의 명시적 목록이 없다. 그래서 아래 기준으로 정렬했다(**추정**, Master 확인 필요).
  - [1] 인증·공개 서명·민감/암호·기기·파일 경로의 쓰기·민감 조회
  - [2] [1]에 속한 모듈의 일반 조회, 그리고 청구·고객·동의 경로의 쓰기
  - [3] 청구·고객·동의 조회, 조직·구성원 관리의 쓰기
  - [4] 조직·구성원 조회와 기타
- 같은 등급 안에서는 `없음`을 앞에 두었다.
- R02b의 done_when은 "성공 1건 + 대표 오류 1건 이상"이다. 그러므로 "오류 단언 없음"과 "성공 상태 단언 미확인" 항목이 직접 대상이다. "audit 행 미단언"은 plan-review M4의 보강 항목이다.

1. [1] `loginMfa` (auth) — audit 행 미단언
2. [1] `logout` (auth) — 오류 단언 없음
3. [1] `totpConfirm` (auth) — audit 행 미단언
4. [1] `totpStepUp` (auth) — 오류 단언 없음, audit 행 미단언
5. [1] `registerFirstDevice` (devices) — audit 행 미단언
6. [1] `ackKeySetup` (devices) — audit 행 미단언
7. [1] `getFileKey` (sensitive) — audit 행 미단언
8. [1] `getSignatureStroke` (sensitive) — 성공 상태 단언 미확인
9. [1] `registerClaimDocuments` (sensitive) — audit 행 미단언
10. [1] `claimDocumentReady` (sensitive) — 성공 상태 단언 미확인
11. [1] `downloadFileContent` (files) — 오류 단언 없음, audit 행 미단언
12. [1] `issueSigningLink` (signing) — audit 행 미단언
13. [1] `revokeSigningLink` (signing) — 오류 단언 없음
14. [1] `publicSignOpen` (signing) — 성공 상태 단언 미확인
15. [1] `publicSignVerify` (signing) — 성공 상태 단언 미확인, 오류 단언 없음
16. [1] `publicSignKeys` (signing) — 성공 상태 단언 미확인
17. [1] `publicSignSubmit` (signing) — 성공 상태 단언 미확인
18. [2] `listSigningLinks` (signing) — 테스트 호출 없음
19. [2] `deleteClaim` (claims) — 오류 단언 없음
20. [2] `removeRelation` (customer-records) — 오류 단언 없음
21. [2] `updatePolicy` (customer-records) — 성공 상태 단언 미확인
22. [2] `deletePolicy` (customer-records) — 오류 단언 없음, audit 행 미단언
23. [2] `listDevices` (devices) — 오류 단언 없음
24. [2] `reorderAttachments` (claim-files) — 성공 상태 단언 미확인
25. [2] `removeAttachment` (claim-files) — 성공 상태 단언 미확인, 오류 단언 없음
26. [3] `listAttachments` (claim-files) — 테스트 호출 없음
27. [3] `listCustomers` (customers) — 오류 단언 없음
28. [3] `listClaims` (claims) — 오류 단언 없음
29. [3] `listRelations` (customer-records) — 성공 상태 단언 미확인, 오류 단언 없음
30. [3] `listPolicies` (customer-records) — 성공 상태 단언 미확인
31. [3] `listSignatures` (claim-files) — 성공 상태 단언 미확인, 오류 단언 없음
32. [3] `listConsentDocuments` (consents) — 오류 단언 없음
33. [3] `customerConsents` (consents) — 성공 상태 단언 미확인, 오류 단언 없음
34. [3] `revokeAssistantAssignment` (members) — 오류 단언 없음
35. [4] `getMe` (tenants) — 오류 단언 없음
36. [4] `listMembers` (tenants) — 오류 단언 없음
37. [4] `listAudit` (tenants) — 오류 단언 없음
38. [4] `listAssistantAssignments` (members) — 성공 상태 단언 미확인
39. [4] `listSupportAccess` (members) — 성공 상태 단언 미확인, 오류 단언 없음

### 덧붙임: 커버 표에 안 잡히는 것

- **tx 원자성(실패 시 부분 기록 없음)을 직접 단언하는 테스트는 확인하지 못했다(추정).** R02b에서 쓰기 핸들러마다 1건씩 필요하다. 1순위는 §4의 다중 tx·tx 밖 부수효과가 있는 핸들러다.
- **RLS 경로(다른 테넌트·다른 소유자 접근)**: customers·claims 등 일부 테스트에서 403·404로 관측되지만, 표에서는 오류 코드 단위로만 셌다.
- **재현 방법**: 계측 스크립트는 scratchpad에만 있다(저장소 밖이고 커밋 대상이 아니다). R02b 이후 다시 측정하려면 같은 방식(`fastify.initialization` 채널 + `onSend` 훅)을 쓰면 된다.

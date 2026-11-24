# 코드 리뷰 보고서: 청구 화면 구버전 참조 버그 5건 수정 (`git diff HEAD`)

- **판정**: **FAIL**
- **검토 대상**: `git -C /root/workspace/bozone diff HEAD` 전체 (21 files changed, +623 / -74)
  - Backend / Spec / Docs: `back/api/src/modules/claims/routes.ts`, `back/api/src/server.ts`, `back/api/openapi.json`, `docs/api/claims.md`
  - Frontend: `front/web/src/features/claims/{api.ts,index.ts,model/templates.ts,pdf/flow.ts,components/ClaimDetail.tsx,components/ClaimEdit.tsx}`, `front/web/src/pages/ClaimDetailPage.tsx`, `front/web/src/platform/api/generated.ts`
  - Tests: `back/api/test/claims.test.ts`, `front/web/test/**`

---

## 1. 심각도별 지적 사항

### Medium (수정 필요 — FAIL 사유)

#### [M1] `transitionClaim`의 `Signature`·`SigningLink` 태그 무효화 누락으로 인한 스테일 서명 표시
- **위치**:
  - `front/web/src/features/claims/api.ts:51-56`
  - `front/web/src/features/claims/components/ClaimDetail.tsx:141, 352-359, 364-369, 382`
  - (DB 근거) `back/db/migrations/0007_m5_claims.sql:339-342`
- **이유**:
  DB 트리거 `claim_after_status`(`0007_m5_claims.sql:339-342`)는 청구 상태가 `'draft'` 또는 `'canceled'`로 전이될 때 기존 `app.signature` 행에 `invalidated_at = now()`를 기록하고, 열린 `app.signature_request`를 `'revoked'`로 변경한다.
  UI에서도 `CANCELABLE` 상태(`ClaimDetail.tsx:141`)에서 청구를 취소할 수 있으므로, 대면 서명을 1건 이상 받은 뒤(또는 서명 링크 발급 상태에서) 청구를 취소하면 DB에서는 해당 서명과 서명 링크가 즉시 무효화된다.
  그러나 `transitionClaim.invalidatesTags`(`api.ts:51-56`)는 `{ type: 'Claim', id: 'LIST' }`와 `{ type: 'Party', id: a.id }`만 무효화하고 `{ type: 'Signature', id: a.id }`·`{ type: 'SigningLink', id: a.id }`를 무효화하지 않는다.
  그 결과 `ClaimDetail`의 `SignaturesPanel`(`ClaimDetail.tsx:352-359, 382`)은 `valid = (sigs.data?.items ?? []).filter((s) => !s.invalidatedAt)`를 재조회하지 못해, 취소 후에도 이미 무효화된 서명을 유효한 `"받은 서명"`(`Badge tone="success"`)으로 계속 표시한다(또한 향후 `-> draft` 복귀 경로에서도 서명·링크가 갱신되지 않음).
- **개선안**:
  `transitionClaim.invalidatesTags`에 `{ type: 'Signature', id: a.id }`, `{ type: 'SigningLink', id: a.id }`를 추가한다. (`409` 등 실패 시 불필요한 재조회를 피하려면 `_r?.status === 'draft' || _r?.status === 'canceled'` 등 성공 결과 기반 조건부 무효화를 권장한다.)

#### [M2] 병렬 실행 시 `front/web/test/claims.test.tsx` 타임아웃 실패 — CI `verify-front` 게이트 취약
- **위치**:
  - `front/web/test/claims.test.tsx` (전역 timeout 설정 부재; 실패 지점 `front/web/test/claims.test.tsx:218`, `:578`, 및 `청구 작성` 테스트)
  - 비교: `front/web/test/claims-sensitive.test.tsx:17-19` (`configure({ asyncUtilTimeout: 15_000 }); vi.setConfig({ testTimeout: 60_000 });`), `front/web/test/claims-pdf.test.tsx:23-24`, `front/web/test/delivery.test.tsx:12-13`
- **이유**:
  이번 diff로 `claims.test.tsx`에 WebCrypto·IndexedDB·폼 상호작용을 포함하는 회귀 테스트 6건이 추가되어 총 17건이 되었으나, `claims-sensitive.test.tsx` 등과 달리 `asyncUtilTimeout` 및 `testTimeout` 상향이 없다.
  실제로 `--no-file-parallelism` 순차 실행(`task-186`)에서도 `청구 작성 > 미성년·교통사고에 따라 ...` 테스트가 `973ms`로 Vitest/Testing Library 기본 `1000ms` 상한에 바짝 붙었고, 기본 병렬 워커 실행에서는 2회 연속 타임아웃으로 실패했다(`task-107` 전체 실행에서 `청구 작성` `5000ms` 초과, `task-147` 7개 파일 병렬 실행에서 `:218` 첨부 / `:578` `SignaturesPanel` `aria-busy="true"` 대기 중 `1000ms` 초과). CI의 `pnpm exec vitest run front/` 병렬 실행에서 플레이키/실패할 위험이 높다.
- **개선안**:
  `front/web/test/claims.test.tsx` 상단에 `configure({ asyncUtilTimeout: 15_000 })` 및 `vi.setConfig({ testTimeout: 60_000 })`를 추가하거나(또는 무거운 테스트 스위트를 분리해 워커 경합을 완화한다).

---

### Low (개선 권장)

#### [L1] `findTemplate(line, version)` 폴백이 구버전 프론트에서 새 버전 민감 필드를 조용히 오처리할 여지
- **위치**: `front/web/src/features/claims/model/templates.ts:43-53`, `front/web/src/features/claims/components/ClaimEdit.tsx:107-108, 120-122`, `front/web/src/features/claims/pdf/flow.ts:99-100`
- **이유**: `findTemplate`은 `version != null`일 때 정확히 일치하는 템플릿이 없으면 `latestTemplateOf(line, templates)`로 폴백한다. 만약 서버에는 신규 템플릿 버전이 배포되었으나 클라이언트가 이전 번들을 실행 중일 때 편집을 허용하면, 다른 버전 스키마 기준으로 `sensitiveValuesOf`·입력 폼이 동작해 해당 버전 전용 민감 필드가 누락되거나 왜곡될 잠재 위험이 있다.
- **개선안**: 상세 라벨 조회(`ClaimDetail`) 외에 편집(`ClaimEdit`)·PDF 생성(`pdf/flow.ts`)에서는 `version != null`인데 exact 매칭이 없을 때 폴백 대신 명시적 안내/새로고침 유도를 검토한다.

#### [L2] `ClaimEdit` 409 복구 중 민감 값 복호화와의 비동기 경합 및 하위 상태 잔류
- **위치**: `front/web/src/features/claims/components/ClaimEdit.tsx:184-196, 267, 399-406`, `front/web/src/features/claims/api.ts:23-30`
- **이유**:
  1. `reload()`(`reloading = true`) 중에는 `inert={busy || reloading}`으로 입력을 막지만, 민감 값 열기(`openSensitive()`, `sensBusy`) 진행 중에는 `inert` 및 `"최신 값 불러오기"` 버튼이 비활성화되지 않아 두 작업이 겹칠 좁은 경합 여지가 있다.
  2. `reload()` 성공 시 `Reentry` 캐시 태그나 `ClaimForm` 내부 상태(`touched`, `customerQ`)는 초기화되지 않는다.
  3. `updateClaim.invalidatesTags`(`api.ts:23-30`)는 409 실패 시에도 인접 태그를 무효화한다(`loadedIdRef`로 열려 있던 `ClaimEdit` 입력·민감 평문은 덮이지 않으나 불필요한 재요청 발생).
- **개선안**: `inert={busy || reloading || sensBusy}` 적용 및 `"최신 값 불러오기"` 버튼 비활성화(중복·경합 차단), 필요 시 `reload()`에서 `Reentry` 태그 무효화 및 폼 UI 상태 초기화를 검토한다.

#### [L3] `SignaturesPanel` 로딩 전 찰나 노출 및 역할 전환 후 `nameEdited` 미초기화
- **위치**: `front/web/src/features/claims/components/ClaimDetail.tsx:352-369, 382`
- **이유**:
  1. `sigs.data` 로딩 완료 전(`undefined`)에는 `valid = []`이므로 첫 사용 가능한 역할(`insured`) 패드가 잠깐 보인 뒤 이미 서명된 역할이면 로딩 완료 시 다음 역할로 전환된다.
  2. 한 역할에서 서명자 이름을 직접 수정해 `nameEdited = true`가 된 뒤 저장 후 다음 역할로 자동 전환되어도 `nameEdited`가 리셋되지 않아 `claim.insuredName` 변경 연동이 멈추고 이전 이름이 남는다.
- **개선안**: `sigs.data === undefined`(로딩 중)일 때 서명 패드 노출/입력을 지연하고, 서명 저장 성공 시 `setNameEdited(false)` 초기화를 검토한다.

---

### Info (참고 사항)

- **ClaimDetail 중복 React key 경고 (기존 이슈)**: `ClaimDetail.tsx:121` `<div key={k}>`에서 `pet` 등 업권 템플릿에 라벨 `'사고 유형'`이 중복될 때 React duplicate key 경고가 발생한다(`claims-sensitive.test.tsx`·`claims-pdf.test.tsx` 실행 stderr에서 관찰).
- **ClaimDetailPage `DeliveryPanel` key 일관성**: `ClaimDetailPage.tsx:5-13`에서 `<ClaimDetail key={id} id={id!} />`는 `key={id}`로 초기화되지만 `<DeliveryPanel claimId={id!} />`에는 `key={id}`가 없다(현재 자체 state가 없어 잔류 버그는 없으나 방어적 일관성을 위해 추가 가능).
- **`devSeed` 시드 상태**: `back/api/src/server.ts:69-74`에서 `if (raw.version < 1) continue;`로 `liability/v0.json`과 `0007_m5_claims.sql:13` `CHECK (version >= 1)` 충돌을 방지한 것은 적절하다. 다만 파일의 `status`와 무관하게 `'published'`로 삽입하므로 추후 `draft` 버전 파일이 추가될 때를 대비해 `raw.status` 존중을 장기적으로 고려할 수 있다.

---

## 2. 반박 점검 항목별 상세 검토 결과

### 1) `templateVersion` 매칭
- **`loadClaim` 조인 성능/정합성 (`back/api/src/modules/claims/routes.ts:171-175`)**: `app.claim.id` 단건 PK 조회 후 NOT NULL FK `c.template_id = t.id`(`ref.claim_template` PK) 1:1 조인이며, `updateClaim`(`routes.ts:402-404, 428`)도 `cur.templateId` 스키마 검증 후 `loadClaim`을 반환한다. 성능·정합성 문제 없음.
- **`devSeed` (`back/api/src/server.ts:69-74`)**: `version < 1` 스킵으로 `v0.json` 시드 시 `CHECK (version >= 1)` 실패를 정확히 차단.
- **`findTemplate(line, version)` (`templates.ts:29, 34-53`)**: 문자열 정렬 대신 `a.template.version - b.template.version` 숫자 정렬로 수정했고, `version != null` exact 우선 후 `latestTemplateOf` 폴백 적용. `ClaimEdit`(`120-122`), `ClaimDetail`(`56-59`), `pdf/flow`(`99-100`) 모두 `findTemplate(line, templateVersion)`으로 일관됨(단, 미배포 버전 폴백에 대한 `L1` 참고).

### 2) `ClaimEdit` 409 `version_conflict` 복구 및 민감 값 안전성
- **백그라운드 재조회 시 평문·입력 보호**: `loadedIdRef`(`ClaimEdit.tsx:77, 113-118`)로 동일 `id`에 대해 초기 1회만 `applyClaim(c, false)`를 실행하고, `applyClaim(..., false)`(`106-111`) 역시 `sensitiveValuesOf(t, cur)`를 병합해 이미 열어 둔 민감 평문과 `sensOriginal`을 유지한다. 따라서 백그라운드 `getClaim` 재조회가 일어나도 사용자 입력, 열려 있는 민감 평문, `baseClaim.version`이 덮이지 않는다.
- **409 `version_conflict` 감지 및 `"최신 값 불러오기"` 데이터 안전성**:
  - `submit()`(`228, 243`)은 `base = baseClaim ?? existing.data`의 `version`을 전송하므로 타인이 먼저 수정해 버전이 올라간 상태에서도 409를 정상 수신하고 `conflict = true`(`216`)를 띄운다.
  - `"최신 값 불러오기"`(`reload()`, `184-196`)는 `fresh = await existing.refetch().unwrap()` 성공 후 `applyClaim(fresh, true)`를 호출한다:
    - `fresh.hasSensitiveValues === true`인 경우: `setValues(c.values)`로 이전 민감 평문을 지우고 `setSensOriginal(null)`로 민감 영역을 **잠금 상태**로 되돌린다. 따라서 사용자가 민감 항목을 다시 열지(복호화하지) 않고 비민감 항목만 수정해 저장하더라도 `valuesEnc`가 전송되지 않아 서버에 저장된 타인의 최신 민감 암호문을 덮어쓰거나 삭제하지 않는다.
    - `fresh.hasSensitiveValues === false`인 경우: `setSensOriginal({})`, `setUnreadable(false)`로 재동기화해 즉시 입력 가능한 상태를 유지한다.
    - `refetch().unwrap()`이 실패하면 `applyClaim`과 `setConflict(false)`를 건너뛰어 기존 입력과 충돌 배너를 보존한다.
  - **결론**: 민감 평문 삭제·의도치 않은 덮어쓰기(데이터 유실) 방어가 구조적으로 성립하며, 경미한 경쟁/UI 초기화만 `L2`로 지적.

### 3) 캐시 무효화 & 로컬 상태
- `setClaimTargets`(`api.ts:44-50`), `addAttachment`·`reorderAttachments`·`removeAttachment`(`api.ts:60-72+`): 모두 `Signature`, `SigningLink` 무효화 포함.
- `transitionClaim`(`api.ts:51-56, 132-142`): 409 시 `onQueryStarted`에서 `Claim` 태그 무효화 및 성공 시 `getClaim` 캐시 갱신은 정상이나, **`invalidatesTags`에서 `Signature`·`SigningLink`가 누락되어 `M1` 판정**.
- `ClaimDetailPage` (`key={id}`) 및 `SignaturesPanel` (`effectiveRole`, `nameEdited` 동기화): 핵심 동작 정상, 경미한 UI 엣지 케이스만 `L3`·`Info`로 기록.

### 4) 구조·포맷·테스트·스펙 정합성
- 정적 검사(`lint`, `format:check`, `typecheck`), OpenAPI/docs-api 정합성, `rtk-query-codegen-openapi` 재생성 일치(타입·엔드포인트 차이 0건) 모두 통과.
- 백엔드 및 docs-api 테스트 전부 통과.
- 프론트 테스트는 단독/순차 실행(`--no-file-parallelism`)에서는 통과하나, 병렬 실행 시 `claims.test.tsx` 타임아웃 실패가 2회 재현되어 **`M2` 판정**.

---

## 3. 검증 실행 내역 (실측 결과)

| 검증 항목 | 실행 조건 / Task | 결과 | 비고 |
|---|---|---|---|
| `pnpm lint && pnpm format:check && pnpm typecheck` | `task-106` | **PASS** (`exit 0`) | `eslint .`, `prettier --check .`, 9/10 workspace `typecheck` 전부 통과 |
| OpenAPI ↔ `generated.ts` 코드젠 비교 | `/tmp` 임시 비교 후 삭제 | **일치** | 타입·엔드포인트 차이 0건 (`.prettierrc.json` 위치 차이로 인한 줄바꿈만 상이) |
| `docs/api/claims.md` · `openapi.json` · `generated.ts` 점검 | 정적 검색 및 `openapi.test.ts`·`docs-api-check` | **일치** | `ClaimOut` 응답 스키마 `templateVersion` 누락 없음 |
| 백엔드 + docs-api 테스트 (`claims.test.ts`, `claim-files.test.ts`, `claim-parties.test.ts`, `signing.test.ts`, `delivery.test.ts`, `openapi.test.ts`, `tooling/docs-api-check`) | `task-149` | **PASS** (`7/7 files, 51/51 tests`) | `claims.test.ts` 11/11, `openapi.test.ts` 5/5, `docs-api.test.mjs` 8/8 |
| 전체 Vitest 병렬 실행 (`tooling/ front/ back/api/test/claims.test.ts back/api/test/openapi.test.ts`) | `task-107` | **FAIL** (`exit 1`, `45 passed \| 1 failed \| 2 skipped (48 files)`, `582 passed \| 1 failed \| 3 skipped (586 tests)`, `1 unhandled error`) | `claims.test.tsx > 청구 작성` `5000ms` 타임아웃, `claims-pdf.test.tsx` 워커 시작 타임아웃 |
| 프론트 청구 7개 파일 병렬 실행 (`claims.test.tsx` 외 6개) | `task-147` | **FAIL** (`exit 1`, `6/7 files`, `81/83 tests`) | `claims.test.tsx:218`(첨부) 및 `:578`(`SignaturesPanel`)에서 `1000ms` 타임아웃 |
| `front/web/test/claims.test.tsx` 단독 실행 | `task-161` | **PASS** (`1/1 file, 17/17 tests`, `47.92s`) | 단독 실행 시 통과 |
| 프론트 청구 7개 파일 순차 실행 (`--no-file-parallelism`) | `task-186` | **PASS** (`7/7 files, 83/83 tests`, `221.33s`) | 순차 실행에서도 `claims.test.tsx > 청구 작성`이 `973ms` 소요 |

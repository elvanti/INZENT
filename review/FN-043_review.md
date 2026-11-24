# FN-043(청구 당사자 1단계, 비민감) 독립 반박 검토

- 검토 기준: `main`(`6b9a848`) 대비 `git diff main` (`84fa63e` + 워킹 트리 미커밋 수정분 포함)
- 참조 문서: `AGENTS.md` §6·§8·§11, `ARCHITECTURE.md` §0·§4·§5·§7, `back/db/migrations/0007_m5_claims.sql`, `back/db/migrations/0024_m9_claim_content_signature_invalidation.sql`, `docs/api/claims.md`
- 최종 판정: **1차 FAIL** → **범위 재검토 PASS** (H1~H3, M1~M3, L1~L3, L5 해소 확인. 잔여 Low/Info만 존재)

---

## 1. 영역별 판정 요약

| 검토 영역 | 판정 | 핵심 근거 |
|---|---|---|
| 1. 보안·권한·격리 (RLS/RBAC) | **PASS** (보강 권고 `L4`·`L5`) | `requireAccess`+`requireTenant`+`db.tenant`(`bz_app`), `owner_visible`/`owner_writable` 기반 `editable`·403/404 분리, 신규 고객 연결 시 `owner_user_id`·`deleted_at IS NULL` 검증 + 0007 RLS 이중 차단, `rrn_front6`/`rrn_back1`/13자리 비노출, 3개 엔드포인트 `Cache-Control: no-store`, `SENSITIVE_ENDPOINTS`(`keepUnusedDataFor: 0`) 등록 확인. |
| 2. 서명 무효화·동시성 (0024) | **FAIL** (`H2`, `M3`) | 백엔드 `FOR NO KEY UPDATE` 잠금 순서 및 `samePerson` 생략(무변경 유지·변경 시 무효화/링크 회수), `revision` 409 감지는 정상. 그러나 프론트 `PartiesPanel`이 `409 claim_locked` 시 즉시 `onRefresh()`를 실행해 `editable: false`로 바뀌며 **오류 메시지와 사용자 입력 폼을 즉시 언마운트**시키는 결함(`H2`) 및 `editing` 상태 잔류(`M3`) 존재. |
| 3. 데이터 정합성·예외 | **FAIL** (`H3`, `M2`) | `\u0000`·`phone` 정규화·중복/없는 역할·고리 차단, 미성년 맥락(`insuredBirthDate` 부재 시 `guardian_mode` 복원), 고객 교체/해제 시 행 재생성(`drop`+`insert`)으로 옛 `rrn_front6`/`rrn_back1` 제거는 정상. 그러나 **`life` 업권 2단 `sameAsRole`(`claimant`→`beneficiary`→`insured`)**을 UI가 차단·안내하지 않아 저장 시 400 실패(`H3`), 클라이언트 검증 부재 및 `400 validation_failed` 상세 사유 소실·`prefill` 장문 길이 초과(`M2`) 존재. |
| 4. 프론트엔드·접근성·구조·게이트 | **FAIL** (`H1`, `M1`, `L1`~`L3`) | 프론트 feature 격리(A1/A4), 360px 모바일 CSS(`.partyFieldset { min-width: 0 }`, `.partyActions` `flex-wrap`, `.dl dd { overflow-wrap: anywhere }`), `<fieldset>`/`<legend>`·`inert={busy}`는 양호. 그러나 **`pnpm format:check` 실패(`H1`: `back/api/openapi.json`)**로 필수 CI/pre-push 게이트 통과 불가, `claim-parties` 백엔드 모듈의 `ARCHITECTURE.md` 구조 미준수(`M1`) 존재. |

---

## 2. 검증 실행 내역 (실제 실행 결과)

| 명령 | 결과 | 비고 |
|---|---|---|
| `pnpm eslint .` | **PASS** (exit 0) | 경계 lint 포함 통과 (`app.ts`는 `legacy-allowlist.mjs` 면제 상태) |
| `pnpm -r typecheck` | **PASS** (exit 0) | 9/10 워크스페이스 프로젝트 통과 (`@bozone/api`, `@bozone/web` 포함) |
| `pnpm format:check` | **FAIL** (exit 1) | `[warn] back/api/openapi.json` (미포맷팅) |
| `pnpm prettier --check <변경파일들>` | **FAIL** (exit 1) | `back/api/openapi.json`만 실패, 나머지 TS/TSX/CSS 변경 파일 9개 통과 |
| `pnpm vitest run back/api/test/claim-parties.test.ts front/web/test/features/claim-parties.test.tsx` | **PASS** (2 files, 10/10 tests) | 백엔드 7건, 프론트 3건 |
| `pnpm vitest run tooling/docs-api-check tooling/eslint/boundaries.test.mjs front/web/test/features/auth-security-org-sign.test.ts front/web/test/claims-pdf.test.tsx back/api/test/openapi.test.ts` | **PASS** (5 files, 121/121 tests) | OpenAPI 스냅숏 내용, `docs/api` 드리프트, 경계 규칙, 웹 PDF/보안 테스트 통과 |
| `pnpm vitest run back/db/test/m9-claim-content.test.ts back/api/test/claims.test.ts back/api/test/claim-files.test.ts` | **PASS** (3 files, 37/37 tests) | 0024 DB 트리거 22건, `claims` 10건, `claim-files` 5건 통과 |

---

## 3. 심각도별 지적 사항

### High

#### H1. `pnpm format:check` 실패 — `back/api/openapi.json` Prettier 미준수
- **위치**: `back/api/openapi.json`, `back/api/package.json:10`
- **이유**: `pnpm format:check` 실행 시 `back/api/openapi.json`에서 포맷 불일치로 실패한다(exit code 1). `AGENTS.md` §6.1 및 `.githooks/pre-push`는 `pnpm lint`·`pnpm format:check`·`pnpm typecheck`·`pnpm test` 통과를 push 필수 조건으로 요구하므로 현재 상태로는 push 게이트를 통과할 수 없다. (`back/api/package.json:10`의 `openapi:write` 스크립트가 `front/web/package.json:11`의 `codegen`과 달리 `prettier --write`를 호출하지 않아 발생한 것으로 보임.)
- **개선안**: `pnpm prettier --write back/api/openapi.json`으로 스냅숏 서식을 맞춘 뒤 `pnpm format:check` 재통과를 확인한다. (`openapi:write` 스크립트에도 `prettier --write` 연계 권장.)

#### H2. `409 claim_locked` 발생 시 오류 메시지·사용자 입력이 즉시 증발함
- **위치**: `front/web/src/features/claims/components/PartiesPanel.tsx:40`, `:160-163`
- **이유**: `PartiesForm`의 `save` catch 블록(`160-163`줄)은 모든 `409` 응답에 대해 `setConflict(true)`와 동시에 `void onRefresh().catch(() => {})`를 호출한다.
  - 다른 탭·고객 비대면 서명 제출 등으로 청구가 `draft`에서 벗어난 상태에서 저장을 누르면 서버가 `409 claim_locked`("작성 중(draft) 상태에서만 수정할 수 있습니다.")를 반환한다.
  - 백그라운드 `onRefresh()`가 `editable: false`를 받아오는 즉시 `PartiesPanel`의 `canEdit`(`32`줄)이 `false`가 되고, `editing && canEdit`(`40`줄)에 의해 **`PartiesForm`이 통째로 언마운트**된다.
  - 결과적으로 사용자는 `409` 오류 메시지도, 왜 저장에 실패했는지도 보지 못한 채 입력 중이던 내용을 즉시 잃는다. (반면 `onRefresh()`가 네트워크 오류로 실패하면 `claim_locked` 상태인데도 `"최신 값 불러오기"` 버튼이 노출된다.)
- **개선안**:
  - `info.code === 'claim_locked'`(또는 `info.status === 409` 중 잠금 오류)일 때는 백그라운드로 폼을 즉시 닫지 말고: (a) 폼 상단/하단 또는 `PartiesPanel` 수준 상태(토스트/`Notice`)로 `"청구 상태가 바뀌어 더 이상 수정할 수 없습니다."`를 명시적으로 남긴 뒤 `onDone()`·refetch하거나, (b) `version_conflict`일 때만 `conflict = true`로 `"최신 값 불러오기"` 복구 경로를 연다(`version_conflict` 때도 `reload()`가 이미 `onRefresh()`를 호출하므로 `catch`에서의 이중 `onRefresh()`는 불필요함).

#### H3. `life` 업권 2단 `sameAsRole`(`claimant` → `beneficiary` → `insured`) UI 미제어 및 저장 400 충돌
- **위치**: `data/claim-templates/life/v2.json:211,249`, `front/web/src/features/claims/components/PartiesPanel.tsx:186-204`, `back/api/src/modules/claim-parties/routes.ts:172-175`
- **이유**:
  - `life` 템플릿(`v1.json:42,48`, `v2.json:211,249`)은 `beneficiary`에 `same_as: ["insured"]`, `claimant`에 `same_as: ["insured", "beneficiary"]`를 허용한다.
  - 서버 `checkAgainstTemplate`(`routes.ts:174`)은 `if (!target || target.sameAsRole)`로 연쇄 참조("동일의 동일")를 400 `invalid_party`로 차단한다.
  - 그러나 `PartiesPanel.tsx:186-204`의 `Select`는 `beneficiary`가 이미 `"피보험자와(과) 동일"`(`sameAsRole: 'insured'`)로 선택된 상태에서도(심지어 `"고객 정보로 빈 칸 채우기"` 클릭 시 `beneficiary`가 `sameAsRole: 'insured'`로 자동 채워짐), `claimant`의 선택지에 `"수익자와(과) 동일"`을 아무 제약·안내 없이 그대로 노출한다.
  - 사용자가 이를 선택해 저장하면 서버에서 `400` `"청구자이(가) 가리키는 역할의 정보가 없습니다."` 오류가 발생해 저장이 거부된다. 피보험자 등 참조 대상이 비어 있을 때 `"○○와(과) 동일"`을 고른 경우도 마찬가지다.
- **개선안**:
  - `PartiesPanel`의 `sameAs` 옵션 생성 시, 이미 `sameAsRole`이 설정되어 있거나 입력값이 비어 있는 역할은 비활성(`disabled: true`) 및 사유 표시(예: `수익자와(과) 동일 (직접 입력 시 선택 가능)`)하거나, 선택 시 실제 원본 역할(`insured`)로 해석하거나 연쇄 불가 안내를 표시한다. 또한 저장 전 클라이언트에서 참조 대상의 직접 입력 여부를 검사해 명확한 필드 오류를 보여 준다.

---

### Medium

#### M1. `ARCHITECTURE.md` 백엔드 모듈 구조 규약 미준수 (`claim-parties/routes.ts` 단일 파일)
- **위치**: `back/api/src/modules/claim-parties/routes.ts`, `back/api/src/app.ts:18`
- **이유**: `AGENTS.md` §11과 `ARCHITECTURE.md` §0(`17`줄)·§4.1(`122`줄)·§4.2 A1·§7(`218`줄)에 따르면 새로 작성하는 백엔드 API 모듈은 `index.ts`·`routes.ts`·`schemas.ts`·`repo.ts` 구조를 갖추고 모듈 밖에서는 `index.ts`로만 import해야 한다. 현재 `claim-parties`는 `routes.ts` 단일 파일에 zod 스키마·SQL·비즈니스 검증·라우트를 모두 두었으며, `app.ts:18`이 `./modules/claim-parties/routes.js` 내부 파일을 직접 import한다. (`app.ts`가 `tooling/eslint/legacy-allowlist.mjs:9`에 기존 위반 면제로 등록되어 `eslint`가 통과했을 뿐, 최근 신설된 `delivery`·`key-loss` 모듈과 달리 새 코드 규약을 따르지 않았다.)
- **개선안**: `tooling/templates/back-module/` 기준(`service.ts` 제외 작은 모듈 규약)에 따라 `index.ts`·`schemas.ts`·`repo.ts`·`routes.ts`로 분리하고 `app.ts`는 `./modules/claim-parties`에서 import한다.

#### M2. 클라이언트 검증 부재·`validation_failed` 메시지 소실 및 `prefill` 장문 길이 상한 불일치
- **위치**: `front/web/src/features/claims/components/PartiesPanel.tsx:149-165,208-216`, `front/web/src/platform/api/errors.ts:17-18`, `back/api/src/errors.ts:47-68`, `back/api/src/modules/claim-parties/routes.ts:36-54`
- **이유**:
  1. `PartiesPanel`에는 `phone` 형식(숫자 8~12자리), 직접 입력 시 `name` 필수, `sameAsRole` 대상 존재 여부에 대한 클라이언트 검증이 없다.
  2. 사용자가 잘못된 전화번호(`010-123` 등)를 입력하고 저장하면 백엔드 Zod 검증 실패가 `errors.ts:47-68`에서 `400 validation_failed`(`message: "요청 형식이 올바르지 않습니다."`, `issues: [{ path, code }]`)로 변환된다. 이때 `routes.ts:47`의 `'전화번호는 숫자 8~12자리입니다.'` 문구는 버려지며, 프론트 `errorOf`(`errors.ts:17-18`)는 `issues`를 읽지 않는다. 따라서 화면에는 어느 역할의 어떤 칸이 잘못됐는지 전혀 알 수 없는 일반 오류만 뜬다.
  3. `packages/shared/src/customers/validate.ts` 및 `app.customer`는 `homeAddress`·`homeAddressDetail`·`jobText`·`workplaceName` 길이를 제한하지 않는다. 고객 DB에 긴 주소(>300자)나 직업(>100자)이 들어 있으면 `prefillClaimParties`는 이를 그대로 내려주지만, 그대로 저장하려 하면 `PartyIn`의 `.max(300)` / `.max(100)`에서 `400 validation_failed`로 거부된다.
- **개선안**:
  - `front/web/src/features/claims/model/parties.ts`에 `phone`·`name`·`sameAsRole`·길이 클라이언트 검증(필드별 오류 매핑)을 추가해 `<TextField error={...} />`에 표시한다.
  - `prefillClaimParties` 또는 `validateCustomerInput`에서 길이 상한 정합성을 맞춘다(최소 `prefill`에서 초과 시 자르거나 경고, 이상적으로는 고객 입력 스키마와 길이 상한 일치).

#### M3. `PartiesPanel`의 `editing` 상태가 `canEdit === false` 전환 시 초기화되지 않음
- **위치**: `front/web/src/features/claims/components/PartiesPanel.tsx:29,32,40`
- **이유**: `editing` 상태는 `당사자 입력·수정` 클릭 시 `true`가 되지만, `canEdit`이 외부 상태 변화(`claimStatus !== 'draft'` 또는 `d.editable === false`)로 `false`가 되어 폼이 숨겨질 때 `false`로 리셋되지 않는다. 같은 페이지 인스턴스 내에서 상태가 `draft`로 돌아오거나 refetch 타이밍이 겹치면 사용자가 수정 버튼을 누르지 않았는데도 편집 폼이 다시 열릴 수 있다.
- **개선안**: `canEdit`이 `false`면 `editing`도 초기화하거나, `editing` 상태를 `const showForm = editing && canEdit`에만 의존시키지 말고 `useEffect` 또는 렌더 중 상태 정리(`if (editing && !canEdit) setEditing(false)`)로 닫는다.

---

### Low

#### L1. `docs/api/claims.md` 당사자 API 응답 스키마·제약 누락
- **위치**: `docs/api/claims.md:357-432`
- **이유**: `claims.md`의 다른 엔드포인트(`getClaim`, `listAttachments` 등)와 달리 `listClaimParties`, `prefillClaimParties`, `setClaimParties` 절에 `**응답**` 본문 스키마가 빠져 있고, `setClaimParties` 요청 본문의 필드 길이 상한(`name` 100, `phone` 30 및 숫자 8~12자리, `relationCode` 20, `jobText`/`workplace` 100, `address` 300, `revision` 64)이 문서화되지 않았다.
- **개선안**: 3개 절에 `200` 응답 스키마와 필드 제약을 추가한다.

#### L2. `PartiesPanel` 초기 로딩·오류 접근성 및 `prefill` 경고 유지
- **위치**: `front/web/src/features/claims/components/PartiesPanel.tsx:31,185`
- **이유**:
  1. `31`줄에서 `!d`이고 로딩 중일 때 `null`을 반환해 로딩 상태(`<p role="status">`)가 보이지 않는다(`ClaimDetail.tsx:61`과 불일치).
  2. `31`줄 초기 조회 오류 `<Notice tone="danger">`에 `role="alert"`가 없고 섹션 제목(`<h2>청구 당사자</h2>`)도 빠진다.
  3. `185`줄 `prefill`로 채워진 역할별 `notices`가 이후 사용자가 해당 역할을 직접 채우거나 `"동일"`을 선택해도 그대로 남는다.
- **개선안**: `<section>`과 `<h2>`는 유지한 채 로딩 중 `<p role="status">불러오는 중…</p>`과 `role="alert"` 오류 배너를 렌더하고, 해당 역할 입력이 채워지면 `notices`에서 제거한다.

#### L3. UI 선택지 중복·업권별 라벨·조사 처리
- **위치**: `front/web/src/features/claims/components/PartiesPanel.tsx:187-216`, `front/ui/src/Select.tsx:54`, `back/api/src/modules/claim-parties/routes.ts:171,175,178`
- **이유**:
  1. `Select.tsx:54`가 항상 `<option value="">선택</option>`을 출력하므로 `PartiesPanel.tsx:190`의 `{ value: 'own', label: '직접 입력' }`과 합쳐져 `"선택"`과 `"직접 입력"` 두 항목이 나란히 보인다.
  2. `pet` 업권의 `vet`(수의사) 역할에도 `"수의사 피보험자와의 관계"` 입력란이 일괄 노출된다.
  3. 백엔드 에러 문구 `${r.label}은(는)`, `${r.label}이(가)`는 받침 유무와 무관하게 `"청구자이(가)"`처럼 부자연스럽게 조합된다.
- **개선안**: `Select`에 빈 placeholder 숨김 옵션을 두거나 `value=""`를 `"직접 입력"`으로 매핑하고, `vet` 등 비가족 역할에는 관계 입력란 노출 여부를 조정하며, 에러 문구를 자연스러운 한국어로 정리한다.

#### L4. API 직접 호출 시 `customerId` 유지 + `name` 변경에 대한 행 재생성 미적용
- **위치**: `back/api/src/modules/claim-parties/routes.ts:348-358`, `front/web/src/features/claims/model/parties.ts:44-48`
- **이유**: 프론트는 `editText`(`parties.ts:47`)에서 `name`을 바꾸면 `customerId: null`로 끊지만, 백엔드 `keep` 조건(`routes.ts:348-352`)은 `b.customerId === p.customerId`일 때 `(p.customerId || b.name === p.name)`으로 `b.name` 비교를 생략한다. 따라서 API를 직접 호출해 기존 `customerId`를 유지한 채 `name`만 완전히 다른 이름으로 바꿔 보내도 행이 재생성되지 않고 기존 고객의 `rrn_front6`·`rrn_back1`이 남는다(고객이 이후 삭제된 경우 포함).
- **개선안**: 개명·표기 보정을 허용하려는 의도라면 주석·스펙에 명시하고, 2단계(`rrn_enc` 연동) 진입 전까지 고객 연결 행의 이름 변경 시 고객 레코드명과 불일치하면 `customerId` 해제를 요구하거나 행을 재생성할지 정책을 확정한다.

#### L5. 회귀 테스트 커버리지 공백
- **위치**: `back/api/test/claim-parties.test.ts`, `front/web/test/features/claim-parties.test.tsx`
- **이유**:
  - 백엔드 테스트에 `admin`, 배정/미배정 `assistant`, 같은 조직 다른 `planner` 권한별 시나리오, `GET /claims/:id/parties`의 `Cache-Control: no-store` 단언, 하이픈이 섞인 전화번호(`010-1111-2222` vs `01011112222`)·공백 문자열(`""` vs `null`) 재저장 시 서명 유지 검증, `life`·`pet`·`liability` 3개 업권 시나리오가 없다.
  - 프론트 테스트에 `409 claim_locked` 시나리오, `listClaimParties` 실패/로딩 상태, `inert={busy}` 동작, `sameAsRole` 전환 시 기존 입력값 초기화 검증이 없다.
- **개선안**: 위 경계 케이스들을 단위·통합 테스트로 추가한다.

---

### Info

#### I1. 저장 전 서명 무효·링크 회수 확인 다이얼로그 없음
- **위치**: `front/web/src/features/claims/components/PartiesPanel.tsx:149-171`, `front/web/src/features/claims/components/ClaimEdit.tsx:219-225`
- **이유**: `ClaimEdit`은 내용 변경 저장 전 `claimSaveImpact`로 실제 서명/링크 수를 조회해 확인 다이얼로그를 띄우는 반면, `PartiesPanel`은 상단 `<Notice tone="info">` 고지만 두고 즉시 저장한다. 이미 서명이 완료된 `draft` 청구(대면 서명 일부 완료 등)에서 실수로 당사자를 수정·저장해 서명이 무효화될 수 있으므로, 1단계에서 상단 안내만으로 충분한지 또는 2단계에서 `claimSaveImpact` 확인 다이얼로그를 맞출지 제품 확인이 필요하다.

#### I2. `409 version_conflict` 시 `onRefresh()` 이중 호출
- **위치**: `front/web/src/features/claims/components/PartiesPanel.tsx:116,162`
- **이유**: `save`의 `catch`에서 `void onRefresh()`를 호출한 뒤 사용자가 `"최신 값 불러오기"`(`reload`)를 누르면 `onRefresh()`를 다시 호출한다. `H2` 개선 시 `version_conflict`에서는 `reload()` 시점에만 `onRefresh()`를 부르도록 정리할 수 있다.


---

## 4. 범위 재검토 (`coder` 수정 반영분)

판정: **PASS**. 1차 검토의 차단 사유 `H1`~`H3`·`M1`~`M3` 및 `L1`~`L3`·`L5` 반영을 모두 확인했고 신규 차단 결함은 없다.

### 4.1 1차 지적 해결 확인

| 항목 | 판정 | 근거 |
|---|---|---|
| **H1** `openapi.json` 포맷 | **해결** | `pnpm format:check` 실행 결과 `All matched files use Prettier code style!` 통과(exit 0). (`back/api/package.json`의 `openapi:write` 스크립트 개선 여부는 후속 참고.) |
| **H2** `409 claim_locked` 폼 증발 | **해결** | `PartiesPanel.tsx:36,39,59,63-70,165-175,213-216,225,279-299`: `locked` 상태로 폼 언마운트를 막고(`editing && (canEdit || locked)`), `claim_locked`는 `onLock()`, `version_conflict`는 `setConflict(true)`로 분기. 오류 `<Notice role="alert">`와 `닫기`(`closeLocked`) 버튼 표시, `저장`·`자동 채움` 비활성화(`disabled={busy || locked}`), `.noticeAction` 분리 확인. `api.ts:32-38` `setClaimParties.invalidatesTags`가 409 시 1회 배경 refetch를 발생시켜도 `locked`와 `useState(initial)`로 입력·오류가 보존됨을 코드·테스트(`claim-parties.test.tsx:197-220`)로 확인. |
| **H3** `life` 연쇄 `sameAsRole` | **해결** | `PartiesPanel.tsx:233-238`: 다른 역할과 동일(`sameAsRole`)로 지정된 대상은 `Select` 선택지에서 제외(현재 선택된 값 `p.sameAsRole === s`는 제어 컴포넌트 정합성을 위해 유지). `parties.ts:71-93`: `validateParties`가 연쇄 참조·빈 대상 참조를 저장 전 차단. 백엔드(`claim-parties.test.ts:247-266`)·프론트(`claim-parties.test.tsx:144-162`) 테스트 검증 완료. |
| **M1** 백엔드 모듈 구조 | **해결** | `back/api/src/modules/claim-parties/{index,schemas,repo,routes}.ts`로 분리(`ARCHITECTURE.md` §0·§4.1·§4.2 A1 작은 모듈 규약 준수). `back/api/src/app.ts:18`이 `./modules/claim-parties/index.js` 공개 면만 import. |
| **M2** 클라이언트 검증·길이 상한 | **해결** | `parties.ts:15-31,71-124`: `PARTY_FIELD_MAX`·`validateParties`로 이름·`\u0000`·길이·전화번호(문자·8~12자리) 사전 검증 및 역할별 구체적 오류 표시. `schemas.ts:14-21,159-178`: `PARTY_LIMITS`·`clipPrefillDraft`로 `prefillClaimParties` 장문 필드를 상한 내로 보정(`claim-parties.test.ts:133-150` 검증). |
| **M3** `canEdit` 리셋 | **해결** | `PartiesPanel.tsx:39`: `if (editing && !canEdit && !locked) setEditing(false);`로 외부 상태 변경 시 `editing` 초기화(`claim-parties.test.tsx:222-243` 검증). |
| **L1** `docs/api/claims.md` 보완 | **해결** | `docs/api/claims.md:357-513`: `listClaimParties`·`prefillClaimParties`·`setClaimParties` 3개 절에 `200` 응답 스키마, `Cache-Control: no-store`, 요청 필드 길이/전화번호 제약 추가. |
| **L2** 로딩·오류 접근성·`notices` | **해결** | `PartiesPanel.tsx:45-58`: `<section>`·`<h2>` 유지 상태에서 로딩 시 `<p role="status">불러오는 중…</p>`, 초기 오류 시 `<Notice role="alert" tone="danger">`. `148`줄 역할 수정 시 해당 역할 `notices` 제거(`claim-parties.test.tsx:132-133,245-250` 검증). |
| **L3** `Select` 중복·`vet`/`insured` 라벨 | **해결** | `PartiesPanel.tsx:29-30,232,249`: `placeholder="직접 입력"`, `value={p.sameAsRole ?? ''}`로 `"선택"` 중복 제거, `pet` `vet`의 `relationCode` 숨김, `insured`는 `'피보험자 관계'`로 정리. |
| **L5** 회귀 테스트 보강 | **해결** | `claim-parties.test.ts`(8건)에 `admin`·미배정 `assistant`, `GET /parties` `no-store`, 장문 `clipPrefillDraft`, 하이픈/공백 동일성 서명 유지, `life` 연쇄 400 추가. `claim-parties.test.tsx`(7건)에 `validateParties`, `life` 선택지·전화번호 차단, `409 claim_locked`, `canEdit` 리셋, 초기 오류 `heading`+`alert` 추가. |

### 4.2 잔여 참고 사항 (차단 아님)

- **L3(일부)·L4·L5(일부)·I1·I2 유지**:
  - `schemas.ts:148,152`의 `"은(는)"`/`"이(가)"` 조사 조합(`L3`), `routes.ts:185-196`의 API 직접 호출 시 `customerId` 유지 + `name` 변경 `keep` 분기(`L4` — 2단계 `rrn_enc` 연동 전 정책 확인 대상), 배정 `assistant`·`pet`/`liability` 전용 API 통합 테스트(`L5`), 저장 전 서명 무효 확인 다이얼로그 부재(`I1`)는 1단계 비민감 범위 차단 사유가 아님.
  - `api.ts:32-38` `setClaimParties.invalidatesTags`가 409 시에도 발동해 `version_conflict` 때 배경 1회 + `최신 값 불러오기` 클릭 1회가 실행되나(`I2`), `PartiesForm` 상태(`base`·`items`)를 덮지 않아 기능상 문제 없음(후속으로 `invalidatesTags`를 성공 시에만 실행하도록 다듬을 수 있음).

### 4.3 재검토 검증 실행 내역

| 명령 | 결과 | 비고 |
|---|---|---|
| `pnpm lint` | **PASS** (exit 0) | 경계 규칙 포함 통과 |
| `pnpm -r typecheck` | **PASS** (exit 0) | 9/10 워크스페이스 프로젝트 통과 |
| `pnpm format:check` | **PASS** (exit 0) | `All matched files use Prettier code style!` |
| `pnpm vitest run back/api/test/claim-parties.test.ts front/web/test/features/claim-parties.test.tsx tooling/docs-api-check tooling/eslint/boundaries.test.mjs back/api/test/openapi.test.ts` | **PASS** (5 files, 115/115 tests) | `claim-parties.test.ts` 8/8, `claim-parties.test.tsx` 7/7, `openapi.test.ts` 5/5, `docs-api.test.mjs` 8/8, `boundaries.test.mjs` 87/87 |

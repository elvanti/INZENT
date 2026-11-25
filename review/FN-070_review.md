# 코드 리뷰 보고서: FN-070 / TASK-083 약관·처리방침·위탁 동의 버전 관리 (`abebb8c`)

- **최종 판정(재검토 `fa8db0c` 후)**: **PASS** — M1·L1~L7 해소, 회귀 없음. 남은 것은 Low/Info(§5)
- 1차 판정(`abebb8c`): FAIL (Medium 1건 — 재동의가 열린 세션에서 강제되지 않음. 나머지는 Low/Info)
- **검토 대상**: `git show abebb8c` (42 files, +1932 / -12)
  - DB: `back/db/migrations/0027_m9_legal_acceptance.sql`, `back/db/test/m9-legal.test.ts`
  - shared: `packages/shared/src/consents/legal.ts`, `packages/shared/src/seed/{schemas,validate}.ts`
  - jobs: `back/jobs/src/tasks/seed-import.ts`, 시드 `data/legal/*/v0.json`
  - API: `back/api/src/modules/legal/**`, `back/api/src/modules/tenants/routes.ts`(`/me.legalPending`), `openapi.json`, `docs/api/{legal,me,README}.md`
  - Web: `front/web/src/features/legal/**`, `app/routes.tsx`, `pages/LegalPage.tsx`, `SignupView.tsx`, `platform/api/auth.ts`
- **참조**: 기능정의서 v1.5 FN-070, `plan/tasks.md` TASK-083(done_when "버전별 동의·재동의"), SPECS.md S07·§대외 표기(line 46·175), `plan/decisions.md`(D-024 대외 표기 근거 line 166), `ARCHITECTURE.md` §4.2·§4.3·§5, `code/TASK-083.md`

---

## 1. 심각도별 지적 사항

### Medium (수정 필요 — FAIL 사유)

#### [M1] 서버가 업무 API에서 동의를 강제하지 않고, 화면 게이트도 열린 세션에서는 재동의를 감지하지 못함 → done_when "재동의"가 실제로는 다음 앱 로드까지 미뤄짐
- **위치**:
  - `back/api/src/modules/legal/routes.ts` 전체(강제 지점 없음), `code/TASK-083.md` "서버 쪽 강제는 화면 게이트 + `/me.legalPending`까지"
  - `front/web/src/app/routes.tsx:69,76` (`s.session.me?.legalPending`)
  - `front/web/src/platform/api/refresh.ts` `refreshSession` — `setAccessToken`만 하고 `/me`를 다시 받지 않음
  - `data/legal/planner_terms/v0.json` 제2조 2항 "동의 전까지 서비스 이용이 제한될 수 있습니다"
- **이유**:
  1. `legalPending`은 `session.me`에만 있고 `me`는 로그인·앱 시작 복원·조직 전환·기기/TOTP 흐름(`setSession`)에서만 갱신된다. access 갱신(`refreshSession`)은 토큰만 바꾼다. 따라서 **탭을 열어 둔 사용자에게 `requiresReconsent: true` 개정판이 시행돼도 새로고침/재로그인 전까지 게이트가 뜨지 않고**, 서버도 막지 않으므로 고객 개인정보 등록·청구 등 업무가 계속된다. 이는 TASK-083 done_when("버전별 동의·재동의")의 재동의 부분이 '다음 앱 로드 시'로만 보장된다는 뜻이다.
  2. `processing_entrustment`(처리 위탁)는 운영사가 설계사 대신 고객 개인정보를 처리하는 근거 문서다(SPECS 46행 "배포 전 필수"). 화면만 막는 구조에서는 API 직접 호출·오래 열린 탭·구버전 번들이 위탁 동의 없이 고객 PII를 생성할 수 있다. 약관 본문이 "동의 전까지 서비스 이용이 제한될 수 있습니다"라고 고지하는 것과도 실제 동작이 어긋난다.
  3. 반대로 강제 비용은 작다: 테넌트 업무 API는 이미 `requireTenant`(`plugins/tenant.ts`) 한 지점을 지난다.
- **개선안(권장, 최소 구현)**:
  - 서버: `requireTenant`(또는 같은 위치의 preHandler)에서 `myLegalStatus(tx, sub, now).pending`이면 `403 legal_pending`. 예외는 자연히 `requireTenant`를 거치지 않는 `/me`, `/me/legal*`, `/auth/*`, 공개 `/legal/*`, `/sign`뿐이다. 쿼리 2건/요청이 부담이면 문서 목록은 프로세스 메모리 캐시(짧은 TTL)로 충분하다.
  - 웹: `baseQuery`가 `403 legal_pending`을 받으면 `authApi.me()`로 `setSession` → 게이트가 뜬다(루프 없음: 게이트는 `/me/legal*`·공개 API만 호출).
  - 적어도 **배포(FN-072) 전 필수**로 `plan/tasks.md`/결정 로그에 못 박고, 그 전까지 이 커밋을 '부분 완료'로 표기할 것. 현재 메모의 "남은 일: 필요 여부 결정"은 결정 없이 열려 있다.

---

### Low (개선 권장)

#### [L1] `LegalConsentGate.submit`이 렌더 시점의 낡은 access 토큰으로 `/me`를 다시 받음
- **위치**: `front/web/src/features/legal/components/LegalConsentGate.tsx:20,31`
- **이유**: `token`은 렌더 때 `useAppSelector`로 읽은 값이다. `accept` 뮤테이션이 401 → refresh로 토큰을 회전시키면 클로저의 `token`은 이미 무효라 `authApi.me(token)`이 401 → "오류" 표시, 게이트 유지. 두 번째 클릭에선 복구되지만(동의는 멱등) 사용자는 실패로 인식한다. `StepUp.tsx:47`은 `selectSession(store.getState())`로 최신 값을 읽는 선례가 있다.
- **개선안**: `unwrap()` 뒤 최신 토큰을 store에서 읽는다(`useStore().getState().session.accessToken`) 또는 me 재조회를 reauth를 타는 경로로.

#### [L2] 재동의 하한(`floor`)이 '지금 문서까지'로 잘리지 않음
- **위치**: `packages/shared/src/consents/legal.ts:42-43`
- **이유**: 주석은 "재동의가 필요한 가장 늦은 버전(지금 문서까지)"이지만 `ofType`은 시행된 모든 버전(은퇴본·현재보다 늦은 은퇴본 포함)이다. 예: v1(현재, 재동의 불요) 다음 v2(재동의 필요)를 시행했다가 잘못이라 `retired_at`으로 되돌리면 current=v1인데 floor=v2.effectiveAt → v0에 동의했던 사용자가 v1 기준으로는 충족인데도 pending. (`accepted.document.id === current.id` 분기로 v1 동의자는 구제됨.)
- **개선안**: `floor` 계산 대상을 `t(d.effectiveAt) <= t(current.effectiveAt)`로 제한(테스트 1건 추가).

#### [L3] 같은 유형에서 `effectiveAt`이 같거나 버전 순서와 어긋나는 시드를 막지 않음
- **위치**: `packages/shared/src/seed/validate.ts:105-120`, `back/api/src/modules/legal/repo.ts:20`(`order by effective_at desc, version desc`), `status.ts:41`(`>`로 첫 항목 유지)
- **이유**: 동시각 두 버전이면 `currentConsentDocument`가 목록 순서로 고르는데, 정렬 보조키 `version desc`는 text 정렬이라 `v9`가 `v10`보다 앞선다. 또 v2의 시행일이 v1보다 이르면 "새 버전"이 현재가 아니게 된다.
- **개선안**: `validateSeedFiles`에서 유형별 `v<N>` 숫자 오름차순 ↔ `effectiveAt` 엄격 증가를 검사.

#### [L4] 초안 v0(법률 검토 전)이 시드 즉시 '시행'되고 불변 — 검토본 v1이 `requiresReconsent: false`면 초안 동의로 충족됨
- **위치**: `data/legal/*/v0.json`(`effectiveAt: 2026-11-25`, 본문 "※ 이 문서는 초안(v0)이며 법률 검토 전")
- **이유**: 배포 파이프라인이 `seed:import`를 돌리면 검토 전 문구가 곧바로 효력 문서가 되고 고칠 수 없다. 이후 검토본을 `requiresReconsent` 없이 올리면 초안 동의가 검토본 동의로 간주된다.
- **개선안**: 첫 법률 검토본은 반드시 `requiresReconsent: true`로 올린다는 규칙을 `data/legal`(또는 `code/TASK-083.md` 남은 일)에 명시하거나, 시드 검증에 "본문에 '초안' 표식이 있는 버전 다음 버전은 requiresReconsent 필수"를 둔다.

#### [L5] 쓰이지 않는 공개 면·태그(최소 코드 규칙)
- **위치**: `front/web/src/features/legal/index.ts:2,5`(`legalApi`·`SecurityLimitsNotice` 외부 사용처 없음), `features/legal/api.ts:6-9`(`MyLegal` 태그 — `getMyLegal` 훅을 쓰는 화면이 없어 provides/invalidates가 공회전)
- **개선안**: 사용처가 생길 때 추가. 지금은 export·태그 제거(또는 게이트가 `useGetMyLegalQuery`를 실제로 쓰도록 하든지 하나만).

#### [L6] DB 트리거의 '시행 중' 정의가 API의 '현재 문서'보다 넓음
- **위치**: `0027_m9_legal_acceptance.sql:41-51` vs `routes.ts:126-136`
- **이유**: 트리거는 "시행·미은퇴"면 통과시켜, 대체됐지만 은퇴 처리 안 된 구버전(v1 다음 v2 시행, v1 `retired_at` NULL)에도 행을 넣을 수 있다. 현재는 API 선검사가 막고 판정(`floor`)상 무해하지만, 메모의 "API 선검사 + DB 트리거" 이중 보장은 실제로는 한 겹이다.
- **개선안**: 트리거에 "같은 유형에 더 늦게 시행된 미은퇴 문서가 없을 것" 조건을 추가하거나, 메모 문구를 사실대로("DB는 시행·미은퇴만 확인") 고친다.

#### [L7] 테스트 단언이 약함
- **위치**: `back/api/test/legal.test.ts:114,119-123` — `.rejects.toThrow()`만 확인(불변 트리거 P0001·CHECK 23514인지 구분 안 함). 은퇴 문서 동의 거부(트리거 `retired_at <= now()` 분기)는 DB·API 어디에서도 검증 안 됨. 같은 파일의 케이스들이 앞 케이스 상태(동의 행·추가 문서)에 순서 의존.
- **개선안**: `expectPgError(…, 'P0001' | '23514')` 사용, `m9-legal.test.ts`에 은퇴 문서 동의 P0001 1건 추가.

---

### Info (참고)

- **I1 retire↔accept 경합**: 트리거는 트랜잭션 `now()`로 판정하고 문서 행을 잠그지 않는다(FK의 KEY SHARE는 `retired_at` UPDATE와 충돌 안 함). 은퇴 직전 동의가 들어갈 수 있으나 판정상 무해 — 수용 가능.
- **I2 `retired_at` 되돌리기**: 불변 트리거가 `retired_at`을 NULL로 되돌리거나 과거로 소급하는 것도 허용. 소유자 권한 작업이라 실위험 낮음. 필요하면 "NULL → 값" 단방향만 허용.
- **I3 운영자 조회 불가**: `user_legal_acceptance` 정책이 `bz_app`만 대상이고 FORCE RLS라 `bz_operator`/소유자는 분쟁 시 동의 기록을 볼 수 없다. 운영 지원 필요 시 별도 결정.
- **I4 계정 삭제**: `user_id` FK에 CASCADE가 없다. 현재 app_user 삭제 경로가 없어 문제없으나 FN-071(해지·파기) 때 동의 기록 보존/파기 정책을 같이 정할 것.
- **I5 dev 시드·fail-open**: `server.ts` devSeed는 legal을 넣지 않아 로컬에선 게이트가 안 뜬다. 운영에서 `seed:import` 누락 시 문서 0건 → `legalPending=false`(fail-open). 배포 runbook에 seed:import 필수 단계로 기록 권장.
- **I6 게이트 링크**: "새 화면으로 보기"가 같은 탭 이동이라 게이트를 떠난다(뒤로 가기로 복귀 가능, 체크 상태는 사라짐). `target="_blank" rel="noopener"` 고려.
- **I7 `getLegalDocument`**: 단건 조회가 전체 목록을 읽은 뒤 `find` — 문서 수가 작아 무방.
- **I8 상태 문서**: 기능정의서 FN-070 상태 '대기', FN-076의 "operation 99" 표기가 그대로다(기존 관례상 fix 커밋에서 갱신). docs/api 합계 109·`docs-api.test.mjs` 109·openapi 109 operationId는 일치.
- **I9 수기 `Me` 타입**: `platform/api/auth.ts`의 `legalPending?: boolean`(선택)은 생성물(`generated.ts:506` 필수)과 다르다. 기존 수기 `Me` 관례를 따른 것이라 지적만.

---

## 2. 점검 항목별 결과

| 항목 | 결과 |
|---|---|
| RLS·사용자 격리 | `self_read`/`self_insert`(`user_id = app.current_user_id()`), FORCE RLS, INSERT 열 권한 `(user_id, consent_document_id)`만, UPDATE·DELETE 권한 없음 — DB 테스트로 42501 확인. 테넌트가 아닌 사람 단위라 `db.user` 문맥 사용이 타당. **이상 없음** |
| 공개 엔드포인트 노출 | `PLANNER` 조건(3종 + `body_text is not null`)으로 고객용 동의서 제외, 시행 전(미래) 문서는 목록·단건 모두 제외(404). 은퇴본은 '지난 버전' 열람 목적상 공개 — 의도대로. 본인 동의 정보는 공개 경로에 없음. **이상 없음** |
| 해시 CHECK·인코딩 | `sha256(convert_to(body_text,'UTF8'))` ↔ jobs `createHash('sha256').update(body,'utf8')`, 본문 규칙 `legalBodyText`(join '\n') 공유. jobs 테스트로 일치 확인. **이상 없음** |
| 불변성 | 8개 열 튜플 `IS DISTINCT FROM` 비교, 바꿀 수 있는 건 `retired_at`뿐(I2). DELETE는 FK·권한으로 사실상 차단. **이상 없음(I2 참고)** |
| 재동의 판정 | 기본 동작·다중 버전(경미 개정 연쇄, 재동의 후 경미 개정) 테스트 충분. 경계 L2·L3 |
| 시드 멱등 | (type,version) 존재 시 sha·effectiveAt·requiresReconsent 비교, 다르면 실패. 재실행 unchanged 테스트 있음. **이상 없음** |
| 아키텍처 | `tenants/routes.ts` → `../legal/index.js`(A1 준수), 모듈 구조 schemas→repo→routes→index, 테스트 위치 기존 관례(`back/api/test/*.test.ts`, `front/web/test/features/legal/`)와 일치. shared export 추가(`consents/legal`, seed legal 스키마) 정당 |
| openapi·문서 | operationId 109 = docs 합계 = drift 테스트. `not_current` 오류 코드 README 반영 |
| 프론트 게이트 | 루프 없음(게이트는 Outlet 대신 렌더, 네비게이션 없음), 로그아웃 → `clear('logout')` → /login, 동의 후 `/me` 재조회로 해제(L1), not_current 시 문서 재조회. 열린 세션 재동의 미감지는 M1 |
| 최소 코드 | 전반적으로 추측성 추상화 없음. 미사용 export·태그만(L5) |

## 3. 서버 비강제 결정에 대한 의견
**Medium, 배포 전 필수.** 화면 게이트는 UX로는 충분하지만 (a) refresh가 `/me`를 갱신하지 않아 열린 세션의 재동의가 누락되고 (b) 위탁 동의는 고객 PII 처리의 법적 전제이며 (c) 약관 본문이 이용 제한을 고지한다. `requireTenant` 한 곳에 `403 legal_pending`을 거는 최소 구현을 권장한다(M1 개선안). 이번 커밋에서 바로 넣지 않는다면 결정 로그에 "FN-072 배포 전 필수"로 확정 기록할 것.

## 4. 실행 검증 (워크트리 `agent-a72e48ce0f3ea0f47`)
- `pnpm lint`: 통과(exit 0)
- `pnpm format:check`: 통과
- `pnpm typecheck`: 통과(전 패키지)
- `pnpm exec vitest run --no-file-parallelism <대상>`: 10파일 77건 통과(198.9s) — `back/api/test/{legal,openapi,tenants,consents}.test.ts`, `back/db/test/m9-legal.test.ts`, `back/jobs/test/jobs.test.ts`, `packages/shared/test/consents-legal.test.ts`, `front/web/test/features/legal/`, `tooling/docs-api-check/`, `front/web/test/auth.test.tsx`
- 지적(M1·L1)은 테스트로 드러나지 않는 설계/경합 문제다(현 테스트는 모두 통과).

---

## 5. 재검토 (`fa8db0c`, abebb8c 위)

### 5.1 지적별 해소 여부

| 지적 | 결과 | 근거 |
|---|---|---|
| M1 서버 강제·열린 세션 재동의 | **해소** | `back/api/src/plugins/legal.ts` `isLegalPending` + `plugins/tenant.ts` `requireTenant`가 membership 확인 뒤 `403 legal_pending`. `requireTenant` 사용 모듈 14개(customers·claims·claim-*·consents·customer-records·delivery·devices `/recipient-keys`·files·insurers·members·sensitive·signing·tenants 조직 API) 모두 적용. 미적용은 auth·key-loss·legal과 `/me`·`/me/active-tenant`·devices 등록/사용 경로뿐 — 로그인(`completeLogin`: `/me`·`switchTenant`만)과 게이트 화면이 막히지 않음을 확인. 웹 `baseQuery`가 `legal_pending`이면 `/me`를 1회 공유로 다시 받아 `setSession`(토큰이 그 사이 바뀌면 버림) → 라우트 가드가 게이트 표시. 테스트: API(동의 전 403 → 동의 후 200 → 재동의 개정 시행 시 같은 토큰으로 다시 403), 웹(청구 목록 403 → 게이트) |
| L1 낡은 토큰 | 해소 | `LegalConsentGate.tsx`가 동의 후 `selectAccessToken(store.getState())` |
| L2 floor 상한 | 해소 | `consents/legal.ts` `upto = current.effectiveAt`, 테스트 추가 |
| L3 시드 순서 | 해소 | `validate.ts` 유형별 숫자 버전 순 = `effectiveAt` 엄격 증가, 조회 정렬 `length(version) desc, version desc` |
| L4 초안 | 해소 | 시드 `draft` 플래그(v0 3종 true), 초안 다음 버전 `requiresReconsent` 필수 검증 |
| L5 미사용 export·태그 | 해소 | `legalApi`·`SecurityLimitsNotice` export, `MyLegal` 태그 제거 |
| L6 트리거 범위 | 해소 | 0027 트리거에 "더 늦게 시행된 미은퇴 문서 없음" 조건. 0027은 어느 브랜치에도 병합 전(`git branch -a --contains abebb8c` = 이 워크트리 브랜치뿐)이라 제자리 수정 허용 |
| L7 테스트 단언 | 해소 | P0001·23514·not_current 코드 단언, 은퇴·대체 문서 동의 거부(DB·API) 테스트 |

회귀 점검: 동의 문서가 없는 기존 테스트 DB에서는 관문이 fail-open이라 기존 `requireTenant` 의존 테스트가 그대로 통과(아래 실행). 게이트 표시 중에는 `AppLayout`이 언마운트돼 업무 쿼리가 없고, `reloadMe`는 요청을 다시 일으키지 않으며 같은 사용자·조직의 `setSession`은 API 캐시를 비우지 않으므로 403↔/me 루프가 없다.

### 5.2 coder가 남긴 위험에 대한 판단

| 위험 | 판단 | 지금 고쳐야 하나 |
|---|---|---|
| 요청당 쿼리 2건 추가(문서 목록·본인 동의) | 같은 트랜잭션(`db.user`) 안이고 행 수가 몇 개라 비용 작음. 트래픽이 생기면 문서 목록만 프로세스 메모리 캐시(짧은 TTL)로 줄이면 된다 | **아니오** (Info) |
| 관문 시계(`Date.now`) ↔ `/me`·`/me/legal`(`deps.now`) 불일치 | 운영에서는 `deps.now`가 없어 둘 다 실제 시각 → 시행 경계의 ms 차이뿐이고, 그 경우도 403 → `/me` 재조회로 수렴한다. 테스트에서만 어긋날 수 있다(coder가 실제로 1건 겪음). 정합성을 위해 `requireTenant(deps.db, now)`로 넘기는 것이 깔끔하나 호출부 14곳 변경이라 다음 손댈 때 | **아니오** (L8) |
| 시드 누락 시 fail-open | 의도된 동작(동의할 문서가 없으면 막을 근거도 없음). 위험은 운영 배포에서 `seed:import`를 빠뜨리는 것뿐 | **아니오**, 단 FN-072(배포) runbook·스모크에 "`GET /v1/legal/documents` items 3건" 확인을 필수로 넣을 것 (L9) |

### 5.3 새 Low / Info

- **[L8] 관문 시각 주입 불일치**: `plugins/tenant.ts:30` `requireTenant(db, now = Date.now)` — 호출부가 `deps.now`를 넘기지 않는다. 개선안: 호출부에서 `requireTenant(deps.db, now)`(각 routes에 이미 `const now = deps.now ?? Date.now`가 있음).
- **[L9] fail-open 운영 확인**: 위 표. `code/TASK-083.md` 남은 일에는 적혀 있으나 FN-072/TASK-090 쪽 체크리스트에도 넣을 것.
- **[I10] 계층**: SQL이 `plugins/legal.ts`에 있고 `modules/legal/repo.ts`가 이를 re-export한다. modules → plugins 방향이라 A3 위반은 아니나, plugin에 repo 성격 코드가 들어갔다. 지금 규모에선 수용.
- **[I11] 문서 일부 유형만 있을 때**: 시드된 유형만 강제된다(없는 유형은 pending 아님). 의도대로이나 L9 스모크에서 3종 모두 확인.
- **[I12] 이 보고서 파일이 `fa8db0c`에 함께 커밋되었다**(검토자는 커밋하지 않음). 이번 재검토 내용은 워크트리에 수정 상태로만 있다.

### 5.4 실행 검증 (워크트리, `fa8db0c`)
- `pnpm lint`: 통과(exit 0)
- `pnpm format:check`: 통과
- `pnpm typecheck`: 통과
- `pnpm exec vitest run --no-file-parallelism`: **14파일 101건 통과**(255.2s) — `back/api/test/{legal,tenants,customers,members,devices,consents,openapi}.test.ts`, `back/db/test/m9-legal.test.ts`, `packages/shared/test/{consents-legal,seed-data}.test.ts`, `front/web/test/features/legal/`, `front/web/test/features/reauth-edge.test.ts`, `front/web/test/routes.test.tsx`, `tooling/docs-api-check/`

### 5.5 최종 판정
**PASS.** High·Medium 없음. L8·L9는 다음 작업(L8) 또는 배포 체크리스트(L9)로 넘겨도 된다.

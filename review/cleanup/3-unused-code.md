# 청소부 보고 3 — 미사용 export·파일·의존성 (front·back·packages·tooling)

> 작성: 청소부(bozone-43), 2026-11-25. 읽기 전용. 이 파일만 썼다. 기준 커밋 6b9a848(작업 트리 포함).
> 제외: R50(back/Dockerfile, .dockerignore), CI·package.json scripts·csp-check(devops 작업 중), jobs config, 미커밋 `tooling/{docker,fixtures,node-version,verify}`, `.old`, shared incubating 12개(D-040).
> 기존 문서와 겹치는 항목: `refactor/dedup-front-tooling.md`(R71 잔여: `@tanstack/react-query`·`zustand` 의존성, `state/session.ts`, `createApiClient`)와 `refactor/dedup-back.md`는 다시 올리지 않는다 → **기존 문서 참조**.

## 0. 요약
- **파일: 미사용 0건.** 상대 import를 해석했을 때 front·back·packages 소스 중 import되지 않는 파일이 없다(단 테스트·진입점·설정 제외). `front/design-tokens/tokens.ts`는 빌드 산출물로 `vite.config.ts`가 쓴다.
- **의존성: 삭제 권장 0 / 판단 필요 3.** 호이스팅 의존(미선언 import)은 **0건**(vitest는 루트 선언, 아래 §2).
- **export: 삭제 권장 2 / 판단 필요 다수.** 값 export 중 어디서도 쓰이지 않는 것은 비-shared 2개뿐이다. 나머지는 "export만 불필요"(내부 사용)다.
- **data/insurers**: 사용 중. 확인 완료(§4).

## 1. 삭제 권장 (죽은 코드)
| # | 위치 | 근거 |
|---|---|---|
| X1 | `back/api/src/config.ts:27` `isCidr()` | 정의만 있고 호출·import·테스트 참조가 0건(`grep isCidr back` 1건뿐) |
| X2 | `front/web/src/features/claims/model/formState.ts:16` `parseContext()` | 정의만 있고 참조 0건(front 전체 grep 1건) |

## 2. 의존성 (package.json별 "선언했는데 import 0" / "import하는데 선언 없음")
방법: 각 패키지의 소스·테스트·설정 파일에서 `from`/`import()`/`require`/`vi.mock` 모듈명을 모아 선언과 대조했다. `package.json` 본문은 대조에서 제외했다. 타입 전용(`@types/*`)과 pnpm peer 충족용은 별도로 적는다.

| 패키지 | 선언만(import 0) | 판정 |
|---|---|---|
| front/web | `@tanstack/react-query`, `zustand` | **기존 문서 참조**(dedup-front-tooling §C). 이번 대조에서도 import 0 확인 |
| front/web | `@rtk-query/codegen-openapi` | **유지.** `codegen` 스크립트(`package.json:11`)가 `codegen.config.mjs`로 실행. import가 없는 것이 정상 |
| front/ui | `@bozone/design-tokens` | **판단 필요.** `src`에서 import 0. `test/styles.test.ts`가 `../../design-tokens/tokens.css`를 **상대 경로**로 읽는다. 선언은 pnpm 빌드 순서·`tokens.css` 존재를 보장하는 효과뿐. 의도 확인 필요 |
| front/ui | `react-dom`(dev) | 유지. peerDependency 짝(`peer`에도 선언) |
| back/api | `openapi-types` | **유지(추정).** `@fastify/swagger`·`fastify-type-provider-zod`·codegen의 peer(락파일에 `openapi-types: '>=7'`). import는 없지만 peer 충족용 |
| packages/crypto-core | `@hpke/common` | **판단 필요.** 소스·테스트·scripts에서 import 0. `@hpke/core`의 하위 의존으로 이미 설치된다(미확인: core가 common을 dependency로 갖는지는 락파일 미대조) |
| `@types/*`(node·react·react-dom·pg·nodemailer·pngjs) | — | 타입 전용이라 import로 잡히지 않는다. 판단 대상 아님 |

**미선언 import(호이스팅 의존)**: 0건. 모든 패키지가 `vitest`를 테스트에서 import하는데 루트에만 선언돼 있다(패키지별 선언 없음). pnpm은 루트 devDependencies를 하위에 노출하지 않으나 모노레포에서 vitest가 루트 실행이라 문제는 없다. **참고**: `tooling/eslint`가 `eslint`·`typescript-eslint`를 import하는데 자기 package.json이 없고(디렉터리가 워크스페이스 패키지가 아니다) 루트 선언을 쓴다. 정상.

## 3. 미사용 export
방법: `export const/function/class/type/interface/enum` 이름을 저장소 전체(테스트 포함, `.old`·incubating 제외)에서 단어 단위로 찾았다. index 배럴과 생성 파일은 제외했다. 정규식 방식이라 `export { a }` 형태·동적 접근은 잡지 못한다(추정치).

### 3-1. 비-shared (front·back·crypto-core·ui·pdf): 어디서도 안 쓰이는 export 87건
- **값 export 38건 중 진짜 죽은 것은 §1의 2건뿐.** 나머지 36건은 같은 파일 안에서 쓰이는데 `export` 키워드만 붙은 것이다. 삭제가 아니라 export 제거 후보이며 효용이 낮다(예: `config.ts`의 `isPrivateCidr`·`trustCidrProblem`, `devices/enrollment.ts`의 `enrollCodeHash`·`witnessChallenge`, `pdf/flow.ts`의 `DOCUMENT_MAX_*`).
- 타입·인터페이스 export 49건: 이름만 내보낸 형태. 영향 없음. 목록은 필요 시 제공.
- **테스트에서만 쓰이는 값 export 25건**은 테스트 접점이다(`startServer`, `makeStore`, `createReauthBaseQuery`, `dispatchOnce` 등). 정상으로 본다. 다만 `back/api/src/openapi-diff.ts :: breakingChanges`는 import하는 prod 코드가 없다 → 어떤 스크립트·CI가 부르는지 확인이 필요하다(**판단 필요**, R-검증 도구일 가능성).

### 3-2. packages/shared (incubating 제외): 값 export 중 앱·테스트 어디서도 안 쓰임 19건
| 위치 | 내용 | 판정 |
|---|---|---|
| `schemas.ts` | `*Schema` 11개 | shared 공개 계약. 판단 필요(유지 권장) |
| `claim-files/attachments.ts`, `claims/bulk.ts`, `consents/status.ts`·`types.ts`, `policies/summary.ts` | `*_LABELS` 5개, `CLAIM_TARGET_MAX`, `CLAIM_TERMINAL_STATUSES`, `PLANNER_CONSENT_TYPES` 등 | 화면용 라벨·상수. 앞으로 화면이 생기면 쓰일 가능성이 있다(예: 동의 라벨). **판단 필요**(삭제하지 말 것) |
- 그 밖에 "같은 파일에서만 쓰임"인 shared export 44건이 더 있다. 협업자 공개 API(AGENTS §6.2)라 청소 대상으로 올리지 않는다.

## 4. data/insurers 로더 — **사용 중(유지)**
`back/jobs/src/tasks/seed-import.ts`가 시드 파일을 `insurers/<code>.json` 경로로 읽고, `back/jobs/test/jobs.test.ts:59`·`seed-old-filter.test.ts`·`packages/shared/test/seed-data.test.ts:38`·`tooling/seed-validate/`가 같은 경로를 쓴다. 로더 확인 완료.

## 5. tooling 하위 참조 점검
`tooling/{csp-check,erd,eslint,old-guard,templates,prepush-scope,ci-check,docs-api-check,seed-validate}`는 모두 CI·훅·vitest·문서 중 하나가 참조한다. `docs-api-check`·`seed-validate`는 package.json·CI에서 경로 언급이 없고 **vitest include로 자동 실행**되는 테스트 폴더다(`seed-validate/README.md`·REFACTOR_PLAN이 설명). 미사용 아님.

## 6. 한계
- 정적 문자열 분석이라 동적 import·`export {}` 재내보내기·문자열 키 접근은 못 잡는다.
- `refactor/dedup-back.md`는 작성 중이라 겹침을 전수 대조하지 못했다(§1의 X1은 back이라 겹칠 수 있음).
- `@hpke/common`·`openapi-types`의 peer·하위 의존 여부는 pnpm-lock.yaml로 부분 확인만 했다.

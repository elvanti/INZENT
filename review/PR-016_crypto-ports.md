# PR #16 검수 — TASK-032 민감 필드 암호 포트 (feat/TASK-032-crypto-ports, 1467887)

- 검수일: 2026-11-18 / 검수: code-reviewer(독립 반박 검토, AGENTS.md §8)
- 기준: plan/tasks.md TASK-032 done_when, D-013, D-024, schema §1-1·§1-2·§3-2, extensibility §8(R1·R2·R4·R7), tooling/eslint/boundaries.mjs
- 작성자 자체 점검·CI 결과는 판정 근거로 쓰지 않았다. 아래 검증은 모두 이 검수에서 직접 실행한 것이다.

## 판정: PASS (코드) — 단, 병합 전 osqtr 결정 1건 필요(파일 위치 선택지 A 승인과 문서 반영)

차단 이슈 없음. 비차단 이슈 6건(테스트 공백 2, 구조 2, 설계 메모 2).

## 1. 직접 실행한 검증

| 명령(PR worktree, Node 22.14.0, macOS) | 결과 |
|---|---|
| `pnpm install --frozen-lockfile` | 성공(lockfile 일치) |
| `npx vitest run packages/crypto-core` | 4 files / 55 tests passed (field-crypto 27) |
| `npx vitest run` (전체, 기본 타임아웃) | 14 files / 245 passed |
| `pnpm lint` | 통과(경계 규칙 포함) |
| `pnpm typecheck` | 4개 패키지 통과. crypto-core tsconfig include = src, test, scripts → `expectTypeOf`·`@ts-expect-error` 실제로 검사됨 |
| `pnpm format:check` | 통과 |
| `pnpm --filter @bozone/crypto-core test:chrome` | HeadlessChrome 157, 8/8 PASS(신규 2항목: 포트 자기 복호화, Chrome 포트 봉투를 Node 포트로 복호화), 개인키 export 거부 `InvalidAccessError` |
| `gh pr checks 16` | branch-name·verify pass(참고만) |
| 변이 테스트 7종(아래 §4) | 4종 검출, 3종 생존 |

## 2. 암호 정확성 점검 (packages/crypto-core/src/field-crypto.ts)

| 항목 | 판정 | 근거 |
|---|---|---|
| 쓰기 배치 1회 = DEK 1개(D-013) | 충족 | :93 `createDataKey(newId())` 1회, 모든 봉투가 같은 dek. 변이 M4(필드별 DEK)를 테스트 3건이 검출 |
| 기기별 래핑 | 충족 | :96-99 recipients 마다 `wrapDek`, info = "bzw1"|tenant|dek|device (data-key.ts:85, schema §3-2 주석과 일치) |
| DEK 폐기 시점 | 충족(코드) / 테스트 없음 | :105-107 encrypt `finally`, :121-123 decrypt `finally`, rewrap 은 data-key.ts:133-137. 예외 경로에서도 폐기됨 |
| AAD 바인딩(tenant·field_type·dek_id) | 충족 | 봉투 AAD envelope.ts:35, 래핑 info 에 tenant·dek·device. 다른 테넌트 → UNWRAP_FAILED, 다른 칸 → CONTEXT_MISMATCH 테스트 존재 |
| 다른 기기 행을 언래핑 전에 거부 | 충족 | :71-75 `assertMine` 을 :113·:128 에서 언래핑 전에 호출. 변이 M1·M6 검출(코드가 UNWRAP_FAILED 로 바뀜) |
| dek_id 불일치를 언래핑 전에 거부 | 충족(코드) / 테스트로 구분 안 됨 | :115 헤더 dek_id vs wrap.dataKeyId. 제거해도(M2) envelope.ts:78 가 언래핑 후 같은 코드로 거부해 테스트 통과 |
| 위조 wrap.dataKeyId | 안전 | unwrap info 가 wrap.dataKeyId 를 쓰므로(:118) 위조 시 HPKE open 실패 |
| 부분 결과 없음 | 충족 | 입력 검사(:87-91)는 DEK 생성 전. 이후 실패(공개키·tenant 형식)는 throw 로 끝나고 배열을 반환하지 않음, DEK 는 finally 로 폐기 |
| 오류·로그 노출 | 충족 | 모든 오류가 고정 메시지 `CryptoCoreError`(errors.ts), console 호출 없음. 키스토어 오류만 원본 그대로 전파(:82, 의도, 테스트 :175) — TASK-031 구현이 메시지에 키 정보를 넣지 않도록 주의 메모 필요 |
| 개인키 extractable=false | 충족 | memory keystore 는 `generateDeviceKeyPair`(extractable:false), unwrap 경로가 `assertNonExtractable`(data-key.ts:104). `device()` 반환에 keyPair 없음(타입·값 테스트) |

## 3. done_when 대조

- "인메모리 구현을 실 구현으로 바꿔도 호출부 변경 없음(타입 테스트)": 충족. `expectTypeOf(createFieldCrypto).returns.toEqualTypeOf<FieldCryptoPort>()`(test:64) + 같은 호출부 함수를 memory/고정키 키스토어 두 개로 실행(test:69-74). 교체 지점은 `DeviceKeystore` 하나.
- "인메모리 구현도 실제 봉투 형식을 생성": 충족. 바이트 레이아웃 검사(test:106-108), 포트를 거치지 않는 `unwrapDek`+`decryptField` 독립 복호화(test:112-114), 평문 바이트 부재·암호문 랜덤성, Chrome↔Node 교차.
- 이름 `encryptField` → `encryptFields`(배치): D-013 단위상 타당하다고 판단. tasks.md 표기 정정은 planner 몫.

## 4. 테스트 실효성(변이 테스트, field-crypto.ts 를 임시로 바꿔 27건 실행 후 원복)

| 변이 | 결과 |
|---|---|
| M1 decrypt 의 assertMine 제거 | 검출(1 fail) |
| M2 dek_id 사전 검사 제거 | **생존** |
| M3 encrypt finally 의 disposeDataKey 제거 | **생존** |
| M4 필드마다 새 DEK | 검출(3 fail) |
| M5 기기 중복 검사 제거 | 검출(1 fail) |
| M6 rewrap 의 assertMine 제거 | 검출(1 fail) |
| M7 decrypt finally 의 disposeDataKey 제거 | **생존** |

형식적 assert 는 아니다(핵심 성질 대부분을 잡음). 생존 3종은 비차단 이슈 N1·N2.

## 5. 비차단 이슈

| # | 심각도 | 위치 | 내용 | 개선안 |
|---|---|---|---|---|
| N1 | 중 | test/field-crypto.test.ts (DEK 폐기 테스트 없음) | PR 설명·README 가 "끝나면 DEK 폐기"를 약속하지만 이를 검증하는 테스트가 없다(M3·M7 생존). D-024 메모리 규율의 회귀 방지 장치가 없음 | `vi.mock('../src/data-key.js', async (orig) => ({...await orig(), disposeDataKey: vi.fn(real)}))` 로 encrypt 1회·decrypt 1회·예외 경로(잘못된 공개키)에서 호출 횟수 검사 |
| N2 | 하 | field-crypto.ts:115 / test:189-194 | "언래핑 전에 거부"가 테스트로 구분되지 않음(M2 생존). 동작 결과는 같아 보안 영향 없음, 불필요한 HPKE open 1회 방지 목적 | `unwrapDek` 호출 여부를 spy 로 확인하거나, 위조 dataKeyId 행으로 CONTEXT_MISMATCH(UNWRAP_FAILED 아님) 확인 |
| N3 | 중 | crypto-core/src/index.ts:26-32 | `createMemoryKeystore`가 주 진입점에서 export 된다. apps/web 이 실수로 실서비스에 연결하면 새로고침 때 키가 사라지고 D-024(복구 없음)상 그 사이 저장한 민감정보는 영구 손실 | `@bozone/crypto-core/testing` 하위 경로로 분리하거나, apps/web/src(테스트 제외)에서 import 금지 lint 규칙 추가. 최소한 TASK-031 디스패치에 명시 |
| N4 | 중 | field-crypto.ts:5-15, crypto-core/package.json | 런타임 값(`ENC_FIELD_TYPE_IDS`)을 `@bozone/shared` 배럴에서 import → Node(API sensitive 모듈의 헤더 검사)에서는 shared 전체(zod·templates·coverage-analysis)가 crypto-core 와 함께 로드된다. 브라우저는 sideEffects:false 로 트리셰이킹. 암호 모듈의 전이 의존이 zod 까지 늘어 TASK-035 '웹 코드 공급망' 검토 면적이 커짐. extensibility §8 의 기존 선례는 `packages/db ─> packages/shared (타입만)` | shared package.json 에 `"./crypto-ports"` 하위 경로를 추가하고 crypto-core 는 거기서만 import(순수 TS, 의존 0). 또는 타입만 import 하고 id 표는 crypto-core 가 소유 + 일치 테스트(오류 코드 목록과 같은 방식) |
| N5 | 하 | field-crypto.ts:110-124 | 필드 하나 복호화마다 HPKE open 1회. 고객 상세(rrn·계좌·신분증)는 같은 DEK 를 3번 언래핑. D-024 메모리 DEK 캐시를 넣으려면 `DeviceKeystore`·`createFieldCrypto` 쪽 확장이 필요(호출부 포트는 불변) | TASK-031 에서 `FieldCryptoOptions` 에 DEK 캐시 주입점을 두는 것으로 처리. 지금 바꿀 필요 없음 |
| N6 | 하 | field-crypto.ts:89 vs :98 | `String(r.deviceKeyId)`로 방어한 뒤 :98 에서 `r.deviceKeyId.toLowerCase()` 직접 호출 — 비문자열이면 CryptoCoreError 가 아닌 TypeError. 메시지에 민감값은 없음 | :89 에서 `typeof !== 'string'` 이면 INVALID_INPUT |

참고: `newDataKeyId` 에 상수를 넣으면 배치마다 같은 dek_id·다른 DEK 가 생긴다(서버 PK 충돌로 드러남, 암호 파손은 아님). 주석대로 테스트 전용이면 충분.

## 6. 구조 — 파일 위치 선택지

경계 검사: crypto-core → shared 는 R1(packages→apps)·R2(shared→내부) 어느 쪽에도 걸리지 않고 lint 통과. shared 는 R2 lint 로 내부 패키지 import 가 막혀 있으므로 **순환 의존은 구조적으로 불가능**. R4(admin 은 crypto-core 금지)·R7(mobile 은 shared 만)도 방향상 영향 없음(admin·mobile 이 shared 를 써도 crypto-core 가 딸려오지 않음).

| 선택지 | 평가 |
|---|---|
| A. 포트 타입은 shared, 구현은 crypto-core, crypto-core → shared 의존 (PR 안) | **추천**. 경계 규칙 그대로, 암호 구현 단일화. 단 N4(하위 경로 import 또는 타입 전용)로 의존 면적을 줄이고, extensibility §8 그래프에 `packages/crypto-core ─> packages/shared(crypto-ports만)` 를 추가, tasks.md TASK-032 파일 영역을 실제 경로로 정정 |
| B. R2 완화, shared → crypto-core | **비추천**. shared 를 import 하는 apps/admin·apps/mobile 에 crypto-core 가 전이되어 R4(admin 은 복호화 경로 없음)·R7 를 사실상 우회. shared 의 "순수 TS, 의존 없음" 원칙도 깨짐 |
| C. shared 안에서 WebCrypto 로 재구현 | **비추천**. 암호 코드 이중화 → 두 구현의 봉투·info 불일치 위험, 골든·RFC 벡터 검증도 이중으로 필요 |

## 7. 기타 관찰

- PR 이 tasks.md 파일 영역 밖(crypto-core/**, 공유 파일 shared/src/index.ts·lockfile)을 사전 공지 없이 수정했다(AGENTS.md §6.1·§6.2). PR 설명에 이유를 적었으므로 osqtr 판단 사항.
- pre-push 훅을 `--no-verify` 로 우회했다고 PR 에 명시. 이 검수 환경에서는 기본 타임아웃 전체 테스트가 통과했다(245/245).
- 이 검수에서 `pnpm install` 의 prepare 스크립트가 `git config core.hooksPath .githooks` 를 실행했다(worktree 는 저장소 config 를 공유, 기존과 같은 값).

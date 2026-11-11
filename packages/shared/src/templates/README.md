# 청구 템플릿 엔진 (F08 / TASK-060)

보험 청구서 입력 항목을 **코드가 아니라 JSON 데이터로 정의**하고, 그 정의로 폼 표시·필수 여부·값 검증·민감정보 분리·당사자 필수 여부를 계산하는 순수 TS 엔진.
새 업권(생명·펫·배상책임 등)은 `data/claim-templates/` 에 JSON 한 장을 추가하는 것만으로 붙어야 한다(TASK-060 done_when).

- 브랜치: `engine` (작업 후 `main` 에 PR로 합침)
- 위치: `packages/shared/src/templates/**`, 템플릿 데이터 `data/claim-templates/**`
- 상태: 엔진 코어 + 템플릿 4종(초안) 완료, 테스트 통과. 렌더 모델·DB 연동은 아직 없음(아래 "남은 일").

---

## 0. 새 환경에서 처음부터 (이 문서만 보고 시작)

필요한 것: Git, Node.js 22 이상, GitHub 저장소 접근 권한(`OSQTR/bozone`).

```bash
# 1) 받아오기 — 엔진 작업은 engine 브랜치에 있다
git clone https://github.com/OSQTR/bozone.git
cd bozone
git checkout engine

# 2) pnpm 11.28.9 설치 (버전 고정. 다른 버전이면 install 이 거부될 수 있음)
npm install -g pnpm@11.28.9
pnpm -v                                # 11.28.9 확인

# 3) 의존성 설치 + 확인
pnpm install --frozen-lockfile
pnpm exec vitest run packages/shared   # 전부 통과하면 준비 끝
```

작업 흐름:
```bash
git pull                               # 시작 전 engine 최신화
git fetch origin && git merge origin/main   # 팀 main 이 업데이트됐을 때 엔진 브랜치에 반영
# ... 코드 수정 ...
pnpm typecheck && pnpm lint && pnpm test   # 커밋 전 확인
git add packages/shared/src/templates data/claim-templates packages/shared/test/templates.test.ts
git commit -m "feat(TASK-060): <무엇을 했는지>"
git push                               # engine 브랜치로. main 합치기는 PR 로
```

AI 에이전트에게 맡길 때: "`packages/shared/src/templates/README.md` 와 `AGENTS.md` 를 읽고 §7 남은 일 중 ○○ 를 해" 라고 주면 된다.

## 1. 빠른 시작 (이미 설치된 환경)

```bash
pnpm install --frozen-lockfile        # Node >= 22, pnpm 11.28.9 (packageManager 고정)
pnpm typecheck                         # tsc --noEmit (전 패키지)
pnpm test                              # 루트 vitest. 템플릿 테스트: packages/shared/test/templates.test.ts
pnpm exec vitest run packages/shared   # shared 만
pnpm lint && pnpm format:check         # CI 와 동일
```

CI(`.github/workflows/`)는 lint → format:check → typecheck → test → tokens:* 순서로 돈다. 커밋 전에 위 명령이 모두 통과해야 한다.

> Windows 참고: `tooling/eslint/boundaries.test.mjs` 의 CLI 테스트 1건은 Windows 로컬에서 실패한다(깨끗한 `main` 에서도 동일, 엔진과 무관). CI(ubuntu)에선 통과.
> `core.autocrlf=true` 라 작업 사본이 CRLF 가 되면 `prettier --check` 가 경고를 낸다. 로컬 확인은 `pnpm exec prettier --check --end-of-line auto <경로>` 로.

---

## 2. 파일 구성

```
packages/shared/
  src/
    codes.ts              # (TASK-019, 남의 영역) PARTY_ROLES 등 DB enum 코드값 — 엔진이 import 해서 씀
    index.ts              # 패키지 진입점. 마지막 줄에 `export * from './templates/index.js'` 추가함
    templates/
      dsl.ts              # zod 스키마(템플릿 형식) + 타입
      condition.ts        # 조건식 평가기 evaluate / referencedKeys / isFilled
      engine.ts           # parseTemplate, validateValues, splitBySensitivity, resolveParties, isVisible, isRequired
      index.ts            # 공개 API re-export
      README.md           # 이 문서
  test/templates.test.ts  # 엔진 + data/ 템플릿 전수 검증
  tsconfig.json           # resolveJsonModule: true 추가함(테스트에서 템플릿 JSON import)
data/claim-templates/
  non_life/v1.json        # 손해보험 (draft) — 미성년 친권자, 교통사고 분기
  life/v1.json            # 생명보험 (draft)
  pet/v1.json             # 펫보험 (draft) — 진단·치료 민감 필드, 복수 선택 + '기타'
  liability/v0.json       # 배상책임 (draft, 뼈대만)
```

## 3. 반드시 지킬 규칙

| 규칙 | 근거 |
|---|---|
| `packages/shared` 는 **순수 TS**. `node:*`, DOM, 다른 `@bozone/*` import 금지 (eslint 경계 R2) | `plan/extensibility.md` §8, `tooling/eslint/boundaries.mjs` |
| 상대 import 는 **`.js` 확장자** 붙임 (`'./dsl.js'`) | `tsconfig.base.json`: Bundler + verbatimModuleSyntax |
| zod 는 **4.x** (`4.6.7`), TypeScript **6.0.3**, vitest **5** (루트) | 루트·shared `package.json` |
| 의존성 추가 금지(lockfile 은 한 번에 한 워커만). 필요하면 Master 에 요청 | `AGENTS.md` §4 |
| 포맷: prettier `singleQuote`, `printWidth: 120` | `.prettierrc.json` |
| **field `key` 는 영구 식별자**. 라벨은 바꿔도 key 는 바꾸지 않는다. 없애려면 `deprecated: true` | extensibility §3 |
| 청구 방식은 **V2 하나**. `mode` 개념 없음 → 템플릿은 `(line, version)` 으로만 식별 | `plan/decisions.md` D-006a, schema `UNIQUE(line, version)` |
| 게시(`published`)된 템플릿은 수정 불가 → 바꾸려면 새 version 파일 | D-017. 강제는 DB 트리거(엔진 범위 밖) |
| `PARTY_ROLES` 는 `codes.ts` 것을 재사용(중복 정의 금지) | `app.party_role` enum 과 일치해야 함 |

---

## 4. 템플릿 DSL (schemaVersion 1)

파일 경로 = `data/claim-templates/<line>/v<version>.json`. 경로의 line·version 과 파일 내용이 다르면 테스트 실패.

```jsonc
{
  "schemaVersion": 1,
  "line": "non_life",               // non_life | life | pet | liability
  "version": 1,                     // published 면 >= 1
  "status": "draft",                // draft | published | retired
  "title": "손해보험 청구서",
  "contextKeys": ["accident_type", "insured_is_minor"],  // 템플릿 밖 값(청구 고정 컬럼·파생값). 조건식에서 참조 가능
  "sections": [{ "key": "accident", "label": "사고정보" }],
  "fields": [ /* Field[] */ ],
  "parties": [ /* Party[] — 'insured' 필수 */ ],
  "attachments": { "maxPages": 50 } // 1..50
}
```

### Field

| 속성 | 설명 |
|---|---|
| `key` | `^[a-z][a-z0-9_]{0,62}$`, 템플릿 안에서 유일, contextKeys 와도 겹치면 안 됨 |
| `type` | `text` `textarea` `number` `date` `time` `phone` `rrn` `select` `radio` `multi_select` `boolean` |
| `label`, `section` | section 은 `sections[].key` 중 하나 |
| `sensitive` | true 면 `values_enc`(암호화)로 분리 저장. **`rrn` 은 반드시 true** |
| `required` / `required_when` | 둘 중 하나만. `required_when` 은 조건식 |
| `visible_when` | 조건식. 거짓이면 숨김 → 필수 검사 안 함, 값은 저장 전에 제거 |
| `options` / `codeGroup` | 선택형(select·radio·multi_select)만, **둘 중 정확히 하나**. codeGroup 은 `ref.code` 그룹명(값 목록은 실행 시 주입) |
| `maxLength` | text·textarea 전용 (글자 수는 코드포인트 기준) |
| `min` / `max` | number 전용, min ≤ max |
| `widget` | UI 힌트 문자열. 엔진은 해석 안 함 |
| `deprecated` | true 면 필수 검사 제외(기존 데이터 호환용) |

값 형식: `date` = `YYYY-MM-DD`(실존 날짜), `time` = `HH:mm`, `phone` = `0XX-XXXX-XXXX`(하이픈 선택), `rrn` = `XXXXXX-XXXXXXX`(하이픈 선택), `multi_select` = 문자열 배열(중복 불가).

### Party

```jsonc
{ "role": "guardian_father", "label": "친권자(부)", "required_when": { ... }, "signature": true, "same_as": ["contractor"] }
```
- `role`: `insured` `guardian_father` `guardian_mother` `contractor` `beneficiary` `reward_recipient` `claimant` `account_holder` `vet`
- `same_as`: "○○와 동일" 토글로 대체 가능한 역할(템플릿 안에 있는 역할만, 자기 자신 불가)
- `signature`: 서명 대상 여부

### 조건식 (Condition)

```jsonc
{ "field": "k", "eq": "v" }        // 같음 (string | number | boolean)
{ "field": "k", "ne": "v" }        // 다름
{ "field": "k", "in": ["a","b"] }  // 목록 중 하나
{ "field": "k", "filled": true }   // 입력됨 여부 (빈 문자열·빈 배열·null = 미입력)
{ "field": "k", "has": "other" }   // multi_select 배열에 포함
{ "all": [ ... ] } | { "any": [ ... ] } | { "not": { ... } }
```
`field` 는 템플릿 field key 또는 `contextKeys` 중 하나여야 하고, 자기 자신을 참조하면 안 된다(정적 검사).

예: 미성년 단독 친권 → 아버지만 필수
```json
{ "all": [ { "field": "insured_is_minor", "eq": true },
           { "any": [ { "field": "guardian_mode", "eq": "joint" },
                      { "field": "guardian_single_relation", "eq": "father" } ] } ] }
```

---

## 5. 공개 API (`@bozone/shared` 에서 import)

```ts
import { parseTemplate, validateValues, splitBySensitivity, resolveParties, isVisible, isRequired, evaluate } from '@bozone/shared';

// 1) 로드 + 정적 검사 (zod 형식 + 의미 검사: 중복 key, 없는 section, 잘못된 참조, rrn 비민감 등)
const r = parseTemplate(json);           // { ok: true, template } | { ok: false, issues: string[] }

// 2) 사용자 입력 검증
const v = validateValues(r.template, values, {
  context: { accident_type: 'traffic', insured_is_minor: true },  // contextKeys 값
  codes: { bank: ['004', '088'] },                                // codeGroup → 허용 코드 (없으면 목록 검사 생략)
});
// v.ok, v.issues: { key, code }[], v.values: 숨김 필드 제거된 깨끗한 값
// code: required | unknown_field | invalid_type | invalid_format | too_long | out_of_range | invalid_option

// 3) 저장 분리 (D-013 하이브리드: claim.values / claim.values_enc)
const { plain, sensitive } = splitBySensitivity(r.template, v.values);

// 4) 당사자 필수 여부 (현재 값·컨텍스트 기준)
const parties = resolveParties(r.template, v.values, context);  // { role, required, signature, same_as }[]

// 5) UI 렌더 시 필드별
isVisible(field, scope); isRequired(field, scope);
```

저장 모델(D-013): 고정 컬럼(사고일·사고유형 등) + `claim_party` 행 + 템플릿 값 `values`(평문) / `values_enc`(민감, 브라우저에서 암호화). 엔진은 이 중 **템플릿 값 부분만** 다룬다.

---

## 6. 테스트

`packages/shared/test/templates.test.ts` (40건)
- `data/claim-templates` 4종 전부 `parseTemplate` 통과 + 경로↔line/version 일치
- 조건식 연산자별 평가
- 의미 검사 실패 케이스(중복 key, 없는 section, 선택형 options/codeGroup, rrn 비민감, 자기 참조 등)
- 손해: 교통사고 분기, 미성년 친권(단독/공동)별 당사자 필수
- 펫: multi_select `has 'other'` → 기타 입력 필수, 날짜 형식, 민감 분리
- codeGroup 주입 검증

**새 템플릿 파일을 추가하면** 테스트 상단 `FILES` 맵에 import 한 줄 + 항목 한 줄을 추가한다(shared 는 `node:fs` 를 못 써서 디렉터리 스캔 대신 명시 import).

---

## 7. 남은 일 / 미결

- **렌더 모델**: TASK-060 범위에 "렌더 모델"이 있음. 섹션별로 보이는 필드·필수 여부·오류를 묶은 뷰 모델(`buildRenderModel(template, values, context)`) 미구현. TASK-063(위자드 UI)이 소비.
- **템플릿 데이터는 초안**: 실제 보험사 양식(TASK-051, bocare 수집)이 들어오면 필드 보정 후 `published` 로.
- **경로 불일치**: `plan/tasks.md` TASK-060/066 은 `data/claim-forms/**`, `plan/extensibility.md` §3 은 `data/claim-templates/<line>/<mode>/` (mode 는 D-006a 로 폐기). 현재 `data/claim-templates/<line>/v<N>.json` 사용 → Master/architect 에게 확인 필요.
- **TASK-050 과 겹침**: `data/` 시드 검증 CLI(`tooling/seed-validate/`)가 생기면 템플릿 검증도 거기서 `parseTemplate` 를 호출하도록 맞춘다.
- **게시 후 수정 거부**: DB 트리거(TASK-061 등)에서 강제. 엔진은 형식만 검사.
- **서명 commitment**(TASK-062): 민감 필드 변경 시 재서명 — `splitBySensitivity` 의 `sensitive` 를 해시 대상으로 쓰면 됨.

## 8. 관련 문서

`SPECS.md`(F08) · `plan/decisions.md`(D-006a, D-013, D-016, D-017) · `plan/schema.md`(`ref.claim_template`, `app.party_role`) · `plan/extensibility.md` §3·§8 · `plan/tasks.md`(TASK-060, 066) · `AGENTS.md`(협업 규칙: 커밋·push 는 Master, 파일 영역 준수)

# 청구 템플릿 엔진 (F08 / TASK-060)

보험 청구서 입력 항목을 **코드가 아니라 JSON 데이터로 정의**하고, 그 정의로 폼 표시·필수 여부·값 검증·민감정보 분리·당사자 필수 여부를 계산하는 순수 TS 엔진.
새 업권(생명·펫·배상책임 등)은 `data/claim-templates/` 에 JSON 한 장을 추가하는 것만으로 붙어야 한다(TASK-060 done_when).

- 브랜치: `engine` (작업 후 `main` 에 PR로 합침)
- 위치: `packages/shared/src/templates/**`, 템플릿 데이터 `data/claim-templates/**`
- 상태: 엔진 코어 + 렌더 모델 + 템플릿 4종(초안) 완료, 테스트 통과. DB 연동은 아직 없음(아래 "남은 일").
- 화면 프로토타입: `test/poc/claim-wizard.old/` (이 엔진으로 청구 작성·서명·인쇄·모의 팩스까지 돌려 보는 독립 앱. 자체 README 참고)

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
      engine.ts           # parseTemplate, resolveScope, validateValues, splitBySensitivity, resolveParties, isVisible, isRequired
      messages.ts         # issueMessage: 오류 코드 → 한국어 안내 문구
      render.ts           # buildRenderModel: 화면이 그대로 그릴 수 있는 렌더 모델
      index.ts            # 공개 API re-export
      README.md           # 이 문서
  test/templates.test.ts  # 엔진 + data/ 템플릿 전수 검증
  tsconfig.json           # resolveJsonModule: true 추가함(테스트에서 템플릿 JSON import)
data/claim-templates/
  non_life/v1.json        # 손해보험 (draft) — 미성년 친권자, 교통사고 분기
  life/v1.json            # 생명보험 (draft)
  pet/v1.json             # 펫보험 (draft) — 진단·치료 민감 필드, 복수 선택 + '기타'
  liability/v0.json       # 배상책임 (draft, 뼈대만)
  liability/v1.json       # 배상책임 (draft, 삼성·메리츠·처브 양식 근거 20필드)
  life/v2.json            # 생명보험 (draft, 카디프·흥국 양식 근거. v1 보존)
  pet/v2.json             # 펫보험 (draft, 삼성화재·처브 양식 근거. v1 보존)
test/poc/claim-wizard.old/    # 화면 프로토타입(루트 워크스페이스 밖, npm). 엔진은 위 소스를 그대로 가져다 쓴다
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
  "line": "non_life",               // 기본 허용: non_life | life | pet | liability (DB enum app.insurance_line)
  "version": 1,                     // published 면 >= 1
  "status": "draft",                // draft | published | retired
  "title": "손해보험 청구서",
  "contextKeys": ["accident_type", "insured_is_minor"],  // 템플릿 밖 값(청구 고정 컬럼·파생값). 조건식에서 참조 가능
  "sections": [{ "key": "accident", "label": "사고정보", "description": "섹션 안내(선택)" }],
  "fields": [ /* Field[] */ ],
  "parties": [ /* Party[] — 'insured' 가 required: true 로 있어야 함 */ ],
  "attachments": { "maxPages": 50, "recommendedDocs": ["진료비 영수증"] } // maxPages 1..50, recommendedDocs 는 선택
}
```

`line` 은 key 형식 문자열이고, 어떤 업권을 허용할지는 `parseTemplate` 이 정한다. 기본값은 DB enum 과 같은 `INSURANCE_LINES` 이므로 정식 데이터(`data/claim-templates`)에는 네 업권만 들어갈 수 있다. 도구나 프로토타입은 `parseTemplate(raw, { lines: [...] })` 또는 `{ lines: 'any' }` 로 넓혀 쓴다.

### Field

| 속성 | 설명 |
|---|---|
| `key` | `^[a-z][a-z0-9_]{0,62}$`, 템플릿 안에서 유일, contextKeys 와도 겹치면 안 됨 |
| `type` | `text` `textarea` `number` `date` `time` `phone` `rrn` `select` `radio` `multi_select` `boolean` |
| `label`, `section` | section 은 `sections[].key` 중 하나 |
| `placeholder`, `helpText` | 입력 예시·안내 문구. 화면 표시 전용(엔진은 해석 안 함) |
| `sensitive` | true 면 `values_enc`(암호화)로 분리 저장. **`rrn` 은 반드시 true** |
| `required` / `required_when` | 둘 중 하나만. `required_when` 은 조건식 |
| `visible_when` | 조건식. 거짓이면 숨김 → 필수 검사 안 함, 값은 저장 전에 제거. 필드끼리 서로를 참조하는 순환은 로드 단계에서 거부 |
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

**숨겨진 필드의 값은 없는 것으로 본다.** 예를 들어 `guardian_mode` 가 숨겨져 있으면 거기에 예전 값 `single` 이 남아 있어도 `{ "field": "guardian_mode", "eq": "single" }` 은 거짓이다. 그래서 조건마다 상위 조건을 되풀이해 적지 않아도 된다. 엔진은 `visible_when` 이 참조하는 필드를 먼저 확정하는 순서로 평가한다(`resolveScope`).

예: 미성년 단독 친권 → 아버지만 필수
```json
{ "all": [ { "field": "insured_is_minor", "eq": true },
           { "any": [ { "field": "guardian_mode", "eq": "joint" },
                      { "field": "guardian_single_relation", "eq": "father" } ] } ] }
```

---

## 5. 공개 API (`@bozone/shared` 에서 import)

```ts
import { parseTemplate, buildRenderModel, validateValues, splitBySensitivity, resolveParties, issueMessage } from '@bozone/shared';

// 1) 로드 + 정적 검사 (zod 형식 + 의미 검사: 중복 key, 없는 section, 잘못된 참조, 순환, rrn 비민감 등)
const r = parseTemplate(json);           // { ok: true, template } | { ok: false, issues: string[] }
parseTemplate(json, { lines: ['non_life', 'dental'] });  // 허용 업권을 직접 지정
parseTemplate(json, { lines: 'any' });                   // 업권 제한 없이(편집 도구·프로토타입)

// 2) 화면용 렌더 모델 — 화면(TASK-063)은 이것만 그리면 된다. 조건식을 화면에서 다시 풀지 않는다.
const model = buildRenderModel(r.template, values, {
  context: { accident_type: 'traffic', insured_is_minor: true },      // contextKeys 값
  codeOptions: { bank: [{ value: '004', label: 'KB국민은행' }] },      // codeGroup → 선택지(검증에도 사용)
});
// model.sections[].fields[]: { field, value(입력한 그대로), required, options, issues[{ key, code, message }] }
// model.sections[]: requiredCount / filledRequiredCount / issueCount — 보이는 필드가 없는 섹션과 deprecated 필드는 빠진다
// model.parties, model.signatureParties(지금 서명 받을 사람), model.attachments
// model.ok 이면 model.values(검증 통과 값) → model.plain(claim.values) / model.sensitive(claim.values_enc)

// 3) 화면 없이 값만 검증할 때(API 서버 등)
const v = validateValues(r.template, values, {
  context: { accident_type: 'traffic', insured_is_minor: true },
  codes: { bank: ['004', '088'] },                                // codeGroup → 허용 코드 (없으면 목록 검사 생략)
});
// v.ok, v.issues: { key, code }[], v.values: 검증을 통과한 보이는 필드의 값
// code: required | unknown_field | invalid_type | invalid_format | too_long | out_of_range | invalid_option
issueMessage(v.issues[0], field);        // 코드 → 한국어 문구. 계약은 코드이고 문구는 바뀔 수 있다

// 4) 저장 분리 (D-013 하이브리드: claim.values / claim.values_enc). 템플릿에 없는 key 는 어느 쪽에도 넣지 않는다
const { plain, sensitive } = splitBySensitivity(r.template, v.values);

// 5) 당사자 필수 여부 (현재 값·컨텍스트 기준)
const parties = resolveParties(r.template, v.values, context);  // { role, label, required, signature, same_as }[]

// 6) 더 낮은 수준: 표시 여부와 조건 평가 범위
const { scope, visible } = resolveScope(r.template, values, context);  // 숨겨진 필드 값은 scope 에서 빠진다
isVisible(field, scope); isRequired(field, scope);
```

저장 모델(D-013): 고정 컬럼(사고일·사고유형 등) + `claim_party` 행 + 템플릿 값 `values`(평문) / `values_enc`(민감, 브라우저에서 암호화). 엔진은 이 중 **템플릿 값 부분만** 다룬다.

---

## 6. 테스트

`packages/shared/test/templates.test.ts` (60건)
- `data/claim-templates` 7종(liability v0·v1, life v1·v2, non_life v1, pet v1·v2) 전부 `parseTemplate` 통과 + 경로↔line/version 일치
- 조건식 연산자별 평가
- 의미 검사 실패 케이스(중복 key, 없는 section, 선택형 options/codeGroup, rrn 비민감, 자기 참조, 순환 참조, insured 비필수 등)
- 허용 업권: 기본은 DB enum, `lines` 옵션으로 넓히기
- 숨겨진 필드에 남은 값이 다른 조건·당사자 필수 여부에 영향을 주지 않는지(연쇄 숨김)
- 손해: 교통사고 분기, 미성년 친권(단독/공동)별 당사자 필수
- 펫: multi_select `has 'other'` → 기타 입력 필수, 날짜 형식, 민감 분리
- codeGroup 주입 검증, 오류 문구, 렌더 모델(섹션·선택지·오류·서명 대상·평문/민감 분리)

프로토타입 쪽 테스트(48건)는 `test/poc/claim-wizard.old` 에서 `npm test` 로 따로 돈다(루트 `pnpm test` 에 포함되지 않음).

**새 템플릿 파일을 추가하면** 테스트 상단 `FILES` 맵에 import 한 줄 + 항목 한 줄을 추가한다(shared 는 `node:fs` 를 못 써서 디렉터리 스캔 대신 명시 import).

---

## 7. 남은 일 / 미결

- **프로토타입 템플릿과 정식 초안이 다르다**: `test/poc/claim-wizard.old/templates/` 는 "청구사유 + 수익자 계좌"만 받는 간편형이고 `data/claim-templates/` 는 bocare 조사 기반 상세형이다. 어느 쪽을 정식으로 삼을지는 제품 결정이라 그대로 두었다. 프로토타입이 팀 결정과 어긋나는 지점:
  - `dental`(치아보험 전용) 업권 — `app.insurance_line` 에 없다. 스키마에서는 치아가 손해·생명 템플릿의 선택 필드 `claim_item` 이다.
  - 지급계좌(`payout_*`)와 청구 구분(`claim_category`)을 템플릿 값으로 둔다 — 스키마에서는 고정 컬럼(`payment_type`·`bank_code`·`account_enc`, `accident_type`)이다.
  - 간편 입력 방향 — D-006a 는 간편 청구(V1)를 없애고 V2 로 통일했다.
- **템플릿 데이터는 초안**: 실제 보험사 양식(TASK-051, bocare 수집)이 들어오면 필드 보정 후 `published` 로.
- **기본값**: DSL 에 필드 기본값 속성이 없다. 프로토타입은 화면 쪽 규칙(`defaultValues`)으로 채운다. 필요하면 DSL 에 `default` 를 추가한다.
- **경로 불일치**: `plan/tasks.md` TASK-060/066 은 `data/claim-forms/**`, `plan/extensibility.md` §3 은 `data/claim-templates/<line>/<mode>/` (mode 는 D-006a 로 폐기). 현재 `data/claim-templates/<line>/v<N>.json` 사용 → Master/architect 에게 확인 필요.
- **TASK-050 과 겹침**: `data/` 시드 검증 CLI(`tooling/seed-validate/`)가 생기면 템플릿 검증도 거기서 `parseTemplate` 를 호출하도록 맞춘다.
- **게시 후 수정 거부**: DB 트리거(TASK-061 등)에서 강제. 엔진은 형식만 검사.
- **서명 commitment**(TASK-062): 민감 필드 변경 시 재서명 — 렌더 모델의 `sensitive` 를 해시 대상으로 쓰면 된다. 해시 방식은 암호화 설계에서 정한다(프로토타입은 화면 확인용으로 SHA-256 지문만 보여 준다).

## 8. 관련 문서

`SPECS.md`(F08) · `plan/decisions.md`(D-006a, D-013, D-016, D-017) · `plan/schema.md`(`ref.claim_template`, `app.party_role`) · `plan/extensibility.md` §3·§8 · `plan/tasks.md`(TASK-060, 066) · `AGENTS.md`(협업 규칙: 커밋·push 는 Master, 파일 영역 준수)

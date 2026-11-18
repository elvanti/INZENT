# seed-validate (TASK-050)

`data/` 시드를 import 전에 검사한다. 규칙은 `packages/shared/src/seed`(순수 함수, import 잡도 같은 것을 쓴다).

```bash
npx vitest run tooling/seed-validate     # 저장소 data/ 전체 검사(pnpm test·CI에도 포함)
```

| 경로 | 형식 | DB |
|---|---|---|
| `data/claim-templates/<line>/v<N>.json` | `TemplateSchema`(templates/dsl.ts) | `ref.claim_template` |
| `data/insurers/<code>.json` | `SeedInsurerSchema` | `ref.insurer`, `ref.insurer_line` |
| `data/claim-forms/<line>/<insurer code \| _generic>/v<N>.json` | `SeedClaimFormLayoutSchema` | `ref.claim_form_layout` |

검사: 형식(zod), 경로 = 내용(업권·코드·버전), 보험사 id·code 유일, 팩스번호는 숫자 8~12자리이고 출처·검증일과 함께만,
양식 → 템플릿·보험사·업권 존재, 배치 항목(`field.<key>`·`party.<role>.<attr>`)이 템플릿에 있음, 서명 칸은 서명 대상 역할만,
게시 양식은 게시 템플릿에만, data/ 아래 알 수 없는 경로의 JSON 금지.

보험사 id는 한 번 정하면 바꾸지 않는다(청구·증권이 참조). 팩스번호를 모르면 `null`(추측해서 넣지 않는다).

# ERD (자동 생성)

이 폴더의 `schema.dbml`과 `*.mmd`는 **생성 파일**이므로 직접 고치지 않는다. 원천은 `back/db/migrations`다. 생성기가 마이그레이션 전체를 PGlite에 적용한 뒤 카탈로그(pg_catalog)에서 뽑는다. 이 README와 `tooling/erd/groups.json`만 사람이 고친다.

## 명령 (루트)

```bash
pnpm erd:write    # docs/erd/* 다시 생성(없어진 묶음 파일은 지운다)
pnpm erd:check    # 작업 트리의 docs/erd와 생성물이 다르면 diff를 출력하고 exit 1
npx vitest run tooling/erd   # 생성기 테스트(결정성·테이블 수·FK 수·묶음 합집합·mermaid 간이 구문)
```

마이그레이션을 바꿨으면 `pnpm erd:write`를 돌리고 생성물을 같은 커밋에 넣는다. 스키마 변화는 `git diff docs/erd`로 리뷰한다. 출력은 스키마 → 테이블 → 컬럼(ordinal) 순서로 고정돼 있고 시각 같은 변동 값이 없으므로, diff에는 실제 변화만 나온다.

## 파일

| 파일 | 내용 |
|---|---|
| `schema.dbml` | 전체(app·audit·ref). enum, 테이블(컬럼 타입·not null·기본값·pk·unique), 복합 키와 부분·표현식 unique 인덱스, FK(`Ref`, on delete, deferrable 주석)를 담는다. 테이블 `Note`에 RLS(force 여부)·정책 수·트리거 수·휴면 여부를 적는다 |
| `<묶음>.mmd` | mermaid `erDiagram`. 묶음은 `tooling/erd/groups.json`에서 정한다 |
| `_unassigned.mmd` | 어느 묶음에도 없는 테이블(있을 때만 생긴다. 생성기가 경고한다) |

## 읽는 법

- **dbml**: [dbdiagram.io](https://dbdiagram.io) 같은 dbml 뷰어에 붙여 넣으면 전체 그림이 나온다. 텍스트로 읽어도 된다.
- **mermaid**: GitHub와 대부분의 마크다운 뷰어가 바로 그린다.
  - 엔티티 이름은 `<스키마>_<테이블>`이다(예: `app_claim`).
  - 속성 줄은 `타입 이름 [PK|FK|UK] "null, default"` 형식이다. 따옴표 안의 `null`은 null 허용이고, `default`는 기본값이 있다는 뜻이다. 정확한 타입과 기본값은 dbml에서 본다.
  - 관계에서 `||`는 필수 참조, `|o`는 null 허용 FK다. `o{`는 여럿, `o|`는 1:1(FK가 unique 또는 PK)이다. 관계 이름은 FK 컬럼이다.
  - 다른 묶음의 테이블은 속성 없는 상자로 관계에만 나온다. 파일 끝의 `%% 외부` 주석에 어느 묶음 파일에 있는지 적혀 있다.
  - 엔티티마다 위에 `%% <테이블>: RLS · 정책 · 트리거` 주석이 있다.

## 휴면 테이블

API·jobs 코드에서 쓰지 않는(기능·결정 대기) 테이블은 `groups.json`의 `dormant`에 적는다. 근거는 `refactor/schema-review.md` §1-2의 **0**과 §2-1이다.

- mermaid: 엔티티 이름에 접미사 `__dormant`를 붙인다(예: `app_claim_party__dormant`). 주석에도 `· 휴면`을 적는다.
- dbml: 테이블 `Note` 끝에 `· 휴면`을 붙인다.
- 휴면을 풀려면(기능 연결) `dormant`에서 빼고 `pnpm erd:write`를 돌린다.

## 묶음 고치기

`tooling/erd/groups.json`의 `groups[].tables`에 `<스키마>.<테이블>`을 적는다. 한 테이블은 한 묶음에만 둔다. 새 테이블을 만들면 묶음을 지정할 때까지 `_unassigned.mmd`로 가고 생성기가 경고한다. 없는 테이블 이름이나 중복도 경고한다.

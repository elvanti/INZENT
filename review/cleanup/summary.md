# 청소부 정리 목록 (Master 실행 순서)

> 작성: 청소부(bozone-43), 2026-11-25. 1~4번 영역 요약. 상세는 `review/cleanup/{1-artifacts,3-unused-code,4-docs-data-claude}.md`(2번 영역은 1번 파일 §8~11).
> 청소부는 읽기만 했다. 아래 실행은 모두 Master·사용자 몫이다. "활발히 변경 중" 경로는 마지막에 묶었다.

## A. 즉시 가능 (영향 작음, 사용자 확인 후)
| 순서 | 항목 | 내용 | 근거 |
|---|---|---|---|
| A1 | 로컬 미추적 산출물 삭제(D1) | `test/web/…TASK-020·020b`의 gitignore PNG 69장·로그 5개(~3MB). report.md가 PNG를 링크하는지 먼저 확인 | 1번 §1 |
| A2 | `.old` PoC 설치·빌드물 삭제(D2) | `test/poc/{claim-wizard,pdf-overlay}.old`의 node_modules·out·dist·fonts(~560MB, git 미추적, 재생성 가능) | 1번 §1 |

## B. 작은 코드 정리 (coder 위임, 한 커밋)
| 순서 | 항목 | 내용 |
|---|---|---|
| B1 | 죽은 코드 2건(X1·X2) | `back/api/src/config.ts:27 isCidr()`, `front/web/.../model/formState.ts:16 parseContext()`. 참조 0건. back은 dedup-back.md와 겹치는지 먼저 대조 |
| B2 | (선택) 불필요한 `export` 36건 | 같은 파일 안에서만 쓰이는 값 export. 효용 낮음, 후순위 |

## C. 문서 링크·상태 정정 (Master 영역)
| 순서 | 항목 | 내용 |
|---|---|---|
| C1 | `plan/progress.md` 현행화(J3) | `:52` "피어 세션 쓰지 않음"이 AGENTS §1과 충돌, Query·Zustand·FN 이전 상태. 협업자 쪽 Master와 조율 |
| C2 | tasks.md 링크명 정정 | `:63·65`의 `info/2026-11-xx_vault-origin.md`·`2026-11-xx_cookie-subdomain.md`는 없는 이름. 실제는 `2026-11-11_isolated-origin.md`·`cookies-subdomains.md` |
| C3 | 옛 경로 참조(J1) | `plan/tasks.md:3`(roadmap.md → .old), `plan/extensibility.md:16`(stack-proposal.md → .old), `design/DESIGN_SPEC.md:3` |
| C4 | 이력 스크립트(J2) | `review/scripts/verify_design_tokens.py`가 옛 경로를 읽는다. 머리말에 "R10 전 기준" 한 줄 또는 그대로 |

## D. .old 이동 (링크 확인 후)
| 순서 | 항목 | 비고 |
|---|---|---|
| D1 | `refactor/R10-paths.md`, `R02b-A.md`, `R02b-B.md`(O1·O2) | 활성 언급 0, 대체: ARCHITECTURE §0·review/R02b-* |
| D2 | `refactor/inventory-{back,front,shared-infra}.md`(O3) | 활성 링크 3~4곳이 있어 **링크 갱신 동반**. 안 옮겨도 무방 |
| **옮기지 말 것** | `refactor/baseline.md`·`plan-review.md`·`schema-review.md`·`idempotency-review.md`, `info/…cookies-subdomains·isolated-origin` | 코드 주석·규약이 인용하거나 후속 PoC 입력(2번 판정, 코드 주석 3곳) |

## E. 결정이 필요한 것 (사용자·협업자)
| 항목 | 질문 |
|---|---|
| `refactor/screen-gap.md`(J4)·`account-lifecycle.md` | 기능정의서(v1.5)에 필요 화면(내 정보 수정·비밀번호 변경·조직 탈퇴 등)을 옮길지. 옮기기 전엔 유지 |
| `info/…graphify.md`(J6) | 도입 여부. 안 하면 .old |
| `docs/spec` 이전 버전 v1.1~v1.4 | 보관 vs 정리(git에 이력 있음) |
| `REFACTOR_PROCESS.md` | 리팩터 종료 후 기록으로 둘지 |
| 템플릿 구버전 3개(T1) | `liability/v0`·`life/v1`·`pet/v1` 제거 여부(협업자 영역). 웹이 구버전 초안을 노출하는지 먼저 확인 |
| 의존성 2건 | `front/ui`의 `@bozone/design-tokens`, `crypto-core`의 `@hpke/common` 선언 유지 여부 |
| `openapi-diff.ts breakingChanges` | prod import가 없다. 호출 스크립트·CI 확인 |
| 전역 에이전트(C1) | `~/.claude/agents`의 `reviewer`·`info-researcher`·중복 coder/debugger 정리 여부(사용자 영역) |

## F. 하지 않아도 되는 것(확인 완료, 정상)
- 미사용 파일 0건, 호이스팅 의존 0건, `data/insurers` 사용 중, ERD·API 문서 드리프트 없음, `.claude` 정의와 AGENTS §3 일치, 루트에 임시·백업 파일 없음, `logs/` 이미 없음.

## G. 활발히 변경 중이라 보류한 경로
`plan/decisions.md`, `plan/tasks.md`(C2·C3은 이 파일을 건드린다 → 커밋 사이에 작업), `plan/log/11-22·24`, `code/D053-*`·`FN-058-screen`, `review/D053-*`·`FN-0*`, `docs/api/*`·`erd/*`·`spec/*`, `back/Dockerfile`·`.dockerignore`, CI·csp-check·`tooling/{docker,fixtures,node-version,verify}`, `docs/architecture/`, `front/Dockerfile`·`nginx/`.

## H. 주의
- 환경: 기본 셸 Node 22.14는 `tooling/erd`를 못 돌린다(`ERR_UNKNOWN_FILE_EXTENSION`). `nvm use default`(22.23.5) 필요. `.nvmrc`는 22.23.4로 다르다(마이너 차이).
- 청소부의 1번 보고 기준 "결정에 반영되면 .old"는 틀렸다. 올바른 기준은 "코드 주석·규약이 인용하는가"다(D의 "옮기지 말 것" 참조).

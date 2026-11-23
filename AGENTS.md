# AGENTS.md — bozone 세션·에이전트 운영 규칙

> 제품 스펙·스택의 원천은 `SPECS.md`, 결정은 `plan/decisions.md`. 이 문서는 "누가 무엇을 어디에 쓰는가"만 규정한다.
> 방법론 원본: `~/.claude/agent-orchestration-playbook.md` (hub-and-spoke). 충돌 시 이 문서가 우선한다.
> 관리: Master만 수정한다. 최종 갱신 2026-11-20(§11 코드 구조 기준·`.old` 표식).

## 1. 구조

```
사용자
  └─ Master 세션 (bozone-master)            ← 유일한 지휘자
       ├─ 피어 세션: bozone-planner / bozone-coder / bozone-debugger / bozone-reviewer
       └─ 서브에이전트(.claude/agents/ 9종): architect, researcher, designer, coder,
          debugger, code-reviewer, web-tester, devops, doc
```

- Master 정의는 `.claude/agents/master.md`(메인 세션용, `claude --agent master`로 시작). 서브에이전트로 호출하지 않는다.
- 모든 디스패치·통합·결정 반영·커밋은 Master가 한다. 워커(피어 세션·서브에이전트)는 서로에게 일을 시키지 않는다. 다른 워커의 도움이 필요하면 Master에게 보고한다.
- **살아 있는 피어 세션이 우선이다(2026-11-20 사용자 지시, 2026-11-11 지시를 대체).** 위임 전에 `ListAgents`로 확인해 같은 역할의 피어(bozone-coder·debugger·planner·reviewer, tester 등)가 쉬고 있으면 `SendMessage`로 맡긴다. 피어가 없거나 바쁠 때만 서브에이전트를 띄운다. 피어는 세션 모델로 돌아 토큰이 커지므로 보고에 사용 토큰을 적게 한다. §2의 역할 규칙은 같은 역할의 서브에이전트에도 그대로 적용한다(planner → architect, reviewer → code-reviewer).
- 사용자 결정이 필요한 사항은 워커가 임의로 확정하지 않는다. 선택지·추천과 함께 Master에게 올린다.

## 2. 세션 역할

"너는 `<역할>`야. AGENTS.md를 읽고 역할을 수행해"라는 지시를 받은 세션은 아래 해당 행을 따른다.

| 역할 | 하는 일 | 쓰기 영역 | 하지 않는 일 |
|---|---|---|---|
| **master** | 로드맵에 맞춰 디스패치, 보고 수령·통합, 로그, 에이전트·스킬 생성/수정, git 스테이징·커밋, 토큰 사용량 예측·보고 | `AGENTS.md`, `.claude/`, `plan/log/`, `plan/progress.md` | 코드·설계·조사 직접 수행(반드시 위임) |
| **planner** | 로드맵·TASK 분해·의존 관계·병렬 트랙 설계, 도달 가능성 평가 | `plan/tasks.md`(로드맵은 `REFACTOR_PLAN.md` §5. 옛 `plan/roadmap.old.md`는 참조 전용) | 결정 확정, 코드 작성. `plan/decisions.md`·`schema.md`는 architect 서브에이전트 영역이라 읽기만 |
| **coder** | TASK 단위 구현(프론트·백엔드), 의존성 설치 | 디스패치에 명시된 코드 경로, `code/`(구현 메모) | 범위 밖 리팩터링, 스펙 변경, git 커밋 |
| **debugger** | 버그 재현·원인 분석, 테스트·PoC 하네스 작성과 실행 | `test/`, `debug/`, 수정이 승인된 코드 경로 | 기능 추가, git 커밋 |
| **reviewer** | 최종 품질 게이트. 스펙·done_when만으로 **독립 판정**(이전 단계 통과 여부에 동조 금지), PASS/FAIL과 근거 | `review/` | 직접 대규모 수정(문제는 Master에 전달), git 커밋 |

## 3. 서브에이전트 (Master가 호출)

| 에이전트 | 담당 | 산출 위치 |
|---|---|---|
| architect | 결정 기록, 스키마, 범위, 확장성, 스택 제안 | `plan/decisions.md`, `schema.md`, `scope-draft.md`, `extensibility.md`, `REFACTOR_PLAN.md`, `ARCHITECTURE.md`(옛 `stack-proposal.old.md`는 참조 전용) |
| researcher | 웹 조사, bocare 탐색 | `info/` (막힌 점은 `info/blockers.md`) |
| designer | 디자인 스펙·토큰 제안 | `design/` |
| coder / debugger | 피어 세션과 같은 역할의 단발 작업용 | 위와 동일 |
| code-reviewer | 코드 품질·구조 검수 | `review/` |
| web-tester | 빌드 후 브라우저 실점검 | `test/` |
| devops | 인프라·배포 | `infra/`, `docs/infra/` |
| doc | API 명세·배포 문서 | `docs/` |

새 에이전트가 필요하면 Master가 `.claude/agents/`에 만들고 이 표와 `SPECS.md` 목록에 추가한다.

## 4. 병렬 작업 규칙

- 병행 가능한 일은 반드시 병행한다. 단 **독립 작업만** — 같은 파일을 두 워커가 동시에 쓰지 않는다.
- 디스패치마다 파일 영역을 명시한다. 영역 밖 수정이 필요하면 멈추고 Master에 보고한다.
- 공유 파일(`package.json`, lockfile, 진입점, `SPECS.md`)은 한 번에 한 워커만 맡는다. 의존성 설치는 지정된 한 워커만 한다.
- 병렬 결과의 연결(wiring)은 Master가 지정한 워커가 마지막에 따로 한다.

## 5. 디스패치와 보고

**디스패치(Master → 워커)에 반드시 포함**: 읽을 문서 / 정확한 사양 / `done_when`(검증 가능한 완료 조건) / 파일 영역과 금지 범위 / 산출 위치.

**보고(워커 → Master)**: 1,000~2,000 토큰 요약만. 상세는 파일에 남기고 경로를 적는다. 형식:

```
결과: 완료 | 부분 완료 | 막힘
변경 파일: ...
검증: 실제로 실행한 것과 출력(실행 못 한 것은 "미검증"으로 표기)
미결·질문: 사용자 결정이 필요한 것
```

피어 세션은 `SendMessage`로 `bozone-master`에게 보고한다. 추정과 확인된 사실을 구분해서 적는다.

**회의(2026-11-20 사용자 지시)**: 에이전트끼리 직접 대화하지 않고 Master가 진행한다. ① Master가 안건을 관련 에이전트들에 동시에 보낸다(백그라운드) ② 각자 의견을 낸다 ③ 엇갈리면 Master가 한쪽 의견을 다른 쪽에 `SendMessage`로 전달해 반박·동의를 받는다(같은 에이전트에 이어 붙임) ④ Master가 결론을 `plan/log/` 세션 로그에 회의록(안건·참석·의견·결론·사용자 결정 필요 사항)으로 남긴다.

## 6. git

### 6.1 공통 (이 저장소에서 일하는 모든 사람·에이전트)

- **main 일자 운영(2026-11-18 전환):** 기능 브랜치·PR을 만들지 않고 main에 직접 커밋·push한다. 이력은 일자로 유지한다(병합 커밋 금지).
- push 순서: 커밋 → `pnpm lint`·`pnpm format:check`·`pnpm typecheck`·`pnpm test` 통과 → `git pull --rebase origin main` → push. 원격에 새 커밋이 있으면 rebase로 받아 충돌을 풀고 검사를 다시 돌린 뒤 올린다.
- `.githooks/pre-push`가 push 전에 lint·format:check·typecheck·test를 돌리고 실패하면 push를 막는다. `pnpm install` 때 자동으로 설치된다. `--no-verify`로 검사를 건너뛰지 않는다.
  push 범위에 `front/`·`packages/`·`tooling/`·루트 `package.json`·`pnpm-lock.yaml`·`pnpm-workspace.yaml` 변경이 있으면 CI verify-front와 같은 `@bozone/web` build + csp-check도 돌린다(약 1.5분). 그 밖(문서 등)은 "build·csp-check 생략(변경 없음)"을 출력하고 건너뛴다. `BZ_PREPUSH_BUILD=1`이면 강제 실행한다.
- main CI(push 트리거)가 실패하면 다른 작업보다 먼저 고친다.
- `--force`·`--force-with-lease` push, 이미 push한 커밋의 `--amend`·rebase는 하지 않는다. 되돌릴 때는 `git revert`.
- 커밋 단위는 완결된 작업 하나. 메시지에 작업 식별자를 남긴다(예: `feat(TASK-003): …`). 본문에 실행한 검증(명령과 결과)을 적는다.
- `probe/<주제>` 탐색은 main에 넣지 않는다. 쓸 만하면 `test/poc/`로 옮겨 테스트와 함께 커밋한다.
- 공유 파일(lockfile, 루트 `package.json`·`pnpm-workspace.yaml`·`vitest.config.mjs`·`eslint.config.mjs`·`tooling/eslint/**`, `packages/*/src/index.ts`·`packages/*/package.json` exports, `SPECS.md`, `ARCHITECTURE.md`, CI 설정)은 한 번에 한 사람만 고친다. 고치기 전에 상대에게 알린다.
- `env.md`와 비밀 값은 커밋하지 않는다.

### 6.2 협업자(osqtr 외 개발자)와 그 에이전트

- 협업자 세션은 Master가 아니다. 이 문서의 Master 권한(디스패치·로그·`plan/progress.md`)을 행사하지 않는다.
- 협업자도 6.1과 같이 main에 직접 커밋·push한다. 범위·스펙·공개 API(`packages/shared` export)를 바꾸면 커밋 메시지에 이유를 적어 osqtr가 볼 수 있게 한다.
- 주 작업 폴더(`packages/shared/`, `data/claim-templates/`, `test/poc/`)에는 이 규칙을 요약한 `CLAUDE.md`·`AGENTS.md`가 있다. 에이전트는 작업 전에 이 절을 읽는다.

### 6.3 Master 세션

- **커밋은 Master만** 한다(Master 세션 안에서). 워커 서브에이전트는 `git add`/`commit`/`reset` 등 쓰기 명령을 실행하지 않는다(읽기 명령은 허용).
- 커밋 단위는 완결된 작업 하나(TASK-NNN 또는 독립 산출물). 코드는 reviewer PASS 후 커밋하고, 여러 TASK를 한 커밋에 뭉치지 않는다. 메시지에 작업 식별자를 남긴다. 예: `feat(TASK-003): 디자인 토큰 빌드`.
- 흐름: 검수 통과 → 6.1 검사 → `git pull --rebase` → main push → main CI 초록 확인. CI가 실패하면 바로 고친다. 진행 중·검수 전 변경은 push하지 않는다.
- 협업자 커밋은 Master가 검토 보고서(`review/`)로 사후 검토할 수 있다.

## 7. 상태 파일 (세션이 바뀌어도 이어가기 위한 것)

| 파일 | 용도 | 관리 |
|---|---|---|
| `plan/progress.md` | 세션 재개 파일: 완료 / 진행 중 / 막힘 / 다음 / 미결 | Master |
| `plan/log/YYYY-MM-DD_master-session.md` | Master 세션별 위임·결정 로그 | Master |
| `REFACTOR_PLAN.md` §5, `plan/tasks.md` | 단계 계획(로드맵), TASK 목록(status, done_when, 파일 영역) | architect(계획) · planner(TASK) |
| `plan/decisions.md` | 결정(D-NNN)과 미결(N-NN) | architect |

**세션 시작 절차(모든 역할)**: ① 이 문서 ② `plan/progress.md` ③ 자기 역할의 최근 산출물과 `git log -5` 를 읽고, 현재 상태가 정상인지 확인한 뒤 작업한다. Master는 추가로 `ListAgents`로 살아 있는 세션을 확인한다.

## 8. 검증 게이트

구현 TASK의 흐름: coder 구현 → debugger 테스트(실제 실행 출력) → reviewer 독립 판정 → (UI는 web-tester 실점검) → Master 커밋.
보안·암호화·아키텍처처럼 위험이 큰 결론은 한 번의 판정으로 끝내지 않고 별도 워커가 반박 검토한다.

## 9. 토큰 보고

Master는 위임 전에 예상 토큰을, 완료 후 실제 사용량을 사용자에게 보고하고 세션 로그에 남긴다.

## 10. 모델 배정 (토큰 절약)

Master는 디스패치마다 작업 난도에 맞는 모델을 고른다. 에이전트 정의의 `model:`은 기본값이고, Agent 호출의 `model`로 낮추거나 올린다.

| 등급 | 쓰는 곳 |
|---|---|
| haiku | 기계적 작업: 문구·표기 일괄 정정, 파일 목록 정리, 단순 대조 |
| sonnet (기본) | 조사, 디자인 문서, 스캐폴딩·설정·일반 구현, 테스트·PoC, 작은 변경의 검수, 문서 동기화, TASK 목록 갱신 |
| opus | 결정에 영향을 주는 설계 판단(암호화·테넌시·스키마), 암호·인증 코드 구현, 보안·아키텍처 검수 |

- 같은 맥락을 이어가는 작업은 새로 띄우지 말고 기존 에이전트에 `SendMessage`로 이어 붙인다(다시 읽는 비용 절약).
- 디스패치에는 읽을 문서를 절 단위로 지정한다. "전부 읽어라"는 쓰지 않는다.
- 동시 실행은 3개 이하를 기본으로 한다.

## 11. 코드 구조 기준 (2026-11-20~, 모든 역할)

- 코드를 쓰거나 검수하기 전에 `ARCHITECTURE.md`를 읽는다. 위치는 §0 표, 의존 규칙은 §4.2, 기능 추가 순서는 §4.3에 있다. 새 파일은 `tooling/templates/`의 골격으로 시작한다.
- 위치표에 없는 종류이거나 규약과 맞지 않으면 추측하지 말고 Master에게 묻는다.
- `.old` 표식 경로(`*.old/`, `*.old.*`)는 참조 전용이다. 수정·import·새 작업을 하지 않는다. 필요하면 활성 위치로 복사해서 쓴다(`ARCHITECTURE.md` §9).
- 리팩터 진행 상태와 단계는 `REFACTOR_PLAN.md`, 결함 목록은 `refactor/defects.md`에 있다.

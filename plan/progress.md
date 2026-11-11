# Progress (세션 재개 파일)

갱신: 2026-11-11 / 관리: Master. 상세 이력은 `plan/log/`.

## 완료
- 조사: bocare 기능 분석, 청구서식·팩스, Expo 웹뷰, Lightsail 배포, graphify (`info/`)
- 설계: scope-draft, schema v0.4, stack-proposal v0.3, extensibility, decisions(D-001~D-023 일부 하위 번호 포함)
- 디자인: `design/DESIGN_SPEC.md` v0.2(블루 확정, 다크는 토큰만, Pretendard 임시), `design/tokens.draft.json`
- 운영: `AGENTS.md` 정립, 에이전트 9종, 커밋 93c62b9까지

## 진행 중 (2026-11-11 디스패치)
- architect(서브에이전트): N24 결정 기록 + 타당성 검토 + schema/scope-draft 반영
- bozone-planner: `plan/roadmap.md`, `plan/tasks.md` 초안
- bozone-coder: TASK-001 모노레포 스캐폴딩 + `packages/design-tokens`
- bozone-debugger: `test/poc/webcrypto-key-persistence` PoC 하네스
- bozone-reviewer: DESIGN_SPEC·토큰 독립 검증 → `review/`

## 막힘
- 없음

## 다음
- 위 5건 보고 통합 → 작업 단위별 커밋 → 로드맵 기준 다음 TASK 디스패치

## 미결 (사용자 결정 필요)
- N25(민감정보 열람 시 TOTP 필수), N26(개인→조직 데이터 이관), N27(조직 솔루션 형태), N6 잔여(팩스·문자 과금)
- E9 제외 승인, PDF 생성 위치(브라우저/서버), graphify 도입 시점·백엔드
- N1, N7, N19~N22 (`plan/decisions.md`)
- `env.md` 커밋 여부 또는 `.gitignore` 추가

## 알아둘 것
- N24 사용자 결정: 기기 보관 키 + 복구 없음(덮어쓰기) + 토큰·MFA 문지기
- 토큰 원천은 `packages/design-tokens/tokens.json` 하나로 유지. `design/tokens.draft.json`은 reviewer 검증 후 Master가 삭제

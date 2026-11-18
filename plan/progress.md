# Progress (세션 재개 파일)

갱신: 2026-11-18 / 관리: Master. 상세 이력은 `plan/log/`, TASK 상태는 `plan/tasks.md`(일부 상태 미반영: 019/019b/004b/004c/002b/020/020b/020c 완료).

## 완료 (origin/main 반영)
- 운영: `AGENTS.md`(서브에이전트 기본, 모델 배정 §10, 검수 통과 커밋 즉시 push)
- 설계: D-024, schema v0.7, scope-draft v0.7, stack-proposal v0.6, extensibility v0.6, roadmap·tasks v0.3, DESIGN_SPEC v0.3
- 코드: design-tokens(001/001b/001c), lint·CI(004/004b/004c), packages/shared(019/019b)
- 협업자 병합: TASK-060 청구 템플릿 엔진(engine), 보장분석 엔진(coverage-engine) + PoC 2개(test/poc/claim-wizard, coverage-analysis, 참고용)
- apps/web(TASK-020/020b/020c): 라우터·Query·Zustand·API 클라이언트·PWA·keystore 경계, /claims/new(템플릿 엔진), /coverage(보장분석), 루트 `pnpm dev` 한 번으로 실행
- PoC: 002/002b(키 영속성), 071(PDF, 폰트는 `npm run fonts` 다운로드)
- 조사: graphify, 091, 100~103

## 진행 중
- 협업자 PR 23개 검토 완료(2026-11-18, `plan/log/2026-11-18_master-session.md`, `review/PR-0NN_*.md`)
  - 승인(osqtr 병합 대기): #7·10·13·18·20·21·22·23·24·26·27 (#26 → #27 순서). shared/src/index.ts export 줄 충돌로 병합마다 나머지 리베이스 필요
  - 변경 요청(협업자 수정 대기): #6·9·12·14·15·16·17·19·25·28 / 보존: #8·11
  - 결정 D-025~D-036, 미결 N40~N43(N41~43 법률 검토 대기), tasks v0.4(신규 TASK-004d: 012 → 004d → 014)

## 막힘
- Docker·PostgreSQL 없음 → 010~013, 015 통합 테스트 등 '환경 대기'
- 실기기 PoC(002b 실행, 034, 071b, 102b, 103b): 고정 HTTPS 주소·시험 담당·기기 필요

## 다음 (lockfile 슬롯 순서, 한 번에 하나)
1. ~~TASK-030~~(완료, PR 4) → 2. TASK-021 packages/ui(스펙 DESIGN_SPEC v0.4 §5 준비됨) → 3. TASK-014 apps/api 골격 → 078 → 050
- 소규모: stack-proposal PRF 잔여 서술 정리, tasks.md 상태 갱신, design/tokens.draft.json 삭제

## 미결 (사용자 결정 필요)
- 신규(2026-11-18): N40 premium_cycle, N41 legal hold·보관 기간, N42 구버전 동의·보유기간, N43 미성년 판정 기준일 / TASK-031 memory keystore 격리 방식(하위 경로 분리 시 032 담당 여부)
- 보안: N25, N29+N31, N30, N39 / 구조: N28, N38, N34, N37, N32 / 제품: N26, N27, N6 잔여, N35, E9, N1, N7, N19~N22
- 신규(2026-11-13): 보장분석 raw* 원문 취급 규칙, shared export 네임스페이스, PoC npm·tailwind 예외 기록, 360px 헤더(모바일 내비), 상태관리 규칙 문서화(Query=서버, Zustand=소수 전역, 민감 평문 전역 금지)
- 기타: N36, N33, graphify 도입 시점, `env.md` 처리

## 알아둘 것
- 피어 세션 쓰지 않음. 역할은 서브에이전트
- typescript 6.0.3 고정, pnpm 11.28.9, Node 22(로컬 22.14 → jsdom 29.1.1 고정)
- 커밋은 Master만, 파일 지정 스테이징(`env.md` 제외), test/web PNG는 gitignore
- main 직접 push 금지(훅). 브랜치→PR→CI 초록→squash 병합. 협업자 PR은 사용자만 병합(AGENTS.md §6)

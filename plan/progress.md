# Progress (세션 재개 파일)

갱신: 2026-11-11 저녁 / 관리: Master. 상세 이력은 `plan/log/`, TASK 상태는 `plan/tasks.md`.

## 완료 (origin/main 반영)
- 운영: `AGENTS.md`(서브에이전트 기본, 모델 배정 §10, 검수 통과 커밋 즉시 push)
- 설계: D-024(기기 보관 키·복구 없음·토큰/MFA 게이트), schema v0.7, scope-draft v0.7, stack-proposal v0.6, extensibility v0.6, roadmap·tasks v0.3
- 디자인: DESIGN_SPEC v0.3(reviewer PASS)
- 코드: TASK-001/001b/001c(design-tokens), TASK-004(lint·vitest·CI, 첫 CI success)
- PoC: TASK-002(키 영속성 하네스, 데스크톱 Chrome만 확인), TASK-071(브라우저 PDF 생성 가능 근거)
- 조사: graphify, TASK-091(Lightsail), TASK-100(저장소 퇴출), TASK-101~103(곡선·HPKE, 격리 오리진, 쿠키)

## 진행 중
- TASK-019 `packages/shared` 골격(coder, sonnet) — lockfile 슬롯
- TASK-004c ci.yml 보강(devops, haiku)
- TASK-002b PoC 하네스 보강(debugger, sonnet)

## 막힘
- Docker·PostgreSQL 없음 → TASK-003, 010~013 등 '환경 대기'(사용자: Docker 설치 여부)
- 실기기 PoC(002b 실행, 034, 071b, 102b, 103b): 고정 HTTPS 주소·시험 담당·기기 필요

## 다음
- TASK-004b(경계 lint 보강) → lockfile 대기열 030 → 078 → 050 → 014 → 020 → 021
- stack-proposal §2·§3·§4-2·§8의 PRF 잔여 서술 정리(소규모)

## 미결 (사용자 결정 필요)
- 보안: N25(TOTP 필수 범위), N29+N31(다중 기기·분실 절차), N30(조직 에스크로), N39(KCMVP 요건 검토)
- 구조: N28(PDF 생성 위치), N38(crypto-worker 제거, 추천 A), N34(S2=Lightsail 인스턴스+compose), N37(PoC용 Expo 셸), N32
- 제품: N26, N27, N6 잔여(팩스·문자 과금), N35(문자 벤더), E9 제외 승인, N1, N7, N19~N22
- 기타: 글꼴 px/rem(N36), D-018 개정(N33), graphify 도입 시점, `env.md` 처리, PDF PoC 폰트 18MB 커밋 여부

## 알아둘 것
- 피어 세션(bozone-planner/coder/debugger/reviewer)은 더 쓰지 않음. 역할은 서브에이전트로 수행
- typescript 6.0.3 고정(typescript-eslint가 TS 7 미지원), pnpm 11.28.9, Node 22
- 커밋은 Master만, 파일을 지정해 스테이징(`env.md`, 폰트 ttf 제외)

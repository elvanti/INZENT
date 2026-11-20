# Progress (세션 재개 파일)

갱신: 2026-11-19('다음' 절) · 2026-11-18(나머지) / 관리: Master. 상세 이력은 `plan/log/`, TASK 상태는 `plan/tasks.md`(일부 상태 미반영: 019/019b/004b/004c/002b/020/020b/020c 완료).

## 완료 (origin/main 반영)
- 운영: `AGENTS.md`(서브에이전트 기본, 모델 배정 §10, 검수 통과 커밋 즉시 push)
- 설계: D-024, schema v0.7, scope-draft v0.7, stack-proposal v0.6, extensibility v0.6, roadmap·tasks v0.3, DESIGN_SPEC v0.3
- 코드: design-tokens(001/001b/001c), lint·CI(004/004b/004c), packages/shared(019/019b)
- 협업자 병합: TASK-060 청구 템플릿 엔진(engine), 보장분석 엔진(coverage-engine) + PoC 2개(test/poc/claim-wizard, coverage-analysis, 참고용)
- front/web(구 apps/web, TASK-020/020b/020c): 라우터·Query·Zustand·API 클라이언트·PWA·keystore 경계, /claims/new(템플릿 엔진), /coverage(보장분석), 루트 `pnpm dev` 한 번으로 실행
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

## 다음 (2026-11-19 갱신, main 427f04b 기준. 위 '진행 중'·'완료'는 11-18 기록이라 일부 지났음)
기능정의서(xlsx)의 '대기' 행과 같은 목록이다. 위에서부터 차례로.

착수 가능(결정 필요 없음)
1. 청구 민감 항목 암호화 저장: 템플릿 `sensitive` 항목 → `claim.values_enc`(DB 0007·엔진 분리 완료, API·화면 연결 남음, D-013)
2. TASK-067 잔여: 청구 메모·지급금액·지급일·숨김(soft) 삭제(DB 컬럼 있음)
3. TASK-047 잔여: 보험 계약 증권 파일 브라우저 암호화 업로드
4. 엔진만 있는 기능의 API·화면 연결: 엑셀 일괄 등록(045), 청구 당사자 자동 채움(F09), 상담·일정·실적, 사용량 API(S04), 요금제·구독(080), 실손 예상 보험금, 알릴의무
5. TASK-096 API 명세·배포 문서(`docs/`)
6. TASK-083 약관·처리방침·위탁 동의 버전
7. TASK-023·053·081 운영자 콘솔(apps/admin)
8. TASK-066 생명·펫·배상책임 템플릿(051 양식 데이터 수집 선행, 사용자 bocare 로그인 필요)

결정 대기(번호 = 미결 항목)
- 보안: 038 새 기기 등록·승인(N29·N25) → 039 분실 선언·파기(N31) → 035 암호화 반박 검토 / 033b TOTP 필수 정책(N25)
- 청구 전송: 072 PDF 생성 위치(N28) → 074 수동 발송·전달 상태 → 073 팩스(N19) / 076 문자·알림톡(N35)
- 배포: 090·093·094 운영 배포(N34·N38) → 092 백업·복구 → 099 웹 코드 공급망 통제 / 095 앱 웹뷰 셸(N32·N37)
- 정책·법률: 084 해지·반출(N41) / 085 개인→조직 이관(N26) / 085b 에스크로 키(N30) / 046b 주민번호 상시 보관(N1)

사용자 협조(실기기·도메인): 071b PDF 모바일 실측, 102b 격리 오리진 키 보관, 103b Safari 쿠키 수명
- 소규모: tasks.md 상태 갱신(완료 TASK 다수 미반영)

## 미결 (사용자 결정 필요)
- 신규(2026-11-18): N40 premium_cycle, N41 legal hold·보관 기간, N42 구버전 동의·보유기간, N43 미성년 판정 기준일 / TASK-031 memory keystore 격리 방식(하위 경로 분리 시 032 담당 여부)
- 보안: N25, N29+N31, N30, N39 / 구조: N28, N38, N34, N37, N32 / 제품: N26, N27, N6 잔여, N35, E9, N1, N7, N19~N22
- 신규(2026-11-13): 보장분석 raw* 원문 취급 규칙, shared export 네임스페이스, PoC npm·tailwind 예외 기록, 360px 헤더(모바일 내비), 상태관리 규칙 문서화(Query=서버, Zustand=소수 전역, 민감 평문 전역 금지)
- 기타: N36, N33, graphify 도입 시점, `env.md` 처리

## 알아둘 것
- 피어 세션 쓰지 않음. 역할은 서브에이전트
- typescript 6.0.3 고정, pnpm 11.28.9, Node 22(로컬 22.14 → jsdom 29.1.1 고정)
- 커밋은 Master만, 파일 지정 스테이징(`env.md` 제외), test/web PNG는 gitignore
- main 일자 운영(2026-11-18 전환, AGENTS.md §6): 브랜치·PR 없이 main에 직접 커밋, push 전 훅이 lint·format·typecheck·test 검사

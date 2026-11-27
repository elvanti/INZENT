# TASK-UX-20 앱 셸 적용

변경: front/web/src/app/AppLayout.tsx(AppShell 사용, 모듈 CSS 삭제), pages/HomePage.tsx(최소 대시보드), features/customers/index.ts(useListCustomersQuery 재export 1줄), front/ui AppHeader.tsx 삭제·index.ts 줄·components.test AppHeader 블록 삭제, 테스트(routes·auth·app-harness).

결정
- 메뉴: ui `navItems`에서 calc·disclosure·insurers 숨김, 조직 href를 /organization으로 덮어씀(ui 기본은 /org).
- 역할 문자열은 membership.role 그대로(owner·admin만 조직).
- Topbar orgName = "조직 · 역할", 로그아웃·조직 바꾸기는 logoutSlot.
- 홈 "진행 중 청구" = draft·awaiting_signature·signed·document_ready(drafting+untact 탭 합침, 상태별 StatusBadge 개수).
- 페이지 머리말은 홈만 PageHeader. 나머지는 features 본문이라 미변경.

남은 이슈: verify 중 front/ui/test/customer-combobox.test.tsx(UX-13 미커밋 파일) 1건 실패 — 이 TASK 무관.

## 통합(라우트·메뉴 연결)
- 라우트 /tools/indemnity, /tools/disclosure, /insurers 추가(pages/IndemnityCalcPage·DisclosureToolPage·InsurersListPage 얇은 래퍼). 메뉴 숨김 제거, href는 AppLayout HREF 맵으로 덮어씀. 로그인한 모든 역할에 개방.
- verify 재실행 시 prettier·coverage·claims-pdf 실패는 재현되지 않음(다른 워커가 수정한 것으로 추정).
- csp-check 실패 105건: (1) date-fns unicodeTokens 안내 URL(DatePicker 계열), (2) packages/shared/src/insurer-portal/data.ts의 보험사 포털 URL 문자열 약 104개. 둘 다 요청 안 하는 문자열이지만 tooling/csp-check/check.mjs 허용 목록(공유·보안 파일)에 없다 — Master 결정 대기.
- csp-check 해결: tooling/csp-check/check.mjs가 insurer-portal/data.ts의 정확한 URL만 링크 전용 허용(CSP 헤더 무변경, 주석 기재), date-fns 안내 URL 정확 일치 1건 추가, 테스트 추가. 포털 링크는 target=_blank rel="noopener noreferrer" 확인. verify exit 0, build·csp-check 통과.
- 검수 반영: csp 링크 허용을 link-allowlist.snapshot.json 대조로 변경(http는 경고, 인계 review/handoff/2026-11-27_insurer-portal-http.md). 고객 폼 성별 수동 선택(주민번호 유효 시 읽기 전용 파생), Row 도움말·오류를 Label 밖+aria-describedby, 새 경로 3개 비로그인 테스트. verify exit 0.

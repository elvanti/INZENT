# TASK-UX-20 앱 셸 적용

변경: front/web/src/app/AppLayout.tsx(AppShell 사용, 모듈 CSS 삭제), pages/HomePage.tsx(최소 대시보드), features/customers/index.ts(useListCustomersQuery 재export 1줄), front/ui AppHeader.tsx 삭제·index.ts 줄·components.test AppHeader 블록 삭제, 테스트(routes·auth·app-harness).

결정
- 메뉴: ui `navItems`에서 calc·disclosure·insurers 숨김, 조직 href를 /organization으로 덮어씀(ui 기본은 /org).
- 역할 문자열은 membership.role 그대로(owner·admin만 조직).
- Topbar orgName = "조직 · 역할", 로그아웃·조직 바꾸기는 logoutSlot.
- 홈 "진행 중 청구" = draft·awaiting_signature·signed·document_ready(drafting+untact 탭 합침, 상태별 StatusBadge 개수).
- 페이지 머리말은 홈만 PageHeader. 나머지는 features 본문이라 미변경.

남은 이슈: verify 중 front/ui/test/customer-combobox.test.tsx(UX-13 미커밋 파일) 1건 실패 — 이 TASK 무관.

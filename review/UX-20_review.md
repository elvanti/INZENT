# UX-20 검수 (reviewer, 독립 판정)
판정: 조건부 PASS

## 실행
- typecheck·lint 통과. build·csp-check 통과(104 파일).
- 테스트: 루트에서 `vitest run front/web` 34파일 300건 통과. `pnpm --filter @bozone/web test`는 cwd가 front/web라 claims-pdf 픽스처 상대경로 ENOENT(기존 문제, UX-20 무관, 별도 결함).

## 항목
1. 메뉴/권한: org 메뉴 roles owner·admin. 라우트 `/organization`은 RequireAuth 아래 그대로, OrganizationPanel이 roleCan('member.manage')로 화면 가드, 서버가 최종 권한. 메뉴 숨김만 의존하지 않음. PASS(기존 홈의 roleCan 카드가 메뉴로 이동).
2. 로그아웃: 기존 logout()·busy 흐름 그대로 logoutSlot에 재사용. PASS.
3. 홈 쿼리: 고객 name만 사용(CustomerList와 같은 useListCustomersQuery, 복호화 필드 미사용). 청구는 claimNo·insuredName·status(기존 목록과 같은 쿼리). PASS.
4. "제출 대기" = drafting: FAIL(의미 불일치). drafting 탭은 draft·signed·document_ready, 라벨 "작성 중"이다(shared claims/history.ts). 제출 전 대기는 맞지만 "서명 대기"(awaiting_signature=untact 탭)가 빠진다. 섹션 제목을 "작성 중 청구"(CLAIM_TAB_LABELS.drafting)로 바꾸거나, 제출 대기를 draft·signed·document_ready·awaiting_signature로 정의해 사용자 확인 필요.
5. 잔재: AppHeader 참조 0(front/ui·front/web·docs), AppLayout.module.css 삭제됨. HomePage는 Page.module.css(cards)를 계속 사용 — UX-20 완료 기준상 홈 구 CSS 잔재 여부는 Master 판단. index.ts 줄도 정리됨.

## 사소
- Topbar에 "조직 · 역할" 합쳐 표시, 홈 섹션 h2·목록이 비스타일(UX-16 이후 정리 권장).
- 홈 customers.isError 처리 없음(오류 시 빈 상태로 보임). 낮음.

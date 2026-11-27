# TASK-UX-26 보장분석 화면 개편

변경: front/web/src/features/coverage-analysis/CoveragePanel.tsx(재작성), CoveragePanel.module.css 삭제, front/web/test/coverage.test.tsx(문구·접힘 반영).
- 입력은 Collapsible(Card). 분석 성공 시 자동 접힘, "입력 다시 열기"/수정 가능.
- "파싱" 문구 제거 → "분석 결과". 사용법 보기 Dialog(영상 준비 중 자리표시).
- 결과: 요약 Card 3개, 가입 특약 Table, 보장별 분석 Table(진단은 StatusBadge). 저장 버튼은 disabled + Tooltip "곧 제공".
- 저장 안내문 유지.
남은 이슈: customers.test(2건)·claims-pdf M1 실패는 타 작업의 customers 미완료 변경 영향으로 보이며 UX-26 범위 밖(verify 전체는 이 때문에 exit 1).

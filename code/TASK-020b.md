# TASK-020b 구현 메모: apps/web 보장분석 통합 + 단일 dev 서버

## 변경 파일
- `apps/web/src/features/coverage-analysis/{analysis.ts,CoveragePanel.tsx,CoveragePanel.module.css}`, `src/pages/CoveragePage.tsx`, `HomePage.tsx`(진입 카드), `Page.module.css`, `routes.tsx`(`/coverage`), `AppLayout.tsx/.module.css`(내비 "보장분석", 좁은 화면 wrap)
- `apps/web/test/coverage.test.tsx`, `apps/web/README.md`
- 루트 `package.json` scripts: `dev`, `preview`

## 결정
- 엔진은 `@bozone/shared` 의 `parseAndNormalizePolicy` + `analyzeCoverage` + `SAMPLE_COVERAGE_MASTER` 그대로 사용(표시 문구는 엔진 출력).
- 샘플 증권 텍스트는 shared fixture 가 패키지 export 가 아니라서(packages 수정 금지) `analysis.ts` 에 복제(지어낸 값).
- 마스킹 `maskRrn`: 파싱 결과·경고 등 화면에 다시 보이는 문자열에 적용. 입력 textarea 는 사용자가 방금 입력한 값이라 그대로 둠.
- 폴더명 `coverage/` 는 루트 .gitignore(`coverage/`)에 걸려 `coverage-analysis/` 로 지음.
- 상태는 컴포넌트 useState 만, 저장·로그·네트워크 없음. 표는 가로 스크롤 컨테이너.

## 남은 이슈
- 360px 실브라우저 확인은 미수행(CSS 상 가로 스크롤 방지만 설계). web-tester 점검 권장.
- 마스터 권장 금액은 엔진 README대로 미검증 샘플.

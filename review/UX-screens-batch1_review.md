# UX 화면 묶음 1 검수 (UX-20·21·22·26·31·33·34, 라우트·메뉴, csp-check)

판정: **조건부 PASS** (2026-11-27, reviewer 독립 판정)

## 실행
- `pnpm verify`: 통과(vitest 188 files / 2338 tests passed, ERD·openapi·codegen·nginx 헤더 일치)
- `pnpm --filter @bozone/web build`: 성공
- `node tooling/csp-check/check.mjs front/web/dist front/web/security-headers.json`: "CSP·서드파티 검사 통과: 103개 파일"

## 항목별
1. 회귀: 등록 요청 필드(rrnFront6, rrnBack1=첫 숫자, birthDate null, 하이픈 휴대폰, writeSensitive 7자리 암호화) 유지, 테스트로 확인. 보장분석 로직(runAnalysis·maskRrn·maskRrnFull) 불변, 표현만 교체. '관계'는 RecordPanels 소관이라 이번 변경 밖.
2. 면책: 계산기(InlineNotice)·고지의무(InlineNotice)는 조건 없이 항상 렌더. PASS.
3. csp-check: 아래 지적 M-1.
4. 스타일: 새 CSS Module 없음(CoveragePanel.module.css 삭제만). `style=`·`<style>` 없음. PASS.
5. 라우트: 새 3개 모두 `RequireAuth` 하위. PASS(구조상). 비로그인 테스트는 기존 /claims/new만 있고 새 경로 전용 없음(L-2).
6. 접근성: 계산기·보장분석은 Label htmlFor, TableHead 사용, 복사 버튼 aria-label 있음. 지적 L-1.

## 지적
- **M-1 (중간) tooling/csp-check/check.mjs:~40** 허용 URL을 data.ts에서 정규식으로 자동 수집한다. 정확 일치(경로·쿼리 덧붙임 차단)는 맞지만 (a) `http://` 허용(kbinsure, upride)이 그대로 통과하고 https 강제 없음, (b) 데이터에 쿼리(`?vMode=PC`)가 있어도 자동 허용, (c) 데이터에 URL이 추가되면 리뷰 없이 허용됨. 허용은 문자열 존재만 보므로 `fetch(그 URL)`도 통과하나 CSP connect-src가 실제 요청을 막으므로 허용 가능한 수준. 개선: 수집 시 https만(예외는 명시 목록+이유), 필요하면 쿼리 허용 여부 명문화, 허용 URL 개수/스냅샷을 테스트로 고정.
- **M-2 (중간) CustomerForm.tsx 성별** 성별 입력이 읽기 전용(주민번호 파생)으로 바뀌어 주민번호 없는 신규 고객은 성별을 입력할 수 없다(기존 라디오 기능 상실). 의도 여부를 Master 확인.
- **L-1 (낮음) CustomerForm Row** 메모 칸에서 Label이 Textarea와 도움말 문단을 함께 감싸 접근 가능한 이름이 길어짐. 오류 문구도 aria-describedby 연결 없음.
- **L-2 (낮음)** 새 3개 경로의 비로그인 리다이렉트 테스트 추가 권장.

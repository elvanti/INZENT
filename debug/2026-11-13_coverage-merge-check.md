# 보장분석(coverage-analysis) 병합 후 점검 (2026-11-13)

## 1. 루트 검사(실제 실행)
`pnpm lint && pnpm typecheck && pnpm test`: lint 무출력 통과 / typecheck(design-tokens, shared, web) 통과 / vitest 9파일 187건 통과.

## 2. 경계·의존성
- shared/coverage-analysis import: `zod`(types.ts)와 내부 `./*.js`뿐. `../codes.js` 등 shared 외부 참조 없음. shared package.json 의존성은 zod 4.6.7 그대로(추가 없음), sideEffects:false.
- 전용 API 검색(window/document/process/node:/Buffer/fetch/console/localStorage): 없음. 파싱·계산은 순수 함수라 web·api 양쪽에서 사용 가능.
- 주의(경미): money.ts `toLocaleString('ko-KR')` 4곳 -> Node의 ICU 구성(small-icu)에 따라 포맷이 달라질 수 있음(현대 Node는 full-icu라 실위험 낮음, 추정). dates.ts `new Date(y, m, 0).getDate()`·`toLocalDateString`은 실행 환경 시간대 의존(서버 UTC vs 브라우저 KST) 가능성 -> 납입 횟수·만기 계산이 앱/서버 간 달라질 수 있음. 테스트가 통과하므로 현재 케이스는 문제 없으나 TZ 변경 실행은 미검증.

## 3. 개인정보
- 정규식 스캔(주민번호 `\d{6}-?[1-4]\d{6}`, 휴대전화, 지역번호 전화): shared src/test/fixtures, PoC src/test/scripts 모두 0건. 실명 필드·고객명 데이터 없음.
- fixtures/coverage-samples.ts 1행에 "상품명·증권번호는 지어낸 값" 명시. 증권번호 형태 `2024-0299182`, `2023-8841290`, `2023-5510294`, `2022-0001`은 보험사 실제 증권번호 체계(대개 10자리 이상 숫자)와 다른 `연도-숫자` 형태이고 순차/짧은 값 포함 -> 가상으로 판단(추정).
- PoC data/samples.ts: 같은 증권번호 값(2024-0299182 등)을 재사용하나 "가상" 주석은 없음(`cust_temp_01` 등 임시 ID, 'pol_001'). 주석 추가 권장. 상품명(현대해상 퍼펙트플러스 종합보험2105, 내Mom대로 보장보험2401 등)은 실제 상품명으로 보이며 개인정보 아님. 출처는 AI Studio 프로토타입 이관(master-sample.ts 헤더 명시), 작업지시서 표준 포맷 샘플로 표기. 
- master-sample.ts(1,285줄): 표준 보장 10그룹 113항목, 이름·번호류 없음. 헤더에 "권장 금액·키워드 미검증" 명시 -> 상담 사용 전 기준 확정 필요(데이터 신뢰성 사안).
- 샘플 증권번호가 실제 증권번호와 우연히 일치할 가능성은 배제 불가(미검증).

## 4. 민감정보 처리(D-024 관점)
- 엔진은 순수 변환이다: 저장·로그·네트워크 호출 없음(console/fetch 없음). parsePolicyText는 `증권번호` 줄 위치만 쓰고 번호 값 자체는 RawParsedPolicy에 담지 않음(types.ts에 policyNumber 필드 없음). 주민번호·성명은 인식·마스킹·제거 로직이 없고, 붙여넣은 원문 중 규칙에 안 맞는 줄은 버려지는 것으로 보이나 `rawProductName` 등 raw* 필드는 원문 줄을 그대로 보존 -> 증권 텍스트에 개인정보가 섞이면(예: 상품명 줄 자리에 계약자명) 반환값에 그대로 실림.
- 위험: (a) 엔진이 "원문 텍스트가 민감정보일 수 있다"는 계약을 코드·README에 명시하지 않음. 호출 측이 D-024(기기 보관 키 암호화 후 저장) 경로를 우회해 평문 저장·로깅하기 쉽다. (b) PoC는 정책 목록과 마스터 DB를 `localStorage`에 JSON 평문 저장(CoverageAnalysisModule.tsx 52·95·122·130행). 샘플 데이터뿐이고 App.tsx에 안내 문구가 있으나, 실데이터를 붙여넣으면 D-024 위반 형태. PoC에 실데이터 금지 경고 필요. (c) 제품 이식 시 파싱은 클라이언트(복호화 후 메모리)에서만 수행하고 서버·로그로 raw* 전달 금지 규칙을 architect가 정해야 함(설계 사안, Master 반환).

## 5. index.ts export * 충돌
- 최상위 export 이름 비교(coverage-analysis 52개 vs 기존 shared 97개): 현재 충돌 0건(comm 실행 결과). TS 이름 충돌 시 export * 는 모호 이름을 조용히 제외하므로 typecheck가 못 잡는 위험은 있으나 현재는 해당 없음.
- 향후 위험: `types.ts`가 `RenewalType`, `PolicyStatus`, `CoverageStatus` 같은 범용 이름과 `InsurancePolicy` 등 도메인 모델을 shared 최상위에 직접 노출. schemas.ts·codes.ts에 계약/증권 모델이 추가되면 충돌 가능성이 높음(특히 Policy/Coverage/Customer류). 완화: coverage-analysis 접두어 또는 네임스페이스 export(`export * as coverage`) 검토(architect). 
- 부가: `./fakes`는 별도 엔트리라 무관.

## 6. PoC(test/poc/coverage-analysis)
- lockfile: npm package-lock.json(2,750줄) 커밋됨. claim-wizard와 동일하게 pnpm 단일 규칙의 예외. 이전 점검에서 지적한 대로 예외 근거 문서(ci-policy/decisions) 없음 -> 미해소.
- tailwind: tailwindcss ^3.4.19 + postcss + autoprefixer 사용(tailwind.config.js). D-023(CSS Modules + 의미 토큰 CSS 변수)과 불일치 -> 제품 이식 시 스타일 전면 재작성 필요. PoC 한정이면 허용이나 README에 "이식 불가 스타일" 명시 권장. 소스 alias로 shared를 직접 사용하는지는 vite.config.mjs 상세 미검토.
- CI 영향: eslint globalIgnores에 `test/` 포함, vitest include는 packages/apps/tooling만, pnpm -r typecheck는 워크스페이스 밖이라 제외 -> 루트 CI에 안 걸림(1번 실행 결과로 확인). 반대로 PoC 자체 `npm run check`는 CI 무검증.
- .gitignore: node_modules/dist/out/.original 제외. node_modules 없음 확인.
- 미검증: npm install·PoC typecheck/test/build/smoke(지시상 실행 금지), PoC 의존성(recharts, lucide-react 등) 취약점·라이선스.

## 결론
병합 상태는 CI 기준 정상, 차단 사유 없음. 후속 권고: (1) 엔진 README에 raw* 민감정보 취급 계약 명시, (2) PoC 샘플 "가상값" 주석·localStorage 실데이터 금지 경고, (3) shared 최상위 export 네임스페이스 정책, (4) 시간대 의존 날짜 계산 TZ 테스트, (5) npm lockfile·tailwind 예외를 decisions에 기록.

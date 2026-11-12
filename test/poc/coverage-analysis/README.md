# 보장분석 프로토타입 (coverage-analysis)

보장분석 엔진(`packages/shared/src/coverage-analysis`)을 화면에 붙여 본 프로토타입이다.
증권 텍스트를 붙여 넣는 것부터 1페이지 리포트를 인쇄하는 것까지 한 화면에서 해 본다.

1. 증권 복사 텍스트 붙여넣기
2. 표준 보장으로 바뀐 결과 검수·수정
3. 고객 보험 카드에 등록
4. 1페이지 보장분석 리포트를 보고 PDF로 인쇄

- 출처: Google AI Studio 앱 "InsurLens - 증권 파싱 & 스태틱 DB 데이터 갈이 보장분석 모듈"을 2026-11-13에 가져와 저장소 구조에 맞게 다시 짰다.
- 위치와 성격: 루트 pnpm 워크스페이스 밖의 독립 npm 프로젝트다(`test/poc/claim-wizard`와 같은 방식). 루트의 lockfile·CI·lint에 영향을 주지 않는다.
- 제품 코드가 아니다. 엔진 규칙과 화면 흐름을 확인하려고 만든 것이다.

## 실제 상담에 쓰면 안 되는 이유

| 항목 | 지금 상태 |
|---|---|
| 권장 보장금액·매칭 키워드 | `SAMPLE_COVERAGE_MASTER`(113개)는 AI가 만든 샘플이다. 아무도 검증하지 않았다. 리포트의 "부족", "미가입" 판정은 이 숫자를 기준으로 한다 |
| 샘플 고객 보험 | `src/data/samples.ts`의 상품명, 증권번호, 금액은 지어낸 값이다 |
| 저장 | 이 브라우저의 localStorage에만 저장된다. 계정, 서버, 암호화가 없다. 실제 고객 증권을 붙여 넣지 않는다 |
| AI 파서 | 원본에 있던 Gemini 파서는 뺐다. 규칙으로 읽지 못하면 경고만 낸다 |

## 실행

Node.js 22 이상에서 돈다.

```bash
cd test/poc/coverage-analysis
npm install
npm run dev          # http://localhost:5173
npm test             # 단위 테스트 5건(샘플 데이터와 엔진이 맞는지)
npm run check        # typecheck + test + build
npm run smoke        # 개발 서버를 띄운 채로 실행. 설치된 Chrome 으로 주요 흐름 19가지를 눌러 보고 out/smoke/ 에 스크린샷을 남긴다
```

엔진은 복사본 없이 `../../../packages/shared/src`를 직접 가져다 쓴다(`vite.config.mjs`의 alias, `tsconfig.json`의 paths). 엔진 테스트는 저장소 루트에서 `pnpm vitest run packages/shared`로 돌린다.

## 구성

```
src/
  App.tsx                         고객 전환(샘플 3명). 고객을 바꾸면 모듈을 새로 띄운다(key)
  lib/engine.ts                   화면용 도우미: 오늘 기준 납입금, 대조기 캐시, 붙여넣기 → 1·3단계 결과
  data/samples.ts                 샘플 고객 보험과 붙여넣기 샘플 텍스트 3개
  components/
    CoverageAnalysisModule.tsx    보험 카드 목록, 상태 필터, 월 납입금 요약, 저장
    PolicyRegisterModal.tsx       텍스트 붙여넣기 → 검수(경고, 1단계 JSON, 특약별 표준코드 바꾸기) → 등록
    ManualPolicyModal.tsx         가입제안(권유)·보유 보험 직접 입력. 부족 항목을 제안 특약으로 채우기
    PolicyCard.tsx                증권 카드: 상태, 납입 정보, 특약 수정, 원문 키워드를 마스터에 바로 추가
    StandardRuleModal.tsx         표준 보장 마스터 편집(우선순위, 키워드, 권장 금액, 합산 방식)
    OnePageReport.tsx             1페이지 리포트(10개 그룹 표와 레이더 차트), A4 인쇄
test/samples.test.ts              샘플 보험이 마스터와 맞는지, 붙여넣기 샘플이 다 읽히는지
scripts/smoke.mjs                 화면 확인(헤드리스 Chrome, DevTools 프로토콜)
```

## 가져오면서 바꾼 것

**구조**
- 엔진(파서, 대조, 계산)을 `packages/shared/src/coverage-analysis`로 옮겼다. 화면에 남아 있던 계산(보장분석 합산, 마스터 변경 후 다시 대조하기)도 엔진 함수로 바꿨다.
- 다음은 뺐다.
  - Google 프록시 `backend/`와 `.env.local`
  - `vertex-ai-proxy-interceptor.js`
  - Gemini 호출
  - 소스코드 ZIP 내보내기 창(`ProjectExportModal`, `zipBuilder`)
- Tailwind CDN 대신 빌드된 Tailwind 3를 쓴다. 의존성 버전은 `latest`에서 고정 범위로 바꿨다.

**고친 것**
- 고객을 바꿀 때 이전 고객의 보험이 새 고객 저장소에 잠깐 덮어써지던 문제를 고쳤다. 고객이 바뀌면 모듈을 새로 띄운다.
- 저장된 마스터를 검사한 뒤 쓴다. 깨졌으면 샘플로 시작한다. 편집 창에서 저장할 때도 검사해서, 코드가 중복되거나 정규식이 틀리면 저장하지 않는다.
- 샘플 보험의 납입액은 만든 날 기준으로 고정돼 있었다. 이제 오늘 기준으로 다시 계산한다.
- 리포트 기준일과 기본 가입일이 UTC 기준이라 한국 시간 새벽에 하루 밀렸다. 이제 현지 날짜를 쓴다.
- 인쇄 전용 사본의 차트가 크기 0으로 그려지면서 경고를 쏟아 냈다. 이제 고정 크기로 그린다.
- 검수 화면에 엔진 경고를 보여 준다. 경고에는 원문 상태가 '해지'였다는 것, 기본값을 쓴 칸, 미분류 특약 수가 나온다.
- 저장 키를 `insurlens_*`에서 `bozone_poc_coverage_*`로 바꿨다.

## 팀 결정과 다른 점

엔진 README의 "팀 문서와 다른 점"(`packages/shared/src/coverage-analysis/README.md`)을 보면 된다. 요점은 다음과 같다.
- 보장분석은 아직 팀 기능 목록에 없다.
- `app.policy`에는 특약 테이블과 '권유' 상태가 없다.
- 표준 보장 마스터와 권장 금액의 근거를 정해야 한다.
- 증권 원문을 외부 AI로 보낼지 정해야 한다.

## 원본

원본 폴더는 `.original/`(git 제외)로 옮겨 두었다. 원본에 있던 `backend/.env.local`에는 Google Cloud 프로젝트 설정이 들어 있으니 공유하지 않는다.

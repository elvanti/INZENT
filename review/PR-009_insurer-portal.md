# PR #9 feat/insurer-portal 검수 (code-reviewer, 2026-11-18)

**결과: PASS (코드 기준, 비차단 이슈 있음). 데이터 편입은 출처 보강 + 사용자 범위 결정 필요.**

## 차단 이슈
없음.

## 비차단 이슈
1. [출처·갱신일] `packages/shared/src/insurer-portal/data.ts:1-2` 에 파일 단위 한 줄(계획서 2026-11-17, "미검증")만 있다. 항목별 출처·확인일·확인 방법이 없고 README 도 "검증 출처는 넣지 않는다(사용자 결정)"고 적었다. 전화·팩스 약 150개와 URL 이 계획서(2차 정리 사이트 다수) 그대로라 틀려도 걸러지지 않는다. 팩스번호는 scope-draft A06/F07(보험사별 팩스번호)·TASK-051(보험사 마스터 수집)과 겹치는 핵심 값이다. 개선: `Insurer` 에 `verifiedAt`/`source` 를 두거나 TASK-051 의 `data/insurers/**`(zod 검증, 출처 필드)로 합친다.
2. [외부 링크 안전성] `data.ts:88,129,168,328,445,446` 이 평문 `http://`(KB손보 설계전산 sales.kbinsure.co.kr, 흥국화재 업라이드, 에이스전산, KDB생명 kss, CU공제). 설계전산은 설계사 로그인 화면이라 평문 구간에서 자격증명이 노출될 수 있다. `portal.ts:48-50 safeUrl` 은 http 도 허용한다. 개선: https 로 확인해 교체하거나 http 항목에 표시(`insecure`)하고 화면에서 경고. `safeUrl` 은 `javascript:` 등을 막는 것은 변이 검증으로 확인(아래).
3. [비표준 포트·VPN] `m.lifeplanet.co.kr:444`, `sfa.nhlife.co.kr:8443`, `fgs.dgbfnlife.com:8443`, `vpn.ibkinsu.co.kr` 같은 항목이 있다. 접속 확인이 없어 죽은 링크 가능성(출처 미확인과 같은 이슈).
4. [범위] scope-draft §3-4 후순위·§3-5 제외에 "약관·질병코드·보상진료비"가 있다. 보험사 포털 목록 자체는 없고 A06(보험사별 팩스번호/서식/한도 안내)과 일부 겹친다. 제목의 `[범위 추가 제안]` 표시는 적절.
5. [R2·표현 계층] `packages/shared` 의 insurer-portal 은 데이터·순수 함수·zod 만 있고 HTML/CSS 문자열 없음. 내부 패키지 import 없음(R2 준수). 로고 상표는 커밋하지 않고(`.gitignore`) 받기 스크립트(`fetch-logos.mjs`)가 구글 favicon 서비스(`google.com/s2/favicons`)까지 폴백으로 쓴다: PoC 한정이지만 정식 편입 시 외부 요청·상표 사용 판단 필요.
6. [공개 API] `packages/shared/src/index.ts` +1줄(새 export, 기존 API 무변경). 일반적인 이름(`INSURERS`, `filterInsurers`, `telHref`, `safeUrl`)이 패키지 최상위로 노출되므로 정식 편입 시 `insurer` 접두사 검토 권장(비차단).
7. PoC 는 `rel="noopener noreferrer" target=_blank`, textContent 계열 `h()` 헬퍼 사용(`main.ts:74`), innerHTML 없음. localStorage 는 즐겨찾기 id 만, `parseFavorites` 가 zod 로 복구.

## boundaries.test.mjs
- 변경은 CLI 테스트 spawn 인자 한 곳(`pnpm exec eslint` → `process.execPath node_modules/eslint/bin/eslint.js`). 검사 내용 동일. `gh pr diff 6` 의 hunk 와 바이트 단위 동일(같은 index 해시 ab9f65b..51da245). 어느 쪽이 먼저 병합돼도 충돌 없음. pnpm 이 hoist 하지 않는 환경이면 `node_modules/eslint` 경로가 깨질 수 있다(현재 루트에 존재).

## 변이 검증
- `safeUrl` 을 항상 통과로: 1 실패(잡음). 초성 검색 제거: 1 실패(잡음). 단 데이터 테스트는 "형식(http(s)·번호 형식)·개수"만 보므로 도메인 오류·평문 http·죽은 링크는 잡지 못한다(이슈 1·2).

## 검증 (실행, worktree pr9)
- `pnpm install --frozen-lockfile --offline --ignore-scripts` 후 `vitest run packages/shared/test/insurer-portal.test.ts`: 6/6. `vitest run tooling/eslint/boundaries.test.mjs --testTimeout=60000`: 37/37. `pnpm lint`: 오류 0. `pnpm typecheck`: Done. `pnpm format:check`: 통과.
- 미검증: PoC `npm run check`·smoke(헤드리스 Chromium 필요), 데이터의 실제 접속·통화.

## 범위 추가 제안에 대한 추천
(B) 엔진만 병합 + 데이터는 보류 쪽을 추천. 근거: 코드·테스트 품질은 병합 가능하나, 값(팩스번호·URL)이 미검증이고 A06/TASK-051 과 이중 관리가 된다. (B)를 택하면 이슈 1·2 를 먼저 보완(출처·확인일 칸, http 처리). 정식 기능이 되면 `data/insurers` 로 합치고 shared 에는 검색 로직만 둔다.

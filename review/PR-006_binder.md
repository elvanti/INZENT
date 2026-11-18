# PR #6 feat/binder 검수 (code-reviewer, 2026-11-18)

**결과: PASS (코드 기준). 단, 범위 편입은 사용자 결정 필요.**

## 차단 이슈
없음.

## 비차단 이슈
1. [범위] binder 는 scope-draft·SPECS·tasks 어디에도 없다. PR 본문은 "TASK 없음, 팀 판단 필요"라고 적었으나 제목에 `[범위 추가 제안]` 표시가 없고 브랜치명도 `feat/binder`(TASK 번호 없음). 병합하면 정식 기능처럼 보인다.
2. [콘텐츠 출처] `packages/shared/src/binder/data.ts` 의 보험사 고객센터 번호, 대한민국 명의(의사 실명·병원) 목록은 출처 미확인(PR 본문이 인정). 고객에게 나가는 인쇄물이라 틀린 번호·실명 게재는 서비스 책임 문제. 출처·갱신일을 data.ts 에 남기거나 `data/`(시드·zod 검증, D-017) 쪽으로 옮기는 편이 맞다.
3. [아키텍처] `render.ts`(574줄)는 Tailwind 클래스가 박힌 HTML 문자열 렌더러, `css.ts` 는 CSS 문자열. `@bozone/shared` 는 웹·RN·서버 공용이라 표현 계층이 섞인다(RN 포팅 불가). `templates.ts` 1275줄 문구 데이터도 있다. `sideEffects:false` 라 트리 셰이킹은 되지만, 정식 편입 시 `packages/ui` 또는 feature 로 렌더러를 옮기고 shared 에는 데이터·상태만 남기길 권한다. R2(shared 경계) 위반은 아님(eslint packages/shared 오류 0).
4. [테스트 갭] 이스케이프 테스트는 customerName·companyName 만 확인. plannerName·phone·faxOrEmail 은 같은 `esc` 를 쓰지만 단정이 없다. 변이 `"`→`&quot;` 제거는 통과(7/7): 사용자 값이 속성에 들어가는 곳은 petPhoto 뿐이고 정규식 화이트리스트가 막아 현재 악용은 불가하나, 방어 테스트가 없다.
5. [render.ts:31] `safeSrc` 가 `//host`(프로토콜 상대 URL)도 통과시킨다(`\/` 접두). 호출자가 주는 assets 용이라 현재 위험은 낮다. `/` 다음 `/` 제외 권장.
6. PoC(`test/poc/binder`)는 CI 밖, 의존성 미설치로 tsc·build·smoke 미검증. 고객명·연락처를 localStorage 평문 저장(PoC라 허용, 정식 편입 시 D-024 검토).

## boundaries.test.mjs
- 변경은 CLI 테스트의 `pnpm exec eslint` → `process.execPath node_modules/eslint/bin/eslint.js` 한 곳(검사 내용 동일). macOS 에서 tooling 37/37 통과 확인.
- #9 의 같은 파일 변경은 #6 과 **바이트 단위 동일 hunk**, #10 은 다른 위치(18행 `describe` 타임아웃). `git merge-tree` 로 6+9, 6+10, 9+10 쌍 모두 이 파일 충돌 없음. 이 파일은 병합 순서 무관.
- 참고: pnpm 이 hoist 하지 않는 환경이면 `node_modules/eslint` 경로가 깨질 수 있음(현재 루트에 존재).

## 변이 검증
- `esc` 를 항등으로: 2개 실패(잡음). `"` 이스케이프 제거: 통과(위 4번). petPhoto 정규식 제거: 1개 실패(잡음).

## 검증 (실행)
- `vitest run packages/shared`(worktree): binder 7/7 통과. `vitest run tooling`: 37/37. `eslint packages/shared`: 오류 없음. `tsc --noEmit`(packages/shared): 오류 없음.
- 미검증: PoC tsc/vite build/smoke(의존성 미설치).

## 사용자 결정
범위 편입 여부. 선택지: (A) 정식 기능으로 편입(TASK 번호·출처 확인·렌더러 위치 정리 후), (B) `test/poc` 로만 두고 shared 엔진 export 는 보류. 추천: 현재 PoC 가치를 살리되 (B)로 병합 범위를 줄이거나, (A)라면 위 2·3번 선행. boundaries.test.mjs 수정만 분리해 먼저 병합하면 충돌 걱정이 없다(#9 와 동일 내용).

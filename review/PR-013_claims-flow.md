# PR #13 feat/claims-flow 검수 (code-reviewer, 2026-11-18)

판정: **PASS** (차단 이슈 없음, 비차단 4건)
기준: plan/schema.md §5-1, scope-draft F15·A03·A05·A07·A08, packages/shared/AGENTS.md.

## 확인한 사실
- 상태 전이는 허용 목록 방식이다: `CLAIM_TRANSITIONS` 17행만 통과, 나머지는 `illegal_transition` (`claims/status.ts` 28-46, 78-92). schema §5-1과 행 단위로 일치. `signed→document_ready`는 `cryptoOnly`. 삭제 건·동일 상태 거부.
- 마스킹: 기본 모드에서 이름 가운데 가림, 메모 열 제외, 삭제 건 제외, CSV 수식 주입 방지(`=+-@\t\r`), BOM·CRLF (`claims/export.ts`). 나머지 열(청구번호·상태·보험사·금액·날짜)은 식별 정보가 아니라 마스킹 대상 아님으로 판단. 주민번호·연락처는 `ClaimRecord`에 아예 없음.
- 테넌트·담당자: `access.ts`가 `sameTenant` + 담당/owner·admin/배정 assistant 규칙. 전송은 담당 설계사만, assistant 불가. 일괄 전송도 `canSendClaim`을 거침(`bulk.ts`).
- shared 경계: index.ts는 `export * from './claims/index.js'` 1줄 추가. 외부 의존·I/O 없음, '지금'은 인자. 한국어 라벨 상수가 `types.ts`에 있음(표현 문자열이나 코드 값 맵 수준). 공개 API 추가는 신규 네임스페이스 1개이며 기존 변경 없음.
- PoC는 test/poc 독립 프로젝트, innerHTML은 `esc()`를 거침(main.ts 99-142 확인).

## 검증 (worktree pr13, 직접 실행)
- `vitest run packages/shared/test/claims.test.ts` → 25 passed
- `tsc --noEmit`(packages/shared) 통과, eslint(claims·test) 무출력, prettier --check 통과
- 변이: 마스킹 제거 → FAIL 잡음, cryptoOnly 무시 → 잡음, `sent→draft` 전이 추가 → 잡음, CSV 수식 방어 제거 → 잡음. **잡지 못한 변이 2건**: (M4) `canSendClaim`의 `sameTenant` 제거, (M6) 마스킹 모드에서 메모 값을 행에 push(머리 줄은 유지). 미검증: PoC 브라우저 smoke(Chrome 필요, 실행 안 함).

## 비차단 이슈
1. 테스트 공백: `canSendClaim` 타 테넌트 거부 케이스 없음(`access.ts` 36), 마스킹 모드 행 길이 == 머리 길이 단정 없음(`export.ts` 50-62). 케이스 2개 추가 권장.
2. `claimExportRows`는 viewer를 받지 않아 호출자가 `filterVisibleClaims`를 먼저 걸어야 안전. 비마스킹(`masked:false`) 호출에 권한 검사가 없음. 통합 시 API 계층에서 owner·admin 한정 + 감사 로그(S03) 필요. README에 한 줄 명시 권장.
3. `transitionClaim`은 행위자 권한·테넌트·낙관적 잠금 비교(version)를 검사하지 않음(문서상 사전 검사 용도). DB 트리거가 최종 강제라 허용 가능하나 `expectedVersion` 인자 추가를 고려.
4. 재청구 허용 상태 `sent·partially_failed`는 [제안]. schema는 sent 종단에서 재청구만 명시. `failed`는 재시도로 처리하는 선택이 타당하나 사용자 확인 권장. `completedAt`은 failed/partially_failed에서 채우지 않음.

## 사용자 결정
- 범위 선택: **(C) 정식 편입 추천**. F15는 MVP 필수, A03·A05·A07·A08은 MVP 보조로 scope-draft에 이미 편입 후보. 범위 추가 제안이 아님. 단 재청구 허용 상태 [제안] 확정 필요(비차단).

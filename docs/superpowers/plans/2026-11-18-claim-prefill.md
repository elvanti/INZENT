# 고객 자동 채움 엔진 Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.
**Spec:** `docs/superpowers/specs/2026-11-18-claim-prefill-design.md` · 모듈 `packages/shared/src/claim-prefill`

## Review Focus
1. 만 19세 생일 전날·당일 경계, 2월 29일생. 2. 사고일 없음 → now 한국 날짜. 3. 기존 값이 있으면 덮어쓰지 않고 conflicts. 4. 삭제·다른 테넌트 고객은 채우지 않음. 5. same_as 허용 안 되는 역할에 기본 동일 금지.

### Task 1: `context.ts` — `ageOnDate(birth, onDate)`, `deriveClaimPrefillContext({ insuredBirthDate, accidentDate, now })`
### Task 2: `parties.ts` — `planClaimPartyPrefill(...)`, `mergeClaimPartyPrefill(existing, prefill)`, index·export·README
### Task 3: PoC `test/poc/claim-prefill` + smoke · Task 4: 검증·리뷰·PR

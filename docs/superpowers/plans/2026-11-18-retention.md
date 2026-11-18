# 보관·파기 일정 엔진 Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.
**Spec:** `docs/superpowers/specs/2026-11-18-retention-design.md` · 모듈 `packages/shared/src/retention`

## Review Focus
1. 보관 만료일 당일은 아직 보관, 다음 날부터 후보. 2. 진행 중 청구 보류. 3. 청구가 남은 파일 보류. 4. 날짜 오류 보류. 5. 유예 끝나기 전 purge_due 아님, 취소는 유예 중에만.

### Task 1: `claims.ts` 보관 만료일·파기 후보 · Task 2: `tenant.ts` 해지 흐름 + export · Task 3: PoC · Task 4: 검증·리뷰·PR

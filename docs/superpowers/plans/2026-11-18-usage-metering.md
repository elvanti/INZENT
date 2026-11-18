# 사용량 계량 엔진 Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.
**Spec:** `docs/superpowers/specs/2026-11-18-usage-metering-design.md` · 모듈 `packages/shared/src/usage`

## Review Focus
1. 월 경계(한국 시간 자정 전후). 2. 소수 3자리 초과·0·범위 초과 수량 거부. 3. 같은 키 다른 내용 충돌. 4. 0.1+0.2 같은 합계 정확. 5. 한도 없음 = 무제한, override 우선.

### Task 1: `records.ts` 종류·검증·생성기·멱등 병합 · Task 2: `aggregate.ts` 집계·한도·좌석·청구서 초안 + export · Task 3: PoC · Task 4: 검증·리뷰·PR

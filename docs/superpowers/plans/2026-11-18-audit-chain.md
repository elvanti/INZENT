# 감사 로그 해시 체인 Implementation Plan
> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.
**Spec:** `docs/superpowers/specs/2026-11-18-audit-chain-design.md` · 모듈 `packages/shared/src/audit-chain`

## Review Focus
1. 골든 3행 정규화·해시 일치. 2. jsonb 키 정렬·이스케이프, inet 압축, 마이크로초 반올림 골든 일치. 3. 행 하나만 바꿔도 그 행부터 검증 실패. 4. 순번 빈틈·중복·다른 체인 섞임. 5. 재현 불가 입력은 오류(근사 금지).

### Task 1: `canonical.ts` — `pgJsonbText`, `pgInetHost`, `pgTimestampUs`, `auditCanonicalText` (골든 테스트)
### Task 2: `chain.ts` — `computeAuditRowHash`, `appendAuditRow`, `verifyAuditChain`, `checkAuditMetaKeys`, export
### Task 3: PoC `test/poc/audit-chain` · Task 4: 검증·리뷰·PR

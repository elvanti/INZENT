# 첨부·서명 규칙 엔진 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Spec:** `docs/superpowers/specs/2026-11-18-attachments-signatures-design.md` · 모듈 `packages/shared/src/claim-files` · 시각 `src/time/kst.ts`(공용, 브랜치마다 같은 내용)

## Review Focus
1. 합계 장수가 정확히 한도면 허용, 1장 넘으면 거부(원자적). 2. 삭제된 행은 합계·순서에서 빠짐. 3. 순서 바꾸기에 빠진·중복·모르는 ID → 거부. 4. 필수 서명 누락·동일 토글 무효·다른 청구 서명·중복 역할 → 미완료. 5. 미리보기 해시 불일치 → stale.

### Task 1: 첨부 (`attachments.ts`): `summarizeClaimAttachments`, `planClaimAttachmentAdd`, `reorderClaimAttachments`, `removeClaimAttachment`, `setClaimAttachmentImageMode`, `claimAttachmentLimit`
### Task 2: 서명 (`signatures.ts`): `validateClaimSignature`, `checkClaimSignatures`; index·export·README
### Task 3: PoC `test/poc/claim-files`(손해보험 템플릿 v1 사용) + smoke
### Task 4: 전체 검증·리뷰·PR

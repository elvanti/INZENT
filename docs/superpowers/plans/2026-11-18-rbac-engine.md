# 권한 매트릭스 엔진 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans.

**Goal:** 권한 카탈로그·역할 매트릭스·인가 판정·대리 접속 판정. **Spec:** `docs/superpowers/specs/2026-11-18-rbac-engine-design.md`

## Global Constraints
- 권한 이름 `^[a-z_]+(\.[a-z_]+)+$`, `claim.send` 포함. export 접두 `RBAC_`/`rbac`/`Rbac` 또는 `roleCan`/`authorize...`(충돌 검사).
- 모르는 값은 거부. 시각은 ISO, Z/오프셋 없으면 KST, 읽기 불가 → 거부.

## Review Focus
1. 모르는 역할·권한 문자열 → false. 2. 플랫폼 역할 민감 권한 0. 3. assistant 금지 목록 0. 4. MFA 필요 권한은 mfaFresh false면 거부. 5. 대리 접속: 시작 전·만료 시각 같음·철회됨·다른 테넌트·다른 직원 → 무효.

### Task 1: 카탈로그·매트릭스·roleCan·authorize·시드 (`rbac/{catalog,matrix,authorize}.ts`, test `rbac.test.ts`)
### Task 2: 대리 접속 판정 `isSupportGrantActive(grant, { tenantId, staffUserId, now })`, `supportPermissions(...)`, index·export
### Task 3: PoC `test/poc/rbac` (역할×권한 표, 판정 시뮬레이터, 대리 접속 시뮬레이터) + smoke
### Task 4: 전체 검증·리뷰·PR

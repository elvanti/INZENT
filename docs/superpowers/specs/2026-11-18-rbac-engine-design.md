# 권한 매트릭스 엔진 설계 (S02, extensibility E3)

상태: 자동 진행 규칙에 따라 추천안 채택(2026-11-18) · 브랜치 `feat/rbac`

## 의도
코드·RLS가 역할명 대신 **권한 이름**만 검사하도록(extensibility E3, `app.role_can('claim.send')`) 권한 카탈로그와 역할→권한 매트릭스(`ref.role_permission` 시드)를 한곳에 정의한다. `roles.ts` 주석이 "매트릭스는 TASK-013에서 정의"로 비워 둔 부분이다.

## 목표
1. 권한 카탈로그: `자원.동작` 이름, 한국어 설명, 민감 여부(복호화·평문 반출), MFA 신선도 필요 여부(TASK-033 대상: 열람·전송·반출·기기 승인·분실 선언).
2. 테넌트 역할 매트릭스(owner/admin/planner/assistant), 플랫폼 역할 매트릭스(operator/support).
3. `roleCan(role, permission)`, `authorize({ role, permission, mfaFresh })` → 허용/거부 사유.
4. 대리 접속 승인(`support_access_grant`) 유효 판정과 support의 테넌트 읽기 권한 연결.
5. `rolePermissionSeedRows()` — `ref.role_permission` 시드 행.
6. 불변 규칙을 테스트로 고정: assistant는 복호화·전송·삭제·평문 반출 없음, 플랫폼 역할은 민감 권한 없음(S02 "operator 민감정보 복호화 권한 없음"), 모든 권한은 카탈로그에 있음, 이름 형식.

## 비목표
DB 함수·RLS(TASK-013, PG 대기), 담당 범위(누구의 고객인지 — 고객 엔진 #7 접근 규칙), 테넌트 커스텀 역할(나중).

## 반목표
- 플랫폼 역할이나 assistant가 민감 권한을 얻는 것.
- 모르는 역할·권한·깨진 입력이 허용되는 것.

## 결정 (추천안 자동 채택)
- 기존 `PERMISSIONS.claimSend = 'claim.send'`은 의미 그대로 유지하고 새 카탈로그에 포함(권한 이름 추가만 원칙).
- admin은 owner와 같되 테넌트 해지·소유권 이전·결제 변경 제외. 이유: 되돌릴 수 없는 조치는 소유자만.
- assistant는 "작성 보조": 고객·청구·보험내역 작성·수정·엑셀 등록·동의 기록은 되고, 복호화·전송·삭제·평문 반출·서명 링크 발송은 안 된다(청구 흐름 PR #13 접근 규칙과 같은 방향).
- support는 유효한 대리 접속 승인이 있을 때만 테넌트 **비민감 읽기** 권한. 승인 없으면 플랫폼 읽기만.
- 새 모듈 `packages/shared/src/rbac`에 두고 `roles.ts`는 고치지 않는다(공유 파일 변경 최소화).

# rbac — 권한 매트릭스 (S02, extensibility E3)

코드·RLS는 역할명이 아니라 **권한 이름**만 검사한다(`app.role_can('claim.send')`). 이 모듈이 권한 카탈로그와 `ref.role_permission` 시드의 원본이다.

| 이름 | 하는 일 |
|---|---|
| `RBAC_PERMISSIONS` | 권한 이름 → 설명·범위(tenant/platform)·민감 여부·MFA 필요 |
| `RBAC_ROLE_MATRIX` | 역할 → 권한 목록 |
| `roleCan(role, permission)` | 모르는 역할·권한은 false |
| `authorizeRole({ role, permission, mfaFresh })` | `unknown_role / unknown_permission / not_permitted / mfa_required` |
| `isSupportGrantActive(grant, ctx)` / `supportCan(...)` | 대리 접속 승인 기간·대상 확인, 승인 중에도 비민감 읽기만 |
| `rolePermissionSeedRows()` | `ref.role_permission` 시드 행 |

## 역할 요약 [제안 — osqtr 확인]
- **owner**: 테넌트 권한 전부.
- **admin**: 관리용. owner에서 해지·소유권 이전·요금제 변경과 **민감 권한(복호화·평문 반출·전송·기기 승인)을 뺀 것**. schema `owner_scope`의 "관리자는 비민감 열람 가능, 복호화 불가"를 따른다. 고객을 직접 맡는 사람은 planner 역할을 쓴다.
- **planner**: 고객·보험내역·청구 전부, 민감 열람·전송·마스킹 해제 반출, 서명 링크, 기기 승인·분실 선언, 내 감사 로그. 구성원 관리·감사 전체 열람 없음.
- **assistant**(작성 보조): 고객·보험내역·청구 작성·수정, 엑셀 등록, 동의 기록, 마스킹 엑셀. **복호화·전송·삭제·마스킹 해제·서명 링크 발송 없음**.
- **operator**: 플랫폼 운영(테넌트 상태·요금제·사용량·보험사 마스터·템플릿). 테넌트 데이터·민감 권한 없음.
- **support**: 플랫폼 조회만 역할 표에 있다. 테넌트 비민감 조회(`support.tenant.read`, 범위 `support`)는 **역할 표·시드에 넣지 않고** 유효한 대리 접속 승인이 있을 때 `supportCan`으로만 허용한다. `authorizeRole`은 이 권한을 `grant_required`로 거부한다(SQL `role_can`이 승인 없이 참이 되지 않게).

## 규칙
- 카탈로그·매트릭스·역할 목록은 모두 동결(`Object.freeze`)되어 실행 중에 고쳐 권한을 올릴 수 없다.
- 문서 생성 업로드(`SIGNED → DOCUMENT_READY`, scope §4-2)의 MFA는 `claim.send` 흐름에 포함된 것으로 본다.
- 민감 권한(복호화·평문 반출·전송·기기 승인)은 모두 MFA 신선도 필요(TASK-033 문지기). 분실 선언·해지·소유권 이전·요금제 변경도 MFA 필요.
- 권한 이름은 추가만, 의미 변경 금지(E3). 기존 `PERMISSIONS.claimSend = 'claim.send'` 유지.
- 담당 범위(누구의 고객인지, assistant 배정)는 이 모듈이 보지 않는다(고객 엔진 #7 접근 규칙).
- 시각은 `src/time/kst.ts`(오프셋 없으면 한국 시간, 읽을 수 없으면 무효·`RangeError`).

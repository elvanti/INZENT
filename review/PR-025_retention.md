# PR #25 feat/retention (S08 보관·파기 일정) — code-reviewer

판정: **FAIL (조건부)** — 차단 1(법적 보존 보류 부재) / 비차단 4 / 사용자 결정 4. 기준 커밋 9ff2f1e, 검수일 2026-11-18. 이 PR은 "무엇을 지워도 되는가"를 정하는 비가역 파기의 입력이므로, 보류 수단이 없는 상태로 병합하지 않기를 권한다. 코드 품질 자체는 양호.

## 검증
- `packages/shared` vitest 128 passed, `tsc --noEmit` exit 0, `eslint .` 오류 없음.
- 변이 6건 모두 잡힘: 만료 `<`→`<=`, 종결 목록에 failed 추가, `claim_retained` 보류 제거, 해지 파기 시각 판정 무력화, deletedAt 우회 제거, 유예 `<1`→`<0`. 테스트가 실패를 잘 잡는다.
- PoC smoke 미검증.

## 스펙 대조 (scope S08, schema claim.retention_until / file_object / tenant)
- 허용 목록: RETENTION_TERMINAL_STATUSES = sent·canceled만 후보(claims.ts:14-17,86-89). failed·모르는 상태는 보류(기본 보존). 의도대로.
- 만료 `retentionUntil < today`(KST) → 당일까지 보관(claims.ts:75). 파일은 연결 청구가 이번 후보가 아니면 보류, 청구 정보가 입력에 없어도 보류(claims.ts:103) — 안전 방향.
- 해지: 요청→유예 30일(1일 미만 거부)→purge_due(반출 불가)→closed. `purge_after` 읽기 불가·null이면 파기하지 않음(tenant.ts:39-41).
- R2: 순수 함수, 표현 계층 없음. index 1줄 추가.

## 이슈
차단
1. **법적 보존 보류(legal hold) 수단이 없다.** `planRetentionPurge` 입력·보류 사유(claims.ts:63)에 hold가 없고, README·설계 문서에도 언급이 없다. 분쟁·수사·감사·민원 중인 청구나 정지(suspended) 테넌트가 보관 만료일 하루 뒤 자동으로 파기 후보가 된다. 우회가 아니라 부재다. 개선: 입력에 `legalHold: boolean | holdUntil`(청구·테넌트·고객 단위) 추가, 사유 `legal_hold` 신설, 테넌트 해지 흐름도 hold 시 `completeTenantPurge` 거부. schema에 hold 칸이 없으므로 스키마 변경 제안(architect)이 선행.

비차단
2. claims.ts:86 `deletedAt`이 있으면 상태 게이트를 건너뛴다. 삭제된 `sending`·`failed` 청구도 만료 후 파기 후보. 만료가 3년 뒤라 위험은 낮으나 최소 `sending`은 제외 권장.
3. claims.ts:18-28 `KNOWN_STATUSES`가 codes.ts `CLAIM_STATUSES`의 복제(drift 위험). `CLAIM_STATUSES`를 직접 import해 사용.
4. claims.ts:39 보관 시작일이 **생성 시각**. 종결(sent) 시각 기준이 아니라 장기 draft→발송 건은 발송 직후 보관 기간이 짧을 수 있음(결정 3 참조).
5. 해지 후 파기 시 3년 보관 만료 전 청구의 처리 규칙이 없다(테넌트 파기 vs 청구 보관). 엔진은 이를 구분하지 않으며 TASK-084에서 정해야 한다. suspended 테넌트도 해지 요청 가능(tenant.ts:25) — 정지 사유가 법적 사안이면 충돌.
- file_object에 `claim_id` 칸이 없어 호출자가 연결을 빠짐없이 넘겨야 함(저자 기재). 연결 누락(`claimId: null`)이면 독립 파일로 보고 파일 자신의 retentionUntil만으로 파기(claims.ts:103). 위험은 파일 retention_until이 청구 것과 동일하게 세팅될 때만 안전. schema에 `claim_id` 추가 권장.

## 법령 가정의 출처
- 코드·PR 어디에도 법령 근거가 없다. 3년은 "bocare 관측"(PR 본문)뿐, 30일 유예도 근거 없음. 상법 제662조의 보험금청구권 소멸시효 3년과 맞닿지만 이는 내 기억에 의한 추정이며 **법률 검토 전 미검증**. 개인정보보호법상 파기 시점은 "목적 달성 시 지체 없이 파기, 다른 법령상 보존의무가 있으면 분리 보관"으로 알고 있으나, 이 역시 원문 확인 전. 보험업법 보관 기간 조항 인용은 하지 않았다(확인 불가).

## 사용자 결정 (제목 [법률 검토])
1. 보관 기간 기본값(3년): (A) 3년 유지 (B) 종결일 기준 N년 (C) 보험 종류별 정책값. 추천 B+정책값화 — 소멸시효는 사고·청구 종결 후 진행되는 점. 법률 자문 후 확정.
2. 만료일 다음 날부터 파기: (A) 유지(보수적) (B) 만료 후 유예 N일 추가. 추천 A.
3. 보관 시작일: 생성 vs 종결(sent/canceled) 시각. 추천 종결 시각(필드 추가 필요) 또는 생성·종결 중 늦은 날짜.
4. legal hold 도입(차단 1) 및 해지 파기와 보관 의무 충돌 규칙: (A) 해지 후에도 법정 보관분은 분리 보관 후 만료 시 파기 (B) 해지 30일 후 전부 파기, 이용약관에 고지. 추천 A 쪽으로 법률 검토, 확정 전엔 파기 잡(TASK-084) 착수 금지.
- 사실: index.ts 1줄, `Retention*`는 org-performance와 이름 충돌 없음(저자 확인, 내가 재확인하지 않음).

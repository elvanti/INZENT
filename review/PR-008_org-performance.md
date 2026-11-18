# PR #8 feat/org-performance 검수 (code-reviewer, 2026-11-18)

**결과: PASS (코드 기준). [범위 추가 제안]은 사용자 결정 필요.**

## 차단 이슈
없음. 보는 범위 누수 경로를 찾지 못했다: 계약은 `tenantId` 와 `scope.plannerIds` 로 이중 필터(dashboard.ts), 팀 행은 `scope.teamIds`(자기 테넌트·본인이 이끄는 팀)만, 알 수 없는 role·배정 없는 assistant 는 `none`(기본 거부).

## 비차단 이슈
1. [types.ts PerformanceTarget] `tenantId` 가 없다. 호출자가 여러 테넌트 목표를 넘기면 조직 목표(`userId`·`teamId` 둘 다 없음)가 다른 테넌트 것으로 잡힐 수 있다(dashboard.ts `orgTarget`). 팀·설계사 목표는 id 가 범위 안일 때만 매칭돼 안전. `tenantId` 필드와 필터 추가 권장.
2. [scope.ts:29] 테넌트 필터 변이(`members.filter(tenant)` 제거)가 테스트를 통과(16/16). 대시보드는 후단에서 다시 거르므로 실누수는 없지만 `resolvePerformanceScope` 는 단독 export 라서 다른 호출자에겐 방어가 약해진다. members 교차 테넌트 테스트 추가 권장.
3. [scope.ts assistant] 배정된 assistant 가 해당 설계사의 월납보험료·유지율을 본다. 고객 열람(RLS)과 별개의 권한이라 TASK-013 매트릭스에서 확정 필요. 기본값을 `none` 으로 두는 쪽이 안전.
4. [months.ts toYearMonth] `2024-02-30` 같은 없는 날짜도 월로 인정(월 1~12만 검사). `addMonths` 는 연도 4자리 패딩 없음. DB 값이면 문제 적음.
5. [dashboard.ts] README 는 유지율 "건수 기준·유예 옵션"을 말하나 `buildPerformanceDashboard` 는 `retentionRate` 기본값(보험료·유예 1·12개월)만 쓰고 옵션을 노출하지 않는다. `retentionRate` 단독 호출만 옵션 가능.
6. [입력 검증] 월납보험료 정수·비음수 검증 없음(타입만). 퇴사자·팀 이동은 현재 소속으로만 귀속(과거 실적 이력 없음) — README 의 "남은 일" 에 팀 소속 이력 표 필요성 추가 권장.
7. PoC(`test/poc/org-performance`)는 CI 밖, 의존성 미설치로 tsc·build·smoke·checks 미검증.

## 변이 검증
잡음: 팀 테넌트 필터 제거, 계약 `scope.plannerIds` 필터 제거, 계약 `tenantId` 필터 제거, 팀장 범위 확대(`led.includes` 제거), assistant none→assigned, `scope.teamIds` 필터 제거, 유지율 기간 상한·`>=`→`>`, 해지 집계 누락, 월 범위 검사 제거. **못 잡음: 1건(위 2번).**

## [범위 추가 제안] 판단
- scope-draft 에 팀·계약 상태·유지율·대표용 실적 대시보드가 없다. 있는 것은 조직 테넌트(D-001a/b, S01)와 "조직도 열람 불가"(퇴사) 정도. schema.md 의 `app.policy` 에 `premium_krw` 는 있으나 계약 상태·계약일·납입 회차·팀 표는 없다 → 구현하려면 architect 의 스키마 결정이 선행.
- 현재 MVP 는 이미 v0.1 의 1.7~2배(scope-draft 도달 가능성 [추정])이고 핵심은 암호화·청구. 조직 계약형 판매 전엔 가치가 나지 않는다.
- 선택지: (A) 보류: 병합하지 않고 `test/poc` 쪽 보존, 후속 범위(조직 계약형) 로드맵에 한 줄 기록 [추천]. (B) 엔진만 병합: shared 공개 API 가 늘어난다 — 병합한다면 TASK 번호 부여·barrel export 제외(또는 `@bozone/shared/performance` 서브패스). (C) 정식 편입: architect 가 팀·계약 상태·회차·목표 스키마와 결정(D-NNN) 기록 후 TASK 생성, 위 1~3번 수정.

## 검증 (실행)
- `vitest run packages/shared`: 130/130(performance 16). `eslint packages/shared`: 오류 없음. `tsc --noEmit`(packages/shared): 오류 없음.
- 미검증: PoC 전부, 루트 전체 `pnpm test`.

# 설계사·팀 실적 엔진 (`packages/shared/src/performance`)

조직(`tenant.kind='org'`)에 솔루션으로 들어갈 때, 대표(owner·admin)가 설계사와 팀을 관리하는 화면의 숫자를 만든다.
순수 TypeScript이고 외부 호출이 없다. 고객관리·보장분석·병력·청구 엔진은 import 하지 않는다(나중에 합친다).

> **[제안] 범위 추가.** `plan/` 문서에 팀·계약 상태·유지율이 아직 없다. 아래 기준은 모두 제안이며 osqtr 판단을 받아야 한다.

- 대표 화면에는 **숫자만** 나간다. 고객 이름·연락처·병력은 이 엔진에 들어오지 않는다(`PerformanceContract`에 고객 칸 없음). 민감정보는 등록 설계사만 본다는 D-024와 맞춘 것이다.
- 최종 강제는 DB(RLS)가 한다. 이 엔진은 화면·API에서 같은 판단을 미리 한다.

## 파일

| 파일 | 내용 |
|---|---|
| `types.ts` | `Team`, `Member`, `PerformanceContract`, 계약 상태(`planned·dropped·in_force·lapsed·terminated`), `PerformanceTarget` |
| `months.ts` | `YYYY-MM` 계산(`toYearMonth`, `addMonths`, `monthsBetween`) |
| `scope.ts` | `resolvePerformanceScope`: 보는 사람별 범위 |
| `aggregate.ts` | `sumMonth`·`sumMonthBy`·`monthlyTrend`: 예정·완료 건수와 월납보험료, 완료 중 실효·해지 |
| `retention.ts` | `retentionRate`: 회차 유지율(보험료·건수 기준) |
| `dashboard.ts` | `buildPerformanceDashboard`: 조직 합계, 목표 달성률, 전월 대비, 팀·설계사 행, 13·25회차 유지율, 유지율 경고, 6개월 추이 |

## 정한 기준 ([제안], 2026-11-17 추천안)

| 항목 | 기준 |
|---|---|
| 보는 범위 | owner·admin = 조직 전체 / 팀장(`Team.leaderUserId`) = 자기 팀 + 본인 / planner = 본인 / assistant = 배정된 planner |
| 팀 구조 | 한 단계. 본부·지점이 필요하면 `parentTeamId`로 넓힌다 |
| 계약 상태 | 예정(`planned`) → 완료 후 유지(`in_force`) / 실효(`lapsed`) / 해지(`terminated`). 예정이 무산되면 `dropped`. 예정은 설계사가 입력한다 |
| 실적 인정 | 기본 **계약일** 기준 월. 옵션 `firstPayment` = 첫 납입일(없으면 계약일) |
| 신계약 실적 | 완료된 계약은 지금 실효·해지 상태여도 그달 신계약에 들어간다. 이탈분은 `lostCount`·`lostPremium`으로 따로 보인다 |
| 유지율 | **13·25회차, 보험료 기준.** n회차 납입 달(계약월 + n − 1)이 기준월 − 유예 1개월 이전 12개월 안인 완료 계약이 대상, `paidInstallments ≥ n`이면 유지 |
| 유지율 경고 | 13회차 80% 미만(`LOW_RETENTION_THRESHOLD`) |
| 퇴사자 | 설계사 행에서는 빼고(옵션으로 포함), 합계·팀 숫자에는 남긴다 |
| owner·admin 본인 실적 | 직접 계약이 있을 때만 설계사 행에 나온다 |

## 남은 일

- **DB**: 팀(`app.team`), 구성원 팀 소속, 계약 상태·회차 납입 이력, 월 목표 표가 필요하다. 지금 `app.policy`에는 상태·납입 회차가 없다. 스키마는 architect 영역이라 제안만 한다.
- **납입 회차 출처**: `paidInstallments`를 설계사가 직접 넣을지, 보험사 자료(수수료 명세 등)를 올려서 맞출지 정해야 한다.
- **회사별 유지율 기준**: 회사마다 계산식이 다르면 `retentionRate` 옵션(`windowMonths`·`graceMonths`·`basis`)으로 맞춘다.
- **고객관리 엔진과 합치기**: 계약 상세로 들어가면 고객 정보가 필요하다. 그때는 고객 엔진의 접근 규칙(`canViewCustomer`)을 따른다.

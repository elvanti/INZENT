# 상담 기록 엔진 (`packages/shared/src/consultations`)

bocare 상담현황·상담등록(`info/2026-11-03_bocare-site-analysis.md` 3-2)에 해당하는 영업 7단계 상담 기록 엔진.
순수 TypeScript이고 외부 호출이 없다. 날짜·시각은 시간대 없는 현지 문자열(`YYYY-MM-DD`, `YYYY-MM-DDTHH:mm`)이고 '지금'은 항상 인자로 받는다.

> **[제안] 범위 추가.** bocare 분석 §9에서 '필수'로 분류됐지만 `plan/` 문서(scope-draft·tasks)에 상담 기록 TASK가 아직 없다. 아래 기준은 모두 제안이며 osqtr 판단을 받아야 한다.

## 파일

| 파일 | 내용 |
|---|---|
| `types.ts` | 7단계(`phone`~`other`, 이름은 bocare 그대로), 기록 상태(`scheduled·done·canceled`), 보이는 상태(`upcoming·overdue·done·canceled`), `Consultation` |
| `input.ts` | `parseConsultationInput`: bocare 폼(이름·전화·단계·상담일·오전/오후·시·분 5분 단위·장소·상담내용) → 정리한 값 또는 칸별 오류. 전화·날짜(윤년)·12→24시 변환 |
| `access.ts` | 열람: 담당 설계사·owner·admin·배정 assistant / 수정: 담당 설계사·배정 assistant(owner·admin 은 열람만). 다른 테넌트 거부 |
| `summary.ts` | `summarizeConsultations`(기간 7단계 예정/완료 회수, 상담 고객 수), `filterConsultations`, `customerProgress`(고객별 가장 멀리 간 단계·다음 예정·지난 예정), `findTimeConflicts`(같은 설계사 60분 이내 예정 경고), 완료·취소 전이 |

## 기준 ([제안])

- bocare 상담등록은 전화상담을 고를 수 없지만(현황 집계에는 있음) 여기서는 7단계 모두 등록할 수 있다.
- 시각이 지났는데 완료 표시가 없으면 **지난 예정**(`overdue`)으로 따로 센다. bocare에는 없는 구분이다. 집계에서는 예정에 포함한다.
- 취소한 상담은 단계 집계·고객 수·고객별 진행에서 뺀다. 완료↔취소는 서로 바꿀 수 없다.
- 고객 구분: 등록 고객은 `customerId`, 가망(미등록) 고객은 이름+전화번호. 고객관리 엔진(PR #7)과는 `customerId`로만 이어지고 import 하지 않는다.
- 고객별 '가장 멀리 간 단계'는 완료한 상담만, 기타상담은 빼고 본다. 단계 전이를 강제하지 않는다(bocare도 자유 선택).
- 상담내용 최대 4,000자(bocare 고객 메모와 같게), 시간 겹침 60분.
- 상담내용(`memo`)에 병력 같은 민감정보가 들어갈 수 있다. 서버 저장 시 암호화 대상인지는 미결이다(D-024 민감 필드 범위에 메모가 없음).

## 나중에 할 것

- 일정관리 캘린더(만기·기념일·상담)에 상담 예정을 넣는 연결
- 장소 주소 → 좌표(인근고객찾기·100m 반경)는 지도 API 결정 후

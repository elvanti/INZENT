# 고지의무 판정: 참조 시안 기반 간이 엔진 vs hira-disclosure 비교 (협업자 인계)

배경: UX-32에서 참조 HTML(`info/reference/dashboard-reference.html` 판정기 탭) 기준 간이 엔진을 만들어 비교한 뒤 삭제했다. 판정 엔진은 기존 `packages/shared/src/hira-disclosure`를 쓴다(UX-33 화면 포함). 아래는 고칠지 협업자가 판단할 참고 자료이며, hira-disclosure는 수정하지 않았다.

| 항목 | 간이 엔진(삭제) | hira-disclosure | 비고 |
|---|---|---|---|
| 규칙 범위 | S1~S4, E1~E3 | 동일 | 참조 시안엔 E2 문항 표시가 없었음(기존이 더 완전) |
| 입력 | 레코드별 플래그(inpatientDays, surgery, treatmentDays, medicationDays, followUpExam, majorDisease) | HIRA 표 복원 데이터(BasicVisit·DetailItem·PrescriptionItem) | 수기 입력 화면에는 간이 입력이 필요할 수 있음(필요하면 어댑터 검토) |
| 기간 경계 | 정확히 N개월 전 날짜 포함, 말일 보정 | `addMonths` 후 `>= start && <= ref`(포함), 말일 보정 | 동일 |
| 5년 입원 | 3일 이상 disclose, 1~2일 check | inpatientMinDays=3, 미만 check | 동일 |
| 연속성 | 입력된 일수를 그대로 사용 | 진료 간격 7일 이하를 이어진 것으로 합산(chain) | 기존이 정교 |
| S2 상시복용 | 3개월 내 90일 이상 처방으로 가정 | 같은 성분 90일 이상, 간격 30일 이하, 기준일 전 30일까지 이어짐 | 기존이 정교 |
| S3 추가검사 | 플래그 true면 check | 같은 기관 검사 후 90일 내 재검사 추정 + check | 기존이 정교 |
| E3 중대질환 | majorDisease 플래그 | KCD 범위 매핑(majorDiseaseOf) | 기존이 정교 |
| 출력 | 3분류(disclose/check/none) + 규칙별 findings + 면책 키 `disclosure.disclaimer` | 문항별 answer(예/확인 필요/아니오) + findings + notes | 3분류 종합값과 면책 키는 기존에 없음. UX-33에서 화면 쪽에서 종합·면책 Notice를 붙이면 된다 |
| 시간대 | 문자열 기반 | `Date.UTC` 사용(시간대 무관) | 동일 효과 |

확인 필요(약관 대조 전 값): 정확히 3개월·5년 전 날짜 포함 여부, S2 상시복용 기준(90일), E1/E2 입원 일수 하한.

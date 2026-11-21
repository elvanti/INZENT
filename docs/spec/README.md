# 기능정의서

| 버전 | 파일 | 기준 | 비고 |
|---|---|---|---|
| v1.1 | `bozone_기능정의서_v1.1.xlsx` | main 427f04b (2026-11-19) | 사용자 원본, 수정하지 않는다 |
| v1.2 | `bozone_기능정의서_v1.2.xlsx` | main 3f810dd (2026-11-21) | v1.1 이후 63개 커밋 반영 |

v1.2는 v1.1을 열어 셀 값만 바꾸고 새 이름으로 저장했다(수식·서식·병합 보존, 화면명세 3종은 변경 없음). 근거는 `git log 427f04b..3f810dd`, `plan/decisions.md` D-037~D-052, `plan/log/2026-11-21_master-session.md`, `plan/tasks.md`, `plan/progress.md`, `docs/api/`, `data/insurers/`, `back/db/migrations/`(0000~0016)다. 기존 77행의 설계 상태·비고·경로 표기(apps/·packages/ → back/·front/)를 갱신하고 FN-078~082를 추가했으며, 개정 이력 05행에 변경 요약을 적었다. 상태 집계는 시트 1의 `[Auto]` 수식이 계산한다.

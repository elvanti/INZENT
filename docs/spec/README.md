# 기능정의서

| 버전 | 파일 | 기준 | 비고 |
|---|---|---|---|
| v1.1 | `bozone_기능정의서_v1.1.xlsx` | main 427f04b (2026-11-19) | 사용자 원본, 수정하지 않는다 |
| v1.2 | `bozone_기능정의서_v1.2.xlsx` | main 3f810dd (2026-11-21) | v1.1 이후 63개 커밋 반영 |
| v1.3 | `bozone_기능정의서_v1.3.xlsx` | main 15db9be (2026-11-22) | v1.2 이후 D-053 W0 5개 커밋 반영 |
| v1.4 | `bozone_기능정의서_v1.4.xlsx` | main 9079aa0 (2026-11-22) | v1.3 이후 17개 커밋 반영(T1-1·T1-2·T2-2, osqtr R42-M1·R43·R17, R39a·b) |

v1.2는 v1.1을 열어 셀 값만 바꾸고 새 이름으로 저장했다(수식·서식·병합 보존, 화면명세 3종은 변경 없음). 근거는 `git log 427f04b..3f810dd`, `plan/decisions.md` D-037~D-052, `plan/log/2026-11-21_master-session.md`, `plan/tasks.md`, `plan/progress.md`, `docs/api/`, `data/insurers/`, `back/db/migrations/`(0000~0016)다. 기존 77행의 설계 상태·비고·경로 표기(apps/·packages/ → back/·front/)를 갱신하고 FN-078~082를 추가했으며, 개정 이력 05행에 변경 요약을 적었다. 상태 집계는 시트 1의 `[Auto]` 수식이 계산한다.

v1.3은 v1.2를 열어 셀 값만 바꿔 저장했다(v1.2 파일 보존, 수식 176개·병합 범위 동일). 근거는 `git log a850a33..15db9be`, `plan/decisions.md` D-053, `plan/log/2026-11-22_master-session.md`다. FN-056·057(0017 DB 기반 완료, API·화면 W1)·FN-063(템플릿 draft)을 갱신하고 개정 이력 06행을 추가했다. 읽기용 `bozone_기능정의서_v1.3.md`는 xlsx의 `[Auto]` 수식 캐시가 없어 행 순번으로 ID를 매겨 생성했다.

v1.4는 v1.3을 열어 셀 값만 바꿔 저장했다(v1.3 파일 보존, 수식 245개·병합 범위 동일). 근거는 `git log 4db499e..9079aa0`, `plan/log/2026-11-22_master-session.md`, `code/D053-T1-1·T1-2·T2-2·R39a·R39b.md`다. FN-056 API 완료·FN-057 API·파기 jobs 완료·FN-065 대기→진행중, FN-011 R42-M1 구현 반영, FN-003·004·009·014·024·032·038·041·045 비고를 보강하고 개정 이력 07행을 추가했다. 읽기용 `bozone_기능정의서_v1.4.md`는 v1.3.md와 같은 방식으로 생성했다.

v1.5는 v1.4를 열어 셀 값만 바꿔 저장했다(v1.4 파일 보존, 개정 이력 08행 추가). 근거는 `git log d094744..3a75584`, 미push M3(0025, D-055), `plan/log/2026-11-22_master-session.md`, `plan/decisions.md` D-053~D-055다. FN-056 진행중→완료, FN-058 보류→진행중, FN-060 대기→완료, FN-040·041·065·078 등 비고 보강. M3 커밋 해시는 `<M3_HASH>` 자리표시자로 두었고 push 후 치환한다. 읽기용 `bozone_기능정의서_v1.5.md`는 v1.4.md와 같은 방식으로 생성했다.

# TASK-UX-30 실손 계산 엔진(2~5세대)

## 결론
별도 모듈을 만들지 않고 기존 `packages/shared/src/silson`을 확장했다(`incubating/indemnity`는 삭제).
- `rules.ts`: `gen2`·`gen5` 규칙 추가, `SILSON_GEN2_SUB_RATES`. 값은 전부 `verified:false`, "참조 시안 값, 약관 확인 필요".
- `calculate.ts`: 2·5세대 분기. 입력에 선택 필드 `gen2Sub`·`gen5Severe`만 추가(기존 시그니처 불변).
- `test/silson.test.ts`: 2·5세대 골든 8건(시안 로직 수작업 대조, 한도·최소공제 경계 포함).
- 3·4세대 값은 건드리지 않음. 시안과의 차이는 `review/handoff/2026-11-27_silson-gap.md`(협업자 판단).

## 확인 필요
위 인계 문서의 "약관 확인 필요 목록" 참조(2세대 입원 공제 상한 200만 미이식, 5세대 전 값이 가정치 등).

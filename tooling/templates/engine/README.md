# engine/__name__

복사 대상: `packages/shared/src/incubating/<name>/`(앱에 처음 연결하고 리뷰 차단 이슈 0이면 `engines/<name>/`로 `git mv`). 치환과 `.tpl` 처리는 `tooling/templates/README.md`. 규약은 `ARCHITECTURE.md` §6.

| 항목 | 내용 |
|---|---|
| 목적 | (이 engine이 보장하는 중추 규칙·계산을 한 문장으로) |
| 공개 API | (`index.ts`가 export하는 함수·타입. 심볼마다 JSDoc 한 줄) |
| 상태 | incubating \| engine |
| 알려진 한계 | (미지원 입력, 추정값, 형식 버전 정책) |
| 소비처 | (이 engine을 import하는 feature·모듈. 없으면 "없음") |

체크리스트: 전역 I/O 없음 · 현재 시각은 `now` 인자 · 클래스·모듈 상태 없음 · 다른 engine은 공개 면으로만 import · 테스트는 `packages/shared/test/engines/<name>/`(공개 함수마다 정상·경계·오류, 형식을 다루면 골든 벡터).

# binder — 증권 바인더 속지 엔진

설계사가 고객에게 주는 증권 바인더의 속지(A4)를 만든다. 고객명·설계사 정보만 넣으면 템플릿 8종 중 하나를 골라 인쇄용 HTML 로 그린다.
출처는 사용자가 만든 단일 HTML "바른지사 증권 바인더 속지.html"(2026-11-16). 화면은 `test/poc/binder`.

## 나눈 방식

| 파일 | 내용 |
|---|---|
| `types.ts` | 페이지 26종을 `type` 으로 가르는 `BinderPage` 유니온, 템플릿·테마 |
| `templates.ts` | 템플릿 8종(`BINDER_TEMPLATES`) 문구 — 원본 그대로 |
| `data.ts` | 보험사 고객센터 번호, 대한민국 명의 목록, 소속 기본값 |
| `state.ts` | 사용자가 채우는 값(`BinderState`: 고객명·설계사·소속·연락처·팩스, 펫 정보), 저장값 검증(`parseBinderState`), 인쇄 제외·템플릿 전환 |
| `render.ts` | 페이지 → A4 HTML 문자열(`renderBinder`, `renderBinderPage`, `binderThemeStyle`) |
| `css.ts` | 페이지 CSS(`BINDER_CSS`). 렌더러 클래스는 Tailwind 유틸리티도 쓴다 |

```ts
import { BINDER_CSS, binderThemeStyle, createBinderState, renderBinder } from '@bozone/shared';

const state = { ...createBinderState('driver'), customerName: '홍길동', plannerName: '김바른' };
el.setAttribute('style', binderThemeStyle(state));
el.innerHTML = renderBinder(state, { assets: { cover: '/img/cover.jpg' } }); // 화면용(페이지 위 인쇄 포함/제외 버튼)
renderBinder(state, { controls: false }); // 인쇄용: 제외 페이지 빼고, 버튼 없이
```

## 원본에서 달라진 점

- 사용자 입력(고객명·설계사·연락처·팩스, 펫 정보, 사진 주소)은 모두 이스케이프한다. 원본은 저장값을 그대로 innerHTML 에 넣었다.
- 저장값(localStorage·파일)은 `parseBinderState` 로 검증한다. 틀린 칸만 빈 값으로 바꾸고 나머지는 살린다. 사진은 `data:image/(png|jpeg|webp|gif)` 만 받는다.
- 원본에서 숨김 처리돼 쓰이지 않던 기능은 옮기지 않았다: 청구서류·보험사·명의 행 추가·삭제·편집, JSON 내보내기·불러오기, 초기화 창, 페이지 필터, 편집 안내선, 표지·전문가 카드 사진 교체(사진 교체는 펫 사진만 됐다).
- 원본에서 쓰이지 않던 "변경 알림" 아이콘 사진 4장은 버리고 SVG 아이콘만 둔다.
- 소속은 입력칸으로 바꿨다(원본은 고정). 기본값은 `티금융서비스 / 바른지사`, 예전 저장값에도 이 값이 채워진다.
- 인쇄 제외 페이지는 이제 저장된다(원본은 새로고침하면 풀렸다). 템플릿을 바꾸면 비운다.
- 사진(표지·명의·전문가 카드)은 엔진에 넣지 않는다. 화면이 `assets` 로 주소를 넘긴다.

## 확인할 것(미검증)

- 보험사 고객센터 번호, 명의 목록, 예방접종·감염병·장기요양·건보 혜택 문구는 원본 그대로이며 출처 확인을 하지 않았다.
- 팀 스키마·결정 문서(plan/)와 맞춘 기능이 아니다(scope-draft 에 바인더 항목 없음). 정식 기능으로 올릴지는 팀이 정한다.

테스트: `packages/shared/test/binder.test.ts`

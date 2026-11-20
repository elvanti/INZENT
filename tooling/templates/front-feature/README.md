# front-feature 템플릿

복사 대상: `front/web/src/features/<name>/`. 치환과 `.tpl` 처리는 `tooling/templates/README.md`.

| 파일 | 책임 |
|---|---|
| `index.ts` | 유일한 공개 면(컴포넌트·훅·타입) |
| `api.ts` | `baseApi.injectEndpoints`, tags, 훅 export. 생성물이 생기면 `enhanceEndpoints`로 전환 |
| `model/` | feature 전용 순수 로직 |
| `components/` | `*.tsx` + `*.module.css` |

복사 뒤 할 일: ① `baseApi.tagTypes`에 `__Name__` 태그를 추가한다 ② 민감 응답 엔드포인트는 `keepUnusedDataFor: 0` ③ `app/routes.tsx`에 라우트를 넣고 `pages/<X>Page.tsx`에서 조합한다 ④ `front/web/test/features/<name>/`에 테스트를 둔다.

보안: 토큰·CryptoKey를 store나 이 feature의 상태에 넣지 않는다. 공개 서명(`/sign`)류는 RTK Query가 아니라 독립 fetch로 둔다. R47 전에는 `baseApi`가 없으므로 이 템플릿을 쓰려면 R47을 먼저 당긴다(ARCHITECTURE.md §5).

# 디렉터리 구조 정리 계획

2026-12-03. 동작은 바꾸지 않고 "어디에 두는가"만 한 가지 방식으로 맞춘다. 단계마다 커밋하고, 단계가 끝날 때마다 `pnpm verify`가 통과해야 한다.

## 왜

규모보다 일관성이 문제다. 같은 종류의 것을 두는 방식이 두세 가지씩 섞여 있다.

- 화면 하나가 `pages/`(라우트 껍데기)와 `features/`(실제 화면)에 나뉘어 있고 이름이 서로 다르다(`InsurersListPage` → `InsurersPage`, `IndemnityPage` → `IndemnityCalcPage`, `DisclosureToolPage` → `DisclosurePage`). `pages/` 26개 중 20개가 5~13줄짜리 감싸기다.
- 테스트가 `test/` 최상위(평평)와 `test/features/<이름>/` 두 방식으로 있다.
- `back/api/src` 최상위에 파일 12개와 `auth/`·`plugins/`·`routes/`(health 하나)가 섞여 있고, "auth"가 `auth/`·`modules/auth/`·`plugins/auth.ts` 세 곳에 있다.
- `packages/shared/src` 30개 모듈 중 앱이 쓰지 않는 예정 엔진(`consultations`·`schedule`·`insurer-portal`)이 같은 줄에 있다.
- 저장소는 inzent인데 compose 프로젝트·네트워크·도메인은 bozone이다(패키지·제목은 2026-12-05 inzent로 바꿈).

## 단계

| 단계 | 내용 | 상태 |
|---|---|---|
| 1 | `front/web/src/pages` 없애기: 라우트 화면은 feature의 `*Page.tsx` 하나로, feature 안쪽 모양 통일 | 완료(`refactor/structure-cleanup`) |
| 2 | 웹 테스트 위치를 `test/features/<이름>/`(src 구조를 따름) 하나로 | 대기 |
| 3 | `back/api/src` 기반 코드(auth·plugins·흩어진 파일)를 `core/`로 모으고 `modules/`는 기능만 | 대기 |
| 4 | `packages/shared`의 앱 미사용 예정 엔진 구분 | 대기 |
| 5 | bozone → inzent 이름 정리(패키지명·compose 네트워크·제목) | 화면 제목·패키지명(`@inzent/*`) 완료(2026-12-05). compose 프로젝트·네트워크·도메인·기기 키 저장소·서명 문맥 문자열은 데이터·기기 호환 때문에 그대로 |

### 1단계: pages 없애기

규칙(정리 후):

- 라우트 화면은 `features/<이름>/<화면>Page.tsx`이고 그 feature의 `index.ts`로 내보낸다. `app/routes.tsx`는 feature의 `*Page`만 import 한다.
- 라우트 파라미터 읽기(`useParams`), 화면 제목, 다른 feature와의 조합은 `*Page`에서 한다. 화면 안의 조각은 지금처럼 `components/`에 둔다.
- 다른 feature는 그 feature의 `index.ts`로만 가져온다(A1 그대로).
- 홈은 `features/home`, 없는 주소 화면은 `app/NotFoundPage.tsx`.
- 계층 방향(A4)은 `app → features → platform·state`가 된다.

커밋 순서:

1. `AuthCard`(비로그인 화면 틀)를 `@inzent/ui` templates로 옮긴다. `/sign`이 auth feature를 import하지 않고 같은 틀을 쓰게 하려는 것이다.
2. 라우트 화면을 각 feature로 옮기고 `pages/`를 지운다. A4 lint 규칙·구조 테스트·AGENTS.md §9 표를 같이 고친다.
3. feature 안쪽 모양을 AGENTS.md §9 표대로 맞춘다(폴더 최상위에 흩어진 화면 조각은 `components/`, 로직은 `model/`).

알려진 것: 청구 상세 화면(`claims/ClaimDetailPage`)이 발송 패널(`delivery`)을 조합하고 `delivery`는 `claims`를 쓰므로 두 feature 사이에 순환 import가 있다. `delivery`가 `claims`를 렌더·호출 시점에만 써서 동작에는 문제가 없다. 발송은 청구 상세의 ⑤단계(`docs/ui-ia.md`)라 `delivery`를 `claims` 안으로 합치는 것이 근본 해결이며, 별도 단계로 다룬다.

### 2단계 이후

1단계가 병합된 뒤 같은 방식(브랜치 → 단계별 커밋 → PR)으로 진행한다. 세부는 단계 시작 때 이 문서에 적는다.

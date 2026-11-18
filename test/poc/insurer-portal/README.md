# insurer-portal PoC

전 보험사 설계·약관·청구 포털 화면. 데이터·로직은 `packages/shared/src/insurer-portal` 을 그대로 쓴다.
루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run logos        # 보험사 로고를 public/logos 로 받는다(처음 한 번)
npm run dev          # 개발 서버
npm run check        # 타입 검사 + 빌드
npm run build && npm run preview   # 다른 터미널에서 npm run smoke (헤드리스 Chrome 점검, 스크린샷 out/smoke)
```

- 분류 탭(전체·손보·생보·공제/디지털·즐겨찾기), 이름·초성 검색, 카드 → 상세 모달(설계페이지·고객센터·약관·청구 팩스)
- 전화번호는 `tel:` 링크, 주소·번호는 복사 버튼, 즐겨찾기는 localStorage(`bozone_insurer_portal_favorites_v1`)
- 로고: 각 보험사 홈페이지 아이콘(43곳 중 39곳). 로고가 없는 곳은 이름 글자 배지로 표시한다: 삼성화재·DB손보(받으면 다른 계열사 이름이 찍혀 나와서 뺌), 롯데손보(접속 안 됨)·신협(60주년 엠블럼뿐). 로고는 각 사 상표라 커밋하지 않는다(.gitignore). 정식 CI 파일을 받으면 `public/logos` 에 넣고 `logos.json` 만 고친다.
- 클래스는 모두 `.ins-portal-*` 라 메인 앱에 붙여도 기존 스타일과 겹치지 않는다.

# insurer-portal PoC

전 보험사 설계·약관·청구 포털 화면. 데이터·로직은 `packages/shared/src/insurer-portal` 을 그대로 쓴다.
루트 pnpm 워크스페이스 밖의 독립 프로젝트이고 CI 밖이다.

```
npm install
npm run logos        # 보험사 로고를 public/logos 로 받는다(처음 한 번, Chrome 필요)
npm run dev          # 개발 서버
npm run check        # 타입 검사 + 빌드
npm run build && npm run preview   # 다른 터미널에서 npm run smoke (헤드리스 Chrome 점검, 스크린샷 out/smoke)
```

- 분류 탭(전체·손보·생보·공제/디지털·즐겨찾기), 이름·초성 검색, 카드 → 상세 모달(설계페이지·고객센터·약관·청구 팩스)
- 전화번호는 `tel:` 링크, 주소·번호는 복사 버튼, 즐겨찾기는 localStorage(`bozone_insurer_portal_favorites_v1`)
- 타일은 로고만 보인다(이름은 화면 읽기용 aria-label·마우스 올림 title). 로고 41곳은(한국교직원공제회는 로고가 없어 이름 글자) `npm run logos` 가 gaworld.kr/t-fs 의 로고 타일에서 받는다(35곳은 이미지 파일, 공제·기타 7곳은 페이지가 그리는 로고를 Chrome 으로 찍음). 각 사 홈페이지에서 정식 로고를 자동으로 받는 것은 실패했다(스크립트로 그리거나 자동 접속 차단). 로고는 각 사 상표이고 이미지는 gaworld 가 만든 것이라 커밋하지 않는다(.gitignore). 로고를 못 받으면 이름 글자로 보인다.
- 클래스는 모두 `.ins-portal-*` 라 메인 앱에 붙여도 기존 스타일과 겹치지 않는다.

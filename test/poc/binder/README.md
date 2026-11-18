# binder PoC — 증권 바인더 속지 화면

엔진(`packages/shared/src/binder`)을 쓰는 편집·인쇄 화면. 루트 pnpm 워크스페이스 밖의 독립 프로젝트(자체 npm·lockfile)다.

```bash
npm install
npm run images -- "<원본 바른지사 증권 바인더 속지.html 경로>"   # 표지·명의·전문가 카드 사진을 src/img 로 꺼냄(선택)
npm run dev          # http://localhost:5173
npm run check        # 타입 검사 + 빌드
npm run build && npm run preview   # 그 다음 다른 터미널에서
npm run smoke        # 헤드리스 Chrome 점검, 스크린샷 out/smoke/*.png
```

- 입력값은 브라우저 localStorage(`bozone_binder_v1`)에만 저장된다. 서버로 보내지 않는다.
- 사진(`src/img/`)은 git 에 넣지 않는다. 배포해도 되는 사진인지 정하기 전까지는 원본 HTML 에서 각자 꺼낸다. 사진이 없으면 사진 자리 없이 그린다.
- 페이지 모양은 엔진의 `BINDER_CSS` + Tailwind(빌드 시 엔진 소스까지 훑음)로 그린다. 원본은 Tailwind CDN 을 썼다.

# @bozone/web

정식 화면은 이 앱 하나다. `test/poc/claim-wizard.old`, `test/poc/coverage-analysis.old` 프로토타입은 참고용이다.

```bash
pnpm install
pnpm dev        # 루트에서 실행. http://localhost:5173
```

개발 모드에서만 가짜 로그인(`/login`)이 동작한다.

| 주소 | 화면 |
|---|---|
| `/` | 홈(청구 작성·보장분석 진입) |
| `/claims/new` | 새 청구 작성 |
| `/coverage` | 보장분석(증권 텍스트 붙여넣기, 메모리 상태만) |
| `/customers`, `/claims` | 준비 중 |

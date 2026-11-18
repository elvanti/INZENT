# rls-set-local PoC (TASK-011)

RLS + 트랜잭션마다 `set_config(…, true)`로 테넌트 컨텍스트를 거는 래퍼(`src/with-tenant.ts`)를 **인메모리 Postgres(PGlite)** 에서 검증한다. 로컬 PostgreSQL·Docker 불필요.

- `src/schema.sql` — schema.md §3-0 헬퍼 + §4 정책을 축약 테이블(`app.customer`, `app.assistant_assignment`)에 적용
- `src/fixtures.ts` — 테넌트 A(설계사 2·보조 1, 고객 3) / B(고객 1) 시드
- `test/` — 격리·미설정·누수·owner_scope·래퍼 검증
- 결과와 래퍼 API 제안: [RESULT.md](RESULT.md)

```
npm install
npm run check
```

루트 pnpm 워크스페이스와 무관한 독립 프로젝트(CI 밖, 참고용).

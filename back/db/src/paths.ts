import { fileURLToPath } from 'node:url';

// 마이그레이션 SQL 위치. 번들(tsup, D-046)하면 import.meta.url 이 dist/ 를 가리켜 상대경로가 깨지므로 BZ_MIGRATIONS_DIR 로 주입한다.
// 지정하지 않으면 소스 실행(tsx·vitest) 기준 back/db/migrations 다.
export const MIGRATIONS_DIR = process.env.BZ_MIGRATIONS_DIR || fileURLToPath(new URL('../migrations', import.meta.url));

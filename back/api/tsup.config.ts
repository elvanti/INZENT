// api 번들(D-046): dist/server.js 하나(ESM, node22). 컨테이너(P5)는 dist/ 와 external 의존만 `pnpm deploy --prod` 로 설치해 실행한다.
// 번들에 넣는 것: @inzent/* 워크스페이스 패키지(소스 .ts 를 exports 로 내보내므로 번들 없이는 node 로 실행할 수 없다)와 순수 JS 의존.
// external(번들 밖, 런타임 node_modules 에서 읽음)
// - 네이티브 바이너리: @node-rs/argon2(플랫폼별 .node 를 런타임에 고른다)
// - pg: pg-native 선택적 require 와 드라이버 교체 지점이라 런타임 설치본을 쓴다(D-046)
// - 개발 전용: @electric-sql/pglite(+contrib)·drizzle-orm/pglite. devDependency 라 운영 설치본에 없고, server.ts 의 BZ_DEV_PGLITE 경로에서만 동적 import 한다
// 실행 경로: 마이그레이션 SQL·data/ 는 번들에 들어가지 않는다. BZ_MIGRATIONS_DIR·BZ_DATA_DIR 로 주입한다.
import { defineConfig } from 'tsup';

const EXTERNAL = ['@node-rs/argon2', 'pg', '@electric-sql/pglite', 'drizzle-orm/pglite'];

export default defineConfig({
  entry: { server: 'src/server.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  splitting: false,
  sourcemap: true,
  // tsup 은 package.json dependencies 를 기본 external 로 둔다. 위 external 목록만 빼고 전부 번들에 넣는다
  // (noExternal 이 external 보다 우선하므로 부정 전방탐색 하나로 표현한다).
  noExternal: [new RegExp(`^(?!(${EXTERNAL.join('|')})(/|$))`)],
  external: EXTERNAL,
  // 번들된 CommonJS 의존(fastify 생태계 등)이 쓰는 require 를 ESM 에서 제공한다
  banner: {
    js: "import { createRequire as __bzCreateRequire } from 'node:module'; const require = __bzCreateRequire(import.meta.url);",
  },
});

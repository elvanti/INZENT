// jobs 번들(D-046): dist/cli.js 하나(ESM, node22). 진입점 src/cli.ts 는 R44(jobs CLI)에서 만든다.
// 그 전에는 이 설정만 두고 package.json 에 build·start 를 넣지 않는다(진입점이 없어 빌드가 실패하므로). R44 에서
// "build": "tsup", "start": "node dist/cli.js" 를 추가한다.
// external 기준은 back/api/tsup.config.ts 와 같다(네이티브·pg 드라이버·개발 전용 pglite 는 번들 밖).
// 마이그레이션 SQL·data/ 는 번들에 들어가지 않는다. BZ_MIGRATIONS_DIR·BZ_DATA_DIR(R44 의 --dir)로 주입한다.
import { defineConfig } from 'tsup';

const EXTERNAL = ['pg', '@electric-sql/pglite', 'drizzle-orm/pglite'];

export default defineConfig({
  entry: { cli: 'src/cli.ts' },
  format: ['esm'],
  platform: 'node',
  target: 'node22',
  outDir: 'dist',
  clean: true,
  splitting: false,
  sourcemap: true,
  noExternal: [new RegExp(`^(?!(${EXTERNAL.join('|')})(/|$))`)],
  external: EXTERNAL,
  banner: {
    js: "import { createRequire as __bzCreateRequire } from 'node:module'; const require = __bzCreateRequire(import.meta.url);",
  },
});

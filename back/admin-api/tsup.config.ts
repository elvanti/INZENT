// admin-api 번들: dist/server.js 하나(api 와 같은 방식). 네이티브(@node-rs/argon2)·pg 는 런타임 설치본을 쓴다.
import { defineConfig } from 'tsup';

const EXTERNAL = ['@node-rs/argon2', 'pg'];

export default defineConfig({
  entry: { server: 'src/server.ts' },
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

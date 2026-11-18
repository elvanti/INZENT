import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// 엔진은 저장소의 packages/shared 소스를 그대로 쓴다. 이 폴더에 엔진 복사본을 두지 않는다.
const shared = fileURLToPath(new URL('../../../packages/shared/src/index.ts', import.meta.url));

export default defineConfig({
  resolve: {
    alias: { '@bozone/shared': shared },
    // shared 가 import 하는 zod 를 이 폴더의 node_modules 에서 찾는다(루트 pnpm install 없이도 실행되게).
    dedupe: ['zod'],
  },
});

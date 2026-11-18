import { availableParallelism } from 'node:os';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['packages/*/test/**/*.test.{ts,tsx,mjs}', 'apps/*/test/**/*.test.{ts,tsx}', 'tooling/**/*.test.{ts,mjs}'],
    passWithNoTests: true,
    // 로컬(저사양 기기 포함)에서는 동시 워커를 4개까지만 — 많이 띄우면 워커 시작 응답이 늦어 'Failed to start forks worker'로
    // 실행이 실패한다(태블릿 8코어에서 재현). CI는 기본값(러너 코어 수).
    ...(process.env.CI ? {} : { maxWorkers: Math.min(4, availableParallelism()) }),
  },
});

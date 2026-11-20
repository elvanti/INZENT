import { availableParallelism } from 'node:os';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // tooling/eslint/boundaries.test.mjs 가 이 glob 마다 실제 테스트 파일이 1개 이상 있는지 검사한다(passWithNoTests 로 조용히 빠지는 것 방지).
    include: [
      'front/*/test/**/*.test.{ts,tsx,mjs}',
      'back/*/test/**/*.test.{ts,tsx,mjs}',
      'packages/*/test/**/*.test.{ts,tsx,mjs}',
      'tooling/**/*.test.{ts,mjs}',
    ],
    // .old 표식(참조 전용, ARCHITECTURE.md §9)은 돌리지 않는다
    exclude: [...configDefaults.exclude, '**/*.old/**', '**/*.old.*'],
    passWithNoTests: true,
    // 로컬(저사양 기기 포함)에서는 동시 워커를 4개까지만 — 많이 띄우면 워커 시작 응답이 늦어 'Failed to start forks worker'로
    // 실행이 실패한다(태블릿 8코어에서 재현). CI는 기본값(러너 코어 수).
    ...(process.env.CI ? {} : { maxWorkers: Math.min(4, availableParallelism()) }),
  },
});

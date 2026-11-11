import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { boundaryConfigs } from './tooling/eslint/boundaries.mjs';

export default defineConfig(
  // 워크스페이스 밖 산출물(PoC, 검수 스크립트 등)과 생성 파일은 lint 대상이 아니다.
  globalIgnores(['test/', 'debug/', 'review/', '.claude/', 'packages/design-tokens/tokens.ts']),
  js.configs.recommended,
  tseslint.configs.recommended,
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node } },
  ...boundaryConfigs,
);

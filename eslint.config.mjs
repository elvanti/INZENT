import js from '@eslint/js';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import { appRuleConfigs } from './tooling/eslint/app-rules.mjs';
import { boundaryConfigs } from './tooling/eslint/boundaries.mjs';

export default defineConfig(
  // 워크스페이스 밖 산출물(PoC, 검수 스크립트 등), .old 표식(참조 전용, ARCHITECTURE.md §9)과 생성 파일은 lint 대상이 아니다.
  globalIgnores([
    '**/dist/',
    '**/*.old/',
    '**/*.old.*',
    'test/',
    'debug/',
    'review/',
    '.claude/',
    'front/design-tokens/tokens.ts',
    // 받아 둔 외부 배포본(카카오 SDK). 내용을 바꾸지 않는다
    'front/web/public/vendor/',
  ]),
  js.configs.recommended,
  tseslint.configs.recommended,
  { files: ['**/*.mjs'], languageOptions: { globals: globals.node } },
  ...boundaryConfigs,
  // 앱 내부·engine 경계(A1~A4·A6)와 R9 db.crypto(R11b)
  ...appRuleConfigs,
  // front/web: 브라우저 전역. 암호 API 는 platform/keystore 안에서만 쓴다(암호 모듈 경계, TASK-020).
  {
    files: ['front/web/**'],
    languageOptions: { globals: globals.browser },
    rules: {
      // checkGlobalObject: globalThis.crypto·window.crypto 처럼 전역 객체를 거친 접근도 잡는다(목록 형식은 이걸 끈다)
      'no-restricted-globals': [
        'error',
        {
          checkGlobalObject: true,
          globals: [
            { name: 'crypto', message: '암호 API 는 front/web/src/platform/keystore 에서만 쓴다.' },
            { name: 'SubtleCrypto', message: '암호 API 는 front/web/src/platform/keystore 에서만 쓴다.' },
          ],
        },
      ],
    },
  },
  { files: ['front/web/src/platform/keystore/**'], rules: { 'no-restricted-globals': 'off' } },
  // back/api: req.hostname·req.protocol 은 X-Forwarded-Host·Proto 영향을 받는다. 링크·Origin 은 config(BZ_WEB_BASE_URL·BZ_ALLOWED_ORIGINS)로(R45 P3)
  {
    files: ['back/api/src/**'],
    rules: {
      'no-restricted-properties': [
        'error',
        ...['req', 'request'].flatMap((object) =>
          ['hostname', 'protocol', 'host'].map((property) => ({
            object,
            property,
            message: `${object}.${property} 는 X-Forwarded-* 헤더를 따른다. 링크·Origin 은 config 값을 쓴다(R45 P3).`,
          })),
        ),
      ],
    },
  },
);

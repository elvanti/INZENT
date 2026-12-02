// 앱 내부·engine 경계(ARCHITECTURE.md §4.2 A1~A4·A6, R11b)와 R9 db.crypto 를 eslint 설정 항목으로 만든다.
// 규칙 구현은 tooling/eslint/rules/, 기존 위반 면제는 tooling/eslint/legacy-allowlist.mjs.
// 각 규칙은 서로 다른 이름이라 boundaries.mjs 의 no-restricted-imports 와 겹치지 않는다(같은 규칙 이름이면 뒤 항목이 덮어쓴다).
import { SENSITIVE } from './boundaries.mjs';
import { LEGACY } from './legacy-allowlist.mjs';
import { plugin } from './rules/index.mjs';

// A6 대상: P2(R21 engines/ 이동) 전까지 현재 shared 경로 목록
export const ENGINES = [
  'templates',
  'claims',
  'customers',
  'consents',
  'policies',
  'rbac',
  'audit-chain',
  'seed',
  'coverage-analysis',
];
const ENGINE_FILES = [`packages/shared/src/{${ENGINES.join(',')}}/**`];

// A3: 목표 위치(core·http·adapters, R30)와 R30 전 현재 위치(ARCHITECTURE.md §0 "지금 위치")
const BACK_BASE = [
  'back/api/src/core/**',
  'back/api/src/http/**',
  'back/api/src/adapters/**',
  'back/api/src/plugins/**',
  'back/api/src/auth/**',
  'back/api/src/{errors,http-error,audit,db,keys,logging,rate-limit,openapi-diff}.ts',
];
// 아직 없는 목표 위치(실매치 검사에서 0개를 기대). R30 에서 생기면 이 목록에서 뺀다.
export const RESERVED_GLOBS = ['back/api/src/core/**', 'back/api/src/http/**', 'back/api/src/container.ts'];

// D-060 ③·⑤(SE-06): crypto-core 이름 단위 제한. 허용 목록은 지금 쓰는 파일(옛 브라우저 경로·그 테스트)이다.
// 옛 경로를 지우는 TASK(SE-17·19·20)가 파일을 고치면 여기서도 뺀다(ignores 글롭은 실제 파일에 맞아야 한다 — app-rules.test ①).
const CRYPTO_AREAS = ['back/**', 'front/**', 'packages/**'];
const CRYPTO_CORE = 'packages/crypto-core/**';
const BROWSER_KEYSTORE = 'front/web/src/platform/keystore/**';
const API_TEST = (names) => names.map((n) => `back/api/test/${n}.test.ts`);
const DEVICE_FRONT_TESTS = [
  'front/web/test/features/devices/enroll-flow.test.tsx',
  'front/web/test/features/devices/enroll-keystore.test.ts',
];
const DECRYPT_FIELD_ALLOW = [
  SENSITIVE,
  CRYPTO_CORE,
  BROWSER_KEYSTORE,
  ...API_TEST([
    'claims-sensitive',
    'device-enrollment',
    'device-revoke-pop',
    'files',
    'sensitive',
    'signature-stroke',
    'signing',
  ]),
  ...DEVICE_FRONT_TESTS,
];
const DEK_WRAP_ALLOW = [
  CRYPTO_CORE,
  BROWSER_KEYSTORE,
  'back/api/src/modules/devices/enrollment.ts',
  'back/api/test/support.ts',
  ...API_TEST([
    'characterize/sensitive',
    'characterize/signing',
    'claims-sensitive',
    'device-enrollment',
    'device-revoke-pop',
    'documents',
    'files',
    'sensitive',
    'signature-stroke',
    'signing',
  ]),
  ...DEVICE_FRONT_TESTS,
  'front/web/test/features/devices/devices-panel.test.tsx',
];

const IO_GLOBALS = ['fetch', 'window', 'document', 'localStorage', 'sessionStorage', 'indexedDB', 'process', 'crypto'];

/** 규칙마다 적용 영역. 테스트(boundaries.test.mjs)가 glob 실매치와 허용 목록을 이 표로 검사한다. */
export const APP_RULES = {
  'bozone/a1-public-face': { files: ['back/api/src/**', 'front/web/src/**'], level: 'error' },
  'bozone/a2-routes-repo': { files: ['back/api/src/modules/*/routes.ts'], level: 'error' },
  'bozone/r9-db-crypto': {
    files: ['back/**'],
    // sensitive 모듈과 조립 루트(M2). container.ts 는 R30 에서 생긴다.
    ignores: [SENSITIVE, 'back/api/src/server.ts', 'back/api/src/container.ts'],
    level: 'error',
  },
  'bozone/r9-decrypt-field': { files: CRYPTO_AREAS, ignores: DECRYPT_FIELD_ALLOW, level: 'error' },
  'bozone/dek-wrap-frozen': { files: CRYPTO_AREAS, ignores: DEK_WRAP_ALLOW, level: 'error' },
  'bozone/a3-back-layers': { files: BACK_BASE, level: 'error' },
  'bozone/a4-front-layers': { files: ['front/web/src/{app,pages,features,platform,state}/**'], level: 'error' },
  'bozone/a6-engine-imports': { files: ENGINE_FILES, level: 'error', options: [{ engines: ENGINES }] },
  'no-restricted-globals': {
    files: ENGINE_FILES,
    level: 'error',
    // globalThis.fetch 처럼 전역 객체를 거친 접근도 잡는다(목록 형식은 checkGlobalObject 가 꺼져 있다)
    options: [
      {
        checkGlobalObject: true,
        globals: IO_GLOBALS.map((name) => ({
          name,
          message: '경계 A6: engine 은 전역 I/O 를 쓰지 않는다(호출자가 주입).',
        })),
      },
    ],
  },
  'bozone/a6-engine-clock': { files: ENGINE_FILES, level: 'warn' },
};

export const appRuleConfigs = [
  { plugins: { bozone: plugin } },
  ...Object.entries(APP_RULES).map(([rule, { files, ignores = [], level, options = [] }]) => ({
    files,
    ignores: [...ignores, ...(LEGACY[rule] ?? [])],
    rules: { [rule]: [level, ...options] },
  })),
];

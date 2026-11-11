// 패키지 경계 lint (plan/extensibility.md §8 의 E7).
// 패키지 단위 규칙 R1·R2·R4·R7, 상대 경로 우회 차단, R9(N38 미결 제안)를 다룬다. 앱 내부 폴더 규칙(R5 기능 간 import, R6 벤더 SDK, R8 브릿지)은
// 해당 앱이 생길 때 추가한다.
//
// 전제: 내부 패키지는 '@bozone/<디렉터리 이름>' 으로 import 한다(예: packages/db -> @bozone/db).
// 한계: 정적 import/export 만 검사한다(동적 import()·require 는 보지 않는다).
// 상대 경로 차단은 `../**/packages/`·`../**/apps/` 로 시작하는 지정자만 잡는다(형제 패키지를 `../db` 처럼 가리키는 경우는 자기 패키지 안의 상대 import 와 구분 불가).
const APPS = ['web', 'admin', 'api', 'jobs', 'crypto-worker', 'mobile'];

const internal = (names) => `^@bozone/(${names.join('|')})(/|$)`;

// ESLint 는 같은 규칙을 여러 설정 항목이 설정하면 뒤의 것만 적용한다(옵션을 합치지 않음).
// 그래서 파일 영역을 서로 겹치지 않는 AREAS 로 나누고, 영역마다 해당하는 모든 경계를 한 번에 합쳐 설정한다.
const SENSITIVE = 'apps/api/src/modules/sensitive/**';
const AREAS = {
  shared: { files: ['packages/shared/**'] },
  packagesOther: { files: ['packages/**'], ignores: ['packages/shared/**'] },
  web: { files: ['apps/web/**'] },
  admin: { files: ['apps/admin/**'] },
  mobile: { files: ['apps/mobile/**'] },
  apiOutsideSensitive: { files: ['apps/api/**'], ignores: [SENSITIVE] },
  apiSensitive: { files: [SENSITIVE] },
  appsOther: { files: ['apps/**'], ignores: ['apps/web/**', 'apps/admin/**', 'apps/mobile/**', 'apps/api/**'] },
};
const ALL = Object.keys(AREAS);

const BOUNDARIES = [
  {
    areas: ['shared', 'packagesOther'],
    regex: internal(APPS),
    message: '경계 R1: packages/* 는 apps/* 를 import 하지 않는다.',
  },
  {
    areas: ['shared'],
    regex: '^@bozone/',
    message: '경계 R2: packages/shared 는 내부 패키지에 의존하지 않는다.',
  },
  {
    areas: ['web'],
    regex: internal(['db']),
    message: '경계 R4: 브라우저 앱은 packages/db 를 import 하지 않는다.',
  },
  {
    areas: ['admin'],
    regex: internal(['db', 'crypto-core']),
    message: '경계 R4: apps/admin 은 packages/db 와 packages/crypto-core 를 import 하지 않는다.',
  },
  {
    areas: ['mobile'],
    regex: '^@bozone/(?!shared(/|$))',
    message: '경계 R7: apps/mobile 은 내부 패키지 중 packages/shared 만 import 한다.',
  },
  {
    areas: ALL,
    regex: '^(\\.\\./)+(packages|apps)/',
    message: '경계 상대경로: 다른 워크스페이스 패키지는 상대 경로가 아니라 패키지 이름(@bozone/*)으로만 import 한다.',
  },
  {
    // R9 [N38 미결 제안]. 모듈 자체(`../sensitive`)는 공개 진입점으로 보고 허용, 그 아래 내부(`../sensitive/x`)만 금지.
    areas: ['apiOutsideSensitive'],
    regex: '^\\.{1,2}/(.*/)?sensitive/.',
    message: '경계 R9: apps/api/src/modules/sensitive 내부는 그 모듈 밖에서 import 하지 않는다.',
  },
];

export const boundaryConfigs = [
  ...Object.entries(AREAS).map(([name, { files, ignores }]) => ({
    files,
    ...(ignores && { ignores }),
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: BOUNDARIES.filter((b) => b.areas.includes(name)).map(({ regex, message }) => ({ regex, message })),
        },
      ],
    },
  })),
  // R9 의 'bz_crypto 풀 생성 위치 제한' 중 lint 로 표현 가능한 부분: 접속 문자열 식별자 사용 위치.
  // (풀 생성 호출 자체는 lint 로 구분할 수 없다.)
  {
    files: ['apps/**', 'packages/**'],
    ignores: [SENSITIVE],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...["Identifier[name='DATABASE_URL_CRYPTO']", "Literal[value='DATABASE_URL_CRYPTO']"].map((selector) => ({
          selector,
          message: '경계 R9: DATABASE_URL_CRYPTO 는 apps/api/src/modules/sensitive 안에서만 사용한다.',
        })),
      ],
    },
  },
];

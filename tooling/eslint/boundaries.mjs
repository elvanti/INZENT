// 패키지 경계 lint (plan/extensibility.md §8 의 E7, REFACTOR_PLAN §4.2, ARCHITECTURE.md §2).
// 패키지 단위 규칙 R1·R2·R4·R7, 디렉터리 경계(front ↛ back, back ↛ front, packages ↛ front|back), 상대 경로 우회 차단,
// R9(sensitive 내부 import, db.crypto 접근 위치)를 다룬다. 앱 내부 규칙(A1~A7)과 engine 규칙은 R11b 에서 추가한다.
//
// 전제: 내부 패키지는 '@bozone/<디렉터리 이름>' 으로 import 한다(예: back/db -> @bozone/db).
//       FRONT·BACK 이름 목록이 실제 front/*·back/* 디렉터리와 같은지는 boundaries.test.mjs 가 검사한다.
// 한계: 정적 import/export 만 검사한다(동적 import()·require 는 보지 않는다).
// 상대 경로 차단은 `../**/packages/`·`../**/front/`·`../**/back/` 로 시작하는 지정자만 잡는다(형제 패키지를 `../db` 처럼 가리키는 경우는 자기 패키지 안의 상대 import 와 구분 불가).
const APPS = ['web', 'admin', 'api', 'jobs', 'crypto-worker', 'mobile'];
// front/admin·front/mobile 은 예약 이름이다(아직 디렉터리 없음).
export const FRONT = ['web', 'admin', 'mobile', 'ui', 'pdf', 'design-tokens'];
export const BACK = ['api', 'jobs', 'db', 'server-core'];
export const RESERVED = ['front/admin', 'front/mobile'];

const internal = (names) => `^@bozone/(${names.join('|')})(/|$)`;

// ESLint 는 같은 규칙을 여러 설정 항목이 설정하면 뒤의 것만 적용한다(옵션을 합치지 않음).
// 그래서 파일 영역을 서로 겹치지 않는 AREAS 로 나누고, 영역마다 해당하는 모든 경계를 한 번에 합쳐 설정한다.
export const SENSITIVE = 'back/api/src/modules/sensitive/**';
export const AREAS = {
  shared: { files: ['packages/shared/**'] },
  packagesOther: { files: ['packages/**'], ignores: ['packages/shared/**'] },
  web: { files: ['front/web/**'] },
  admin: { files: ['front/admin/**'] },
  mobile: { files: ['front/mobile/**'] },
  // front 의 앱이 아닌 패키지(ui, pdf, design-tokens 와 이후 추가분)
  frontLib: { files: ['front/**'], ignores: ['front/web/**', 'front/admin/**', 'front/mobile/**'] },
  apiOutsideSensitive: { files: ['back/api/**'], ignores: [SENSITIVE] },
  apiSensitive: { files: [SENSITIVE] },
  jobs: { files: ['back/jobs/**'] },
  // back 의 앱이 아닌 패키지(db 와 이후 server-core)
  backLib: { files: ['back/**'], ignores: ['back/api/**', 'back/jobs/**'] },
  // 워크스페이스 밖 lint 대상(tooling/, 루트 설정). .old import 금지만 건다.
  other: { files: ['**/*.{js,mjs,cjs,ts,tsx,mts,cts}'], ignores: ['front/**', 'back/**', 'packages/**'] },
};
const FRONT_AREAS = ['web', 'admin', 'mobile', 'frontLib'];
const BACK_AREAS = ['apiOutsideSensitive', 'apiSensitive', 'jobs', 'backLib'];
const PACKAGE_AREAS = ['shared', 'packagesOther'];
const ALL = Object.keys(AREAS);
// 경로 조각이 `x.old`(디렉터리·확장자 없는 파일) 이거나 `x.old.ext`(파일)인 지정자. `.older` 같은 이름은 맞지 않는다.
export const OLD_IMPORT = '(^|/)[^/]*\\.old(/|\\.[^/]*$|$)';

const BOUNDARIES = [
  {
    areas: [...PACKAGE_AREAS, 'frontLib', 'backLib'],
    regex: internal(APPS),
    message: '경계 R1: 라이브러리 패키지는 앱(front/web·back/api·back/jobs 등)을 import 하지 않는다.',
  },
  {
    areas: ['shared'],
    regex: '^@bozone/',
    message: '경계 R2: packages/shared 는 내부 패키지에 의존하지 않는다.',
  },
  {
    areas: ['web'],
    regex: internal(['db']),
    message: '경계 R4: 브라우저 앱은 back/db 를 import 하지 않는다.',
  },
  {
    areas: ['admin'],
    regex: internal(['db', 'crypto-core']),
    message: '경계 R4: front/admin 은 back/db 와 packages/crypto-core 를 import 하지 않는다.',
  },
  {
    areas: ['mobile'],
    regex: '^@bozone/(?!shared(/|$))',
    message: '경계 R7: front/mobile 은 내부 패키지 중 packages/shared 만 import 한다.',
  },
  {
    areas: FRONT_AREAS,
    regex: internal(BACK),
    message: '경계 front↛back: front/* 는 back/* 를 import 하지 않는다.',
  },
  {
    areas: BACK_AREAS,
    regex: internal(FRONT),
    message: '경계 back↛front: back/* 는 front/* 를 import 하지 않는다.',
  },
  {
    areas: PACKAGE_AREAS,
    regex: internal([...FRONT, ...BACK]),
    message: '경계 packages↛front|back: packages/* 는 front/*·back/* 를 import 하지 않는다.',
  },
  {
    // 워크스페이스 밖(other: tooling/·루트 설정)은 패키지가 아니라서 상대 경로로 소스를 읽는 것을 허용한다(예: tooling/seed-validate).
    areas: ALL.filter((a) => a !== 'other'),
    regex: '^(\\.\\./)+(packages|front|back)/',
    message: '경계 상대경로: 다른 워크스페이스 패키지는 상대 경로가 아니라 패키지 이름(@bozone/*)으로만 import 한다.',
  },
  {
    // R9 [N38 미결 제안]. 모듈 자체(`../sensitive`)는 공개 진입점으로 보고 허용, 그 아래 내부(`../sensitive/x`)만 금지.
    areas: ['apiOutsideSensitive'],
    regex: '^\\.{1,2}/(.*/)?sensitive/.',
    message: '경계 R9: back/api/src/modules/sensitive 내부는 그 모듈 밖에서 import 하지 않는다.',
  },
  {
    // ARCHITECTURE.md §9: .old 표식 경로(디렉터리 `<이름>.old/`, 파일 `<이름>.old.<확장자>`)는 참조 전용이다.
    areas: ALL,
    regex: OLD_IMPORT,
    message:
      '경계 .old: .old 표식 경로는 참조 전용이라 import 하지 않는다(필요하면 활성 위치로 복사, ARCHITECTURE.md §9).',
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
  // R9: bz_crypto 풀(`db.crypto`) 접근은 sensitive 모듈 안에서만. 지금은 조립 루트(server.ts 등)도 접근하지 않으므로 예외가 없다.
  // R11b 에서 public-face 규칙으로 흡수하며, 그때 조립 루트 허용을 정한다(REFACTOR_PLAN M2).
  {
    files: ['back/**'],
    ignores: [SENSITIVE],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "MemberExpression[property.name='crypto']:matches([object.name='db'], [object.property.name='db'])",
          message: '경계 R9: db.crypto(bz_crypto 풀)는 back/api/src/modules/sensitive 안에서만 쓴다.',
        },
      ],
    },
  },
];

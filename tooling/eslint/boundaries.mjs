// 패키지 경계 lint (plan/extensibility.md §8 의 E7).
// 패키지 단위 규칙 R1·R2·R4·R7 만 다룬다. 앱 내부 폴더 규칙(R5 기능 간 import, R6 벤더 SDK, R8 브릿지)은
// 해당 앱이 생길 때 추가한다.
//
// 전제: 내부 패키지는 '@bozone/<디렉터리 이름>' 으로 import 한다(예: packages/db -> @bozone/db).
// 한계: 정적 import/export 만 검사한다. 상대 경로로 다른 패키지를 직접 가리키는 import 는 잡지 못한다.
const APPS = ['web', 'admin', 'api', 'jobs', 'crypto-worker', 'mobile'];

const internal = (names) => `^@bozone/(${names.join('|')})(/|$)`;

// 한 파일에 여러 항목이 걸리면 ESLint 는 뒤의 것만 적용한다(옵션을 합치지 않음).
// packages/shared 는 packages 에도 걸리지만 R2 가 R1 을 포함하므로 뒤에 두면 된다.
const BOUNDARIES = [
  {
    files: ['packages/**'],
    regex: internal(APPS),
    message: '경계 R1: packages/* 는 apps/* 를 import 하지 않는다.',
  },
  {
    files: ['packages/shared/**'],
    regex: '^@bozone/',
    message: '경계 R2: packages/shared 는 내부 패키지에 의존하지 않는다.',
  },
  {
    files: ['apps/web/**'],
    regex: internal(['db']),
    message: '경계 R4: 브라우저 앱은 packages/db 를 import 하지 않는다.',
  },
  {
    files: ['apps/admin/**'],
    regex: internal(['db', 'crypto-core']),
    message: '경계 R4: apps/admin 은 packages/db 와 packages/crypto-core 를 import 하지 않는다.',
  },
  {
    files: ['apps/mobile/**'],
    regex: '^@bozone/(?!shared(/|$))',
    message: '경계 R7: apps/mobile 은 내부 패키지 중 packages/shared 만 import 한다.',
  },
];

export const boundaryConfigs = BOUNDARIES.map(({ files, regex, message }) => ({
  files,
  rules: { 'no-restricted-imports': ['error', { patterns: [{ regex, message }] }] },
}));

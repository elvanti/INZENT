// 경계 규칙이 실제로 위반을 잡는지 루트 eslint.config.mjs 로 검증한다.
// 위반 fixture 는 파일을 만들지 않고 lintText 로 검사한다(저장소에 위반 파일을 남기지 않기 위해). 경로는 실제 파일 경로를 쓴다.
// 아래 "실경로 매치" 절은 설정의 glob 이 실제 파일과 맞는지 검사한다. 가상 경로 테스트만으로는 디렉터리 이동 뒤
// glob 이 아무 파일에도 맞지 않아 규칙이 조용히 꺼져도 초록이기 때문이다(refactor/plan-review.md H3).
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import vitestConfig from '../../vitest.config.mjs';
import { AREAS, BACK, FRONT, RESERVED, SENSITIVE, boundaryConfigs } from './boundaries.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

async function messages(filePath, code, ruleId) {
  const [result] = await eslint.lintText(code, { filePath });
  expect(result.messages.filter((m) => m.fatal)).toEqual([]);
  return result.messages.filter((m) => m.ruleId === ruleId).map((m) => m.message);
}
const boundaryErrors = (filePath, specifier) =>
  messages(filePath, `import x from '${specifier}';\nexport default x;\n`, 'no-restricted-imports');

// 저장소의 실제 파일(추적 + 미추적, .gitignore 제외). node_modules·dist 는 무시 대상이라 빠진다.
const repoFiles = spawnSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .stdout.split('\n')
  .filter((f) => f && existsSync(`${root}${f}`));

/** 이 설정 파일들에서 쓰는 glob(*, **, {a,b})만 지원하는 변환기 */
function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '{') re += '(?:';
    else if (c === '}') re += ')';
    else if (c === ',') re += '|';
    else re += c.replace(/[.+?^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}
const matching = (glob) => repoFiles.filter((f) => globToRegExp(glob).test(f));

// eslint 설정 첫 로드와 CLI 실행은 느린 기기에서 기본 5초를 넘는다(PRoot 실측 5~15초).
describe('패키지 경계 lint', { timeout: 60_000 }, () => {
  it.each([
    ['front/ui/src/Button.tsx', '@bozone/web', 'R1'],
    ['back/db/src/index.ts', '@bozone/api/src/plugins', 'R1'],
    ['packages/crypto-core/src/index.ts', '@bozone/jobs', 'R1'],
    ['packages/shared/src/index.ts', '@bozone/db', 'R2'],
    ['packages/shared/src/index.ts', '@bozone/web', 'R2'],
    ['front/web/src/main.tsx', '@bozone/db', 'R4'],
    ['front/admin/src/main.tsx', '@bozone/db/schema', 'R4'],
    ['front/admin/src/main.tsx', '@bozone/crypto-core', 'R4'],
    ['front/mobile/App.tsx', '@bozone/ui', 'R7'],
    ['front/web/src/main.tsx', '@bozone/api', 'front↛back'],
    ['front/ui/src/Button.tsx', '@bozone/db', 'front↛back'],
    ['front/pdf/src/index.ts', '@bozone/jobs/src/outbox', 'front↛back'],
    ['back/api/src/server.ts', '@bozone/ui', 'back↛front'],
    ['back/jobs/src/outbox.ts', '@bozone/pdf', 'back↛front'],
    ['back/db/src/index.ts', '@bozone/design-tokens', 'back↛front'],
    ['back/api/src/modules/sensitive/index.ts', '@bozone/web', 'back↛front'],
    ['packages/crypto-core/src/index.ts', '@bozone/ui', 'packages↛front|back'],
    ['packages/crypto-core/src/index.ts', '@bozone/db', 'packages↛front|back'],
    ['packages/shared/src/index.ts', '@bozone/api', 'packages↛front|back'],
  ])('%s 에서 %s import 는 %s 위반', async (filePath, specifier, rule) => {
    const errors = await boundaryErrors(filePath, specifier);
    expect(errors.some((m) => m.includes(`경계 ${rule}`))).toBe(true);
  });

  it('여러 경계가 한 파일에 겹치면 모두 적용된다(packages/shared 에서 @bozone/web: R1 과 R2)', async () => {
    const errors = await boundaryErrors('packages/shared/src/index.ts', '@bozone/web');
    expect(errors.some((m) => m.includes('경계 R1'))).toBe(true);
    expect(errors.some((m) => m.includes('경계 R2'))).toBe(true);
  });

  it.each([
    ['front/web/src/main.tsx', '../../../back/db/src'],
    ['front/web/src/main.tsx', '../../../packages/shared/src'],
    ['back/api/src/server.ts', '../../../front/web/src/main'],
    ['back/api/src/server.ts', '../../../back/db/src'],
    ['front/ui/src/Button.tsx', '../../../back/db/src'],
    ['front/mobile/App.tsx', '../../front/ui/src'],
    ['packages/shared/src/index.ts', '../../../back/db/src'],
  ])('상대 경로 우회: %s 에서 %s import 는 위반', async (filePath, specifier) => {
    const errors = await boundaryErrors(filePath, specifier);
    expect(errors.some((m) => m.includes('경계 상대경로'))).toBe(true);
  });

  it.each([
    ['front/web/src/features/claims/api.ts', '../shared/util'],
    ['front/web/src/main.tsx', './b'],
    ['front/ui/src/Button.tsx', '../styles/x'],
  ])('상대 경로: 패키지 내부 상대 import %s -> %s 는 허용', async (filePath, specifier) => {
    expect(await boundaryErrors(filePath, specifier)).toEqual([]);
  });

  it.each([
    ['back/api/src/modules/claims/routes.ts', '../sensitive/internal/pool'],
    ['back/api/src/server.ts', './modules/sensitive/adapters/fax'],
    ['back/api/src/modules/claims/routes.ts', '../../modules/sensitive/x'],
  ])('R9: %s 에서 %s import 는 위반', async (filePath, specifier) => {
    const errors = await boundaryErrors(filePath, specifier);
    expect(errors.some((m) => m.includes('경계 R9'))).toBe(true);
  });

  it.each([
    ['back/api/src/modules/sensitive/index.ts', './internal/pool'],
    ['back/api/src/modules/sensitive/adapters/fax.ts', '../internal/pool'],
    ['back/api/src/modules/claims/routes.ts', '../sensitive'],
    ['back/api/src/modules/claims/routes.ts', './helper'],
  ])('R9: %s 에서 %s import 는 허용', async (filePath, specifier) => {
    expect(await boundaryErrors(filePath, specifier)).toEqual([]);
  });

  // ARCHITECTURE.md §9: 활성 코드는 .old 표식 경로를 import 하지 않는다(파일 영역과 무관하게 모든 영역).
  it.each([
    ['front/web/src/main.tsx', '../x.old/a'],
    ['front/web/src/features/claims/api.ts', './legacy.old'],
    ['back/api/src/server.ts', '../../../test/poc/claim-wizard.old/src/main.ts'],
    ['back/db/src/index.ts', './schema.old.ts'],
    ['packages/shared/src/index.ts', './templates.old/index.js'],
    ['tooling/csp-check/check.mjs', '../eslint/boundaries.old.mjs'],
    ['vitest.config.mjs', './tooling/x.old/y.mjs'],
  ])('.old: %s 에서 %s import 는 위반', async (filePath, specifier) => {
    const errors = await boundaryErrors(filePath, specifier);
    expect(errors.some((m) => m.includes('경계 .old'))).toBe(true);
  });
  it.each([
    ['front/web/src/main.tsx', './older'],
    ['front/web/src/main.tsx', './bold/x'],
    ['back/api/src/server.ts', './gold.ts'],
  ])('.old: %s 에서 %s import 는 허용(이름에 old 가 들어갈 뿐)', async (filePath, specifier) => {
    expect(await boundaryErrors(filePath, specifier)).toEqual([]);
  });

  // R9(bozone/r9-db-crypto, R11b 에서 public-face 규칙으로 흡수). 우회 3종(review/R10_review.md A-R1)도 잡는다.
  const dbCrypto = (filePath, code) => messages(filePath, code, 'bozone/r9-db-crypto');
  it.each([
    ['back/api/src/modules/claims/routes.ts', 'await deps.db.crypto(ctx, async (tx) => tx);\n'],
    ['back/api/src/app.ts', 'await db\n  .crypto(ctx, f);\n'],
    ['back/jobs/src/outbox.ts', 'const run = db.crypto;\nexport default run;\n'],
    ['back/api/src/modules/claims/routes.ts', 'const { crypto } = deps.db;\nawait crypto(ctx, f);\n'], // 구조 분해
    ['back/api/src/modules/claims/routes.ts', 'const { db: { crypto: c } } = deps;\nawait c(ctx, f);\n'], // 중첩 구조 분해
    ['back/api/src/modules/claims/routes.ts', 'const d = deps.db;\nawait d.crypto(ctx, f);\n'], // 별칭
    ['back/api/src/modules/files/routes.ts', "await deps.db['crypto'](ctx, f);\n"], // 계산 속성
    ['back/api/src/modules/files/routes.ts', 'await deps.db[`crypto`](ctx, f);\n'], // 템플릿 리터럴 키
    ['back/api/src/app.ts', 'const { crypto } = db;\nawait crypto(ctx, f);\n'], // db 직접 구조 분해 (A-R1)
    ['back/api/src/app.ts', "const c = db;\nawait c['crypto'](ctx, f);\n"], // 별칭 + 계산 속성 (A-R1)
    ['back/jobs/src/outbox.ts', "await db['crypto'](ctx, f);\n"], // db 직접 계산 속성 (A-R1)
    ['back/api/src/modules/files/routes.ts', "const k = 'cry' + 'pto';\nawait deps.db[k](ctx, f);\n"], // 변수 키
    ['back/api/src/modules/files/routes.ts', "const k = 'crypto';\nconst { [k]: pool } = db;\nawait pool(ctx, f);\n"], // 계산 키 구조 분해
    [
      'back/api/src/modules/files/routes.ts',
      "const k = 'crypto';\nlet pool;\n({ [k]: pool } = db);\nawait pool(ctx, f);\n",
    ], // 계산 키 구조 분해 대입
    ['back/db/src/tenant.ts', 'export const pick = (r) => r.crypto;\n'],
  ])('R9: 허용 위치 밖 %s 의 db.crypto 접근(우회 포함)은 위반', async (filePath, code) => {
    const errors = await dbCrypto(filePath, `const deps = {}, db = {}, ctx = {}, f = () => 0;\n${code}`);
    expect(errors.some((m) => m.includes('경계 R9'))).toBe(true);
  });
  it('R9: sensitive 모듈과 조립 루트(server.ts)는 허용, globalThis.crypto·다른 이름 속성은 허용', async () => {
    const code = 'const deps = { db: {} }, ctx = {};\nawait deps.db.crypto(ctx, async (tx) => tx);\n';
    expect(await dbCrypto('back/api/src/modules/sensitive/index.ts', code)).toEqual([]);
    expect(await dbCrypto('back/api/src/server.ts', code)).toEqual([]);
    const other =
      "export const r = globalThis.crypto.randomUUID();\nconst db = {};\nexport const t = db.tenant ?? db['app'];\n";
    expect(await dbCrypto('back/api/src/modules/claims/routes.ts', other)).toEqual([]);
  });

  it.each([
    ['front/web/src/main.tsx', 'crypto.getRandomValues(new Uint8Array(4));\n', 1],
    ['front/web/src/main.tsx', 'globalThis.crypto.randomUUID();\n', 1],
    ['front/web/src/features/claims/api.ts', 'export const s = (k) => crypto.subtle.exportKey("raw", k);\n', 1],
    ['front/web/src/platform/keystore/index.ts', 'crypto.getRandomValues(new Uint8Array(4));\n', 0],
  ])('web 암호 API(TASK-020): %s 의 crypto 전역 사용 위반 수 %i', async (filePath, code, n) => {
    expect(await messages(filePath, code, 'no-restricted-globals')).toHaveLength(n);
  });

  // 실제 eslint.config.mjs 가 CLI 에서도 같은 규칙을 적용하는지(--stdin-filename, 실제 파일 경로).
  it.each([
    ['front/web/src/main.tsx', "import '@bozone/api';\n", 'no-restricted-imports', 'front↛back'],
    ['back/api/src/server.ts', "import '@bozone/web';\n", 'no-restricted-imports', 'back↛front'],
    ['front/web/src/main.tsx', 'crypto.randomUUID();\n', 'no-restricted-globals', '암호 API'],
  ])('CLI --stdin-filename %s 에 실제 설정의 규칙이 걸린다(%s)', (filePath, input, ruleId, text) => {
    // pnpm 대신 node 로 eslint CLI 를 직접 띄운다. Windows 에서 'pnpm' 은 .cmd 라 spawnSync 가 못 찾는다(ENOENT).
    const out = spawnSync(
      process.execPath,
      ['node_modules/eslint/bin/eslint.js', '--stdin', '--stdin-filename', filePath, '-f', 'json'],
      { cwd: root, input, encoding: 'utf8' },
    );
    const [res] = JSON.parse(out.stdout);
    expect(res.messages.some((m) => m.ruleId === ruleId && m.message.includes(text))).toBe(true);
    expect(out.status).toBe(1);
  });

  it.each([
    ['front/ui/src/Button.tsx', '@bozone/design-tokens'],
    ['back/db/src/index.ts', '@bozone/shared'],
    ['back/db/src/index.ts', '@bozone/crypto-core'],
    ['packages/shared/src/index.ts', 'zod'],
    ['packages/crypto-core/src/index.ts', '@bozone/shared'],
    ['front/web/src/main.tsx', '@bozone/crypto-core'],
    ['front/web/src/main.tsx', '@bozone/ui'],
    ['front/web/src/main.tsx', '@bozone/pdf'],
    ['front/web/src/main.tsx', '@bozone/shared'],
    ['front/admin/src/main.tsx', '@bozone/ui'],
    ['front/mobile/App.tsx', '@bozone/shared/bridge'],
    ['back/api/src/server.ts', '@bozone/db'],
    ['back/api/src/server.ts', '@bozone/crypto-core'],
    ['back/jobs/src/outbox.ts', '@bozone/db'],
  ])('%s 에서 %s import 는 허용', async (filePath, specifier) => {
    expect(await boundaryErrors(filePath, specifier)).toEqual([]);
  });
});

describe('설정 glob 실경로 매치', { timeout: 120_000 }, () => {
  const areaNames = Object.keys(AREAS);

  it('FRONT·BACK 이름 목록과 실제 front/*·back/* 디렉터리, 패키지 이름이 맞는다', () => {
    for (const [dir, names] of [
      ['front', FRONT],
      ['back', BACK],
    ]) {
      const dirs = readdirSync(`${root}${dir}`, { withFileTypes: true }).filter(
        (d) => d.isDirectory() && !d.name.endsWith('.old') && existsSync(`${root}${dir}/${d.name}/package.json`), // front/nginx 같은 비패키지 디렉터리는 제외
      );
      expect(dirs.length).toBeGreaterThan(0);
      for (const d of dirs) {
        expect(names, `${dir}/${d.name} 가 boundaries.mjs 목록에 없다`).toContain(d.name);
        const pkg = JSON.parse(readFileSync(`${root}${dir}/${d.name}/package.json`, 'utf8'));
        expect(pkg.name).toBe(`@bozone/${d.name}`);
      }
    }
  });

  // AREA 마다 glob(ignores 제외)에 맞는 실제 lint 대상 파일을 찾고, ESLint 가 그 파일에 그 AREA 의 규칙을 계산하는지 본다.
  it('예약 이름을 뺀 모든 AREA 가 실제 파일 1개 이상에 적용된다', async () => {
    const reserved = areaNames.filter((n) => RESERVED.some((r) => AREAS[n].files[0] === `${r}/**`));
    expect(reserved.sort()).toEqual(['admin', 'mobile']);
    const lintable = repoFiles.filter((f) => /\.(m?[jt]sx?|cjs)$/.test(f));
    for (const [i, n] of areaNames.entries()) {
      const { files, ignores = [] } = AREAS[n];
      const globHits = lintable.filter(
        (f) => files.some((g) => globToRegExp(g).test(f)) && !ignores.some((g) => globToRegExp(g).test(f)),
      );
      const hits = [];
      for (const f of globHits) if (!(await eslint.isPathIgnored(f))) hits.push(f);
      if (reserved.includes(n)) {
        expect(hits, n).toEqual([]);
        continue;
      }
      expect(hits.length, `AREA ${n}(${files}) 에 맞는 실제 파일이 없다`).toBeGreaterThan(0);
      const sample = hits.filter((_, k) => k % Math.ceil(hits.length / 5) === 0); // 영역마다 최대 5개 표본
      for (const f of sample) {
        const cfg = await eslint.calculateConfigForFile(f);
        expect(cfg.rules['no-restricted-imports'], `${f} 에 AREA ${n} 규칙이 걸리지 않는다`).toEqual(
          boundaryConfigs[i].rules['no-restricted-imports'].map((v) => (v === 'error' ? 2 : v)),
        );
      }
    }
  });

  it('SENSITIVE glob 과 R9 db.crypto 규칙(허용: sensitive·server.ts)이 실제 파일에 맞는다', async () => {
    expect(matching(SENSITIVE).length).toBeGreaterThan(0);
    for (const f of ['back/api/src/modules/sensitive/index.ts', 'back/api/src/server.ts'])
      expect((await eslint.calculateConfigForFile(f)).rules['bozone/r9-db-crypto'], f).toBeUndefined();
    for (const f of ['back/api/src/app.ts', 'back/api/src/modules/claims/routes.ts', 'back/jobs/src/outbox.ts'])
      expect((await eslint.calculateConfigForFile(f)).rules['bozone/r9-db-crypto'], f).toEqual([2]);
  });

  it('web 암호 API 금지 glob 과 keystore 예외 glob 이 실제 파일에 맞는다', async () => {
    expect(matching('front/web/**').length).toBeGreaterThan(0);
    expect(matching('front/web/src/platform/keystore/**').length).toBeGreaterThan(0);
    const main = await eslint.calculateConfigForFile('front/web/src/main.tsx');
    const keystore = await eslint.calculateConfigForFile('front/web/src/platform/keystore/index.ts');
    expect(main.rules['no-restricted-globals'][0]).toBe(2);
    expect(keystore.rules['no-restricted-globals'][0]).toBe(0);
  });

  it('vitest include glob 마다 실제 테스트 파일이 1개 이상 있다', () => {
    const include = vitestConfig.test.include;
    expect(include.length).toBeGreaterThanOrEqual(4);
    for (const g of include) expect(matching(g).length, `vitest include ${g} 에 맞는 파일이 없다`).toBeGreaterThan(0);
    // front/·back/ 의 패키지마다 test/ 가 있으면 include 에 걸린다
    for (const f of repoFiles.filter((p) => /^(front|back|packages)\/[^/]+\/test\/.*\.test\.[a-z]+$/.test(p))) {
      expect(
        include.some((g) => globToRegExp(g).test(f)),
        `${f} 가 vitest include 에 걸리지 않는다`,
      ).toBe(true);
    }
  });

  it('CI 의 경로 인자(db-postgres 대상, csp-check 입력)가 실제 경로를 가리킨다', () => {
    const ci = readFileSync(`${root}.github/workflows/ci.yml`, 'utf8');
    // CI 가 실행하는 vitest 경로마다 테스트 파일이 1개 이상 있어야 한다(조용한 0건 통과 방지)
    const lines = ci.split('\n').filter((l) => /vitest run /.test(l));
    const vitestTargets = lines.flatMap((l) =>
      l
        .split('vitest run ')[1]
        .split(/\s+/)
        .filter((a) => a && !a.startsWith('--')),
    );
    expect(vitestTargets.length).toBeGreaterThan(0);
    for (const t of vitestTargets) {
      expect(existsSync(`${root}${t}`), `${t} 가 없다`).toBe(true);
      const tests = repoFiles.filter(
        (f) => (f === t || f.startsWith(t.endsWith('/') ? t : `${t}/`)) && /\.test\.[a-z]+$/.test(f),
      );
      expect(tests.length, `${t} 에 테스트 파일이 없다`).toBeGreaterThan(0);
    }
    const dbLine = lines.find((l) => l.includes('back/db'));
    expect(dbLine, 'db-postgres 잡이 back/db 를 돈다').toBeTruthy();
    const csp = /csp-check\/check\.mjs (\S+) (\S+)/.exec(ci);
    expect(csp?.[1]).toBe('front/web/dist');
    expect(existsSync(`${root}${csp?.[2]}`)).toBe(true);
    expect(existsSync(`${root}front/web/vite.config.ts`)).toBe(true);
  });
});

// 앱 내부·engine 경계(R11b: A1~A4·A6, R9 흡수) 검증. ARCHITECTURE.md §4.2 A7 의 방식:
// ① 규칙 영역 glob 실매치 ② 규칙마다 실제 경로 위반 fixture(lintText, 저장소에 파일을 남기지 않음) ③ 허용 목록 상한
// ④ tooling/templates 복사본 lint(임시 디렉터리 아래 실제 경로 구조로 복사) ⑤ 패키지 scripts 의 vitest 경로 인자(A-R2).
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { cp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { APP_RULES, ENGINES, RESERVED_GLOBS } from './app-rules.mjs';
import { LEGACY, MAX_ENTRIES } from './legacy-allowlist.mjs';
import { plugin } from './rules/index.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

const repoFiles = spawnSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .stdout.split('\n')
  .filter((f) => f && existsSync(`${root}${f}`));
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
const lintable = repoFiles.filter((f) => /\.(m?[jt]sx?|cjs)$/.test(f));
const matching = (glob) => lintable.filter((f) => globToRegExp(glob).test(f));

async function messages(filePath, code, ruleId) {
  const [result] = await eslint.lintText(code, { filePath });
  expect(result.messages.filter((m) => m.fatal)).toEqual([]);
  return result.messages.filter((m) => m.ruleId === ruleId);
}
const imp = (spec) => `import x from '${spec}';\nexport default x;\n`;

/** 허용 목록 상한 검사(테스트가 실제 목록과 초과 사례 양쪽에 쓴다) */
function assertWithinCap(legacy, max) {
  const n = Object.values(legacy).reduce((a, files) => a + files.length, 0);
  if (n > max)
    throw new Error(`legacy-allowlist 항목 ${n}개가 상한 ${max}를 넘는다. 새 위반은 허용 목록에 넣지 말고 고친다.`);
  return n;
}

describe('앱 내부·engine 경계 lint(R11b)', { timeout: 120_000 }, () => {
  // A1: 모듈·feature 사이는 index.ts 로만
  it.each([
    ['back/api/src/modules/claims/routes.ts', '../files/routes.js'],
    ['back/api/src/modules/claims/routes.ts', '../sensitive/internal/pool.js'],
    ['back/api/src/server.ts', './modules/signing/routes.js'],
    ['front/web/src/features/claims/api.ts', '../customers/api'],
    ['front/web/src/pages/HomePage.tsx', '../features/claims/api'],
    ['front/web/src/app/AppLayout.tsx', '../features/security/StepUp'],
  ])('A1: %s 에서 %s 는 위반', async (file, spec) => {
    expect((await messages(file, imp(spec), 'bozone/a1-public-face')).length).toBe(1);
  });
  it.each([
    ['back/api/src/modules/claims/routes.ts', '../sensitive'],
    ['back/api/src/modules/claims/routes.ts', '../sensitive/index.js'],
    ['back/api/src/modules/claims/routes.ts', './schemas.js'],
    ['front/web/src/pages/HomePage.tsx', '../features/claims'],
    ['front/web/src/pages/HomePage.tsx', '../features/claims/index'],
    ['front/web/src/features/claims/ClaimForm.tsx', './model/state'],
  ])('A1: %s 에서 %s 는 허용', async (file, spec) => {
    expect(await messages(file, imp(spec), 'bozone/a1-public-face')).toEqual([]);
  });

  // A3: back/api 기반 계층 ↛ modules
  it.each([
    ['back/api/src/plugins/auth.ts', '../modules/claims/routes.js'],
    ['back/api/src/adapters/fs-object-store.ts', '../modules/files'],
    ['back/api/src/errors.ts', './modules/sensitive/index.js'],
    ['back/api/src/auth/jwt.ts', '../modules/auth/routes.js'],
  ])('A3: %s 에서 %s 는 위반', async (file, spec) => {
    expect((await messages(file, imp(spec), 'bozone/a3-back-layers')).length).toBe(1);
  });
  it('A3: app.ts·server.ts 는 modules 를 안다, 기반 계층끼리는 허용', async () => {
    expect(await messages('back/api/src/app.ts', imp('./modules/claims'), 'bozone/a3-back-layers')).toEqual([]);
    expect(await messages('back/api/src/server.ts', imp('./modules/claims'), 'bozone/a3-back-layers')).toEqual([]);
    expect(await messages('back/api/src/plugins/auth.ts', imp('../errors.js'), 'bozone/a3-back-layers')).toEqual([]);
  });

  // A4: app → pages → features → platform·state
  it.each([
    ['front/web/src/platform/api/client.ts', '../../features/claims', 'platform', 'features'],
    ['front/web/src/features/claims/api.ts', '../../pages/HomePage', 'features', 'pages'],
    ['front/web/src/state/session.ts', '../app/routes', 'state', 'app'],
    ['front/web/src/pages/HomePage.tsx', '../app/AppLayout', 'pages', 'app'],
    ['front/web/src/features/claims/api.ts', '../../main', 'features', 'main'],
  ])('A4: %s 에서 %s 는 위반(%s → %s)', async (file, spec) => {
    expect((await messages(file, imp(spec), 'bozone/a4-front-layers')).length).toBe(1);
  });
  it.each([
    ['front/web/src/app/routes.tsx', '../pages/HomePage'],
    ['front/web/src/pages/HomePage.tsx', '../features/claims'],
    ['front/web/src/features/claims/api.ts', '../../platform/api'],
    ['front/web/src/features/claims/api.ts', '../../state/session'],
    ['front/web/src/state/session.ts', '../platform/api'],
  ])('A4: %s 에서 %s 는 허용', async (file, spec) => {
    expect(await messages(file, imp(spec), 'bozone/a4-front-layers')).toEqual([]);
  });

  // A6: engine 규약
  it.each([
    ['packages/shared/src/consents/status.ts', '../templates/dsl', 'internal'],
    ['packages/shared/src/rbac/index.ts', '../audit-chain/canonical', 'internal'],
    ['packages/shared/src/claims/status.ts', '@bozone/crypto-core', 'bozone'],
    ['packages/shared/src/audit-chain/canonical.ts', 'node:crypto', 'node'],
    ['packages/shared/src/seed/index.ts', 'fs', 'node'],
  ])('A6: %s 에서 %s import 는 위반(%s)', async (file, spec, kind) => {
    const m = await messages(file, imp(spec), 'bozone/a6-engine-imports');
    expect(m.map((x) => x.messageId)).toEqual([kind]);
  });
  it.each([
    ['packages/shared/src/consents/status.ts', '../templates'],
    ['packages/shared/src/consents/status.ts', '../templates/index'],
    ['packages/shared/src/consents/status.ts', '../time/index'], // 엔진이 아닌 공용 헬퍼
    ['packages/shared/src/consents/status.ts', './types'],
    ['packages/shared/src/consents/status.ts', 'zod'],
  ])('A6: %s 에서 %s import 는 허용', async (file, spec) => {
    expect(await messages(file, imp(spec), 'bozone/a6-engine-imports')).toEqual([]);
  });
  it.each([
    ['packages/shared/src/rbac/index.ts', "export const r = fetch('/x');\n"],
    ['packages/shared/src/claims/status.ts', 'export const e = process.env.X;\n'],
    ['packages/shared/src/customers/normalize.ts', 'export const s = localStorage.getItem("k");\n'],
    ['packages/shared/src/audit-chain/canonical.ts', 'export const u = crypto.randomUUID();\n'],
  ])('A6: %s 의 전역 I/O 는 위반(error)', async (file, code) => {
    const m = await messages(file, code, 'no-restricted-globals');
    expect(m.length).toBe(1);
    expect(m[0].severity).toBe(2);
    expect(m[0].message).toContain('경계 A6');
  });
  it('A6: 시각 직접 읽기(Date.now()·new Date()·Date())는 warn, new Date(값)은 허용', async () => {
    const code =
      'export const a = Date.now();\nexport const b = new Date();\nexport const c = Date();\nexport const d = new Date(0);\n';
    const m = await messages('packages/shared/src/policies/dates.ts', code, 'bozone/a6-engine-clock');
    expect(m.map((x) => [x.line, x.severity])).toEqual([
      [1, 1],
      [2, 1],
      [3, 1],
    ]);
  });
  it('A6 영역 밖(엔진이 아닌 shared 모듈)에는 엔진 규칙이 걸리지 않는다', async () => {
    expect(
      await messages(
        'packages/shared/src/schedule/index.ts',
        'export const a = Date.now();\n',
        'bozone/a6-engine-clock',
      ),
    ).toEqual([]);
  });

  // D-060(SE-06): crypto-core 이름 단위 제한
  const named = (n) => `import { ${n} } from '@bozone/crypto-core';\nexport { ${n} };\n`;
  it.each([
    ['back/api/src/modules/customers/routes.ts', 'decryptField', 'bozone/r9-decrypt-field'],
    ['back/jobs/src/tasks/x.ts', 'decryptField', 'bozone/r9-decrypt-field'],
    ['front/web/src/features/claims/x.ts', 'decryptField', 'bozone/r9-decrypt-field'],
    ['back/api/src/modules/sensitive/x.ts', 'wrapDek', 'bozone/dek-wrap-frozen'],
    ['back/api/src/modules/files/routes.ts', 'unwrapDek', 'bozone/dek-wrap-frozen'],
    ['front/web/src/features/devices/x.ts', 'rewrapDek', 'bozone/dek-wrap-frozen'],
  ])('D-060: %s 에서 %s import 는 위반', async (file, n, rule) => {
    expect((await messages(file, named(n), rule)).length).toBe(1);
  });
  it('D-060: namespace import·export * 도 위반, 다른 이름은 허용', async () => {
    const f = 'back/api/src/modules/claims/x.ts';
    expect(
      (await messages(f, "import * as c from '@bozone/crypto-core';\nexport { c };\n", 'bozone/r9-decrypt-field'))
        .length,
    ).toBe(1);
    expect((await messages(f, "export * from '@bozone/crypto-core';\n", 'bozone/dek-wrap-frozen')).length).toBe(1);
    expect(await messages(f, named('readEnvelopeHeader'), 'bozone/r9-decrypt-field')).toEqual([]);
    expect(
      (await messages(f, "export const m = import('@bozone/crypto-core');\n", 'bozone/r9-decrypt-field')).length,
    ).toBe(1);
  });
  // SE-06 리뷰 M1: 평문 경로(service·keyring·envelope·key-store)는 sensitive 공개 면에 없고, 내부 직접 import 는 경계 R9 가 막는다
  it.each([
    ['back/api/src/modules/customers/routes.ts', '../sensitive/service.js'],
    ['back/api/src/modules/claims/routes.ts', '../sensitive/keyring.js'],
    ['back/api/src/modules/files/routes.ts', '../sensitive/envelope.js'],
    ['back/api/src/app.ts', './modules/sensitive/key-store.js'],
    ['back/api/test/x.test.ts', '../src/modules/sensitive/service'],
  ])('R9: %s 에서 %s 우회 import 는 위반', async (file, spec) => {
    const m = await messages(file, imp(spec), 'no-restricted-imports');
    expect(m.map((x) => x.message).join('\n')).toContain('경계 R9');
  });
  it.each([
    ['back/api/src/modules/sensitive/service.ts', 'decryptField', 'bozone/r9-decrypt-field'],
    ['front/web/src/platform/keystore/index.ts', 'wrapDek', 'bozone/dek-wrap-frozen'],
  ])('D-060: %s 에서 %s 는 허용 목록', async (file, n, rule) => {
    expect(await messages(file, named(n), rule)).toEqual([]);
  });

  // ③ 허용 목록
  it('허용 목록 항목 수는 상한 이하이고, 상한을 넘기면 실패한다', () => {
    expect(assertWithinCap(LEGACY, MAX_ENTRIES)).toBe(MAX_ENTRIES);
    expect(() =>
      assertWithinCap(
        { ...LEGACY, 'bozone/a1-public-face': [...LEGACY['bozone/a1-public-face'], 'x.ts'] },
        MAX_ENTRIES,
      ),
    ).toThrow(/상한/);
  });
  it('허용 목록의 파일은 모두 존재하고, 그 규칙의 영역 안에 있고, 아직 그 규칙을 위반한다(고친 파일은 목록에서 지운다)', async () => {
    for (const [rule, files] of Object.entries(LEGACY)) {
      const { files: area, options = [] } = APP_RULES[rule];
      for (const f of files) {
        expect(existsSync(`${root}${f}`), f).toBe(true);
        expect(
          area.some((g) => globToRegExp(g).test(f)),
          `${f} 는 ${rule} 영역 밖`,
        ).toBe(true);
        const lint = new ESLint({
          cwd: root,
          overrideConfigFile: true,
          overrideConfig: [
            tseslint.configs.base,
            { files: ['**/*.{ts,tsx,mjs}'], plugins: { bozone: plugin }, rules: { [rule]: ['error', ...options] } },
          ],
        });
        const [r] = await lint.lintText(readFileSync(`${root}${f}`, 'utf8'), { filePath: f });
        expect(
          r.messages.filter((m) => m.ruleId === rule).length,
          `${f} 는 더 이상 ${rule} 위반이 없다 → 목록에서 지우고 상한을 낮춘다`,
        ).toBeGreaterThan(0);
      }
    }
  });

  // ① 실매치
  it('규칙마다 files glob 이 실제 lint 대상 파일에 맞고, ESLint 가 그 파일에 그 규칙을 건다(예약 glob 은 0개)', async () => {
    for (const g of RESERVED_GLOBS) expect(matching(g), `예약 ${g}`).toEqual([]);
    for (const [rule, { files, ignores = [], level }] of Object.entries(APP_RULES)) {
      for (const g of files) {
        if (RESERVED_GLOBS.includes(g)) continue;
        const hits = matching(g).filter((f) => !ignores.some((i) => globToRegExp(i).test(f)));
        expect(hits.length, `${rule} 의 ${g} 에 맞는 실제 파일이 없다`).toBeGreaterThan(0);
        const sample = hits.find((f) => !(LEGACY[rule] ?? []).includes(f));
        if (!sample) continue;
        const cfg = await eslint.calculateConfigForFile(sample);
        expect(cfg?.rules[rule]?.[0], `${sample} 에 ${rule} 이 걸리지 않는다`).toBe(level === 'warn' ? 1 : 2);
      }
      for (const g of ignores) {
        if (RESERVED_GLOBS.includes(g)) continue;
        const hit = matching(g);
        expect(hit.length, `${rule} ignores ${g} 에 맞는 실제 파일이 없다`).toBeGreaterThan(0);
        expect(
          (await eslint.calculateConfigForFile(hit[0]))?.rules[rule],
          `${hit[0]} 는 ${rule} 면제여야 한다`,
        ).toBeUndefined();
      }
    }
    for (const e of ENGINES) expect(existsSync(`${root}packages/shared/src/${e}`), e).toBe(true);
  });

  // ⑤ A-R2: 패키지 scripts 의 vitest 경로 인자
  it('front/*·back/*·packages/* package.json 의 vitest 경로 인자가 실제 테스트 파일을 가리킨다', () => {
    let checked = 0;
    for (const top of ['front', 'back', 'packages']) {
      for (const d of readdirSync(`${root}${top}`)) {
        const pj = `${root}${top}/${d}/package.json`;
        if (!existsSync(pj) || d.endsWith('.old')) continue;
        for (const [name, cmd] of Object.entries(JSON.parse(readFileSync(pj, 'utf8')).scripts ?? {})) {
          const m = /vitest run --root \.\.\/\.\.\s+(\S+)/.exec(cmd);
          if (!m) continue;
          const arg = m[1];
          checked++;
          expect(existsSync(`${root}${arg}`), `${top}/${d} scripts.${name}: ${arg} 없음`).toBe(true);
          const tests = statSync(`${root}${arg}`).isDirectory()
            ? repoFiles.filter((f) => f.startsWith(arg) && /\.test\.[a-z]+$/.test(f))
            : [arg];
          expect(tests.length, `${top}/${d} scripts.${name}: ${arg} 아래 테스트 없음`).toBeGreaterThan(0);
          expect(arg.startsWith(`${top}/${d}/`), `${top}/${d} scripts.${name}: 다른 패키지 경로 ${arg}`).toBe(true);
        }
      }
    }
    expect(checked).toBeGreaterThanOrEqual(4);
  });
});

// ④ 템플릿 복사본: 임시 디렉터리 아래에 실제 경로 구조로 복사하고 루트 eslint.config.mjs 로 lint 한다.
describe('tooling/templates 복사본 lint', { timeout: 120_000 }, () => {
  const NAME = { name: 'tpl-sample', Name: 'TplSample', camel: 'tplSample' };
  const TARGETS = [
    ['back-module', 'back/api/src/modules/tpl-sample'],
    ['front-feature', 'front/web/src/features/tpl-sample'],
    ['engine', 'packages/shared/src/incubating/tpl-sample'],
  ];
  let tmp;
  let tmpLint;
  const sub = (s) =>
    s.replaceAll('__name__', NAME.name).replaceAll('__Name__', NAME.Name).replaceAll('__camel__', NAME.camel);
  /** README 의 절차: .tpl 떼기, 자리표시자 치환(내용·파일명) */
  function materialize(dir) {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name);
      if (e.isDirectory()) materialize(p);
      else if (e.name.endsWith('.tpl')) {
        const out = join(dir, sub(e.name.slice(0, -'.tpl'.length)));
        writeFileSync(out, sub(readFileSync(p, 'utf8')));
        rmSync(p);
      }
    }
  }
  beforeAll(async () => {
    tmp = mkdtempSync(join(tmpdir(), 'tpl-lint-'));
    for (const [tpl, dest] of TARGETS) {
      // cpSync 는 Windows 에서 한글 경로를 복사하면 프로세스가 죽는다(Node 22.23). 비동기 cp 는 괜찮다
      await cp(`${root}tooling/templates/${tpl}`, join(tmp, dest), { recursive: true });
      materialize(join(tmp, dest));
    }
    // engine 골든 테스트는 packages/shared/test/<name>/ 로 옮긴다(템플릿의 import 경로 '../../src/incubating/<name>/index' 기준)
    const test = 'packages/shared/src/incubating/tpl-sample/tpl-sample.test.ts';
    mkdirSync(join(tmp, 'packages/shared/test/tpl-sample'), { recursive: true });
    renameSync(join(tmp, test), join(tmp, 'packages/shared/test/tpl-sample/tpl-sample.test.ts'));
    tmpLint = new ESLint({ cwd: tmp, overrideConfigFile: `${root}eslint.config.mjs` });
  });
  afterAll(() => tmp && rmSync(tmp, { recursive: true, force: true }));

  it('세 템플릿 복사본이 lint 오류·경고 0건', async () => {
    const results = await tmpLint.lintFiles([
      'back/api/src/modules/tpl-sample',
      'front/web/src/features/tpl-sample',
      'packages/shared/src/incubating/tpl-sample',
      'packages/shared/test/tpl-sample',
    ]);
    const files = results.map((r) => r.filePath.slice(tmp.length + 1).replaceAll('\\', '/')).sort();
    expect(files).toEqual([
      'back/api/src/modules/tpl-sample/index.ts',
      'back/api/src/modules/tpl-sample/repo.ts',
      'back/api/src/modules/tpl-sample/routes.ts',
      'back/api/src/modules/tpl-sample/schemas.ts',
      'back/api/src/modules/tpl-sample/service.ts',
      'front/web/src/features/tpl-sample/api.ts',
      'front/web/src/features/tpl-sample/index.ts',
      'front/web/src/features/tpl-sample/model/index.ts',
      'packages/shared/src/incubating/tpl-sample/index.ts',
      'packages/shared/test/tpl-sample/tpl-sample.test.ts',
    ]);
    const problems = results.flatMap((r) =>
      r.messages.map((m) => `${r.filePath.slice(tmp.length + 1)}:${m.line} ${m.ruleId} ${m.message}`),
    );
    expect(problems).toEqual([]);
  });

  it('A2: 복사본(service.ts 있음)의 routes.ts 가 repo 를 import 하면 위반, service.ts 를 지운 작은 모듈이면 허용', async () => {
    const file = join(tmp, 'back/api/src/modules/tpl-sample/routes.ts');
    const code = "import { findById } from './repo.js';\nexport default findById;\n";
    const [bad] = await tmpLint.lintText(code, { filePath: file });
    expect(bad.messages.filter((m) => m.ruleId === 'bozone/a2-routes-repo').map((m) => m.message)).toEqual([
      expect.stringContaining('경계 A2'),
    ]);
    rmSync(join(tmp, 'back/api/src/modules/tpl-sample/service.ts'));
    const [ok] = await tmpLint.lintText(code, { filePath: file });
    expect(ok.messages.filter((m) => m.ruleId === 'bozone/a2-routes-repo')).toEqual([]);
  });
});

// 경계 규칙이 실제로 위반을 잡는지 루트 eslint.config.mjs 로 검증한다.
// 파일을 만들지 않고 가상 경로로 lint 한다(아직 없는 apps/* 를 만들지 않기 위해).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const eslint = new ESLint({ cwd: root });

async function boundaryErrors(filePath, specifier) {
  const code = `import x from '${specifier}';\nexport default x;\n`;
  const [result] = await eslint.lintText(code, { filePath });
  expect(result.messages.filter((m) => m.fatal)).toEqual([]);
  return result.messages.filter((m) => m.ruleId === 'no-restricted-imports').map((m) => m.message);
}

// eslint 설정 첫 로드와 CLI 실행은 느린 기기에서 기본 5초를 넘는다(PRoot 실측 5~15초).
describe('패키지 경계 lint', { timeout: 60_000 }, () => {
  it.each([
    ['packages/ui/src/button.ts', '@bozone/web', 'R1'],
    ['packages/db/src/index.ts', '@bozone/api/src/plugins', 'R1'],
    ['packages/shared/src/index.ts', '@bozone/db', 'R2'],
    ['packages/shared/src/index.ts', '@bozone/web', 'R2'],
    ['apps/web/src/main.tsx', '@bozone/db', 'R4'],
    ['apps/admin/src/main.tsx', '@bozone/db/schema', 'R4'],
    ['apps/admin/src/main.tsx', '@bozone/crypto-core', 'R4'],
    ['apps/mobile/App.tsx', '@bozone/ui', 'R7'],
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
    ['apps/web/src/a.ts', '../../../packages/db/src'],
    ['apps/api/src/server.ts', '../../../apps/web/src/main'],
    ['packages/ui/src/button.ts', '../../../packages/db/src'],
    ['apps/mobile/App.tsx', '../../packages/ui/src'],
    ['packages/shared/src/index.ts', '../../../packages/db/src'],
  ])('상대 경로 우회: %s 에서 %s import 는 위반', async (filePath, specifier) => {
    const errors = await boundaryErrors(filePath, specifier);
    expect(errors.some((m) => m.includes('경계 상대경로'))).toBe(true);
  });

  it.each([
    ['apps/web/src/features/a.ts', '../shared/util'],
    ['apps/web/src/a.ts', './b'],
    ['packages/ui/src/button.ts', '../styles/x'],
  ])('상대 경로: 패키지 내부 상대 import %s -> %s 는 허용', async (filePath, specifier) => {
    expect(await boundaryErrors(filePath, specifier)).toEqual([]);
  });

  it.each([
    ['apps/api/src/modules/claims/service.ts', '../sensitive/internal/pool'],
    ['apps/api/src/server.ts', './modules/sensitive/adapters/fax'],
    ['apps/api/src/modules/claims/service.ts', '../../modules/sensitive/x'],
  ])('R9: %s 에서 %s import 는 위반', async (filePath, specifier) => {
    const errors = await boundaryErrors(filePath, specifier);
    expect(errors.some((m) => m.includes('경계 R9'))).toBe(true);
  });

  it.each([
    ['apps/api/src/modules/sensitive/service.ts', './internal/pool'],
    ['apps/api/src/modules/sensitive/adapters/fax.ts', '../internal/pool'],
    ['apps/api/src/modules/claims/service.ts', '../sensitive'],
    ['apps/api/src/modules/claims/service.ts', './helper'],
  ])('R9: %s 에서 %s import 는 허용', async (filePath, specifier) => {
    expect(await boundaryErrors(filePath, specifier)).toEqual([]);
  });

  async function syntaxErrors(filePath, code) {
    const [result] = await eslint.lintText(code, { filePath });
    return result.messages.filter((m) => m.ruleId === 'no-restricted-syntax').map((m) => m.message);
  }
  it.each([
    ['apps/api/src/config.ts', 'export const u = process.env.DATABASE_URL_CRYPTO;\n'],
    ['apps/jobs/src/main.ts', "export const u = process.env['DATABASE_URL_CRYPTO'];\n"],
    [
      'apps/api/src/modules/claims/db.ts',
      'const { DATABASE_URL_CRYPTO } = process.env;\nexport default DATABASE_URL_CRYPTO;\n',
    ],
  ])('R9: %s 의 DATABASE_URL_CRYPTO 사용은 위반', async (filePath, code) => {
    expect((await syntaxErrors(filePath, code)).length).toBeGreaterThan(0);
  });
  it('R9: sensitive 모듈 안의 DATABASE_URL_CRYPTO 사용은 허용', async () => {
    const code = 'export const u = process.env.DATABASE_URL_CRYPTO;\n';
    expect(await syntaxErrors('apps/api/src/modules/sensitive/pool.ts', code)).toEqual([]);
  });

  // 실제 eslint.config.mjs 가 CLI 에서도 같은 규칙을 적용하는지(--stdin-filename).
  it('CLI --stdin-filename 으로 실제 설정에 경계 규칙이 걸린다', () => {
    // pnpm 대신 node 로 eslint CLI 를 직접 띄운다. Windows 에서 'pnpm' 은 .cmd 라 spawnSync 가 못 찾는다(ENOENT).
    const out = spawnSync(
      process.execPath,
      ['node_modules/eslint/bin/eslint.js', '--stdin', '--stdin-filename', 'apps/web/src/x.ts', '-f', 'json'],
      { cwd: root, input: "import '../../../packages/db/src';\n", encoding: 'utf8' },
    );
    const [res] = JSON.parse(out.stdout);
    expect(res.messages.some((m) => m.ruleId === 'no-restricted-imports' && m.message.includes('경계 상대경로'))).toBe(
      true,
    );
    expect(out.status).toBe(1);
  });

  it.each([
    ['packages/ui/src/button.ts', '@bozone/design-tokens'],
    ['packages/db/src/index.ts', '@bozone/shared'],
    ['packages/shared/src/index.ts', 'zod'],
    ['apps/web/src/main.tsx', '@bozone/crypto-core'],
    ['apps/web/src/main.tsx', '@bozone/ui'],
    ['apps/admin/src/main.tsx', '@bozone/ui'],
    ['apps/mobile/App.tsx', '@bozone/shared/bridge'],
    ['apps/api/src/server.ts', '@bozone/db'],
  ])('%s 에서 %s import 는 허용', async (filePath, specifier) => {
    expect(await boundaryErrors(filePath, specifier)).toEqual([]);
  });
});

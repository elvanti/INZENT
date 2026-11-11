// 경계 규칙이 실제로 위반을 잡는지 루트 eslint.config.mjs 로 검증한다.
// 파일을 만들지 않고 가상 경로로 lint 한다(아직 없는 apps/* 를 만들지 않기 위해).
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

describe('패키지 경계 lint', () => {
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
    expect(errors).toHaveLength(1);
    expect(errors[0]).toContain(`경계 ${rule}`);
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

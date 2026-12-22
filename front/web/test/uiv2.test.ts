// UI v2(/uiv2/): 같은 코드에서 두 번째로 빌드하는 화면. v1 과 섞이지 않는 조건을 고정한다.
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const at = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const read = (p: string) => readFileSync(at(p), 'utf8');
const v2Files = (readdirSync(at('../src/uiv2/'), { recursive: true }) as string[])
  .map((f) => f.split('\\').join('/'))
  .filter((f) => /\.tsx?$/.test(f));
const importsOf = (src: string) => [...src.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)].map((m) => m[1]!);

describe('UI v2', () => {
  it('v2 화면은 v1 화면 부품(@inzent/ui·design-tokens·app 화면)을 쓰지 않는다', () => {
    expect(v2Files.length).toBeGreaterThan(5);
    for (const f of v2Files)
      for (const i of importsOf(read(`../src/uiv2/${f}`))) {
        expect(i, f).not.toMatch(/^@inzent\/(ui|design-tokens)/);
        // app 에서는 화면과 무관한 세션 복원만 가져온다
        if (i.includes('/app/')) expect(i, f).toMatch(/\/app\/session$/);
        // feature 는 공개 면(index)만
        expect(i, f).not.toMatch(/features\/[^/]+\/.+/);
      }
  });

  it('팀 알약은 접속 상태 없이 인원만 보이고 팀 화면으로 간다(2026-12-22 결정)', () => {
    const pill = read('../src/uiv2/shell/TeamPill.tsx');
    expect(pill).toContain('href="/organization"');
    expect(pill).not.toMatch(/online|presence|lastSeen/i);
  });

  it('입구는 빌드 모드로 v1·v2 중 하나만 읽는다', () => {
    const main = read('../src/main.tsx');
    expect(main).toContain("import.meta.env.MODE === 'uiv2'");
    expect(main).toContain("import('./uiv2/start')");
    expect(main).toContain("import('./app/start')");
  });

  it('v1 서비스워커는 /uiv2/ 화면 요청을 v1 셸로 바꾸지 않는다', () => {
    const config = read('../vite.config.ts');
    expect(config).toContain('/^\\/uiv2(\\/|$)/');
    expect(config).toContain("const UIV2_BASE = '/uiv2/'");
  });

  it('nginx 가 /uiv2/ 아래를 v2 셸로 돌려준다', () => {
    const conf = read('../../nginx/default.conf');
    expect(conf).toContain('location ^~ /uiv2/ {');
    expect(conf).toContain('try_files $uri /uiv2/index.html =404;');
    expect(conf).toContain('location ^~ /uiv2/assets/ {');
  });
});

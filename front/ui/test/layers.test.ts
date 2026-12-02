// 아토믹 계층 방향 검사(AGENTS.md §9): 아래 계층은 위 계층을 import 하지 않는다.
// atoms → (atoms, styles) / molecules → (atoms, molecules, styles) / templates → 모두. shadcn 은 정리 중이라 임시 허용.
import { readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const LAYERS = ['atoms', 'molecules', 'templates'] as const;
const ALLOWED: Record<(typeof LAYERS)[number], string[]> = {
  atoms: ['atoms', 'styles', 'shadcn'],
  molecules: ['atoms', 'molecules', 'styles', 'shadcn'],
  templates: ['atoms', 'molecules', 'templates', 'styles', 'shadcn'],
};

const files = (readdirSync(SRC, { recursive: true }) as string[])
  .map((f) => f.split('\\').join('/'))
  .filter((f) => /\.(ts|tsx)$/.test(f) && LAYERS.some((l) => f.startsWith(`${l}/`)));

describe('front/ui 아토믹 계층', () => {
  it('계층 폴더 밖에 컴포넌트가 없다(index·타입 선언·shadcn 제외)', () => {
    const root = readdirSync(SRC, { withFileTypes: true })
      .filter((e) => e.isFile() && /\.(ts|tsx|css)$/.test(e.name))
      .map((e) => e.name);
    expect(root.sort()).toEqual(['css-modules.d.ts', 'index.ts']);
  });

  it.each(files)('%s: 아래 계층만 import', (f) => {
    const layer = f.split('/')[0] as (typeof LAYERS)[number];
    const src = readFileSync(SRC + f, 'utf8');
    for (const m of src.matchAll(/from '(\.{1,2}\/[^']+)'/g)) {
      const target = posix.normalize(posix.join(posix.dirname(f), m[1]!)).split('/')[0]!;
      expect(ALLOWED[layer], `${m[1]} → ${target}`).toContain(target);
    }
  });
});

// 루트 .dockerignore 검사(R50·R51). 이미지 빌드 컨텍스트에 비밀(env.md·.env·키 파일)이 들어가지 않고, 빌드에 필요한 파일은 남는지 본다.
// Docker 의 제외 규칙을 흉내 낸다: 패턴은 저장소 루트 기준(앞의 / 무시), `*`·`?` 는 경로 구분자를 넘지 않고 `**` 는 넘는다.
// 경로나 그 상위 디렉터리 하나라도 패턴에 맞으면 제외, `!패턴` 은 뒤에서 다시 포함한다(마지막 일치가 이긴다).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../', import.meta.url));
const rules = readFileSync(`${root}.dockerignore`, 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => {
    const neg = l.startsWith('!');
    const p = (neg ? l.slice(1) : l).replace(/^\/+/, '').replace(/\/+$/, '');
    let re = '';
    for (let i = 0; i < p.length; i++) {
      const c = p[i];
      if (c === '*' && p[i + 1] === '*') {
        re += p[i + 2] === '/' ? '(?:.*/)?' : '.*';
        i += p[i + 2] === '/' ? 2 : 1;
      } else if (c === '*') re += '[^/]*';
      else if (c === '?') re += '[^/]';
      else re += c.replace(/[.+^$()|[\]{}\\]/g, '\\$&');
    }
    return { neg, re: new RegExp(`^${re}$`) };
  });

/** 저장소 루트 기준 경로가 빌드 컨텍스트에서 빠지는가 */
export function excluded(path) {
  const parts = path.split('/');
  const candidates = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
  let out = false;
  for (const { neg, re } of rules) if (candidates.some((c) => re.test(c))) out = !neg;
  return out;
}

describe('.dockerignore', () => {
  it.each([
    'env.md',
    'back/api/env.md',
    '.env',
    'infra/compose/.env',
    '.env.production',
    'front/web/.env.local',
    'secrets.env',
    'back/api/dev.env',
    'certs/server.key',
    'certs/server.pem',
    'infra/secrets/jwt',
    'back/secrets/db-url',
    '.git/config',
    'node_modules/vitest/package.json',
    'front/web/node_modules/react/index.js',
    'back/api/dist/server.js',
    'docs/api/README.md',
    'review/R50_review.md',
    'refactor/x.md',
    'plan/tasks.md',
    'info/x.md',
    'code/x.md',
    'debug/x.md',
    'test/poc/claim-wizard/a.ts',
    'plan/roadmap.old.md',
    'test/poc/rbac.old/a.ts',
    'packages/shared/src/x.old/a.ts',
    'AGENTS.md',
    'key-lifecycle.md',
  ])('제외: %s', (p) => {
    expect(excluded(p)).toBe(true);
  });

  it.each([
    'package.json',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
    'tsconfig.base.json',
    'back/Dockerfile',
    'back/api/package.json',
    'back/api/tsup.config.ts',
    'back/api/src/server.ts',
    'back/jobs/src/cli.ts',
    'back/db/migrations/0000_m0_base.sql',
    'data/claim-templates/non_life/v1.json',
    'packages/shared/src/index.ts',
    'packages/crypto-core/package.json',
    'front/Dockerfile',
    'front/web/index.html',
    'front/web/security-headers.json',
    'front/nginx/default.conf',
    'front/design-tokens/tokens.json',
    'tooling/csp-check/check.mjs',
    'tooling/docker/prune-runtime.mjs',
    'packages/shared/README.md',
  ])('남김: %s', (p) => {
    expect(excluded(p)).toBe(false);
  });

  it('저장소에 실제로 있는 env.md·.env 류 파일은 모두 빠진다(무시 대상 포함)', () => {
    const all = spawnSync('git', ['-c', 'core.quotePath=false', 'ls-files', '-co'], { cwd: root, encoding: 'utf8' })
      .stdout.split('\n')
      .filter(Boolean);
    const secrets = all.filter((f) => /(^|\/)(env\.md|\.env(\..*)?|[^/]+\.env)$/.test(f));
    if (existsSync(`${root}env.md`)) expect(secrets).toContain('env.md');
    for (const f of secrets) expect(excluded(f), f).toBe(true);
    // 원본 PDF 72개 추가 뒤 전체 검사 부하에서 git ls-files 가 5초를 넘길 때가 있다
  }, 30_000);
});

// prune-runtime(R50): hoisted node_modules 에서 남길 패키지의 의존 폐포만 남기는지 가짜 트리로 확인한다.
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { prune } from './prune-runtime.mjs';

const dirs = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
/** {경로: package.json 내용} 으로 node_modules 를 만든다 */
function tree(pkgs) {
  const root = mkdtempSync(join(tmpdir(), 'prune-'));
  dirs.push(root);
  for (const [p, pj] of Object.entries(pkgs)) {
    mkdirSync(join(root, p), { recursive: true });
    writeFileSync(join(root, p, 'package.json'), JSON.stringify(pj));
  }
  mkdirSync(join(root, 'node_modules/.bin'), { recursive: true });
  return root;
}

describe('prune-runtime', () => {
  it('남길 패키지와 그 의존·선택 의존(설치된 것)만 남기고 나머지·.bin 을 지운다', () => {
    const root = tree({
      'node_modules/pg': {
        dependencies: { 'pg-pool': '1', 'pg-types': '1' },
        optionalDependencies: { 'pg-native': '1' },
      },
      'node_modules/pg-pool': {},
      'node_modules/pg-types': { dependencies: { 'postgres-date': '1' } },
      'node_modules/postgres-date': {},
      'node_modules/@node-rs/argon2': { optionalDependencies: { '@node-rs/argon2-linux-x64-gnu': '1' } },
      'node_modules/@node-rs/argon2-linux-x64-gnu': {},
      'node_modules/fastify': { dependencies: { 'pg-pool': '1' } },
      'node_modules/@aws-sdk/client-s3': {},
    });
    const r = prune(root, ['pg', '@node-rs/argon2']);
    expect(r.removed).toEqual(['node_modules/@aws-sdk/client-s3', 'node_modules/fastify']);
    expect(r.kept).toEqual([
      'node_modules/@node-rs/argon2',
      'node_modules/@node-rs/argon2-linux-x64-gnu',
      'node_modules/pg',
      'node_modules/pg-pool',
      'node_modules/pg-types',
      'node_modules/postgres-date',
    ]);
    expect(existsSync(join(root, 'node_modules/@aws-sdk'))).toBe(false); // 빈 스코프 디렉터리도 지운다
    expect(existsSync(join(root, 'node_modules/.bin'))).toBe(false);
  });

  it('중첩 node_modules(버전 충돌)는 가까운 것부터 해석해 남긴다', () => {
    const root = tree({
      'node_modules/pg': { dependencies: { 'pg-types': '2' } },
      'node_modules/pg/node_modules/pg-types': {},
      'node_modules/pg-types': {}, // 다른 버전(다른 패키지가 쓰던 것)
      'node_modules/other': { dependencies: { 'pg-types': '1' } },
    });
    const r = prune(root, ['pg']);
    expect(r.kept).toEqual(['node_modules/pg', 'node_modules/pg/node_modules/pg-types']);
    expect(r.removed).toEqual(['node_modules/other', 'node_modules/pg-types']);
  });

  it('남길 패키지가 설치되어 있지 않으면 실패한다(조용히 빈 node_modules 를 만들지 않는다)', () => {
    const root = tree({ 'node_modules/pg': {} });
    expect(() => prune(root, ['@node-rs/argon2'])).toThrow(/설치되어 있지 않다/);
  });
});

// old-guard 규칙 테스트. 임시 디렉터리에 별도 git 저장소를 만들어 커밋 시나리오를 재현한다(이 저장소는 건드리지 않는다).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { isOldPath, violations } from './check.mjs';

const CHECK = fileURLToPath(new URL('./check.mjs', import.meta.url));
let repo;
let base;
const git = (...args) =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd: repo,
      encoding: 'utf8',
    },
  ).trim();
const write = (p, s) => {
  mkdirSync(dirname(join(repo, p)), { recursive: true });
  writeFileSync(join(repo, p), s);
};
const move = (a, b) => {
  mkdirSync(dirname(join(repo, b)), { recursive: true });
  renameSync(join(repo, a), join(repo, b));
};
const commit = (msg) => {
  git('add', '-A');
  git('commit', '-q', '-m', msg);
  return git('rev-parse', 'HEAD');
};
const body = (n) => Array.from({ length: 40 }, (_, i) => `line ${n}-${i}`).join('\n') + '\n';
const check = () => violations(repo, base, 'HEAD');

beforeEach(() => {
  repo = mkdtempSync(join(tmpdir(), 'old-guard-'));
  git('init', '-q');
  write('plan/roadmap.md', body('roadmap'));
  write('test/poc/demo/src/main.ts', body('main'));
  write('test/poc/legacy.old/README.md', body('legacy'));
  write('src/app.ts', body('app'));
  base = commit('base');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));

describe('old-guard', () => {
  it('경로 판정: 디렉터리 x.old/ 와 파일 x.old.ext 만 .old 다', () => {
    expect(['a/b.old/c.ts', 'plan/roadmap.old.md', 'x.old', 'a/x.old/'].every(isOldPath)).toBe(true);
    expect(['a/older/c.ts', 'a/bold.ts', 'gold/x.md', 'a/old/x.ts', 'a.olden.md'].some(isOldPath)).toBe(false);
  });

  it('순수 rename 으로 넣기(파일·디렉터리)는 통과', () => {
    move('plan/roadmap.md', 'plan/roadmap.old.md');
    move('test/poc/demo', 'test/poc/demo.old');
    commit('mark old');
    expect(check()).toEqual([]);
  });

  it('순수 rename 으로 빼기는 통과', () => {
    move('test/poc/legacy.old', 'test/poc/legacy');
    commit('unmark');
    expect(check()).toEqual([]);
  });

  it('활성 파일 수정·추가는 통과', () => {
    write('src/app.ts', body('app2'));
    write('src/new.ts', 'export {};\n');
    commit('active');
    expect(check()).toEqual([]);
  });

  it('.old 파일 수정은 실패', () => {
    write('test/poc/legacy.old/README.md', body('legacy') + 'edited\n');
    commit('edit old');
    expect(check()).toMatchObject([{ status: 'M', path: 'test/poc/legacy.old/README.md' }]);
  });

  it('.old 안 새 파일은 실패', () => {
    write('test/poc/legacy.old/new.md', 'new\n');
    commit('add in old');
    expect(check()).toMatchObject([{ status: 'A', path: 'test/poc/legacy.old/new.md' }]);
  });

  it('.old 파일 삭제는 실패', () => {
    unlinkSync(join(repo, 'test/poc/legacy.old/README.md'));
    commit('delete old');
    expect(check()).toMatchObject([{ status: 'D' }]);
  });

  it('내용을 바꾸면서 .old 로 rename(R<100)은 실패', () => {
    move('plan/roadmap.md', 'plan/roadmap.old.md');
    write('plan/roadmap.old.md', body('roadmap') + 'changed\n');
    commit('rename+edit');
    const v = check();
    expect(v).toHaveLength(1);
    expect(v[0].status).toMatch(/^R(?!100)\d+$/);
  });

  it('범위 안 여러 커밋을 각각 본다: rename 커밋 다음 .old 수정 커밋이 있으면 실패', () => {
    move('plan/roadmap.md', 'plan/roadmap.old.md');
    commit('mark');
    write('plan/roadmap.old.md', body('x'));
    commit('edit');
    expect(check()).toMatchObject([{ status: 'M', path: 'plan/roadmap.old.md' }]);
  });

  it('CLI: 위반이면 exit 1, 아니면 exit 0. base 가 0 sha 면 원격에 없는 커밋 전체를 본다', () => {
    write('test/poc/legacy.old/README.md', 'x\n');
    const head = commit('edit old');
    const bad = spawnSync(process.execPath, [CHECK, base, head], { cwd: repo, encoding: 'utf8' });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('.old 파일 수정');
    const zero = spawnSync(process.execPath, [CHECK, '0'.repeat(40), head], { cwd: repo, encoding: 'utf8' });
    expect(zero.status).toBe(1);
    const ok = spawnSync(process.execPath, [CHECK, head, head], { cwd: repo, encoding: 'utf8' });
    expect(ok.status).toBe(0);
  });
});

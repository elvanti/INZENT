// old-guard 규칙 테스트. 임시 디렉터리에 별도 git 저장소를 만들어 커밋 시나리오를 재현한다(이 저장소는 건드리지 않는다).
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { isOldPath, violations } from './check.mjs';

// git 임시 저장소를 매 테스트마다 만들고 git 을 여러 번 spawn 하므로 시간이 부하에 비례한다. 부하(pre-push 전체 테스트) 시 5초 기본값을 넘기므로 60초(앱 빌드 테스트 관례)로 올린다.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const CHECK = fileURLToPath(new URL('./check.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('../../', import.meta.url));

// git 이 저장소를 고르는 환경 변수(pre-push 훅 등에서 GIT_DIR 이 상속될 수 있다)를 모두 제거한 환경.
// 이게 남아 있으면 cwd 가 임시 저장소여도 git 이 실제 작업 저장소에 checkout·commit·merge 를 해 버린다.
export const cleanGitEnv = (env = process.env) =>
  Object.fromEntries(Object.entries(env).filter(([k]) => !/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|PREFIX|CEILING_DIRECTORIES)$/.test(k))); // prettier-ignore
const savedEnv = { ...process.env };
let repo;
let base;
const git = (...args) =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    {
      cwd: repo,
      encoding: 'utf8',
      env: cleanGitEnv(),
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

const headRef = () =>
  spawnSync('git', ['symbolic-ref', 'HEAD'], { cwd: ROOT, encoding: 'utf8', env: cleanGitEnv() }).stdout.trim();
const headBefore = headRef();

beforeEach(() => {
  // violations() 는 이 프로세스의 환경으로 git 을 부르므로 프로세스 환경에서도 지운다(afterAll 에서 복원).
  for (const k of Object.keys(process.env)) if (!(k in cleanGitEnv())) delete process.env[k];
  repo = mkdtempSync(join(tmpdir(), 'old-guard-'));
  git('init', '-q');
  write('plan/roadmap.md', body('roadmap'));
  write('test/poc/demo/src/main.ts', body('main'));
  write('test/poc/legacy.old/README.md', body('legacy'));
  write('src/app.ts', body('app'));
  base = commit('base');
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));
afterAll(() => {
  Object.assign(process.env, savedEnv);
});

describe('old-guard', () => {
  it('회귀: GIT_DIR 등이 상속돼도 실제 저장소 HEAD 를 건드리지 않는다', () => {
    expect(Object.keys(process.env).filter((k) => /^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(k))).toEqual([]);
    expect(git('rev-parse', '--show-toplevel')).not.toBe(ROOT.replace(/\/$/, ''));
    expect(git('rev-parse', '--git-dir')).toBe('.git');
    expect(cleanGitEnv({ GIT_DIR: '/x', GIT_WORK_TREE: '/y', PATH: '/bin' })).toEqual({ PATH: '/bin' });
  });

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

  // review/R12o_review.md R1: 커밋마다 R100 이지만 범위 전체로는 .old 내용이 바뀐다
  it('R1 우회: 빼기(R100) → 활성 경로에서 수정 → 넣기(R100) 3커밋은 범위 diff 로 실패', () => {
    move('test/poc/legacy.old/README.md', 'test/poc/legacy/README.md');
    commit('unmark');
    write('test/poc/legacy/README.md', body('legacy') + 'sneaky\n');
    commit('edit active');
    move('test/poc/legacy/README.md', 'test/poc/legacy.old/README.md');
    commit('mark again');
    expect(check()).toMatchObject([{ sha: 'range', status: 'M', path: 'test/poc/legacy.old/README.md' }]);
  });
  it('R1 우회 변형: 빼낸 뒤 고쳐서 다른 .old 이름으로 넣기도 실패', () => {
    move('test/poc/legacy.old', 'test/poc/legacy');
    commit('unmark');
    write('test/poc/legacy/README.md', body('legacy') + 'sneaky\n');
    commit('edit');
    move('test/poc/legacy', 'test/poc/legacy2.old');
    commit('mark as other name');
    expect(check()).toMatchObject([
      { sha: 'range', path: 'test/poc/legacy.old/README.md -> test/poc/legacy2.old/README.md' },
    ]);
  });
  it('R1 정상 흐름: 활성 파일 수정 커밋 뒤 표식(R100), 빼낸 뒤 활성 위치에서 수정은 통과', () => {
    write('plan/roadmap.md', body('roadmap') + 'last edit\n');
    commit('edit active');
    move('plan/roadmap.md', 'plan/roadmap.old.md');
    commit('mark');
    move('test/poc/legacy.old', 'test/poc/legacy');
    commit('unmark');
    write('test/poc/legacy/README.md', body('revived'));
    commit('edit revived');
    expect(check()).toEqual([]);
  });

  // R2: 병합 커밋 안의 .old 수정
  it('R2 우회: 병합 커밋 안에서 .old 를 고치면 실패(병합 커밋 자체도 금지)', () => {
    git('checkout', '-q', '-b', 'side');
    write('src/side.ts', 'export {};\n');
    commit('side');
    git('checkout', '-q', '-');
    write('src/app.ts', body('app2'));
    commit('main work');
    git('merge', '-q', '--no-ff', '--no-commit', 'side');
    write('test/poc/legacy.old/README.md', body('legacy') + 'in merge\n');
    git('add', '-A');
    git('commit', '-q', '-m', 'evil merge');
    const v = check();
    expect(v.some((x) => x.status === 'merge')).toBe(true);
    expect(v.some((x) => x.sha === 'range' && x.path === 'test/poc/legacy.old/README.md')).toBe(true);
  });

  // R3: CI 에서 base 를 쓸 수 없을 때
  it('R3: strict 에서 base 가 0 sha·없는 커밋이면 범위를 알 수 없어 실패, 비strict 는 원격에 없는 커밋을 본다', () => {
    write('test/poc/legacy.old/README.md', 'x\n');
    const head = commit('edit old');
    git('update-ref', 'refs/remotes/origin/main', head); // CI checkout 뒤처럼 원격이 이미 head 를 가진 상태
    expect(violations(repo, '0'.repeat(40), head)).toEqual([]); // 비strict(pre-push 새 브랜치 처리): 원격에 없는 커밋 0개
    expect(() => violations(repo, '0'.repeat(40), head, { strict: true })).toThrow(/범위를 알 수 없다/);
    expect(() => violations(repo, 'deadbeef'.repeat(5), head, { strict: true })).toThrow(/범위를 알 수 없다/);
    const env = { ...cleanGitEnv(), CI: 'true' };
    const ci = spawnSync(process.execPath, [CHECK, '0'.repeat(40), head], { cwd: repo, encoding: 'utf8', env });
    expect(ci.status).toBe(1);
    expect(ci.stderr).toContain('범위를 알 수 없다');
    const ok = spawnSync(process.execPath, [CHECK, base, base], { cwd: repo, encoding: 'utf8', env });
    expect(ok.status).toBe(0);
  });

  it('CLI: 위반이면 exit 1, 아니면 exit 0. base 가 0 sha 면 원격에 없는 커밋 전체를 본다', () => {
    write('test/poc/legacy.old/README.md', 'x\n');
    const head = commit('edit old');
    const env = { ...cleanGitEnv(), CI: '' };
    const bad = spawnSync(process.execPath, [CHECK, base, head], { cwd: repo, encoding: 'utf8', env });
    expect(bad.status).toBe(1);
    expect(bad.stderr).toContain('.old 파일 수정');
    const zero = spawnSync(process.execPath, [CHECK, '0'.repeat(40), head], { cwd: repo, encoding: 'utf8', env });
    expect(zero.status).toBe(1);
    const ok = spawnSync(process.execPath, [CHECK, head, head], { cwd: repo, encoding: 'utf8', env });
    expect(ok.status).toBe(0);
  });
});

describe('old-guard 실제 저장소 보호', () => {
  it('테스트 실행 중·후에도 실제 저장소 HEAD 심볼릭 ref 가 그대로다', () => {
    expect(headRef()).toBe(headBefore);
  });
});

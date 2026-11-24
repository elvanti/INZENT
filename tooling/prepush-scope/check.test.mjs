// prepush-scope 범위 판정 테스트. 임시 git 저장소에서 origin/main 과 커밋 시나리오를 재현한다(이 저장소는 건드리지 않는다).
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { changedFiles, needsFrontBuild } from './check.mjs';

// git 임시 저장소를 매 테스트마다 만들고 git 을 여러 번 spawn 하므로 시간이 부하에 비례한다. 부하(pre-push 전체 테스트) 시 5초 기본값을 넘기므로 60초(앱 빌드 테스트 관례)로 올린다.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const ZERO = '0'.repeat(40);
// 훅에서 상속될 수 있는 git 저장소 선택 환경 변수를 제거한다(old-guard 테스트와 같은 이유).
// check.mjs 의 git() 도 process.env 를 그대로 물려받으므로, 테스트 중에는 프로세스 환경에서도 GIT_* 를 지우고 afterAll 에서 복원한다.
const isGitEnv = (k) => k.startsWith('GIT_');
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !isGitEnv(k)));
const savedEnv = { ...process.env };
let repo;
let base;
const git = (...args) =>
  execFileSync(
    'git',
    ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args],
    { cwd: repo, encoding: 'utf8', env },
  ).trim();
const commitFile = (p, s) => {
  mkdirSync(dirname(join(repo, p)), { recursive: true });
  writeFileSync(join(repo, p), s);
  git('add', '-A');
  git('commit', '-q', '-m', p);
  return git('rev-parse', 'HEAD');
};
const line = (local, remote) => `refs/heads/main ${local} refs/heads/main ${remote}\n`;

beforeEach(() => {
  for (const k of Object.keys(process.env)) if (isGitEnv(k)) delete process.env[k];
  repo = mkdtempSync(join(tmpdir(), 'prepush-scope-'));
  git('init', '-q', '-b', 'main');
  base = commitFile('README.md', 'a');
  git('update-ref', 'refs/remotes/origin/main', base);
});
afterEach(() => rmSync(repo, { recursive: true, force: true }));
afterAll(() => {
  Object.assign(process.env, savedEnv);
});

describe('needsFrontBuild', () => {
  it('front·packages·tooling·루트 설정 파일이면 true', () => {
    const paths = [
      'front/web/a.ts',
      'packages/x/i.ts',
      'tooling/csp-check/check.mjs',
      'package.json',
      'pnpm-lock.yaml',
    ];
    for (const f of [...paths, 'pnpm-workspace.yaml']) expect(needsFrontBuild([f])).toBe(true);
  });
  it('문서·back 만이면 false', () => {
    expect(needsFrontBuild(['README.md', 'plan/a.md', 'back/api/x.ts', 'docs/package.json'])).toBe(false);
  });
});

describe('changedFiles', () => {
  it('회귀: 훅이 GIT_DIR 을 상속해도 임시 저장소를 본다', () => {
    expect(Object.keys(process.env).filter(isGitEnv)).toEqual([]);
    const head = commitFile('front/web/a.ts', 'x');
    expect(changedFiles(repo, line(head, ZERO))).toEqual(['front/web/a.ts']);
  });
  it('새 브랜치(remote sha 0)는 origin/main merge-base 기준', () => {
    commitFile('plan/a.md', 'x');
    const head = commitFile('front/web/a.ts', 'x');
    expect(changedFiles(repo, line(head, ZERO)).sort()).toEqual(['front/web/a.ts', 'plan/a.md']);
  });
  it('일반 범위는 remote..local 만', () => {
    const mid = commitFile('front/web/a.ts', 'x');
    const head = commitFile('plan/b.md', 'x');
    expect(changedFiles(repo, line(head, mid))).toEqual(['plan/b.md']);
  });
  it('문서만 바뀌면 생략', () => {
    const head = commitFile('docs/a.md', 'x');
    expect(needsFrontBuild(changedFiles(repo, line(head, base)))).toBe(false);
  });
  it('front 변경이면 실행', () => {
    const head = commitFile('front/web/a.ts', 'x');
    expect(needsFrontBuild(changedFiles(repo, line(head, base)))).toBe(true);
  });
  it('삭제 push(local sha 0)는 무시', () => {
    expect(changedFiles(repo, line(ZERO, base))).toEqual([]);
  });
});

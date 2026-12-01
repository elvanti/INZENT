// pre-push 범위 판정: push 되는 변경 파일에 front build + csp-check(CI verify-front)가 필요한 경로가 있는지 본다.
// 사용: <훅 stdin: "<local ref> <local sha> <remote ref> <remote sha>" 줄들> | node tooling/prepush-scope/check.mjs
//   종료 코드 0 = build·csp-check 필요, 1 = 불필요(생략), 2 = 판정 실패(훅은 필요로 간주)
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const ROOT_FILES = new Set(['package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml']);
// csp-check 스크립트(tooling/csp-check)·설정(front/web/security-headers.json)은 아래 접두사에 포함된다.
const PREFIXES = ['front/', 'packages/', 'tooling/'];

export const needsFrontBuild = (files) => files.some((f) => ROOT_FILES.has(f) || PREFIXES.some((p) => f.startsWith(p)));

const isZero = (sha) => /^0+$/.test(sha);
const git = (cwd, args) =>
  execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 64 << 20 });

function commitExists(cwd, sha) {
  try {
    git(cwd, ['cat-file', '-e', `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** 훅 stdin 텍스트 → push 되는 변경 파일 목록. 삭제 push(local sha 0)는 무시. */
export function changedFiles(cwd, stdin, { baseRef = 'origin/main' } = {}) {
  const files = new Set();
  for (const line of stdin.split('\n')) {
    const [, localSha, , remoteSha] = line.trim().split(/\s+/);
    if (!localSha || isZero(localSha)) continue;
    // 새 브랜치(remote sha 0)나 로컬에 없는 remote sha 는 origin/main 과의 merge-base 를 기준으로 한다.
    const base =
      remoteSha && !isZero(remoteSha) && commitExists(cwd, remoteSha)
        ? remoteSha
        : git(cwd, ['merge-base', baseRef, localSha]).trim();
    for (const f of git(cwd, ['diff', '--name-only', base, localSha]).split('\n')) if (f) files.add(f);
  }
  return [...files];
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    let input = '';
    for await (const chunk of process.stdin) input += chunk;
    process.exit(needsFrontBuild(changedFiles(process.cwd(), input)) ? 0 : 1);
  } catch (e) {
    console.error(`prepush-scope 판정 실패: ${e.message}`);
    process.exit(2);
  }
}

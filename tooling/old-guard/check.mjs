// old-guard: .old 표식 경로(참조 전용, ARCHITECTURE.md §9)는 순수 rename 으로 넣고 빼기만 허용한다.
// 검사 범위의 커밋마다(부모와 비교) 다음을 실패로 본다.
// - .old 경로의 내용 수정(M·T), 내용이 바뀐 rename(R<100), 새 파일(A, rename 이 아닌 추가), 삭제(D)
// 허용: 순수 rename(R100)으로 .old 에 넣기·빼기·.old 안에서 이름 바꾸기, .old 와 무관한 변경.
// 활성 코드가 .old 를 import 하는 것은 eslint(tooling/eslint/boundaries.mjs 의 '경계 .old')가 막는다.
//
// 사용: node tooling/old-guard/check.mjs <base> <head>
//   pre-push: <remote_sha> <local_sha>,  CI: <push 전 sha> <push 후 sha>
//   base 가 비었거나 0만으로 된 sha(새 브랜치)이거나 로컬에 없는 커밋이면 원격에 아직 없는 커밋(<head> --not --remotes)을 본다.
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const OLD_PATH = /(^|\/)[^/]*\.old(\/|\.[^/]*$|$)/;
export const isOldPath = (p) => OLD_PATH.test(p);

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

/** 검사할 커밋 목록(오래된 것부터) */
export function commitsInRange(cwd, base, head) {
  const usable = base && !/^0+$/.test(base) && commitExists(cwd, base);
  const args = usable ? [`${base}..${head}`] : [head, '--not', '--remotes'];
  return git(cwd, ['rev-list', '--reverse', ...args])
    .split('\n')
    .filter(Boolean);
}

/** 한 커밋의 변경(부모 대비, rename 감지). 루트 커밋은 빈 트리와 비교한다. */
function changes(cwd, sha) {
  const out = git(cwd, ['diff-tree', '-r', '-z', '-M', '--root', '--no-commit-id', '--name-status', sha]);
  const parts = out.split('\0');
  const list = [];
  for (let i = 0; i < parts.length;) {
    const status = parts[i++];
    if (!status) continue;
    if (status[0] === 'R' || status[0] === 'C') list.push({ status, from: parts[i++], to: parts[i++] });
    else list.push({ status, to: parts[i++] });
  }
  return list;
}

/** 위반 목록: [{ sha, status, path, reason }] */
export function violations(cwd, base, head) {
  const found = [];
  for (const sha of commitsInRange(cwd, base, head)) {
    for (const { status, from, to } of changes(cwd, sha)) {
      const kind = status[0];
      const touchesOld = isOldPath(to) || (from !== undefined && isOldPath(from));
      if (!touchesOld) continue;
      const path = from ? `${from} -> ${to}` : to;
      if (kind === 'R' && status === 'R100') continue;
      const reason =
        kind === 'R'
          ? `내용이 바뀐 rename(${status})`
          : kind === 'A'
            ? '.old 안에 새 파일'
            : kind === 'D'
              ? '.old 파일 삭제'
              : kind === 'C'
                ? '.old 로 복사'
                : '.old 파일 수정';
      found.push({ sha: sha.slice(0, 10), status, path, reason });
    }
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [base, head = 'HEAD'] = process.argv.slice(2);
  const v = violations(process.cwd(), base, head);
  if (v.length) {
    console.error('old-guard: .old 표식 경로는 순수 rename(넣기·빼기)만 허용한다(ARCHITECTURE.md §9).');
    for (const x of v) console.error(`- ${x.sha} ${x.status} ${x.path}: ${x.reason}`);
    process.exit(1);
  }
  console.log(`old-guard: 통과(커밋 ${commitsInRange(process.cwd(), base, head).length}개 검사)`);
}

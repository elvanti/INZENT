// old-guard: .old 표식 경로(참조 전용, ARCHITECTURE.md §9)는 순수 rename 으로 넣고 빼기만 허용한다.
// 검사 범위의 커밋마다(부모와 비교) 다음을 실패로 본다.
// - .old 경로의 내용 수정(M·T), 내용이 바뀐 rename(R<100), 새 파일(A, rename 이 아닌 추가), 삭제(D)
// 허용: 순수 rename(R100)으로 .old 에 넣기·빼기·.old 안에서 이름 바꾸기, .old 와 무관한 변경.
// 더해서(review/R12o_review.md R1~R3)
// - 범위 전체 diff(base..head): base 에서도 head 에서도 .old 인 경로의 내용이 바뀌었으면 실패(빼기 → 수정 → 넣기 3커밋 우회).
//   활성 파일을 고친 뒤 표식하는 것(활성 → .old, R<100)과 빼낸 뒤 고치는 것(.old → 활성)은 커밋별 검사로 충분해 허용한다.
// - 병합 커밋이 범위에 있으면 실패(main 일자 운영에서 금지. 병합 커밋의 변경은 커밋별 diff 에 나오지 않는다).
// - CI(환경 변수 CI=true, GitHub Actions 가 설정) 또는 --strict-base: base 를 쓸 수 없으면(0 sha, force push 로 사라진 커밋)
//   범위를 알 수 없으므로 실패한다. pre-push 의 새 브랜치 처리(--not --remotes)는 그대로다.
// 활성 코드가 .old 를 import 하는 것은 eslint(tooling/eslint/boundaries.mjs 의 '경계 .old')가 막는다.
//
// 사용: node tooling/old-guard/check.mjs [--strict-base] <base> <head>
//   pre-push: <remote_sha> <local_sha>,  CI: <push 전 sha> <push 후 sha>(CI=true 라 strict)
//   pre-push 에서 base 가 비었거나 0 sha(새 브랜치)이거나 로컬에 없는 커밋이면 원격에 아직 없는 커밋(<head> --not --remotes)을 본다.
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

export class OldGuardRangeError extends Error {}

const usableBase = (cwd, base) => Boolean(base) && !/^0+$/.test(base) && commitExists(cwd, base);

/** 검사할 커밋 목록(오래된 것부터). strict 면 base 를 쓸 수 없을 때 OldGuardRangeError. */
export function commitsInRange(cwd, base, head, { strict = false } = {}) {
  const usable = usableBase(cwd, base);
  if (!usable && strict) throw new OldGuardRangeError(`base(${base || '없음'})를 쓸 수 없어 검사 범위를 알 수 없다`);
  const args = usable ? [`${base}..${head}`] : [head, '--not', '--remotes'];
  return git(cwd, ['rev-list', '--reverse', ...args])
    .split('\n')
    .filter(Boolean);
}

const parentsOf = (cwd, sha) => git(cwd, ['rev-list', '--parents', '-n', '1', sha]).trim().split(' ').slice(1);

function parseNameStatus(out) {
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

/** 한 커밋의 변경(부모 대비, rename 감지). 루트 커밋은 빈 트리와 비교한다. */
const changes = (cwd, sha) =>
  parseNameStatus(git(cwd, ['diff-tree', '-r', '-z', '-M', '--root', '--no-commit-id', '--name-status', sha]));

/** 범위 전체의 순 변경(base 트리 → head 트리) */
const rangeChanges = (cwd, from, to) => parseNameStatus(git(cwd, ['diff', '-z', '-M', '--name-status', from, to]));

/** 위반 목록: [{ sha, status, path, reason }]. options.strict: base 를 쓸 수 없으면 OldGuardRangeError */
export function violations(cwd, base, head, options = {}) {
  const found = [];
  const commits = commitsInRange(cwd, base, head, options);
  for (const sha of commits) {
    if (parentsOf(cwd, sha).length > 1) {
      found.push({
        sha: sha.slice(0, 10),
        status: 'merge',
        path: '-',
        reason: '병합 커밋(main 일자 운영에서 금지, .old 검사 불가)',
      });
      continue;
    }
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
  // 범위 전체: 시작점은 base(쓸 수 있을 때) 또는 첫 검사 커밋의 부모
  const start = usableBase(cwd, base) ? base : commits.length ? parentsOf(cwd, commits[0])[0] : undefined;
  if (start) {
    // 커밋별 검사가 이미 잡은 경로는 다시 적지 않는다
    const seen = new Set(found.map((f) => f.path.split(' -> ').at(-1)));
    for (const { status, from, to } of rangeChanges(cwd, start, head)) {
      if (seen.has(to)) continue;
      const kind = status[0];
      const bothOld = kind === 'M' || kind === 'T' ? isOldPath(to) : kind === 'R' && isOldPath(from) && isOldPath(to);
      if (!bothOld || status === 'R100') continue;
      found.push({
        sha: 'range',
        status,
        path: from ? `${from} -> ${to}` : to,
        reason: '범위 전체에서 .old 내용이 바뀜(빼기 → 수정 → 넣기 등 여러 커밋으로 나눈 수정)',
      });
    }
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2);
  const strict = args[0] === '--strict-base' || process.env.CI === 'true';
  const [base, head = 'HEAD'] = args[0] === '--strict-base' ? args.slice(1) : args;
  let v;
  try {
    v = violations(process.cwd(), base, head, { strict });
  } catch (e) {
    if (!(e instanceof OldGuardRangeError)) throw e;
    console.error(`old-guard: ${e.message}. force push 등으로 이전 커밋이 사라졌으면 Master 가 범위를 확인한다.`);
    process.exit(1);
  }
  if (v.length) {
    console.error('old-guard: .old 표식 경로는 순수 rename(넣기·빼기)만 허용한다(ARCHITECTURE.md §9).');
    for (const x of v) console.error(`- ${x.sha} ${x.status} ${x.path}: ${x.reason}`);
    process.exit(1);
  }
  console.log(`old-guard: 통과(커밋 ${commitsInRange(process.cwd(), base, head, { strict }).length}개 검사)`);
}

// back 이미지 런타임 node_modules 정리(R50). api·jobs 는 tsup 번들이 external(pg·@node-rs/argon2 등)을 뺀 모든 의존을 이미 담고 있다
// (D-046). 그래서 `pnpm deploy --prod --config.node-linker=hoisted` 결과에서 external 패키지와 그 의존 폐포만 남기고 나머지를 지운다.
// 버전은 deploy 가 쓴 워크스페이스 lockfile 그대로다(새로 해석하지 않는다).
//
// 사용: node tooling/docker/prune-runtime.mjs <deploy 디렉터리> <남길 패키지...>
//   예: node tooling/docker/prune-runtime.mjs /out/api pg @node-rs/argon2
// 해석: Node 와 같게 요청한 패키지 위치부터 위로 올라가며 node_modules/<이름> 을 찾는다(hoisted 의 중첩 node_modules 포함).
//       dependencies·optionalDependencies·peerDependencies 를 따른다. 설치되지 않은 선택·피어 의존(예: pg-native)은 건너뛴다.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

/** pkgDir 에서 name 을 찾는다(Node 해석 순서). 없으면 null */
function resolveFrom(pkgDir, name, root) {
  let dir = pkgDir;
  for (;;) {
    const cand = join(dir, 'node_modules', ...name.split('/'));
    if (existsSync(join(cand, 'package.json'))) return cand;
    if (dir === root) return null;
    const up = dirname(dir);
    if (up === dir) return null;
    dir = up;
  }
}

/** 남길 패키지 디렉터리 집합(절대 경로) */
export function closure(root, roots) {
  const keep = new Set();
  const queue = roots.map((name) => {
    const d = resolveFrom(root, name, root);
    if (!d) throw new Error(`남길 패키지가 설치되어 있지 않다: ${name}`);
    return d;
  });
  while (queue.length) {
    const d = queue.pop();
    if (keep.has(d)) continue;
    keep.add(d);
    const pj = JSON.parse(readFileSync(join(d, 'package.json'), 'utf8'));
    const names = Object.keys({ ...pj.dependencies, ...pj.optionalDependencies, ...pj.peerDependencies });
    for (const n of names) {
      const r = resolveFrom(d, n, root);
      if (r) queue.push(r);
    }
  }
  return keep;
}

/** node_modules 안에서 keep 에 없는 패키지 디렉터리를 지운다. 지운 패키지 경로(루트 기준) 목록을 돌려준다 */
export function prune(root, roots) {
  const keep = closure(root, roots);
  const removed = [];
  const isKeptOrAncestor = (p) => [...keep].some((k) => k === p || k.startsWith(p + sep));
  const walk = (nm) => {
    if (!existsSync(nm)) return;
    for (const e of readdirSync(nm, { withFileTypes: true })) {
      const p = join(nm, e.name);
      if (e.name === '.bin' || e.name.startsWith('.')) {
        rmSync(p, { recursive: true, force: true }); // .bin 링크·.modules.yaml 등 런타임에 쓰지 않는 메타데이터
        continue;
      }
      const pkgs = e.name.startsWith('@') ? readdirSync(p).map((s) => join(p, s)) : [p];
      for (const pk of pkgs) {
        if (keep.has(pk)) walk(join(pk, 'node_modules'));
        else if (isKeptOrAncestor(pk)) walk(join(pk, 'node_modules'));
        else {
          rmSync(pk, { recursive: true, force: true });
          removed.push(relative(root, pk).split(sep).join('/'));
        }
      }
      if (e.name.startsWith('@') && readdirSync(p).length === 0) rmSync(p, { recursive: true, force: true });
    }
  };
  walk(join(root, 'node_modules'));
  return { kept: [...keep].map((k) => relative(root, k).split(sep).join('/')).sort(), removed: removed.sort() };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [root, ...roots] = process.argv.slice(2);
  if (!root || roots.length === 0) {
    console.error('사용: node tooling/docker/prune-runtime.mjs <deploy 디렉터리> <남길 패키지...>');
    process.exit(2);
  }
  const { kept, removed } = prune(root, roots);
  console.log(`runtime node_modules: 남김 ${kept.length}개(${kept.join(', ')}), 지움 ${removed.length}개`);
}

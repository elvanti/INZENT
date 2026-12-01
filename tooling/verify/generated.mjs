// D4: 생성물(OpenAPI 스냅샷, RTK Query 코드)을 다시 만들어 작업 트리의 파일과 같은지 비교한다.
// CI 는 git status 로 판정하지만, 로컬 pre-push 는 커밋 안 한 변경이 있어도 쓸 수 있도록 파일 내용 전후 비교로 판정한다.
// 사용: node tooling/verify/generated.mjs [openapi|codegen|all]   (생성물이 다르면 새로 만든 내용이 파일에 남는다)
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const STEPS = {
  openapi: {
    file: 'back/api/openapi.json',
    // openapi:write 는 비포맷 JSON 을 쓰므로 커밋본(prettier 포맷)과 비교하려면 prettier 를 거친다
    cmds: [
      ['pnpm', '--filter', '@bozone/api', 'openapi:write'],
      ['pnpm', 'exec', 'prettier', '--write', 'back/api/openapi.json'],
    ],
  },
  codegen: {
    file: 'front/web/src/platform/api/generated.ts',
    cmds: [['pnpm', '--filter', '@bozone/web', 'codegen']],
  },
};

const arg = process.argv[2] ?? 'all';
const names = arg === 'all' ? ['openapi', 'codegen'] : [arg];
if (names.some((n) => !(n in STEPS))) {
  console.error('사용: node tooling/verify/generated.mjs [openapi|codegen|all]');
  process.exit(2);
}
let failed = false;
for (const n of names) {
  const { file, cmds } = STEPS[n];
  const before = readFileSync(file, 'utf8');
  for (const [c, ...a] of cmds) {
    const r = spawnSync(c, a, { stdio: 'inherit', shell: process.platform === 'win32' }); // Windows 의 pnpm 은 .cmd 라 셸 없이 못 띄운다
    if (r.status !== 0) {
      console.error(`${n}: ${c} ${a.join(' ')} 실패`);
      process.exit(1);
    }
  }
  if (readFileSync(file, 'utf8') !== before) {
    console.error(`${n}: ${file} 가 다시 만든 결과와 다르다 — 갱신된 파일을 커밋한다`);
    failed = true;
  } else console.log(`${n}: ${file} 일치`);
}
process.exit(failed ? 1 : 0);

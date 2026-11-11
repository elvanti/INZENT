// TASK-001c 게이트 (reviewer, 2026-11-11). 판정 범위: packages/design-tokens/scripts/tokens.mjs 변경분만.
// 격리: HEAD 의 packages/design-tokens + design 을 스크래치에 풀고, 작업 트리의 tokens.mjs 만 덮어쓴 뒤 케이스별로 tokens.json 을 바꿔 실행한다.
// (같은 작업 트리에서 진행 중인 다른 변경의 영향을 받지 않게 하려는 것) 저장소 파일은 건드리지 않는다.
// 실행: node review/scripts/task001c_fail_paths.mjs <스크래치 디렉토리>
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execSync, spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const repo = resolve(import.meta.dirname, '../..');
const scratch = resolve(process.argv[2]);
if (scratch.startsWith(repo)) throw new Error('스크래치는 저장소 밖이어야 함');

const P = (s) => `{color.primitive.${s}}`;
const CASES = {
  baseline: () => {},
  prim_alias: (t) => { t.color.primitive.blue['700'].$value = P('blue.800'); },
  prim_alias_unreferenced_group: (t) => { t.color.primitive.extra = { 1: { $value: P('white') } }; },
  base_ref_dimension: (t) => { t.size['control-md'].$value = '{size.tap-min}'; },
  nested_shadow_color: (t) => { t.shadow.sm.$value.color = P('scrim'); },
  nested_typography: (t) => { t.font.input.$value.fontSize = '{space.4}'; },
  array_fontfamily: (t) => { t.font.family.mono.$value = ['{font.family.sans}', 'monospace']; },
  base_ref_missing_target: (t) => { t.space['4'].$value = '{nope.x}'; },
  prim_cycle_two: (t) => { t.color.primitive.blue['700'].$value = P('blue.800'); t.color.primitive.blue['800'].$value = P('blue.700'); },
  prim_cycle_self: (t) => { t.color.primitive.blue['700'].$value = P('blue.700'); },
  // 기존 동작이 유지되는가
  sem_to_sem: (t) => { t.color.semantic.light.text.link.$value = '{color.semantic.light.primary.DEFAULT}'; },
  sem_missing: (t) => { t.color.semantic.light.text.link.$value = P('blue.999'); },
  sem_dup: (t) => { t.color.semantic.light['on-primary-subtle'] = { $value: P('white') }; },
  font_input_14: (t) => { t.font.input.$value.fontSize = '14px'; },
  // 새 검사가 못 잡는 형태
  embedded_ref: (t) => { t.space['4'].$value = 'calc({space.2} * 2)'; },
};

const run = (dir, script) => {
  const r = spawnSync('node', [`scripts/${script}`], { cwd: dir, encoding: 'utf8' });
  const out = (r.stdout + r.stderr).trim().split('\n');
  const msg = out.find((l) => /^(Range)?Error: |이어야|기준 미달 [1-9]/.test(l)) ?? out.at(-1);
  return `exit ${r.status}  ${msg.trim().slice(0, 190)}`;
};

for (const [name, mutate] of Object.entries(CASES)) {
  const root = join(scratch, name);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(root, { recursive: true });
  execSync(`git -C ${JSON.stringify(repo)} archive HEAD packages/design-tokens design | tar -x -C ${JSON.stringify(root)}`);
  const dir = join(root, 'packages/design-tokens');
  cpSync(join(repo, 'packages/design-tokens/scripts/tokens.mjs'), join(dir, 'scripts/tokens.mjs'));
  const file = join(dir, 'tokens.json');
  const before = readFileSync(file, 'utf8');
  const t = JSON.parse(before);
  mutate(t);
  if (name !== 'baseline') writeFileSync(file, JSON.stringify(t, null, 2));
  const head = { css: readFileSync(join(dir, 'tokens.css')), ts: readFileSync(join(dir, 'tokens.ts')) };
  console.log(`\n### ${name}`);
  for (const s of ['build.mjs', 'check-contrast.mjs', 'check-font-input.mjs', 'check-spec.mjs']) {
    console.log(`${s.padEnd(22)} ${run(dir, s)}`);
  }
  if (name === 'baseline') {
    const same = head.css.equals(readFileSync(join(dir, 'tokens.css'))) && head.ts.equals(readFileSync(join(dir, 'tokens.ts')));
    const wt = readFileSync(join(repo, 'packages/design-tokens/tokens.css')).equals(head.css) && readFileSync(join(repo, 'packages/design-tokens/tokens.ts')).equals(head.ts);
    console.log(`재생성물 대 HEAD 생성물: ${same ? '바이트 동일' : '다름'} / 작업 트리 생성물 대 HEAD: ${wt ? '바이트 동일' : '다름'}`);
  }
  if (name === 'embedded_ref') console.log('css: ' + readFileSync(join(dir, 'tokens.css'), 'utf8').split('\n').find((l) => l.includes('--space-4')).trim());
}

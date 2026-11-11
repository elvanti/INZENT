// TASK-001b 실패 경로 재현 (reviewer, 2026-11-11).
// packages/design-tokens 를 스크래치 디렉토리에 케이스별로 복사한 뒤 tokens.json 만 바꿔 build/check 를 돌린다.
// 저장소 파일은 건드리지 않는다. 실행: node review/scripts/task001b_fail_paths.mjs <스크래치 디렉토리>
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join, resolve } from 'node:path';

const scratch = resolve(process.argv[2]);
const src = resolve(import.meta.dirname, '../../packages/design-tokens');
if (scratch.startsWith(resolve(import.meta.dirname, '../..'))) throw new Error('스크래치는 저장소 밖이어야 함');

const P = (s) => `{color.primitive.${s}}`;
const CASES = {
  baseline: () => {},
  r1_sem_to_sem: (t) => { t.color.semantic.light.text.link.$value = '{color.semantic.light.primary.DEFAULT}'; },
  r1_sem_to_sem_dark: (t) => { t.color.semantic.dark.text.link.$value = '{color.semantic.dark.primary.DEFAULT}'; },
  r1_other_group: (t) => { t.color.semantic.light.text.link.$value = '{space.4}'; },
  r1_literal: (t) => { t.color.semantic.light.text.link.$value = '#123456'; },
  r1_missing_ref: (t) => { t.color.semantic.light.text.link.$value = P('blue.999'); },
  r2_cycle_two: (t) => { t.color.primitive.blue['700'].$value = P('blue.800'); t.color.primitive.blue['800'].$value = P('blue.700'); },
  r2_cycle_self: (t) => { t.color.primitive.blue['700'].$value = P('blue.700'); },
  r3_sem_dup: (t) => { t.color.semantic.light['on-primary-subtle'] = { $value: P('white') }; },
  r3_cross_group_dup: (t) => { t['color-primary'] = { $type: 'dimension', $value: '1px' }; },
  r3_prim_vs_base_dup: (t) => { t.color.primitive.space = { 4: { $value: '#000000' } }; },
  font_input_14: (t) => { t.font.input.$value.fontSize = '14px'; },
  font_input_15_9: (t) => { t.font.input.$value.fontSize = '15.9px'; },
  font_input_missing: (t) => { delete t.font.input; },
  font_input_rem: (t) => { t.font.input.$value.fontSize = '1rem'; },
  contrast_text_fail: (t) => { t.color.semantic.light.text.muted.$value = P('slate.400'); },
  // 요청 범위 밖 추가 탐색
  x_prim_alias: (t) => { t.color.primitive.blue['700'].$value = P('blue.800'); },
  x_base_ref: (t) => { t.size['control-md'].$value = '{size.tap-min}'; },
  x_ts_key_collision: (t) => { t.size.tapMin = { $value: '99px' }; },
  x_unverified_fail: (t) => { t.color.semantic.light.bg.canvas.$value = P('red.700'); },
};

const run = (dir, script) => {
  const r = spawnSync('node', [`scripts/${script}`], { cwd: dir, encoding: 'utf8' });
  const out = (r.stdout + r.stderr).trim().split('\n');
  const msg = out.find((l) => /^(Range)?Error: |이어야|기준 미달 [1-9]/.test(l)) ?? out.at(-1);
  return { code: r.status, msg: msg.trim().slice(0, 200) };
};

for (const [name, mutate] of Object.entries(CASES)) {
  const dir = join(scratch, name);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  cpSync(join(src, 'scripts'), join(dir, 'scripts'), { recursive: true });
  cpSync(join(src, 'tokens.json'), join(dir, 'tokens.json'));
  cpSync(join(src, 'package.json'), join(dir, 'package.json'));
  const file = join(dir, 'tokens.json');
  const t = JSON.parse(readFileSync(file, 'utf8'));
  mutate(t);
  writeFileSync(file, JSON.stringify(t, null, 2));
  console.log(`\n### ${name}`);
  for (const s of ['build.mjs', 'check-contrast.mjs', 'check-font-input.mjs']) {
    const { code, msg } = run(dir, s);
    console.log(`${s.padEnd(22)} exit ${code}  ${msg}`);
  }
  if (name.startsWith('x_') && existsSync(join(dir, 'tokens.css'))) {
    const css = readFileSync(join(dir, 'tokens.css'), 'utf8');
    const ts = readFileSync(join(dir, 'tokens.ts'), 'utf8');
    const hits = [...css.split('\n').filter((l) => /\{|--blue-700:|--size-tap|--size-control-md/.test(l) && !/^\S.*\{$/.test(l)).map((l) => 'css: ' + l.trim()),
      ...ts.split('\n').filter((l) => /"tapMin"|"700": "\{|"700": "#1E40AF"/.test(l)).map((l) => 'ts:  ' + l.trim())];
    console.log(hits.slice(0, 8).join('\n'));
  }
}

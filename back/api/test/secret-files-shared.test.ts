// refactor/dedup-back.md D2: readSecretFiles 는 api·jobs 에 두 벌 있다(R20 전까지). 두 쪽이 갈라지지 않게
// 공유 표(tooling/fixtures/read-secret-files.cases.json)를 양쪽 테스트에서 같은 방식으로 돌려 글자까지 같은 출력을 단언한다.
// 이 파일은 back/api/test·back/jobs/test 에 같은 내용으로 있다(앱끼리 import 금지). 한쪽만 고치지 않는다.
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { readSecretFiles } from '../src/config';

interface Case {
  name: string;
  keys: string[];
  files: Record<string, { content: string; mode: string }>;
  env: Record<string, string>;
  expect: { env: Record<string, string>; issues: string[]; warnings: string[] };
}
const { cases } = JSON.parse(
  readFileSync(new URL('../../../tooling/fixtures/read-secret-files.cases.json', import.meta.url), 'utf8'),
) as { cases: Case[] };

const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('readSecretFiles 공유 표(D2)', () => {
  it('표가 비어 있지 않다', () => expect(cases.length).toBeGreaterThanOrEqual(8));

  // Windows 는 chmod 로 group·other 권한을 만들 수 없어 권한 경고가 안 난다. Linux CI 에서는 돈다.
  const runnable = cases.filter((c) => !(process.platform === 'win32') || Object.values(c.files).every((f) => (Number.parseInt(f.mode, 8) & 0o077) === 0));
  it.each(runnable.map((c) => [c.name, c] as const))('%s', (_name, c) => {
    const dir = mkdtempSync(join(tmpdir(), 'bz-secret-shared-'));
    dirs.push(dir);
    const paths: [string, string][] = []; // [placeholder, 실제 경로] — 파일 경로가 {dir} 보다 먼저 되돌려지도록 파일부터
    for (const [name, f] of Object.entries(c.files)) {
      const p = join(dir, name);
      writeFileSync(p, f.content, { mode: 0o600 });
      chmodSync(p, Number.parseInt(f.mode, 8));
      paths.push([`{file:${name}}`, p]);
    }
    paths.push(['{dir}', dir]);
    const fill = (s: string) => paths.reduce((acc, [ph, p]) => acc.split(ph).join(p), s);
    const back = (s: string) => paths.reduce((acc, [ph, p]) => acc.split(p).join(ph), s);
    const env = Object.fromEntries(Object.entries(c.env).map(([k, v]) => [k, fill(v)]));

    const r = readSecretFiles(env, c.keys);

    expect({
      env: Object.fromEntries(Object.entries(r.env).map(([k, v]) => [k, back(String(v))])),
      issues: r.issues.map(back),
      warnings: r.warnings.map(back),
    }).toEqual(c.expect);
    expect(env).toEqual(Object.fromEntries(Object.entries(c.env).map(([k, v]) => [k, fill(v)]))); // 입력은 바꾸지 않는다
    // 비밀 내용은 오류·경고에 나오지 않는다
    for (const f of Object.values(c.files))
      if (f.content.trim()) for (const m of [...r.issues, ...r.warnings]) expect(m).not.toContain(f.content.trim());
  });
});

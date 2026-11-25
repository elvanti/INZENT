// R43★: jobs 의 접속 URL 도 BZ_*_FILE 로 받는다(api config 와 같은 규칙).
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';

const dir = mkdtempSync(join(tmpdir(), 'bz-jobs-secret-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
function secret(name: string, content: string, mode = 0o400): string {
  const p = join(dir, name);
  writeFileSync(p, content, { mode: 0o600 });
  chmodSync(p, mode);
  return p;
}
const run = (env: Record<string, string | undefined>) => {
  const warnings: string[] = [];
  try {
    return { config: loadConfig(env, { warn: (w) => warnings.push(w) }), error: '', warnings };
  } catch (e) {
    return { config: undefined, error: String(e), warnings };
  }
};

describe('jobs 비밀 파일 주입(R43)', () => {
  it('마이그레이터·jobs URL 을 파일로 받고 끝 줄바꿈을 뗀다', () => {
    const r = run({
      BZ_DB_URL_MIGRATOR_FILE: secret('mig', 'postgres://bz_migrator:pw@db/bz\n'),
      BZ_DB_URL_JOBS_FILE: secret('jobs', 'postgres://bz_jobs:pw@db/bz\r\n'),
    });
    expect(r.error).toBe('');
    expect(r.config).toMatchObject({
      BZ_DB_URL_MIGRATOR: 'postgres://bz_migrator:pw@db/bz',
      BZ_DB_URL_JOBS: 'postgres://bz_jobs:pw@db/bz',
    });
  });
  it('env 와 파일 동시 지정·없는 파일·빈 파일은 거부, 내용은 오류에 나오지 않는다', () => {
    const path = secret('dup', 'postgres://bz_jobs:SECRET-PW@db/bz');
    const dup = run({ BZ_DB_URL_JOBS: 'postgres://bz_jobs:ENV-PW@db/bz', BZ_DB_URL_JOBS_FILE: path });
    expect(dup.error).toMatch(/BZ_DB_URL_JOBS: env 와 BZ_DB_URL_JOBS_FILE 을 동시에 지정할 수 없다/);
    expect(dup.error).not.toMatch(/SECRET-PW|ENV-PW/);
    expect(run({ BZ_DB_URL_JOBS_FILE: join(dir, 'nope') }).error).toMatch(/BZ_DB_URL_JOBS_FILE: 읽을 수 없음\(ENOENT\)/);
    expect(run({ BZ_DB_URL_JOBS_FILE: secret('empty', '\n') }).error).toMatch(/BZ_DB_URL_JOBS_FILE: 빈 파일/);
    const bad = run({ BZ_DB_URL_JOBS_FILE: secret('bad', 'mysql://x:SECRET-PW@db/bz') });
    expect(bad.error).toMatch(/BZ_DB_URL_JOBS: postgres:\/\//);
    expect(bad.error).not.toContain('SECRET-PW');
  });
  // Windows 는 chmod 로 group·other 권한을 만들 수 없어 권한 경고가 안 난다. Linux CI 에서는 돈다.
  it.skipIf(process.platform === 'win32')('group·other 가 접근할 수 있는 파일은 경고만 한다', () => {
    const r = run({ BZ_DB_URL_JOBS_FILE: secret('open', 'postgres://bz_jobs@db/bz', 0o644) });
    expect(r.error).toBe('');
    expect(r.warnings).toEqual([expect.stringMatching(/BZ_DB_URL_JOBS_FILE: 권한 0644/)]);
  });
});

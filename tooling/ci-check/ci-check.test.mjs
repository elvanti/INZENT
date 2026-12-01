// CI·패키지 테스트 경로가 조용히 0건을 돌리지 않는지 검사한다(review/R10_review.md A-R2, review/R14_review.md R14-3).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import vitestConfig from '../../vitest.config.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => readFileSync(`${root}${p}`, 'utf8');

// 저장소의 실제 파일(추적 + 미추적, .gitignore 제외)
const repoFiles = spawnSync('git', ['ls-files', '-co', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .stdout.split('\n')
  .filter((f) => f && existsSync(`${root}${f}`));

/** vitest.config 에서 쓰는 glob(*, **, {a,b})만 지원하는 변환기 */
export function globToRegExp(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*';
      i += glob[i + 2] === '/' ? 2 : 1;
    } else if (c === '*') re += '[^/]*';
    else if (c === '{') re += '(?:';
    else if (c === '}') re += ')';
    else if (c === ',') re += '|';
    else re += c.replace(/[.+?^$()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${re}$`);
}

/** package.json 의 test 스크립트에서 `vitest run --root ../.. <경로>` 의 경로 인자들 */
export function vitestPathArgs(script) {
  const m = /vitest run --root \.\.\/\.\.\s+(.*)$/.exec(script);
  return m ? m[1].split(/\s+/).filter((a) => a && !a.startsWith('--')) : null;
}

/** ci.yml 의 `vitest run` 줄마다 경로 필터(옵션 제외) */
export function ciVitestFilters(yml) {
  return yml
    .split('\n')
    .filter((l) => /vitest run /.test(l))
    .flatMap((l) =>
      l
        .split('vitest run ')[1]
        .split(/\s+/)
        .filter((a) => a && !a.startsWith('--')),
    );
}

/** vitest include 에 걸리고 exclude 에 안 걸리는 테스트 파일 */
export function includedTestFiles(files, { include, exclude }) {
  const inc = include.map(globToRegExp);
  const exc = exclude.filter((g) => g.includes('.old')).map(globToRegExp);
  return files.filter((f) => inc.some((r) => r.test(f)) && !exc.some((r) => r.test(f)));
}

/** 부분 문자열 필터: 파일 경로가 필터를 포함하면 걸린다(vitest 필터 의미) */
export const coveredBy = (file, filters) => filters.some((flt) => file.includes(flt));

describe('패키지 test 스크립트 경로 (A-R2)', () => {
  const pkgs = repoFiles.filter((f) => /^(front|back|packages)\/[^/]+\/package\.json$/.test(f));

  it('워크스페이스 package.json 을 찾는다', () => {
    expect(pkgs.length).toBeGreaterThanOrEqual(8);
  });

  it.each(pkgs)('%s 의 vitest 경로 인자는 자기 디렉터리를 가리키고 테스트가 1개 이상 있다', (pkg) => {
    const dir = pkg.replace(/package\.json$/, '');
    const script = JSON.parse(read(pkg)).scripts?.test;
    if (script === undefined || !script.includes('vitest')) return;
    const args = vitestPathArgs(script);
    expect(args, `${pkg} test 스크립트가 'vitest run --root ../.. <경로>' 형식이 아니다`).not.toBeNull();
    expect(args.length).toBeGreaterThan(0);
    for (const a of args) {
      expect(a === dir || a.startsWith(dir), `${pkg}: 경로 인자 ${a} 가 ${dir} 를 가리키지 않는다`).toBe(true);
      expect(existsSync(`${root}${a}`), `${pkg}: ${a} 가 없다`).toBe(true);
      const tests = includedTestFiles(repoFiles, vitestConfig.test).filter((f) => f.startsWith(a));
      expect(tests.length, `${pkg}: ${a} 에 vitest 가 돌릴 테스트가 없다`).toBeGreaterThan(0);
    }
  });

  it('검사 함수: 오타 경로와 다른 패키지 경로를 구분한다', () => {
    expect(vitestPathArgs('vitest run --root ../.. back/db/')).toEqual(['back/db/']);
    expect(vitestPathArgs('tsc -b')).toBeNull();
    expect('back/dbb/'.startsWith('back/db/')).toBe(false);
  });
});

describe('CI vitest 필터가 include 전체를 덮는다 (R14-3)', () => {
  const filters = ciVitestFilters(read('.github/workflows/ci.yml'));
  const tests = includedTestFiles(repoFiles, vitestConfig.test);

  it('필터와 대상 테스트가 있다', () => {
    expect(filters.length).toBeGreaterThan(0);
    expect(tests.length).toBeGreaterThan(0);
  });

  it('vitest include 대상 테스트 파일은 모두 어떤 CI 필터에 걸린다', () => {
    const missed = tests.filter((f) => !coveredBy(f, filters));
    expect(missed, `CI 에서 안 도는 테스트 파일: ${missed.join(', ')}`).toEqual([]);
  });

  it('검사 함수: 필터 밖 파일은 걸리지 않는다', () => {
    expect(coveredBy('back/x/test/a.test.ts', ['back/', 'packages/'])).toBe(true);
    expect(coveredBy('docs/x/test/a.test.ts', ['back/', 'packages/'])).toBe(false);
    expect(ciVitestFilters('      - run: pnpm exec vitest run front/ --x=1\n')).toEqual(['front/']);
  });
});

// TASK-050 시드 검증 CLI: 저장소 data/ 전체를 읽어 packages/shared seed 검증기에 넣는다. 문제가 1건이라도 있으면 실패한다.
// pnpm test(=CI)에 포함되고, 단독 실행은:  npx vitest run tooling/seed-validate
// 규칙 자체의 단위 테스트는 packages/shared/test/seed-data.test.ts.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isSeedJsonPath, validateSeedFiles } from '../../packages/shared/src/seed/index.ts';

const DATA = fileURLToPath(new URL('../../data', import.meta.url));

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files = walk(DATA)
  .filter((p) => p.endsWith('.json'))
  // .old 표식(참조 전용, ARCHITECTURE.md §9: 디렉터리 `x.old/`, 파일 `v1.old.json`)은 시드가 아니다
  .filter((p) => !/(^|\/)[^/]*\.old(\/|\.[^/]*$|$)/.test(relative(DATA, p).split(sep).join('/')))
  .map((p) => ({ path: relative(DATA, p).split(sep).join('/'), data: JSON.parse(readFileSync(p, 'utf8')) }));

describe('저장소 data/ 시드', () => {
  it('모든 시드 JSON이 형식·경로·교차 참조 검사를 통과한다', () => {
    expect(files.length).toBeGreaterThan(0);
    const { issues, data } = validateSeedFiles(files);
    // 실패 시 경로별로 읽기 쉽게
    expect(issues.map((i) => `${i.path}: ${i.message}`)).toEqual([]);
    expect(data.templates.length).toBe(files.filter((f) => f.path.startsWith('claim-templates/')).length);
  });

  it('data/ 아래 JSON은 모두 알려진 시드 경로에 있다(경로 오타로 검사에서 빠지는 파일 방지)', () => {
    expect(files.filter((f) => !isSeedJsonPath(f.path)).map((f) => f.path)).toEqual([]);
  });
});

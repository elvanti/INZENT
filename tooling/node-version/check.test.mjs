import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkNodeVersions } from './check.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (p) => readFileSync(`${root}${p}`, 'utf8');
const real = () => ({
  nvmrc: read('.nvmrc'),
  engines: JSON.parse(read('package.json')).engines.node,
  // back/Dockerfile 은 아직 없을 수 있다 — 있으면 검사한다
  dockerfiles: Object.fromEntries(
    ['front/Dockerfile', 'back/Dockerfile'].filter((p) => existsSync(`${root}${p}`)).map((p) => [p, read(p)]),
  ),
  ci: read('.github/workflows/ci.yml'),
});

describe('Node 버전 단일 원천 (D5)', () => {
  it('실제 저장소: .nvmrc·Dockerfile·engines·CI 가 일치한다', () => {
    const v = real();
    expect(Object.keys(v.dockerfiles)).toContain('front/Dockerfile');
    expect(checkNodeVersions(v)).toEqual([]);
  });
  it('Dockerfile 태그가 어긋나면 실패', () => {
    const v = real();
    v.dockerfiles['front/Dockerfile'] = v.dockerfiles['front/Dockerfile'].replace(/node:\d+\.\d+\.\d+/, 'node:22.0.1');
    expect(checkNodeVersions(v).join('\n')).toMatch(/node 태그 22\.0\.1/);
  });
  it('ARG NODE_IMAGE=node:<태그>@sha256 형식(back/Dockerfile)도 검사한다', () => {
    const v = real();
    const arg = (t) => `ARG NODE_IMAGE=node:${t}-bookworm-slim@sha256:abc\nFROM \${NODE_IMAGE} AS x\n`;
    expect(checkNodeVersions({ ...v, dockerfiles: { 'back/Dockerfile': arg(v.nvmrc.trim()) } })).toEqual([]);
    expect(checkNodeVersions({ ...v, dockerfiles: { 'back/Dockerfile': arg('22.23.3') } }).join()).toMatch(/22\.23\.3/);
  });
  it('.nvmrc 가 major 만이면 실패', () => {
    expect(checkNodeVersions({ ...real(), nvmrc: '22\n' }).join('\n')).toMatch(/정확한 버전/);
  });
  it('.nvmrc 가 engines 보다 낮으면 실패', () => {
    const v = real();
    v.nvmrc = '22.10.0';
    expect(checkNodeVersions(v).join('\n')).toMatch(/engines/);
    // 패치 단위 하한도 본다
    expect(checkNodeVersions({ ...real(), nvmrc: '22.18.0', engines: '>=22.18.1' }).join('\n')).toMatch(/engines/);
    expect(
      checkNodeVersions({ ...real(), nvmrc: '22.18.1', engines: '>=22.18.1' }).filter((i) => i.includes('engines')),
    ).toEqual([]);
  });
  it('CI 가 node-version 을 직접 적으면 실패', () => {
    const v = real();
    v.ci = v.ci.replace('node-version-file: .nvmrc', 'node-version: 22');
    expect(checkNodeVersions(v).length).toBeGreaterThan(0);
  });
});

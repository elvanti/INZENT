import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkDist, checkPolicy } from './check.mjs';

// TASK-097 done_when: 외부 오리진 참조 1건을 넣으면 실패, CSP는 script-src 'self' 수준이며 unsafe-inline·unsafe-eval 없음
const POLICY = JSON.parse(readFileSync(new URL('../../front/web/security-headers.json', import.meta.url), 'utf8'))[
  'Content-Security-Policy'
];
const dirs = [];
function dist(files) {
  const d = mkdtempSync(join(tmpdir(), 'csp-'));
  dirs.push(d);
  mkdirSync(join(d, 'assets'));
  const base = {
    'index.html':
      '<html><head><script type="module" src="/assets/a.js"></script><link rel="stylesheet" href="/assets/a.css"></head><body></body></html>',
    'assets/a.js':
      'const ns="http://www.w3.org/2000/svg";console.log("see https://react.dev/errors/1");console.warn("load a polyfill such as https://github.com/ungap/url-search-params.");console.warn("https://github.com/ashtuchkin/iconv-lite/wiki/Use-Buffers-when-decoding");fetch("/v1/me")',
    'assets/a.css': '.x{background:url(/icon.svg)}',
  };
  for (const [p, t] of Object.entries({ ...base, ...files })) writeFileSync(join(d, p), t);
  return d;
}
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('CSP 정책', () => {
  it('저장소 정책은 통과', () => expect(checkPolicy(POLICY)).toEqual([]));
  it.each([
    ["script-src 'self' 'unsafe-inline'", /script-src/],
    ["script-src 'self' 'unsafe-eval'", /script-src/],
    ["script-src 'self' https://cdn.example.com", /script-src/],
    ["connect-src 'self' https://*.example.com", /connect-src/],
  ])('%s → 실패', (bad, re) => {
    const name = bad.split(' ')[0];
    const csp = POLICY.split(';')
      .map((d) => (d.trim().startsWith(`${name} `) ? bad : d))
      .join(';');
    expect(checkPolicy(csp).join('\n')).toMatch(re);
  });
  it('object-src·frame-ancestors가 없으면 실패', () => {
    expect(
      checkPolicy("default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'").join('\n'),
    ).toMatch(/object-src[\s\S]*frame-ancestors/);
  });
});

describe('빌드 산출물', () => {
  it('정상 산출물은 통과(허용 목록 문자열 포함)', () => expect(checkDist(dist({}))).toEqual([]));
  it.each([
    [
      '외부 스크립트',
      { 'index.html': '<html><head><script src="https://cdn.example.com/x.js"></script></head></html>' },
      /외부 참조/,
    ],
    [
      '프로토콜 생략 외부',
      { 'index.html': '<html><head><link rel="stylesheet" href="//fonts.example.com/a.css"></head></html>' },
      /외부 참조/,
    ],
    ['인라인 스크립트', { 'index.html': '<html><head><script>alert(1)</script></head></html>' }, /인라인 스크립트/],
    ['인라인 이벤트', { 'index.html': '<html><body><img src="/a.png" onerror="x()"></body></html>' }, /인라인 이벤트/],
    // 정확 일치 항목은 같은 호스트의 다른 경로를 허용하지 않는다
    [
      'iconv-lite wiki 밖의 다른 저장소 경로',
      { 'assets/a.js': 'x("https://github.com/ashtuchkin/other/wiki/x")' },
      /외부 URL/,
    ],
    ['허용 정확 일치 옆 경로', { 'assets/a.js': 'x("https://github.com/ungap/other")' }, /외부 URL/],
    [
      '허용 정확 일치 뒤에 경로를 더 붙임',
      { 'assets/a.js': 'x("https://github.com/ungap/url-search-params.evil/x")' },
      /외부 URL/,
    ],
    ['분석 SDK URL', { 'assets/a.js': 'loadScript("https://www.googletagmanager.com/gtag/js?id=G-1")' }, /외부 URL/],
    ['CSS 외부 글꼴', { 'assets/a.css': '@font-face{src:url(https://fonts.gstatic.com/x.woff2)}' }, /CSS 외부 url/],
    ['CSS 외부 import', { 'assets/a.css': '@import "https://fonts.googleapis.com/css2";' }, /CSS 외부 @import/],
    [
      'manifest 외부 아이콘',
      { 'manifest.webmanifest': '{"icons":[{"src":"https://img.example.com/i.png"}]}' },
      /외부 URL/,
    ],
  ])('%s → 실패', (_n, files, re) => {
    expect(checkDist(dist(files)).join('\n')).toMatch(re);
  });
});

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkDist, checkPolicy, checkPortalData, checkSnapshot, PORTAL_SNAPSHOT_ISSUES } from './check.mjs';

// TASK-097 done_when: 외부 오리진 참조 1건을 넣으면 실패, CSP는 script-src 'self' 수준이며 unsafe-inline·unsafe-eval 없음
const POLICY = JSON.parse(readFileSync(new URL('../../front/web/security-headers.json', import.meta.url), 'utf8'))[
  'Content-Security-Policy'
];
const dirs = [];
function dist(files) {
  const d = mkdtempSync(join(tmpdir(), 'csp-'));
  dirs.push(d);
  mkdirSync(join(d, 'assets'));
  mkdirSync(join(d, 'vendor', 'kakao'), { recursive: true });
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
    // 카카오톡 공유는 정확히 두 곳만(2026-12-15): 다른 카카오 도메인·다른 폼 대상은 실패
    ["connect-src 'self' https://kauth.kakao.com", /connect-src/],
    ["form-action 'self' https://example.com", /form-action/],
  ])('%s → 실패', (bad, re) => {
    const name = bad.split(' ')[0];
    const csp = POLICY.split(';')
      .map((d) => (d.trim().startsWith(`${name} `) ? bad : d))
      .join(';');
    expect(checkPolicy(csp).join('\n')).toMatch(re);
  });
  it('같은 지시어가 두 번이면 실패(브라우저는 첫 번째를 쓴다), script-src-elem 이 다른 출처를 열면 실패', () => {
    expect(checkPolicy(`script-src https://cdn.example.com; ${POLICY}`).join('\n')).toMatch(
      /script-src: 지시어가 두 번/,
    );
    expect(checkPolicy(`${POLICY}; script-src-elem https://cdn.example.com`).join('\n')).toMatch(/script-src-elem/);
    expect(checkPolicy(`${POLICY}; script-src-elem 'self'`)).toEqual([]);
  });
  it('object-src·frame-ancestors가 없으면 실패', () => {
    expect(
      checkPolicy("default-src 'none'; script-src 'self'; connect-src 'self'; base-uri 'none'").join('\n'),
    ).toMatch(/object-src[\s\S]*frame-ancestors/);
  });
});

describe('빌드 산출물', () => {
  it('카카오 SDK 주소 문자열은 받아 둔 SDK 파일에서만 통과', () => {
    expect(checkDist(dist({ 'vendor/kakao/kakao-2.8.5.min.js': 'x("https://kauth.kakao.com")' }))).toEqual([]);
    expect(checkDist(dist({ 'assets/a.js': 'x("https://kauth.kakao.com")' })).join('\n')).toMatch(/외부 URL/);
  });
  it('포털 데이터의 정확한 URL은 링크 전용으로 통과', () =>
    expect(checkDist(dist({ 'assets/a.js': 'x("https://www.klia.or.kr/")' }))).toEqual([]));
  it('pdf.worker의 정확한 XML 네임스페이스는 통과', () =>
    expect(checkDist(dist({ 'assets/pdf.worker.min-AbC1.mjs': 'x("http://ns.adobe.com/xdp/")' }))).toEqual([]));
  it('정상 산출물은 통과(허용 목록 문자열 포함)', () => expect(checkDist(dist({}))).toEqual([]));
  it('React Flow 주소 문자열은 조직도 청크에서만, 정확한 문자열만 허용', () => {
    const rf = 'x("https://reactflow.dev");y("https://reactflow.dev?utm_source=attribution")';
    expect(checkDist(dist({ 'assets/OrgGraph-AbC1.js': rf }))).toEqual([]);
    expect(checkDist(dist({ 'assets/other-AbC1.js': 'x("https://reactflow.dev")' })).join()).toMatch(/reactflow\.dev/);
    expect(checkDist(dist({ 'assets/OrgGraph-AbC1.js': 'x("https://reactflow.dev/pro")' })).join()).toMatch(
      /reactflow\.dev\/pro/,
    );
  });
  it('정규식 리터럴 속 // 는 주소가 아니다', () =>
    expect(checkDist(dist({ 'assets/a.js': 'return/^https?:\\/\\//i.test(e)' }))).toEqual([]));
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
    ['포털 데이터에 없는 보험사 URL', { 'assets/a.js': 'x("https://www.not-in-portal-data.co.kr/")' }, /외부 URL/],
    ['포털 허용 URL 뒤에 경로를 더 붙임', { 'assets/a.js': 'x("https://www.klia.or.kr/evil")' }, /외부 URL/],
    ['허용 정확 일치 옆 경로', { 'assets/a.js': 'x("https://github.com/ungap/other")' }, /외부 URL/],
    [
      '허용 정확 일치 뒤에 경로를 더 붙임',
      { 'assets/a.js': 'x("https://github.com/ungap/url-search-params.evil/x")' },
      /외부 URL/,
    ],
    [
      'pdf.worker의 목록 밖 ns.adobe.com 경로',
      { 'assets/pdf.worker.min-AbC1.mjs': 'x("http://ns.adobe.com/evil/")' },
      /외부 URL/,
    ],
    ['pdf 허용 URL이 다른 파일에 있으면', { 'assets/a.js': 'x("http://ns.adobe.com/xdp/")' }, /외부 URL/],
    ['IP 리터럴 URL', { 'assets/a.js': 'fetch("https://192.0.2.1/x")' }, /외부 URL/],
    ['대문자 스킴 URL', { 'assets/a.js': 'fetch("HTTPS://evil.example/x")' }, /외부 URL/],
    ['사용자 정보가 붙은 URL', { 'assets/a.js': 'fetch("https://user@evil.example/x")' }, /외부 URL/],
    ['네트워크 경로 URL', { 'assets/a.js': 'fetch("//cdn.example.com/x")' }, /외부 URL/],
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

describe('포털 링크 스냅샷', () => {
  const snap = { urls: ['http://a.kr/', 'https://b.kr/'], httpException: ['http://a.kr/'] };
  it('저장소 data.ts 와 스냅샷은 일치', () => expect(PORTAL_SNAPSHOT_ISSUES).toEqual([]));
  it('data.ts 에 스냅샷에 없는 URL이 생기면 실패', () =>
    expect(checkPortalData(`L('x','https://new.kr/')`, snap).join()).toMatch(/스냅샷에 없음/));
  it('javascript:·data: URL은 실패', () => {
    expect(checkSnapshot({ urls: ['javascript:alert(1)'], httpException: [] }).join()).toMatch(/금지 스킴/);
    expect(checkSnapshot({ urls: ['data:text/html,x'], httpException: [] }).join()).toMatch(/금지 스킴/);
  });
  it('자격 증명 포함·http 예외 표시 없음은 실패, 표시가 있으면 통과', () => {
    expect(checkSnapshot({ urls: ['https://u:p@x.kr/'], httpException: [] }).join()).toMatch(/자격 증명/);
    expect(checkSnapshot({ urls: ['http://a.kr/'], httpException: [] }).join()).toMatch(/http 예외/);
    expect(checkSnapshot(snap)).toEqual([]);
  });
});

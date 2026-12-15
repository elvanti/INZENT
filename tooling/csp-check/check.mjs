// TASK-097: 엄격 CSP + 서드파티 0 검사. 사용: node tooling/csp-check/check.mjs <dist 폴더> <security-headers.json>
// 1) 정책: script-src는 'self'만(unsafe-inline·unsafe-eval·외부 출처·와일드카드 금지), object-src 'none', base-uri, frame-ancestors 'none',
//    default-src 'none', connect-src는 'self'와 배포 자리표시자 {API_ORIGIN}만.
// 2) 산출물 전수: HTML의 인라인 스크립트·외부 src/href, CSS의 외부 url()/@import, JS·manifest의 절대 URL 문자열.
//    JS 안의 절대 URL은 '가져오지 않는 문자열'(오류 안내 링크·XML 네임스페이스 등)만 허용 목록(이유 포함)으로 통과시킨다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { API_ORIGIN_PLACEHOLDER } from './api-origin.mjs';

/** 번들 안에 문자열로만 들어 있는 URL(요청하지 않음). 새로 생기면 이유와 함께 여기에 추가 — 리뷰 대상 */
export const ALLOWED_URL_STRINGS = [
  { prefix: 'http://www.w3.org/', why: 'SVG·XML 네임스페이스 식별자' },
  { prefix: 'http://json-schema.org/', why: 'zod JSON Schema $schema 식별자' },
  { prefix: 'https://json-schema.org/', why: 'zod JSON Schema $schema 식별자' },
  { prefix: 'https://react.dev/errors', why: 'React 운영 오류 안내 링크 문자열' },
  { prefix: 'https://reactrouter.com/', why: 'React Router 오류 안내 문자열' },
  { prefix: 'https://github.com/Hopding/pdf-lib', why: 'pdf-lib Producer 기본 문자열(우리 결정적 메타로 덮어씀)' },
  { prefix: 'https://bit.ly/wb-precache', why: 'Workbox 경고 문구' },
  { prefix: 'https://redux.js.org/Errors', why: 'Redux 운영 오류 안내 링크 문자열(R47)' },
  { prefix: 'https://redux-toolkit.js.org/Errors', why: 'Redux Toolkit 운영 오류 안내 링크 문자열(R47)' },
  { exact: 'https://bit.ly/3cXEKWf', why: 'Immer(RTK 의존) 운영 오류 안내 문구(R47)' },
  { exact: 'http://localhost', why: 'React Router가 상대 URL 해석용 기준으로 쓰는 값' },
  {
    exact: 'https://github.com/ungap/url-search-params',
    why: 'React Router useSearchParams 미지원 브라우저 안내 문구(요청 안 함, D-053 T1-3)',
  },
  {
    prefix: 'https://github.com/ashtuchkin/iconv-lite/wiki/',
    why: 'iconv-lite(fontkit→restructure 의존) 경고 문구 — 요청 안 함. PDF 지연 청크에만 있고 초기 번들에는 없다(D-053 T2-4)',
  },
  {
    exact: 'https://github.com/date-fns/date-fns/blob/master/docs/unicodeTokens.md',
    why: 'date-fns 형식 토큰 오류 안내 문구 — 요청 안 함(UX-11 DatePicker 의존)',
  },
];

// React Flow(조직도 그래프, 지연 청크)의 저작자 표시 링크·오류 안내 문서 주소. 표시는 proOptions.hideAttribution 으로 끄고 요청하지 않는다.
// 조직도 청크(assets/OrgGraph-*)에서만 허용한다.
ALLOWED_URL_STRINGS.push(
  ...['https://reactflow.dev', 'https://reactflow.dev?utm_source=attribution'].map((exact) => ({
    exact,
    file: /^assets\/OrgGraph-[\w-]+\.js$/,
    why: 'React Flow 저작자 표시·오류 안내 문자열(표시 끔, 요청 안 함)',
  })),
);

// pdf.js(심평원 PDF 자동 해제, 지연 청크)의 문자열 URL. 전부 XML 네임스페이스 식별자·라이선스 주석·URL 해석용 기준값이며 요청하지 않는다.
// 와일드카드 없이 실제 산출물에서 나온 정확한 문자열만, pdf 청크·worker 파일(assets/pdf*)에서만 허용한다. 다른 파일이나 목록 밖 경로는 계속 실패.
const PDF_FILE = /^assets\/pdf(?:\.worker\.min)?-[\w-]+\.m?js$/;
const PDFJS_URLS = [
  ...['xdp/', 'xdp/pdf/', 'xfdf/', 'xmpmeta/'].map((p) => `http://ns.adobe.com/${p}`),
  ...[
    'xci',
    'xdc',
    'xfa-connection-set',
    'xfa-data',
    'xfa-data/1.0',
    'xfa-form',
    'xfa-locale-set',
    'xfa-source-set',
    'xfa-template',
  ].map((p) => `http://www.xfa.org/schema/${p}/`),
  'http://www.apache.org/licenses/LICENSE-2.0',
  'https://github.com/zloirock/core-js',
  'https://github.com/zloirock/core-js/blob/v3.51.0/LICENSE',
  'http://example.com',
  'https://foo.bar',
];
ALLOWED_URL_STRINGS.push(
  ...PDFJS_URLS.map((exact) => ({
    exact,
    file: PDF_FILE,
    why: 'pdf.js 네임스페이스·라이선스·기준 URL 문자열(요청 안 함)',
  })),
);

// 카카오톡 공유(2026-12-15 사용자 결정): SDK 는 받아 둔 사본(public/vendor/kakao)을 같은 출처에서 읽는다(script-src 'self' 그대로).
// SDK 가 나가는 곳은 휴대폰 템플릿 확인(XHR)과 PC 공유 팝업(폼 POST) 두 곳뿐이라 CSP 는 그 둘만 연다.
// SDK 파일 안의 다른 주소(로그인·인증·라이선스 등)는 부르지 않는 문자열이다 — 그 파일에서만, 실제 산출물에서 나온 정확한 값만 허용한다.
export const KAKAO_CONNECT = 'https://kapi.kakao.com';
export const KAKAO_FORM = 'https://sharer.kakao.com';
const KAKAO_SDK_FILE = /^vendor\/kakao\/kakao-2\.8\.5\.min\.js$/;
ALLOWED_URL_STRINGS.push(
  ...[
    'http://www.kakaocorp.com',
    'https://accounts.kakao.com',
    'https://apps.kakao.com',
    'https://cert-sign-fe.kakao.com',
    'https://developers.kakao.com',
    'https://friend-picker.kakao.com',
    'https://github.com/brix/crypto-js',
    'https://github.com/html5crew/ua_parser',
    'https://github.com/kakao/web2app',
    'https://github.com/lodash/lodash',
    'https://github.com/stefanpenner/es6-promise',
    'https://itunes.apple.com/app/id',
    'https://kakaonavi.kakao.com/launch/index.do',
    'https://kapi.kakao.com',
    'https://kauth.kakao.com',
    'https://ocert.kakao.com',
    'https://openjsf.org/',
    'https://pf.kakao.com',
    'https://sharer.kakao.com',
    'https://talk-apps.kakao.com',
    'https://www.apache.org/licenses/LICENSE-2.0',
  ].map((exact) => ({
    exact,
    file: KAKAO_SDK_FILE,
    why: '카카오 SDK 사본 안의 주소 문자열(공유 두 곳 밖은 부르지 않음)',
  })),
);

// 보험사 포털·협회 공시실 링크는 link-allowlist.snapshot.json(정렬된 정확한 URL 목록)에 있는 것만 '링크 전용'으로 허용한다.
// data.ts(packages/shared/src/insurer-portal/data.ts)에 새 URL이 생기면 스냅샷을 일부러 갱신해야 통과한다(리뷰 대상).
// 사용자가 눌러 새 탭(target=_blank, rel=noopener noreferrer)으로 열 뿐 앱이 요청하지 않으므로, 이 허용은 CSP 헤더
// (connect-src·script-src 등)를 바꾸지 않고 checkPolicy 검사도 그대로다. 와일드카드 도메인 허용은 없다.
// 스냅샷 조건: 자격 증명(user@) 없음, javascript:·data: 아님. http:// 는 httpException 목록에 따로 두고 경고로만 출력한다.
const SNAPSHOT = new URL('./link-allowlist.snapshot.json', import.meta.url);
const PORTAL_DATA = fileURLToPath(new URL('../../packages/shared/src/insurer-portal/data.ts', import.meta.url));

export function portalUrlsInData(text) {
  return [...new Set([...text.matchAll(/['"`](https?:\/\/[^\s'"`]+)['"`]/g)].map((m) => m[1]))].sort();
}

/** 스냅샷 자체의 조건 검사 → 문제 목록(실패) */
export function checkSnapshot(snap) {
  const issues = [];
  for (const u of snap.urls) {
    if (/^(javascript|data):/i.test(u)) issues.push(`스냅샷: 금지 스킴 ${u}`);
    else if (!/^https?:\/\//i.test(u)) issues.push(`스냅샷: http(s) 아님 ${u}`);
    else if (/^https?:\/\/[^/]*@/i.test(u)) issues.push(`스냅샷: 자격 증명 포함 ${u}`);
    if (u.startsWith('http://') && !snap.httpException.includes(u)) issues.push(`스냅샷: http 예외 표시 없음 ${u}`);
  }
  return issues;
}

/** data.ts 의 URL 이 스냅샷과 같은지(새 URL·사라진 URL 모두 실패) */
export function checkPortalData(dataText, snap) {
  const data = portalUrlsInData(dataText);
  const issues = [];
  for (const u of data)
    if (!snap.urls.includes(u)) issues.push(`포털 URL이 스냅샷에 없음(의도한 추가면 스냅샷 갱신): ${u}`);
  for (const u of snap.urls) if (!data.includes(u)) issues.push(`스냅샷에만 있는 URL(제거 반영 필요): ${u}`);
  return issues;
}

const snapshot = JSON.parse(readFileSync(SNAPSHOT, 'utf8'));
export const PORTAL_SNAPSHOT_ISSUES = [
  ...checkSnapshot(snapshot),
  ...checkPortalData(readFileSync(PORTAL_DATA, 'utf8'), snapshot),
];
export const PORTAL_HTTP_WARNINGS = snapshot.httpException;
ALLOWED_URL_STRINGS.push(...snapshot.urls.map((exact) => ({ exact, why: '보험사 포털 링크 전용(요청 안 함)' })));

// 호스트: 도메인 이름, IPv4·IPv6 리터럴. 앞: https?: 또는 따옴표·괄호 등 뒤의 네트워크 경로(//host — \b 로는 "//cdn… 을 놓쳤다).
// 역슬래시 뒤의 // 는 정규식 리터럴(/^https?:\/\//i)이라 주소가 아니다. 스킴은 대소문자를 가리지 않는다(HTTPS://)
const URL_RE =
  /(?:\bhttps?:|(?<![\w:/\\]))\/\/(?:[^\s/@"'`<>\\]*@)?(?:[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}|\d{1,3}(?:\.\d{1,3}){3}|\[[0-9A-Fa-f:]+\])[^\s"'`)<>\\]*|\bhttps?:\/\/localhost[^\s"'`)<>\\]*/gi;

export function checkPolicy(csp) {
  const issues = [];
  const list = csp
    .split(';')
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => {
      const [name, ...vals] = d.split(/\s+/);
      return [name.toLowerCase(), vals];
    });
  // 같은 지시어가 두 번이면 브라우저는 첫 번째를 쓰는데 Map 은 마지막을 남긴다 — 검사와 실제가 어긋나므로 거부
  const seen = new Set();
  for (const [name] of list) {
    if (seen.has(name)) issues.push(`CSP ${name}: 지시어가 두 번 있다`);
    seen.add(name);
  }
  const dirs = new Map(list);
  // script-src-elem·-attr 는 해당 스크립트에 대해 script-src 를 대신한다 — 있으면 같은 규칙('self'만)
  for (const name of ['script-src-elem', 'script-src-attr'])
    if (dirs.has(name) && dirs.get(name).join(' ') !== "'self'")
      issues.push(`CSP ${name}: script-src 를 대신하므로 'self'만 허용`);
  const need = (name, ok, msg) => {
    if (!dirs.has(name) || !ok(dirs.get(name))) issues.push(`CSP ${name}: ${msg}`);
  };
  need('default-src', (v) => v.length === 1 && v[0] === "'none'", "'none'이어야 한다");
  need(
    'script-src',
    (v) => v.length === 1 && v[0] === "'self'",
    "'self'만 허용(unsafe-inline·unsafe-eval·외부 출처 금지)",
  );
  need('object-src', (v) => v.join(' ') === "'none'", "'none'이어야 한다");
  need('base-uri', (v) => ["'none'", "'self'"].includes(v.join(' ')), "'none' 또는 'self'");
  need('frame-ancestors', (v) => v.join(' ') === "'none'", "'none'이어야 한다(클릭재킹)");
  need(
    'connect-src',
    (v) => v.every((x) => x === "'self'" || x === API_ORIGIN_PLACEHOLDER || x === KAKAO_CONNECT),
    `'self'와 {API_ORIGIN}, 카카오톡 공유 ${KAKAO_CONNECT}만`,
  );
  need(
    'form-action',
    (v) => v.every((x) => x === "'self'" || x === KAKAO_FORM),
    `'self'와 카카오톡 공유 ${KAKAO_FORM}만`,
  );
  for (const [name, vals] of dirs)
    for (const v of vals)
      if (
        /unsafe-(inline|eval|hashes)|wasm-unsafe-eval/.test(v) ||
        v === '*' ||
        /^https?:\*?$/.test(v) ||
        v.includes('*.')
      )
        issues.push(`CSP ${name}: 허용하지 않는 값 ${v}`);
  return issues;
}

const walk = (d) =>
  readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
// 문장 안의 URL 은 끝의 마침표·쉼표 등이 함께 잡힌다(예: "…such as https://github.com/ungap/url-search-params."). 대조할 때만 뗀다
const allowed = (raw, rel) => {
  const u = raw.replace(/[.,;:!?]+$/, '');
  return ALLOWED_URL_STRINGS.some((a) =>
    a.file && !a.file.test(rel) ? false : a.exact ? u === a.exact || u === `${a.exact}/` : u.startsWith(a.prefix),
  );
};
const external = (ref) => /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(ref.trim());

export function checkDist(dist) {
  const issues = [];
  for (const file of walk(dist)) {
    const rel = relative(dist, file).split(sep).join('/'); // 허용 규칙(PDF_FILE 등)은 / 기준이라 Windows 경로 구분자를 맞춘다
    const ext = extname(file);
    if (!['.html', '.js', '.mjs', '.css', '.webmanifest', '.json', '.svg'].includes(ext)) continue;
    const text = readFileSync(file, 'utf8');
    if (ext === '.html') {
      for (const m of text.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
        if (!/\bsrc=/.test(m[1])) issues.push(`${rel}: 인라인 스크립트(CSP script-src 'self' 위반)`);
        if (m[2].trim()) issues.push(`${rel}: script 태그 안에 코드`);
      }
      for (const m of text.matchAll(/\b(?:src|href|action|poster|data)\s*=\s*["']([^"']+)["']/gi))
        if (external(m[1])) issues.push(`${rel}: 외부 참조 ${m[1]}`);
      if (/\son[a-z]+\s*=/i.test(text)) issues.push(`${rel}: 인라인 이벤트 핸들러 속성`);
      continue;
    }
    if (ext === '.css') {
      for (const m of text.matchAll(/url\(\s*["']?([^"')]+)["']?\s*\)/gi))
        if (external(m[1])) issues.push(`${rel}: CSS 외부 url ${m[1]}`);
      for (const m of text.matchAll(/@import\s+(?:url\()?["']?([^"');]+)/gi))
        if (external(m[1])) issues.push(`${rel}: CSS 외부 @import ${m[1]}`);
      continue;
    }
    for (const m of text.matchAll(URL_RE)) {
      const u = m[0].startsWith('//') ? `https:${m[0]}` : m[0];
      if (!allowed(u, rel)) issues.push(`${rel}: 외부 URL ${u.slice(0, 120)}`);
    }
  }
  return issues;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [dist, headersFile] = process.argv.slice(2);
  if (!dist || !headersFile) {
    console.error('사용: node tooling/csp-check/check.mjs <dist> <security-headers.json>');
    process.exit(2);
  }
  const headers = JSON.parse(readFileSync(headersFile, 'utf8'));
  const issues = [
    ...checkPolicy(headers['Content-Security-Policy'] ?? ''),
    ...PORTAL_SNAPSHOT_ISSUES,
    ...checkDist(dist),
  ];
  for (const u of PORTAL_HTTP_WARNINGS) console.warn(`경고: http:// 포털 링크(https 지원 확인 필요): ${u}`);
  if (issues.length) {
    console.error(`CSP·서드파티 검사 실패 ${issues.length}건:\n- ${issues.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`CSP·서드파티 검사 통과: ${walk(dist).length}개 파일`);
}

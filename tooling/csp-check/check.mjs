// TASK-097: 엄격 CSP + 서드파티 0 검사. 사용: node tooling/csp-check/check.mjs <dist 폴더> <security-headers.json>
// 1) 정책: script-src는 'self'만(unsafe-inline·unsafe-eval·외부 출처·와일드카드 금지), object-src 'none', base-uri, frame-ancestors 'none',
//    default-src 'none', connect-src는 'self'와 배포 자리표시자 {API_ORIGIN}만.
// 2) 산출물 전수: HTML의 인라인 스크립트·외부 src/href, CSS의 외부 url()/@import, JS·manifest의 절대 URL 문자열.
//    JS 안의 절대 URL은 '가져오지 않는 문자열'(오류 안내 링크·XML 네임스페이스 등)만 허용 목록(이유 포함)으로 통과시킨다.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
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
];

const URL_RE =
  /\b(?:https?:)?\/\/[A-Za-z0-9][A-Za-z0-9.-]*\.[A-Za-z]{2,}[^\s"'`)<>\\]*|\bhttps?:\/\/localhost[^\s"'`)<>\\]*/g;

export function checkPolicy(csp) {
  const issues = [];
  const dirs = new Map(
    csp
      .split(';')
      .map((d) => d.trim())
      .filter(Boolean)
      .map((d) => {
        const [name, ...vals] = d.split(/\s+/);
        return [name.toLowerCase(), vals];
      }),
  );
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
  need('connect-src', (v) => v.every((x) => x === "'self'" || x === API_ORIGIN_PLACEHOLDER), "'self'와 {API_ORIGIN}만");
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
const allowed = (raw) => {
  const u = raw.replace(/[.,;:!?]+$/, '');
  return ALLOWED_URL_STRINGS.some((a) => (a.exact ? u === a.exact || u === `${a.exact}/` : u.startsWith(a.prefix)));
};
const external = (ref) => /^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(ref.trim());

export function checkDist(dist) {
  const issues = [];
  for (const file of walk(dist)) {
    const rel = relative(dist, file);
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
      if (!allowed(u)) issues.push(`${rel}: 외부 URL ${u.slice(0, 120)}`);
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
  const issues = [...checkPolicy(headers['Content-Security-Policy'] ?? ''), ...checkDist(dist)];
  if (issues.length) {
    console.error(`CSP·서드파티 검사 실패 ${issues.length}건:\n- ${issues.join('\n- ')}`);
    process.exit(1);
  }
  console.log(`CSP·서드파티 검사 통과: ${walk(dist).length}개 파일`);
}

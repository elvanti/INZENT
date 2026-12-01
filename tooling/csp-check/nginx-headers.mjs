// R51: front/web/security-headers.json(TASK-097 단일 원천)에서 nginx add_header 조각을 만든다. 손으로 쓴 사본은 두지 않는다.
// 사용:
//   node tooling/csp-check/nginx-headers.mjs --write front/nginx/security-headers.conf front/web/security-headers.json
//   node tooling/csp-check/nginx-headers.mjs --check front/nginx/security-headers.conf front/web/security-headers.json
// 규칙
// - "$"로 시작하는 키($comment 등)는 헤더가 아니다.
// - {API_ORIGIN}은 같은 출처 프록시(D-043)라 빈 값으로 바꾼다(앞 공백까지 지운다).
// - 값에 nginx가 해석하는 문자(" \ $ 줄바꿈)가 있으면 실패한다($는 nginx 변수로 치환되므로).
// - 바꾼 CSP도 checkPolicy(check.mjs)를 통과해야 한다.
// - add_header 는 always 로 붙인다(오류 응답에도 헤더). location 에 add_header 가 있으면 상위 것을 물려받지 않으므로
//   default.conf 는 add_header 를 쓰는 모든 location 에서 이 파일을 include 한다.
import { readFileSync, writeFileSync } from 'node:fs';
import { stripApiOrigin } from './api-origin.mjs';
import { checkPolicy } from './check.mjs';

export const HEADER = [
  '# 생성 파일 — 손으로 고치지 않는다(R51). 원천: front/web/security-headers.json (TASK-097)',
  '# 다시 만들기: node tooling/csp-check/nginx-headers.mjs --write front/nginx/security-headers.conf front/web/security-headers.json',
];

/** json 객체 → conf 텍스트(끝 줄바꿈 포함) */
export function renderNginxHeaders(headers) {
  const lines = [...HEADER];
  for (const [name, raw] of Object.entries(headers)) {
    if (name.startsWith('$')) continue;
    if (!/^[A-Za-z0-9-]+$/.test(name)) throw new Error(`헤더 이름 형식이 아니다: ${name}`);
    if (typeof raw !== 'string') throw new Error(`${name}: 값은 문자열이어야 한다`);
    const value = stripApiOrigin(raw);
    if (/["\\$\r\n]/.test(value)) throw new Error(`${name}: nginx 따옴표 문자열에 넣을 수 없는 문자(" \\ $ 줄바꿈)`);
    if (/[{}]/.test(value)) throw new Error(`${name}: 바꾸지 않은 자리표시자가 남았다`);
    if (name === 'Content-Security-Policy') {
      const issues = checkPolicy(value);
      if (issues.length) throw new Error(`CSP 검사 실패: ${issues.join(' / ')}`);
    }
    lines.push(`add_header ${name} "${value}" always;`);
  }
  return `${lines.join('\n')}\n`;
}

/** conf 텍스트 → { 헤더 이름: 값 }(생성 형식만 읽는다. 다른 줄이 있으면 실패 사유로 돌려준다) */
export function parseNginxHeaders(conf) {
  const out = {};
  const issues = [];
  for (const [i, line] of conf.split('\n').entries()) {
    if (!line.trim() || line.startsWith('#')) continue;
    const m = /^add_header ([A-Za-z0-9-]+) "([^"]*)" always;$/.exec(line);
    if (!m) {
      issues.push(`${i + 1}행: 생성 형식이 아닌 줄 ${line.slice(0, 80)}`);
      continue;
    }
    if (m[1] in out) issues.push(`${i + 1}행: ${m[1]} 중복`);
    out[m[1]] = m[2];
  }
  return { headers: out, issues };
}

/** conf 가 json 에서 생성한 결과와 글자 그대로 같은지. 다르면 이유 목록 */
export function compareNginxHeaders(conf, headers) {
  const want = renderNginxHeaders(headers);
  if (conf === want) return [];
  const issues = [];
  const got = parseNginxHeaders(conf);
  const exp = parseNginxHeaders(want).headers;
  issues.push(...got.issues);
  for (const [k, v] of Object.entries(exp)) {
    if (!(k in got.headers)) issues.push(`${k}: conf에 없다`);
    else if (got.headers[k] !== v) issues.push(`${k}: 값이 json과 다르다`);
  }
  for (const k of Object.keys(got.headers)) if (!(k in exp)) issues.push(`${k}: json에 없는 헤더`);
  if (!issues.length) issues.push('헤더는 같지만 생성물과 글자가 다르다(주석·순서·공백) — --write로 다시 만든다');
  return issues;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [mode, confPath, jsonPath] = process.argv.slice(2);
  if (!['--write', '--check'].includes(mode) || !confPath || !jsonPath) {
    console.error(
      '사용: node tooling/csp-check/nginx-headers.mjs --write|--check <security-headers.conf> <security-headers.json>',
    );
    process.exit(2);
  }
  const headers = JSON.parse(readFileSync(jsonPath, 'utf8'));
  if (mode === '--write') {
    writeFileSync(confPath, renderNginxHeaders(headers));
    console.log(`생성: ${confPath}`);
  } else {
    let conf = '';
    try {
      conf = readFileSync(confPath, 'utf8');
    } catch {
      console.error(`${confPath} 가 없다 — --write로 만든다`);
      process.exit(1);
    }
    const issues = compareNginxHeaders(conf, headers);
    if (issues.length) {
      console.error(`nginx 보안 헤더 불일치 ${issues.length}건:\n- ${issues.join('\n- ')}`);
      process.exit(1);
    }
    console.log(`nginx 보안 헤더 일치: ${confPath} == ${jsonPath}`);
  }
}

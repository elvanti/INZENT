import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { compareNginxHeaders, parseNginxHeaders, renderNginxHeaders } from './nginx-headers.mjs';

// R51 done_when: 생성된 conf 의 헤더가 json 과 일치한다(손으로 쓴 사본 금지). 일부러 바꾸면 실패한다.
const JSON_PATH = new URL('../../front/web/security-headers.json', import.meta.url);
const CONF_PATH = new URL('../../front/nginx/security-headers.conf', import.meta.url);
const source = JSON.parse(readFileSync(JSON_PATH, 'utf8'));
const conf = readFileSync(CONF_PATH, 'utf8');

describe('저장소의 security-headers.conf', () => {
  it('json 에서 생성한 결과와 글자 그대로 같다', () => {
    expect(compareNginxHeaders(conf, source)).toEqual([]);
  });

  it('json 의 헤더가 전부 있고 값이 같다({API_ORIGIN}만 빈 값으로)', () => {
    const { headers, issues } = parseNginxHeaders(conf);
    expect(issues).toEqual([]);
    const want = Object.fromEntries(
      Object.entries(source)
        .filter(([k]) => !k.startsWith('$'))
        .map(([k, v]) => [k, v.replace(' {API_ORIGIN}', '')]),
    );
    expect(headers).toEqual(want);
    expect(headers['Content-Security-Policy']).toContain("connect-src 'self' https://kapi.kakao.com;");
    expect(headers['Content-Security-Policy']).toContain("style-src 'self';");
    expect(headers['Content-Security-Policy']).not.toMatch(/unsafe-|\{API_ORIGIN\}/);
    expect(headers['X-Content-Type-Options']).toBe('nosniff');
    expect(headers['Strict-Transport-Security']).toMatch(/^max-age=\d+/);
  });

  it('모든 줄이 always 로 붙는다(오류 응답에도 헤더)', () => {
    for (const l of conf.split('\n').filter((x) => x.startsWith('add_header'))) expect(l).toMatch(/ always;$/);
  });
});

describe('일부러 바꾸면 실패한다', () => {
  const mutate = (from, to) => {
    expect(conf.includes(from)).toBe(true);
    return conf.replace(from, to);
  };
  it.each([
    [
      'CSP 값 변경',
      "script-src 'self'",
      "script-src 'self' 'unsafe-inline'",
      /Content-Security-Policy: 값이 json과 다르다/,
    ],
    [
      '헤더 한 줄 삭제',
      'add_header X-Content-Type-Options "nosniff" always;\n',
      '',
      /X-Content-Type-Options: conf에 없다/,
    ],
    ['json 에 없는 헤더 추가', '\n', '\nadd_header X-Extra "1" always;\n', /X-Extra: json에 없는 헤더/],
    ['always 빠짐', 'always;', ';', /생성 형식이 아닌 줄/],
    ['주석만 변경', '# 생성 파일', '# 손으로 고친 파일', /글자가 다르다/],
  ])('%s', (_name, from, to, re) => {
    expect(compareNginxHeaders(mutate(from, to), source).join('\n')).toMatch(re);
  });

  it('json 이 바뀌었는데 conf 를 다시 만들지 않으면 실패', () => {
    const changed = { ...source, 'Referrer-Policy': 'same-origin' };
    expect(compareNginxHeaders(conf, changed).join('\n')).toMatch(/Referrer-Policy: 값이 json과 다르다/);
  });
});

describe('생성기 입력 검사', () => {
  it('$ 로 시작하는 키는 건너뛰고 {API_ORIGIN}은 앞 공백까지 지운다', () => {
    const out = renderNginxHeaders({ $comment: 'x', 'Content-Security-Policy': source['Content-Security-Policy'] });
    expect(out).not.toContain('comment');
    expect(out).toContain("connect-src 'self' https://kapi.kakao.com; manifest-src");
  });
  it.each([
    [{ 'X-A': 'a"b' }, /넣을 수 없는 문자/],
    [{ 'X-A': 'a$host' }, /넣을 수 없는 문자/],
    [{ 'X A': 'x' }, /헤더 이름/],
    [{ 'X-A': '{OTHER}' }, /자리표시자/],
    [{ 'Content-Security-Policy': "default-src 'none'; script-src 'self' 'unsafe-eval'" }, /CSP 검사 실패/],
  ])('%j → 실패', (h, re) => {
    expect(() => renderNginxHeaders(h)).toThrow(re);
  });
});

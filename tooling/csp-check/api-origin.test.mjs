import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { API_ORIGIN_PLACEHOLDER, stripApiOrigin } from './api-origin.mjs';

describe('{API_ORIGIN} 치환 단일 원천 (D3)', () => {
  it('앞 공백까지 지운다', () => {
    expect(stripApiOrigin("connect-src 'self' {API_ORIGIN}; img-src 'self'")).toBe(
      "connect-src 'self'; img-src 'self'",
    );
  });
  it('자리표시자가 없으면 그대로', () => {
    expect(stripApiOrigin("default-src 'none'")).toBe("default-src 'none'");
  });
  it('자리표시자 상수는 security-headers.json 의 표기와 같다', () => {
    const csp = JSON.parse(readFileSync(new URL('../../front/web/security-headers.json', import.meta.url), 'utf8'))[
      'Content-Security-Policy'
    ];
    expect(csp).toContain(API_ORIGIN_PLACEHOLDER);
  });
  it('치환 로직 사본이 다른 곳에 없다', () => {
    for (const f of ['check.mjs', 'nginx-headers.mjs', '../../front/web/vite.config.ts']) {
      const src = readFileSync(new URL(f, import.meta.url), 'utf8');
      expect(src, f).not.toMatch(/\.replace\([^)]*API_ORIGIN/);
    }
  });
});

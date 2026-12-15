import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// 고객 링크 미리보기(2026-12-15 사용자 요청): nginx 가 index.html 의 og 태그를 글자 그대로 찾아 바꾼다.
// 한쪽만 고치면 바꿔 넣기가 소리 없이 빠지므로 두 파일을 대조한다
const html = readFileSync('front/web/index.html', 'utf8');
const conf = readFileSync('front/nginx/default.conf', 'utf8');

describe('링크 미리보기(og)', () => {
  it('nginx 가 찾는 문자열이 index.html 에 그대로 있다', () => {
    const targets = [...conf.matchAll(/sub_filter '([^']+)' '[^']+';/g)].map((m) => m[1]!);
    expect(targets.length).toBeGreaterThanOrEqual(7);
    for (const t of new Set(targets)) expect(html).toContain(t);
  });

  it('고객 링크 두 곳은 제목을 바꾸고, 이미지는 절대 주소로 바꾼다', () => {
    for (const path of ['/unclaimed', '/sign']) {
      const block = conf.slice(conf.indexOf(`location = ${path} {`));
      const body = block.slice(0, block.indexOf('}'));
      expect(body).toContain('og:title');
      expect(body).toContain(`'content="https://$host/og/'`);
      // =404 가 없으면 /index.html 로 내부 리다이렉트되어 바꿔 넣기가 빠진다
      expect(body).toContain('try_files /index.html =404;');
    }
    expect(html).toContain('<meta property="og:image" content="/og/link.png" />');
    expect(existsSync('front/web/public/og/link.png')).toBe(true);
  });
});

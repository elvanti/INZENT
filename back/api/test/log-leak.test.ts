import { Writable } from 'node:stream';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { loggablePath, loggerOptions, maskSensitiveText } from '../src/logging';

// TASK-014 done_when: 요청 로그에서 authorization·쿠키·주민번호 패턴이 새지 않는다(누출 테스트).
const lines: string[] = [];
const stream = new Writable({
  write(chunk: Buffer, _enc, cb) {
    lines.push(chunk.toString('utf8'));
    cb();
  },
});
const SECRET_TOKEN = 'eyJhbGciOiJIUzI1NiJ9.SECRET-ACCESS';
const SECRET_COOKIE = 'bz_refresh=REFRESH-SECRET-COOKIE';
const RRN = '900101-1234567';

let app: App;
beforeAll(async () => {
  app = await buildApp({ logger: loggerOptions({ level: 'trace', stream }) });
  // 테스트 전용 경로: 입력 검증 실패·4xx·5xx 메시지에 민감 값이 섞이는 경우
  app.post('/v1/_test/echo', { schema: { body: z.object({ rrn: z.string().regex(/^\d{13}$/), name: z.string() }) } }, async () => ({ ok: true }));
  app.get('/v1/_test/boom', async () => {
    throw new Error(`db failed for ${RRN}`);
  });
  app.get('/v1/_test/bad', async () => {
    throw Object.assign(new Error(`고객 ${RRN} 없음`), { statusCode: 404, code: 'customer_not_found' });
  });
  await app.ready();
}, 60_000);
afterAll(async () => {
  await app.close();
});

const headers = { authorization: `Bearer ${SECRET_TOKEN}`, cookie: SECRET_COOKIE, 'x-api-key': 'KEY-SECRET' };

describe('요청 로그 누출 없음', () => {
  it('헤더·쿼리·본문·오류 메시지의 비밀·주민번호가 로그에 남지 않는다', async () => {
    await app.inject({ method: 'GET', url: `/v1/health?rrn=${RRN}&name=홍길동`, headers });
    await app.inject({ method: 'GET', url: `/v1/customers/${RRN}`, headers });
    const bad = await app.inject({ method: 'POST', url: '/v1/_test/echo', headers, payload: { rrn: RRN, name: '홍길동' } });
    const boom = await app.inject({ method: 'GET', url: '/v1/_test/boom', headers });
    const notFound = await app.inject({ method: 'GET', url: '/v1/_test/bad', headers });

    const log = lines.join('');
    expect(lines.length).toBeGreaterThan(5); // 로그가 실제로 쌓였다
    for (const secret of [SECRET_TOKEN, 'REFRESH-SECRET-COOKIE', 'KEY-SECRET', '1234567', '9001011234567', '홍길동'])
      expect(log).not.toContain(secret);
    expect(log).toContain('"path":"/v1/health?[omitted]"');
    expect(log).toContain('/v1/customers/******-*******');

    // 응답도 입력 값·내부 메시지를 돌려주지 않는다
    expect(bad.statusCode).toBe(400);
    expect(bad.json().error).toMatchObject({ code: 'validation_failed', issues: [{ path: 'body.rrn', code: expect.any(String) }] });
    expect(bad.body).not.toContain('1234567');
    expect(boom.statusCode).toBe(500);
    expect(boom.json().error).toMatchObject({ code: 'internal_error' });
    expect(boom.body).not.toContain('1234567');
    expect(notFound.json().error).toMatchObject({ code: 'customer_not_found', message: '고객 ******-******* 없음' });
  });
});

describe('마스킹 함수', () => {
  it.each([
    ['900101-1234567', '******-*******'],
    ['9001011234567', '******-*******'],
    ['900101 2234567', '******-*******'],
    ['a900101-1234567b', 'a******-*******b'],
    ['010-1234-5678', '010-1234-5678'], // 전화번호는 경로에서 가리지 않는다(쿼리 문자열은 통째로 버림)
    ['12345678901234', '12345678901234'], // 14자리 숫자는 주민번호 모양 아님
  ])('%s → %s', (input, out) => {
    expect(maskSensitiveText(input)).toBe(out);
  });
  it('쿼리 문자열은 통째로 버린다', () => {
    expect(loggablePath('/v1/x?phone=01012345678')).toBe('/v1/x?[omitted]');
  });
});

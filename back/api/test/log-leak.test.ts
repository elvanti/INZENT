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

// R43: 파일로 주입한 비밀은 설정 오류·경고에 내용이 나오지 않는다(파일 경로는 나와도 된다).
describe('비밀 파일 주입: 오류·경고에 내용 없음', () => {
  // Windows 는 chmod 로 group·other 권한을 만들 수 없어 권한 경고가 안 난다. Linux CI 에서는 돈다.
  it.skipIf(process.platform === 'win32')('짧은 키 파일·동시 지정·열린 권한에서 경로와 변수 이름만 나온다', async () => {
    const { chmodSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { loadConfig } = await import('../src/config');
    const dir = mkdtempSync(join(tmpdir(), 'bz-leak-'));
    const CONTENT = 'U0hPUlQtU0VDUkVULUZJTEUtQ09OVEVOVA';
    const file = join(dir, 'jwt');
    writeFileSync(file, `${CONTENT}\n`);
    chmodSync(file, 0o644);
    const base = {
      BZ_PEPPER: Buffer.alloc(32, 2).toString('base64url'),
      BZ_TOTP_KEY: Buffer.alloc(32, 3).toString('base64url'),
      BZ_WEB_BASE_URL: 'https://app.example.com',
      BZ_ALLOWED_ORIGINS: 'https://app.example.com',
      BZ_DEV_PGLITE: '1',
    };
    const out: string[] = [];
    const device = join(dir, 'device-pepper');
    writeFileSync(device, `${CONTENT}\n`);
    chmodSync(device, 0o644);
    for (const env of [
      { ...base, BZ_JWT_SECRET_FILE: file },
      { ...base, BZ_JWT_SECRET_FILE: file, BZ_JWT_SECRET: 'ENV-VALUE-SHOULD-NOT-APPEAR' },
      // 기기 등록 코드 페퍼(D-053)도 같은 경로: 짧은 내용·운영 필수·동시 지정
      { ...base, BZ_JWT_SECRET: Buffer.alloc(32, 1).toString('base64url'), BZ_DEVICE_CODE_PEPPER_FILE: device },
      {
        ...base,
        BZ_JWT_SECRET: Buffer.alloc(32, 1).toString('base64url'),
        BZ_DEVICE_CODE_PEPPER_FILE: device,
        BZ_DEVICE_CODE_PEPPER: 'ENV-VALUE-SHOULD-NOT-APPEAR',
      },
    ]) {
      try {
        loadConfig(env, { warn: (w) => out.push(w) });
      } catch (e) {
        out.push(String(e));
      }
    }
    rmSync(dir, { recursive: true, force: true });
    const all = out.join('\n');
    expect(all).toContain('BZ_JWT_SECRET');
    expect(all).toContain('BZ_DEVICE_CODE_PEPPER');
    expect(all).toContain(device);
    expect(all).toContain(file);
    expect(all).not.toContain(CONTENT);
    expect(all).not.toContain('ENV-VALUE-SHOULD-NOT-APPEAR');
  });
});

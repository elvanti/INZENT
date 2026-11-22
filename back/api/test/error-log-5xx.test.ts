import { Writable } from 'node:stream';
import { DrizzleQueryError } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { loggerOptions } from '../src/logging';
import { HttpError } from '../src/plugins/auth';

// C3: 의도된 5xx(HttpError)는 응답에서 internal_error로 가리되, 서버 로그에는 원인 구분용 code·status가 남는다.
const lines: string[] = [];
const stream = new Writable({
  write(chunk: Buffer, _enc, cb) {
    lines.push(chunk.toString('utf8'));
    cb();
  },
});
const RRN = '900101-1234567';
const BIND = 'bind-value-must-not-be-logged';

let app: App;
beforeAll(async () => {
  app = await buildApp({ logger: loggerOptions({ level: 'trace', stream }) });
  app.get('/v1/_test/broken', async () => {
    throw new HttpError(500, 'template_broken', `템플릿 손상 ${RRN}`);
  });
  app.get('/v1/_test/unavailable', async () => {
    throw new HttpError(503, 'storage_unavailable', 'x');
  });
  app.get('/v1/_test/query-failed', async () => {
    throw new DrizzleQueryError('insert into x values ($1, $2)', [BIND, 'code-hash-bytes'], Object.assign(new Error('boom'), { code: '23502' }));
  });
  app.get('/v1/_test/deadlock', async () => {
    throw new DrizzleQueryError('select app.device_revoke($1)', [BIND], Object.assign(new Error('deadlock detected'), { code: '40P01' }));
  });
  await app.ready();
}, 60_000);
afterAll(async () => {
  await app.close();
});

const records = () => lines.flatMap((l) => l.split('\n').filter(Boolean)).map((l) => JSON.parse(l) as Record<string, unknown> & { err?: { code?: string }; status?: number; errCode?: string; msg?: string });

describe('5xx HttpError 로그 보강', () => {
  it('응답은 internal_error, 로그에는 code·status가 남는다', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/_test/broken' });
    expect(res.statusCode).toBe(500);
    expect(res.json().error).toMatchObject({ code: 'internal_error', message: '서버 오류가 발생했습니다.' });
    expect(res.body).not.toContain('template_broken');

    const rec = records().find((r) => r.msg === 'unhandled error' && r.err?.code === 'template_broken');
    expect(rec).toBeDefined();
    expect(rec!.status).toBe(500);
    expect(rec!.errCode).toBe('template_broken');
    expect(JSON.stringify(rec)).not.toContain('1234567');
  });
  it('503도 status가 남는다', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/_test/unavailable' });
    expect(res.statusCode).toBe(503);
    const rec = records().find((r) => r.errCode === 'storage_unavailable');
    expect(rec?.status).toBe(503);
  });
});

describe('DB 오류 로그·재시도 매핑(D053-T1-1 반박 검토 L3)', () => {
  it('5xx 로그에 쿼리 바인드 값(params)이 남지 않는다', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/_test/query-failed' });
    expect(res.statusCode).toBe(500);
    const rec = records().find((r) => r.msg === 'unhandled error' && String((r.err as { message?: string })?.message).includes('insert into x'));
    expect(rec).toBeDefined();
    expect((rec!.err as { message: string }).message).toContain('params: [omitted]');
    expect(lines.join('')).not.toContain(BIND);
    expect(lines.join('')).not.toContain('code-hash-bytes');
  });
  it('교착(40P01)·직렬화 실패(40001)는 503 retry, 로그에도 바인드 값 없음', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/_test/deadlock' });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('1');
    expect(res.json().error.code).toBe('retry');
    expect(records().some((r) => r.msg === 'db retryable conflict' && r.status === 503)).toBe(true);
    expect(lines.join('')).not.toContain(BIND);
  });
});

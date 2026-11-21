import { Writable } from 'node:stream';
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

let app: App;
beforeAll(async () => {
  app = await buildApp({ logger: loggerOptions({ level: 'trace', stream }) });
  app.get('/v1/_test/broken', async () => {
    throw new HttpError(500, 'template_broken', `템플릿 손상 ${RRN}`);
  });
  app.get('/v1/_test/unavailable', async () => {
    throw new HttpError(503, 'storage_unavailable', 'x');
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

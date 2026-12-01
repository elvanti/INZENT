import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp, type App } from '../src/app';
import { API_VERSION } from '../src/version';

let app: App;
beforeAll(async () => {
  app = await buildApp();
  await app.ready();
}, 60_000);
afterAll(async () => {
  await app.close();
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('GET /v1/health', () => {
  it('200 { status: ok, version }', async () => {
    const r = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(r.statusCode).toBe(200);
    expect(r.json()).toEqual({ status: 'ok', version: API_VERSION });
  });

  it('요청 id는 서버가 만들고(들어온 x-request-id 무시) 응답 헤더로 돌려준다', async () => {
    const r = await app.inject({ method: 'GET', url: '/v1/health', headers: { 'x-request-id': 'forged\nline' } });
    expect(r.headers['x-request-id']).toMatch(UUID);
  });

  it('접두사 없는 경로는 404 오류 규약', async () => {
    const r = await app.inject({ method: 'GET', url: '/health' });
    expect(r.statusCode).toBe(404);
    expect(r.json()).toEqual({ error: { code: 'not_found', message: expect.any(String), requestId: expect.stringMatching(UUID) } });
  });
});

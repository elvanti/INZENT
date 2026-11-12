import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from '../src/platform/api/client';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe('API 클라이언트', () => {
  it('401 이면 refresh 후 새 토큰으로 1회 재시도', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(json(401, {})).mockResolvedValueOnce(json(200, { ok: 1 }));
    const refreshAccessToken = vi.fn().mockResolvedValue('new');
    const c = createApiClient({ baseUrl: 'http://api', getAccessToken: () => 'old', refreshAccessToken, fetchImpl });
    await expect(c.request('/x')).resolves.toEqual({ ok: 1 });
    expect(refreshAccessToken).toHaveBeenCalledTimes(1);
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    const [url, init] = fetchImpl.mock.calls[1]!;
    expect(url).toBe('http://api/x');
    expect(init?.credentials).toBe('include');
    expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer new');
  });

  it('재시도도 401 이면 ApiError(401), 추가 재시도 없음', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockImplementation(() => Promise.resolve(json(401, {})));
    const c = createApiClient({ baseUrl: '', getAccessToken: () => 'old', refreshAccessToken: async () => 'new', fetchImpl });
    await expect(c.request('/x')).rejects.toMatchObject({ name: 'ApiError', status: 401 });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it('refresh 실패(null)면 재시도하지 않는다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(json(401, {}));
    const c = createApiClient({ baseUrl: '', getAccessToken: () => null, refreshAccessToken: async () => null, fetchImpl });
    await expect(c.request('/x')).rejects.toBeInstanceOf(ApiError);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('비JSON 오류 본문이어도 ApiError 로 던진다', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>bad gateway</html>', { status: 502 }));
    const c = createApiClient({ baseUrl: '', getAccessToken: () => null, refreshAccessToken: async () => null, fetchImpl });
    await expect(c.request('/x')).rejects.toMatchObject({ name: 'ApiError', status: 502, body: '<html>bad gateway</html>' });
  });
});

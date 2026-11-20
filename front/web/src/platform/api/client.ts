// API 클라이언트(fetch 래퍼). UI·React 비의존: RN 포팅 시 그대로 재사용한다.
// 인증 흐름(로그인·refresh)은 auth.ts, 화면 호출은 api(index.ts)를 쓴다.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}`);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  getAccessToken: () => string | null;
  /** 401 시 1회 호출. 새 access 토큰을 돌려주거나(성공), null(실패). refresh 쿠키는 credentials: 'include' 로 전송된다. */
  refreshAccessToken: () => Promise<string | null>;
  fetchImpl?: typeof fetch;
}

export interface ApiClient {
  request<T = unknown>(path: string, init?: RequestInit): Promise<T>;
}

export function createApiClient(opts: ApiClientOptions): ApiClient {
  const doFetch = opts.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  const send = (path: string, init: RequestInit | undefined, token: string | null) => {
    const headers = new Headers(init?.headers);
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return doFetch(`${opts.baseUrl}${path}`, { ...init, headers, credentials: 'include' });
  };

  return {
    async request<T>(path: string, init?: RequestInit): Promise<T> {
      let token = opts.getAccessToken();
      let res = await send(path, init, token);
      if (res.status === 401) {
        // 재시도는 딱 1회. 실패하면 401 을 그대로 올린다.
        token = await opts.refreshAccessToken();
        if (token) res = await send(path, init, token);
      }
      const text = await res.text();
      let body: unknown = text || null;
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          // 비JSON 본문(프록시 오류 페이지 등)은 text 그대로 둔다.
        }
      }
      if (!res.ok) throw new ApiError(res.status, body);
      return body as T;
    },
  };
}

/** API 오류 본문({ error: { code, message } })에서 사용자에게 보여 줄 문구·코드를 꺼낸다. */
export function apiErrorOf(e: unknown): { code: string; message: string } {
  if (e instanceof ApiError) {
    const b = e.body as { error?: { code?: string; message?: string } } | null;
    if (b && typeof b === 'object' && b.error?.code)
      return { code: b.error.code, message: b.error.message ?? '요청을 처리하지 못했습니다.' };
    return { code: `http_${e.status}`, message: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' };
  }
  return { code: 'network', message: '서버에 연결하지 못했습니다. 네트워크를 확인해 주세요.' };
}

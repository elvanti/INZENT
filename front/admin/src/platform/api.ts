// admin-api 호출. access 토큰은 이 모듈 변수(메모리)에만 둔다 — 새로고침하면 다시 로그인한다(영속 저장 금지).
const BASE = (import.meta.env.VITE_ADMIN_API as string | undefined) ?? '/internal-api';

let accessToken: string | null = null;
let onExpired: () => void = () => undefined;

export const setAccessToken = (t: string | null) => {
  accessToken = t;
};
export const onSessionExpired = (fn: () => void) => {
  onExpired = fn;
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** 검증 문제 목록(편집·게시 거절 사유) */
    readonly issues: string[] = [],
  ) {
    super(message);
  }
}

async function call(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  if (accessToken) headers.set('authorization', `Bearer ${accessToken}`);
  if (init.body && !headers.has('content-type')) headers.set('content-type', 'application/json');
  const r = await fetch(`${BASE}${path}`, { ...init, headers, credentials: 'omit' });
  if (r.ok) return r;
  const body = (await r.json().catch(() => ({}))) as { error?: string; message?: string; issues?: string[] };
  if (r.status === 401 && accessToken) {
    accessToken = null;
    onExpired();
  }
  throw new ApiError(r.status, body.error ?? 'error', body.message ?? `요청 실패(${r.status})`, body.issues);
}

export const getJson = async <T>(path: string): Promise<T> => (await call(path)).json() as Promise<T>;
export const postJson = async <T>(path: string, body: unknown): Promise<T> =>
  (await call(path, { method: 'POST', body: JSON.stringify(body) })).json() as Promise<T>;
export const getBytes = async (path: string): Promise<Uint8Array> =>
  new Uint8Array(await (await call(path)).arrayBuffer());
export const deleteJson = async <T>(path: string): Promise<T> =>
  (await call(path, { method: 'DELETE' })).json() as Promise<T>;
export const postBytes = async <T>(path: string, body: Blob, type: string): Promise<T> =>
  (await call(path, { method: 'POST', body, headers: { 'content-type': type } })).json() as Promise<T>;

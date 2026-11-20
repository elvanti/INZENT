import { useSessionStore } from '../../state/session';
import { createAuthApi } from './auth';
import { createApiClient } from './client';

export { ApiError, apiErrorOf, createApiClient, type ApiClient } from './client';
export { createAuthApi, type AuthApi, type Me, type Membership } from './auth';

const baseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
export const authApi = createAuthApi({ baseUrl });

// refresh는 동시에 여러 요청이 401을 받아도 한 번만(서버가 1회용 회전 + 재사용 감지라 중복 호출은 세션을 끊는다)
let inflight: Promise<string | null> | null = null;
export function refreshAccessToken(): Promise<string | null> {
  inflight ??= authApi
    .refresh()
    .then((r) => {
      useSessionStore.getState().setAccessToken(r.accessToken);
      return r.accessToken;
    })
    .catch(() => {
      useSessionStore.getState().clear();
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

export const api = createApiClient({
  baseUrl: `${baseUrl}/v1`,
  getAccessToken: () => useSessionStore.getState().accessToken,
  refreshAccessToken,
});

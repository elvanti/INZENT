import { useSessionStore } from '../../state/session';
import { createApiClient } from './client';

export { ApiError, createApiClient, type ApiClient } from './client';

export const api = createApiClient({
  baseUrl: import.meta.env.VITE_API_BASE_URL ?? '',
  getAccessToken: () => useSessionStore.getState().accessToken,
  // 자리만: refresh 엔드포인트가 정해지면(TASK-0xx 인증) 구현한다.
  refreshAccessToken: async () => null,
});

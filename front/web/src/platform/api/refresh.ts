// access 토큰 갱신(refresh) 단일 진입점(R47). reauth baseQuery와 refreshAccessToken(StepUp 등)이 같이 쓴다.
// refresh는 서버가 1회용 회전 + 재사용 감지라 중복 호출은 세션을 끊는다 → 동시에 여러 요청이 401을 받아도 진행 중인 호출을 공유(1회).
// 토큰 발급 호출(로그인·refresh)은 auth.ts의 독립 fetch로 하고 reauth를 거치지 않는다(재귀 방지).
// 실패 종류(back/api/src/modules/auth/routes.ts /refresh): 401(unauthorized·session_revoked)은 세션 끝 → clear.
// 409 refresh_superseded는 다른 탭이 방금 회전한 경우(세션 유지) → 잠깐 뒤 1회만 다시(그 사이 쿠키가 새 것으로 바뀐다).
// 네트워크 오류 등 그 밖의 실패는 세션을 그대로 두고 이번 갱신만 실패(null)로 돌려준다.
import type { Dispatch } from '@reduxjs/toolkit';
import { sessionActions, type SessionData } from '../../state/sessionSlice';
import { createAuthApi } from './auth';
import { ApiError } from './client';

/** API 서버 base URL. 없으면 같은 오리진('') 기준(D-043 같은 출처 프록시). 경로는 '/v1/...'을 붙여 쓴다 */
export const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? '';
export const authApi = createAuthApi({ baseUrl: apiBaseUrl });

/** 409 refresh_superseded 뒤 재시도 지연(ms, 300~1000). 테스트에서 바꿔 끼울 수 있다 */
export const refreshRetry = { delayMs: () => 300 + Math.floor(Math.random() * 701) };

const isSuperseded = (e: unknown) =>
  e instanceof ApiError &&
  e.status === 409 &&
  (e.body as { error?: { code?: unknown } } | null)?.error?.code === 'refresh_superseded';

async function refreshWithRetry() {
  try {
    return await authApi.refresh();
  } catch (e) {
    if (!isSuperseded(e)) throw e;
    await new Promise((r) => setTimeout(r, refreshRetry.delayMs()));
    return authApi.refresh();
  }
}

// 모듈 전역: 앱의 store는 하나(state/store.ts)라 진행 중 refresh를 store 구분 없이 공유한다. 결과는 처음 부른 쪽의 dispatch로 반영된다.
let inflight: Promise<string | null> | null = null;

/** 새 access 토큰(성공) 또는 null(실패). 401·재시도 후에도 409면 세션 clear. 진행 중이면 그 호출을 공유한다 */
export function refreshSession(dispatch: Dispatch): Promise<string | null> {
  // 시작할 때의 세션(토큰)에 묶는다: 끝나기 전에 로그아웃·다시 로그인했으면 늦은 결과(성공·실패)가 새 세션을 덮거나 끊지 않게
  type S = { session: SessionData };
  const thunk = dispatch as unknown as <T>(f: (d: Dispatch, getState: () => S) => T) => T;
  const session = () => thunk((_d, getState) => getState().session);
  const tokenNow = () => session().accessToken;
  const started = tokenNow();
  inflight ??= refreshWithRetry()
    .then((r) => {
      if (tokenNow() !== started) return null;
      // 쿠키를 공유하는 다른 탭이 계정이나 조직을 바꿨으면 기존 폼과 캐시를 새 토큰에 연결하지 않는다.
      const me = session().me;
      if (me && (me.user.id !== r.userId || me.activeTenantId !== r.activeTenantId)) {
        dispatch(sessionActions.clear());
        return null;
      }
      dispatch(sessionActions.setAccessToken(r.accessToken));
      return r.accessToken;
    })
    .catch((e: unknown) => {
      if (e instanceof ApiError && (e.status === 401 || e.status === 409) && tokenNow() === started)
        dispatch(sessionActions.clear());
      return null;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

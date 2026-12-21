import { store } from '../../state/store';
import { refreshSession } from './refresh';

export { ApiError, apiErrorOf } from './client';
export {
  type AuthApi,
  type Me,
  type Membership,
  type OAuthIdentity,
  type OAuthProvider,
  type OAuthSignupInfo,
} from './auth';
export { authApi } from './refresh';

// refresh는 동시에 여러 요청이 401을 받아도 한 번만(서버가 1회용 회전 + 재사용 감지라 중복 호출은 세션을 끊는다).
// RTK Query reauth(baseQuery.ts)와 같은 진행 중 호출을 공유한다(refresh.ts).
export function refreshAccessToken(): Promise<string | null> {
  return refreshSession(store.dispatch);
}

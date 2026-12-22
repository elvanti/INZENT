// 세션 복원(v1·v2 화면이 같이 쓴다. 화면 모양과 무관)
import { useEffect } from 'react';
import { restoreSession } from '../features/auth';
import { localDeviceId } from '../features/security';
import { authApi } from '../platform/api';
import { sessionActions } from '../state/sessionSlice';
import { store, useAppSelector } from '../state/store';

// 앱 시작 시 한 번: refresh 쿠키로 세션 복원(성공하면 authenticated, 아니면 anonymous).
// refresh는 1회용 회전이라 동시에 두 번 부르면 두 번째가 거절된다(409 superseded) — 개발 StrictMode의 effect 두 번 실행·
// 탭 동시 진입에서도 요청은 하나만 나가게 진행 중인 복원을 공유한다.
let restoring: Promise<void> | null = null;
// 일시 장애(네트워크·5xx)는 로그아웃이 아니라 잠시 뒤 다시 확인한다. 계속 실패하면 로그인 화면으로
const RESTORE_RETRIES = 3;
function bootstrapSession(attempt = 0): Promise<void> {
  restoring ??= restoreSession(authApi, localDeviceId)
    .then((r) => {
      store.dispatch(r ? sessionActions.setSession({ accessToken: r.token, me: r.me }) : sessionActions.clear());
    })
    .catch(() => {
      if (attempt + 1 >= RESTORE_RETRIES) store.dispatch(sessionActions.clear());
      else setTimeout(() => void bootstrapSession(attempt + 1), 2000 * (attempt + 1));
    })
    .finally(() => {
      restoring = null;
    });
  return restoring;
}

export function useSessionBootstrap() {
  const status = useAppSelector((s) => s.session.status);
  useEffect(() => {
    if (status === 'unknown') void bootstrapSession();
  }, [status]);
}

import { useNavigate } from 'react-router';
import { authApi } from '../../../platform/api';
import { sessionActions } from '../../../state/sessionSlice';
import { useAppDispatch } from '../../../state/store';
import { completeLogin } from '../flows';
import { localDeviceId } from '../../security';

/** 토큰을 받은 뒤: 내 정보·활성 조직을 정하고 원래 가려던 곳(또는 조직 선택)으로 */
export function useFinishLogin() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  return async (token: string, opts: { from?: string; preferredTenantId?: string } = {}) => {
    // 로그인은 이미 됐다 — 내 정보 받기가 일시적으로 실패하면(네트워크·5xx) 다시 인증하게 하지 않고 몇 번 더 받는다
    let r: Awaited<ReturnType<typeof completeLogin>> | undefined;
    for (let attempt = 0; !r; attempt++) {
      try {
        r = await completeLogin(authApi, token, opts.preferredTenantId, localDeviceId);
      } catch (e) {
        const status = (e as { status?: unknown }).status;
        const transient = typeof status !== 'number' || status >= 500;
        if (!transient || attempt >= 2) throw e;
        await new Promise((res) => setTimeout(res, 500 * (attempt + 1)));
      }
    }
    dispatch(sessionActions.setSession({ accessToken: r.token, me: r.me }));
    navigate(r.kind === 'ready' ? (opts.from ?? '/') : '/select-tenant', {
      replace: true,
      state: r.kind === 'ready' ? undefined : { from: opts.from },
    });
  };
}

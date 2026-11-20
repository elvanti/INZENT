import { useNavigate } from 'react-router';
import { authApi } from '../../platform/api';
import { useSessionStore } from '../../state/session';
import { completeLogin } from './flow';
import { localDeviceId } from '../security/device';

/** 토큰을 받은 뒤: 내 정보·활성 조직을 정하고 원래 가려던 곳(또는 조직 선택)으로 */
export function useFinishLogin() {
  const setSession = useSessionStore((s) => s.setSession);
  const navigate = useNavigate();
  return async (token: string, opts: { from?: string; preferredTenantId?: string } = {}) => {
    const r = await completeLogin(authApi, token, opts.preferredTenantId, localDeviceId);
    setSession(r.token, r.me);
    navigate(r.kind === 'ready' ? (opts.from ?? '/') : '/select-tenant', {
      replace: true,
      state: r.kind === 'ready' ? undefined : { from: opts.from },
    });
  };
}

// 민감 작업 전 재인증(최근 MFA 5분, 서버 isMfaFresh와 같은 기준). 필요하면 TOTP 코드 다이얼로그를 띄우고 새 access로 세션을 갱신한다.
import { createContext, useCallback, useContext, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Button, Dialog, Notice, TextField } from '@bozone/ui';
import { apiErrorOf, authApi } from '../../platform/api';
import { selectSession, sessionActions } from '../../state/sessionSlice';
import { store } from '../../state/store';

export const MFA_FRESH_SEC = 5 * 60;
/** 서버와 시계가 조금 달라도 만료 직전에 요청하지 않도록 30초 여유 */
export const isMfaFresh = (mfaAt: number | null, nowMs = Date.now()) =>
  mfaAt !== null && nowMs / 1000 - mfaAt < MFA_FRESH_SEC - 30;

type Ensure = () => Promise<boolean>;
const Ctx = createContext<Ensure | null>(null);

export function useStepUp(): Ensure {
  const c = useContext(Ctx);
  if (!c) throw new Error('useStepUp은 StepUpProvider 안에서만 쓴다.');
  return c;
}

export function StepUpProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<((ok: boolean) => void) | null>(null);

  const ensure = useCallback<Ensure>(() => {
    const me = selectSession(store.getState()).me;
    if (!me?.security.totpEnabled) return Promise.resolve(false);
    if (isMfaFresh(me.security.mfaAt)) return Promise.resolve(true);
    setCode('');
    setError(null);
    setOpen(true);
    return new Promise<boolean>((resolve) => {
      pending.current = resolve;
    });
  }, []);

  const finish = (ok: boolean) => {
    setOpen(false);
    pending.current?.(ok);
    pending.current = null;
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { accessToken } = selectSession(store.getState());
    if (!accessToken) return finish(false);
    setBusy(true);
    setError(null);
    try {
      const t = (await authApi.totpVerify(accessToken, code.trim())).accessToken;
      store.dispatch(sessionActions.setSession({ accessToken: t, me: await authApi.me(t) }));
      finish(true);
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Ctx.Provider value={ensure}>
      {children}
      <Dialog
        open={open}
        onOpenChange={(o) => (o ? undefined : finish(false))}
        title="본인 확인"
        description="민감 정보를 열거나 저장하려면 인증 앱의 6자리 코드를 입력하세요."
      >
        <form onSubmit={submit} noValidate style={{ display: 'flex', flexDirection: 'column', gap: 'var(--space-4)' }}>
          <TextField
            label="인증 코드"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" block loading={busy} disabled={!/^\d{6}$/.test(code.trim())}>
            확인
          </Button>
        </form>
      </Dialog>
    </Ctx.Provider>
  );
}

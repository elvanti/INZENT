import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { AuthSplit, Button, Notice, OtpInput, OTP_LENGTH, PasswordField, TextField } from '@yuzu/ui';
import { useFinishLogin } from './components/useFinishLogin';
import { RecentBadge, SocialLogin } from './components/SocialLogin';
import { lastLoginMethod, rememberLoginMethod } from './browser';
import type { LoginMethod } from './model/oauth';
import styles from './components/AuthForms.module.css';
import { apiErrorOf, authApi } from '../../platform/api';
import { selectIsAuthenticated } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';

/** 시안 A18: 이메일·비밀번호가 틀리면 두 칸을 빨갛게 하고 비밀번호 칸 아래에 이 문구 */
const BAD_LOGIN = '이메일 혹은 비밀번호가 일치하지 않습니다.';

export function LoginPage() {
  const authed = useAppSelector(selectIsAuthenticated);
  // 소셜 로그인에서 2단계 인증이 필요하면 그 대기 토큰과 업체(via)를 들고 이 화면으로 온다(OAuthCallbackPage)
  const nav = useLocation().state as { from?: string; mfaToken?: string; via?: LoginMethod } | null;
  const from = nav?.from ?? '/';
  const finish = useFinishLogin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(nav?.mfaToken ?? null);
  const [via, setVia] = useState<LoginMethod>(nav?.mfaToken && nav.via ? nav.via : 'email');
  const last = lastLoginMethod();
  const [code, setCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [badLogin, setBadLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  if (authed) return <Navigate to={from} replace />;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    setBadLogin(false);
    try {
      await fn();
    } catch (e) {
      const err = apiErrorOf(e);
      // 비밀번호 화면의 틀린 계정만 칸 아래 문구로. 잠금·속도 제한 등은 서버 문구를 그대로
      if (!mfaToken && err.code === 'invalid_credentials') setBadLogin(true);
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await authApi.login({ email: email.trim(), password });
      setVia('email');
      if ('mfaRequired' in r) {
        setMfaToken(r.mfaToken);
        setPassword('');
      } else {
        rememberLoginMethod('email');
        await finish(r.accessToken, { from });
      }
    });
  };
  const verify = (raw: string) => {
    if (busy) return;
    void run(async () => {
      const c = raw.trim().toUpperCase();
      const r = await authApi.loginMfa(
        useRecovery ? { mfaToken: mfaToken!, recoveryCode: c } : { mfaToken: mfaToken!, code: c },
      );
      rememberLoginMethod(via);
      await finish(r.accessToken, { from });
    });
  };
  const submitMfa = (e: FormEvent) => {
    e.preventDefault();
    verify(code);
  };
  const editCode = (v: string) => {
    setCode(v);
    setError(null);
  };

  if (mfaToken)
    return (
      <AuthSplit
        title="2단계 인증"
        description={
          useRecovery ? '보관해 둔 복구 코드(XXXX-XXXX)를 입력해주세요' : '인증 앱의 6자리 코드를 입력해주세요'
        }
        art="ring"
        // 확인 중에는 처음으로 가지 못한다(진행 중인 확인이 끝나며 앞 로그인을 마저 끝내지 않게)
        back={{ label: '처음으로', disabled: busy, onClick: () => (setMfaToken(null), setCode(''), setError(null)) }}
      >
        <form className={styles.mfa} onSubmit={submitMfa} noValidate>
          {useRecovery ? (
            <TextField
              label="복구 코드"
              hideLabel
              placeholder="XXXX-XXXX"
              autoComplete="one-time-code"
              maxLength={9}
              value={code}
              onChange={(e) => editCode(e.target.value)}
              invalid={Boolean(error)}
              required
            />
          ) : (
            // 6자리가 차면 바로 확인한다(붙여넣기도 그대로)
            <OtpInput value={code} onChange={editCode} onComplete={verify} invalid={Boolean(error)} disabled={busy} />
          )}
          {error ? (
            <p role="alert" className={styles.mfaError}>
              {error}
            </p>
          ) : null}
          <Button type="submit" block loading={busy} disabled={useRecovery ? !code.trim() : code.length < OTP_LENGTH}>
            확인
          </Button>
        </form>
        <button
          type="button"
          className={styles.textAction}
          onClick={() => (setUseRecovery((v) => !v), setCode(''), setError(null))}
        >
          {useRecovery ? '인증 코드로 입력' : '복구 코드 사용'}
        </button>
      </AuthSplit>
    );

  return (
    <AuthSplit title="로그인" logo>
      <form className={styles.login} onSubmit={submitPassword} noValidate>
        <div className={styles.fields}>
          <TextField
            label="이메일"
            hideLabel
            placeholder="이메일"
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => (setEmail(e.target.value), setBadLogin(false))}
            invalid={badLogin}
            required
          />
          <PasswordField
            label="비밀번호"
            hideLabel
            placeholder="비밀번호"
            autoComplete="current-password"
            value={password}
            onChange={(e) => (setPassword(e.target.value), setBadLogin(false))}
            error={badLogin ? BAD_LOGIN : undefined}
            required
          />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
        </div>
        <Button type="submit" block loading={busy} disabled={!email || !password}>
          로그인
          {last === 'email' ? <RecentBadge /> : null}
        </Button>
      </form>
      <div className={styles.links}>
        <Link to="/signup" state={{ from }}>
          회원가입
        </Link>
        <Link to="/forgot-password">아이디/비밀번호 찾기</Link>
      </div>
      <SocialLogin from={from} />
    </AuthSplit>
  );
}

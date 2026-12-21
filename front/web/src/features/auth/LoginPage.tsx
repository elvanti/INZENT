import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { AuthCard, Button, Notice, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { useFinishLogin } from './components/useFinishLogin';
import { RecentBadge, SocialLogin } from './components/SocialLogin';
import { lastLoginMethod, rememberLoginMethod } from './browser';
import type { LoginMethod } from './model/oauth';
import { apiErrorOf, authApi } from '../../platform/api';
import { selectIsAuthenticated } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';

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
  const [busy, setBusy] = useState(false);
  if (authed) return <Navigate to={from} replace />;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(apiErrorOf(e).message);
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
  const submitMfa = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const c = code.trim().toUpperCase();
      const r = await authApi.loginMfa(
        useRecovery ? { mfaToken: mfaToken!, recoveryCode: c } : { mfaToken: mfaToken!, code: c },
      );
      rememberLoginMethod(via);
      await finish(r.accessToken, { from });
    });
  };

  if (mfaToken)
    return (
      <AuthCard title="2단계 인증">
        <form className={page.form} onSubmit={submitMfa} noValidate>
          <p className={page.note}>
            {useRecovery ? '보관해 둔 복구 코드(XXXX-XXXX)를 입력하세요.' : '인증 앱의 6자리 코드를 입력하세요.'}
          </p>
          <TextField
            label={useRecovery ? '복구 코드' : '인증 코드'}
            inputMode={useRecovery ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            maxLength={useRecovery ? 9 : 6}
            value={code}
            onChange={(e) => setCode(e.target.value)}
            required
          />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" block size="lg" loading={busy}>
            확인
          </Button>
          <Button variant="ghost" onClick={() => (setUseRecovery((v) => !v), setCode(''))}>
            {useRecovery ? '인증 코드로 입력' : '복구 코드 사용'}
          </Button>
          {/* 확인 중에는 처음으로 가지 못한다(진행 중인 확인이 끝나며 앞 로그인을 마저 끝내지 않게) */}
          <Button variant="ghost" disabled={busy} onClick={() => (setMfaToken(null), setCode(''))}>
            처음으로
          </Button>
        </form>
      </AuthCard>
    );

  return (
    <AuthCard
      title="INZENT 로그인"
      footer={
        <>
          <Link to="/signup" state={{ from }}>
            회원가입
          </Link>
          <Link to="/forgot-password">비밀번호를 잊었어요</Link>
        </>
      }
    >
      <form className={page.form} onSubmit={submitPassword} noValidate>
        <TextField
          label="이메일"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
        <TextField
          label="비밀번호"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
        <Button type="submit" block size="lg" loading={busy} disabled={!email || !password}>
          로그인
          {last === 'email' ? <RecentBadge /> : null}
        </Button>
      </form>
      <SocialLogin from={from} />
    </AuthCard>
  );
}

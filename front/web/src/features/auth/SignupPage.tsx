import { useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation } from 'react-router';
import { AuthCard, Button, Notice, TextField } from '@bozone/ui';
import { PASSWORD_MIN } from './model/roles';
import page from '@bozone/ui/styles/page.module.css';
import styles from './components/auth.module.css';
import { useFinishLogin } from './components/useFinishLogin';
import { apiErrorOf, authApi } from '../../platform/api';
import { selectIsAuthenticated } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';

export function SignupPage() {
  const authed = useAppSelector(selectIsAuthenticated);
  // 초대 링크 등에서 넘어왔으면 가입 후 그곳으로(초대 수락 화면이 그 조직으로 전환)
  const from = (useLocation().state as { from?: string } | null)?.from;

  const finish = useFinishLogin();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (authed) return <Navigate to={from ?? '/'} replace />;

  const pwError = password && password.length < PASSWORD_MIN ? `${PASSWORD_MIN}자 이상으로 정해 주세요.` : undefined;
  const confirmError = confirm && confirm !== password ? '비밀번호가 서로 다릅니다.' : undefined;
  const ok = name.trim() && email.trim() && password.length >= PASSWORD_MIN && confirm === password;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!ok) return;
    setBusy(true);
    setError(null);
    try {
      const s = await authApi.signup({ name: name.trim(), email: email.trim(), password });
      const l = await authApi.login({ email: email.trim(), password });
      if ('mfaRequired' in l) throw new Error('unexpected_mfa'); // 새 계정은 TOTP가 없다
      await finish(l.accessToken, { preferredTenantId: s.tenantId, from });
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="회원가입"
      footer={
        <Link to="/login" state={{ from }}>
          이미 계정이 있어요
        </Link>
      }
    >
      <form className={page.form} onSubmit={submit} noValidate>
        <TextField
          label="이름"
          required
          autoComplete="name"
          maxLength={50}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextField
          label="이메일"
          type="email"
          required
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="비밀번호"
          type="password"
          required
          autoComplete="new-password"
          help={`${PASSWORD_MIN}자 이상. 긴 문장형 비밀번호를 권합니다.`}
          error={pwError}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <TextField
          label="비밀번호 확인"
          type="password"
          required
          autoComplete="new-password"
          error={confirmError}
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
        <p className={styles.muted}>
          가입 직후 <Link to="/legal">서비스 이용약관·개인정보 처리방침·처리 위탁</Link>에 동의해야 서비스를 쓸 수
          있습니다.
        </p>
        <Button type="submit" block size="lg" loading={busy} disabled={!ok}>
          가입하기
        </Button>
      </form>
    </AuthCard>
  );
}

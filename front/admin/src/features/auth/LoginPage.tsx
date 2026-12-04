import { AuthCard, Button, OtpInput, TextField } from '@inzent/ui';
import { useState, type FormEvent } from 'react';
import { setAccessToken } from '../../platform/api';
import { login, loginMfa, type Operator } from './api';
import styles from './auth.module.css';

export function LoginPage({ onLogin }: { onLogin: (op: Operator) => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaToken, setMfaToken] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : '오류가 났습니다.');
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      setMfaToken((await login(email, password)).mfaToken);
      setPassword('');
    });
  };
  const verify = (value: string) =>
    run(async () => {
      const r = await loginMfa(mfaToken!, value);
      setAccessToken(r.accessToken);
      onLogin(r.operator);
    }).finally(() => setCode(''));

  if (mfaToken)
    return (
      <AuthCard title="인증 코드">
        <div className={styles.form}>
          <p className={styles.hint}>인증 앱의 6자리를 넣어 주세요.</p>
          <OtpInput value={code} onChange={setCode} onComplete={(v) => void verify(v)} />
          {error ? <p className={styles.error}>{error}</p> : null}
          <Button block loading={busy} disabled={code.length !== 6} onClick={() => void verify(code)}>
            로그인
          </Button>
          <Button block variant="ghost" onClick={() => setMfaToken(null)}>
            처음으로
          </Button>
        </div>
      </AuthCard>
    );

  return (
    <AuthCard title="내부 도구 로그인">
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label="이메일"
          type="email"
          autoComplete="username"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <TextField
          label="비밀번호"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {error ? <p className={styles.error}>{error}</p> : null}
        <Button type="submit" block loading={busy} disabled={!email || !password}>
          다음
        </Button>
      </form>
    </AuthCard>
  );
}

import { useMemo, useState, type FormEvent } from 'react';
import { Link, useLocation } from 'react-router';
import { Button, Notice, TextField } from '@bozone/ui';
import { AuthCard } from '../features/auth/AuthCard';
import styles from '../features/auth/AuthCard.module.css';
import { fragmentToken } from '../features/auth/flow';
import { apiErrorOf, authApi } from '../platform/api';
import { PASSWORD_MIN } from './SignupPage';

export function ResetPasswordPage() {
  const { hash } = useLocation();
  const token = useMemo(() => fragmentToken(hash), [hash]);
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.resetConfirm(token, password);
      setDone(true);
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="새 비밀번호" footer={<Link to="/login">로그인으로</Link>}>
      {!token ? (
        <Notice role="alert" tone="danger">
          링크가 올바르지 않습니다. 메일의 링크를 다시 눌러 주세요.
        </Notice>
      ) : done ? (
        <Notice role="status" tone="success">
          비밀번호를 바꿨습니다. 모든 기기에서 로그아웃되었으니 새 비밀번호로 로그인해 주세요.
        </Notice>
      ) : (
        <form className={styles.form} onSubmit={submit} noValidate>
          <TextField
            label="새 비밀번호"
            type="password"
            required
            autoComplete="new-password"
            help={`${PASSWORD_MIN}자 이상`}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" block size="lg" loading={busy} disabled={password.length < PASSWORD_MIN}>
            비밀번호 바꾸기
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

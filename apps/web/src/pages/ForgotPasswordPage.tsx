import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { Button, Notice, TextField } from '@bozone/ui';
import { AuthCard } from '../features/auth/AuthCard';
import styles from '../features/auth/AuthCard.module.css';
import { apiErrorOf, authApi } from '../platform/api';

export function ForgotPasswordPage() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await authApi.resetRequest(email.trim());
      setSent(true);
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthCard title="비밀번호 재설정" footer={<Link to="/login">로그인으로</Link>}>
      {sent ? (
        // 가입 여부를 드러내지 않는다(서버도 항상 202)
        <Notice role="status" tone="success">
          가입된 이메일이면 재설정 링크를 보냈습니다. 링크는 30분 동안 한 번만 쓸 수 있습니다.
        </Notice>
      ) : (
        <form className={styles.form} onSubmit={submit} noValidate>
          <TextField
            label="이메일"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" block size="lg" loading={busy} disabled={!email.trim()}>
            재설정 링크 받기
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

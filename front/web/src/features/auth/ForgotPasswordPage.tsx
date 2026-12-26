import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { AuthSplit, Button, Notice, TextField } from '@yuzu/ui';
import styles from './components/AuthForms.module.css';
import { apiErrorOf, authApi } from '../../platform/api';

/**
 * 아이디/비밀번호 찾기(로그인 시안의 '아이디/비밀번호 찾기'). 아이디는 가입한 이메일이라 안내만 하고(2026-12-26 사용자 결정:
 * 계정 정보를 드러내는 조회는 두지 않는다), 비밀번호는 재설정 링크를 보낸다.
 */
export function ForgotPasswordPage() {
  const navigate = useNavigate();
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
    <AuthSplit title="아이디/비밀번호 찾기" back={{ label: '로그인으로', onClick: () => navigate('/login') }}>
      <section className={styles.section} aria-labelledby="find-id">
        <h2 id="find-id" className={styles.sectionTitle}>
          아이디 찾기
        </h2>
        <p className={styles.sectionNote}>
          아이디는 가입할 때 쓴 이메일 주소예요. 기억나는 이메일로 아래에서 비밀번호 재설정 링크를 받아 보세요. 가입된
          이메일이면 메일이 도착해요.
        </p>
      </section>
      <section className={styles.section} aria-labelledby="reset-password">
        <h2 id="reset-password" className={styles.sectionTitle}>
          비밀번호 재설정
        </h2>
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
              placeholder="가입한 이메일"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            {error ? (
              <Notice role="alert" tone="danger">
                {error}
              </Notice>
            ) : null}
            <Button type="submit" block loading={busy} disabled={!email.trim()}>
              재설정 링크 받기
            </Button>
          </form>
        )}
      </section>
    </AuthSplit>
  );
}

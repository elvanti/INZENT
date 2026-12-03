// 첫 설정: jobs operator:add 가 준 링크(#/setup?token=…) → 비밀번호 → 인증 앱 등록(QR) → 코드 확인.
import { AuthCard, Button, OtpInput, QrCode, TextField } from '@bozone/ui';
import { useState, type FormEvent } from 'react';
import { go } from '../../platform/route';
import { setupConfirm, setupPassword } from './api';
import styles from './auth.module.css';

const toDataUrl = async (text: string) => (await import('qrcode')).toDataURL(text, { margin: 1, width: 192 });

export function SetupPage({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [uri, setUri] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  if (!token)
    return (
      <AuthCard title="설정 링크 필요">
        <p className={styles.hint}>관리자에게 받은 설정 링크로 들어와 주세요.</p>
      </AuthCard>
    );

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
  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    if (password !== again) return setError('두 비밀번호가 다릅니다.');
    void run(async () => setUri((await setupPassword(token, password)).otpauthUri));
  };
  const confirm = (value: string) =>
    run(async () => {
      await setupConfirm(token, value);
      setDone(true);
    });

  if (done)
    return (
      <AuthCard title="설정 완료">
        <p className={styles.hint}>이제 이메일·비밀번호·인증 코드로 로그인합니다.</p>
        <Button block onClick={() => go('login')}>
          로그인으로
        </Button>
      </AuthCard>
    );

  if (uri)
    return (
      <AuthCard title="인증 앱 등록">
        <div className={styles.form}>
          <p className={styles.hint}>인증 앱(Google Authenticator 등)으로 QR 을 찍고, 앱에 나온 6자리를 넣어 주세요.</p>
          <div className={styles.qr}>
            <QrCode text={uri} toDataUrl={toDataUrl} alt="인증 앱 등록용 QR 코드" />
          </div>
          <OtpInput value={code} onChange={setCode} onComplete={(v) => void confirm(v)} />
          {error ? <p className={styles.error}>{error}</p> : null}
          <Button block loading={busy} disabled={code.length !== 6} onClick={() => void confirm(code)}>
            확인
          </Button>
        </div>
      </AuthCard>
    );

  return (
    <AuthCard title="내부 도구 계정 설정">
      <form className={styles.form} onSubmit={submitPassword} noValidate>
        <TextField
          label="새 비밀번호"
          type="password"
          autoComplete="new-password"
          help="12자 이상"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <TextField
          label="비밀번호 확인"
          type="password"
          autoComplete="new-password"
          value={again}
          onChange={(e) => setAgain(e.target.value)}
        />
        {error ? <p className={styles.error}>{error}</p> : null}
        <Button type="submit" block loading={busy} disabled={password.length < 12}>
          다음
        </Button>
      </form>
    </AuthCard>
  );
}

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { ENC_FIELD_TYPE_IDS } from '@bozone/shared';
import { Button, Notice, TextField } from '@bozone/ui';
import { AuthCard } from '../features/auth/AuthCard';
import styles from '../features/auth/AuthCard.module.css';
import { signApi, type OpenResult } from '../features/sign/api';
import { SignaturePad } from '../features/sign/SignaturePad';
import { apiErrorOf } from '../platform/api';
import { encryptBytesForRecipients, sha256Hex } from '../platform/keystore';

export const PARTY_ROLE_LABELS: Record<string, string> = {
  insured: '피보험자',
  guardian_father: '친권자(부)',
  guardian_mother: '친권자(모)',
  contractor: '계약자',
  beneficiary: '수익자',
  reward_recipient: '보상 수령인',
  claimant: '청구인',
  account_holder: '예금주',
  vet: '수의사',
};
const CLOSED: Record<string, string> = {
  submitted: '이미 서명을 제출한 링크입니다.',
  expired: '링크 유효 기간이 지났습니다. 담당 설계사에게 새 링크를 요청해 주세요.',
  revoked: '담당 설계사가 회수한 링크입니다.',
  locked: '본인 확인을 여러 번 틀려 잠긴 링크입니다. 담당 설계사에게 새 링크를 요청해 주세요.',
};
/** 서명할 때 보여 준 내용(증빙 해시의 원문). 가린 이름·보험사·역할·만료 */
export const previewText = (o: OpenResult) =>
  `bozone 비대면 서명\n피보험자 ${o.insuredName}\n보험사 ${o.insurers.join(', ')}\n서명 ${o.roles.join(', ')}\n만료 ${o.expiresAt}`;

/** 고객용 비대면 서명(로그인 없음): 열람 → 생년월일 확인 → 손글씨 서명 → 이 브라우저에서 설계사 기기 키로 암호화해 제출 */
export function SignPage() {
  const { hash } = useLocation();
  const token = useMemo(() => /[#&]t=([A-Za-z0-9_-]{43})/.exec(hash)?.[1] ?? null, [hash]);
  const [info, setInfo] = useState<OpenResult | null>(null);
  const [step, setStep] = useState<'loading' | 'closed' | 'verify' | 'sign' | 'done'>('loading');
  const [message, setMessage] = useState<string | null>(null);
  const [birth, setBirth] = useState('');
  const [names, setNames] = useState<Record<string, string>>({});
  const [pads, setPads] = useState<Record<string, Uint8Array | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token) {
      setStep('closed');
      setMessage('링크가 올바르지 않습니다. 받은 문자의 링크를 다시 눌러 주세요.');
      return;
    }
    signApi
      .open(token)
      .then((o) => {
        setInfo(o);
        if (o.status !== 'opened') return (setStep('closed'), setMessage(CLOSED[o.status] ?? '쓸 수 없는 링크입니다.'));
        setStep(o.verified ? 'sign' : 'verify');
      })
      .catch((e: unknown) => (setStep('closed'), setMessage(apiErrorOf(e).message)));
  }, [token]);

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await signApi.verify(token!, birth);
      if (r.ok) setStep('sign');
      else if (r.status === 'locked') {
        setStep('closed');
        setMessage(CLOSED.locked!);
      } else setError(`생년월일이 맞지 않습니다. 남은 기회 ${r.remainingAttempts}번`);
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };

  const ready = info !== null && info.roles.every((r) => (names[r] ?? '').trim() && pads[r]);
  const submit = async () => {
    if (!info || !ready) return;
    setBusy(true);
    setError(null);
    try {
      const k = await signApi.keys(token!);
      const preview = await sha256Hex(new TextEncoder().encode(previewText(info)));
      const { dataKey, envelopes } = await encryptBytesForRecipients(
        { tenantId: k.tenantId, generation: k.generation, recipients: k.keys },
        info.roles.map((r) => ({ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes: pads[r]! })),
      );
      await signApi.submit(
        token!,
        dataKey,
        info.roles.map((r, i) => ({
          role: r,
          signerName: names[r]!.trim(),
          previewSha256: preview,
          image: envelopes[i]!,
          sizeBytes: pads[r]!.length,
        })),
      );
      setPads({});
      setStep('done');
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthCard title="보험금 청구 서명">
      {step === 'loading' ? <p role="status">확인하는 중…</p> : null}
      {step === 'closed' ? (
        <Notice role="alert" tone="warning">
          {message}
        </Notice>
      ) : null}
      {info && (step === 'verify' || step === 'sign') ? (
        <Notice>
          피보험자 {info.insuredName} · {info.insurers.join(', ') || '보험사 미정'} 청구에 서명합니다.{' '}
          {new Date(info.expiresAt).toLocaleString('ko-KR')}까지 유효합니다.
        </Notice>
      ) : null}
      {step === 'verify' ? (
        <form className={styles.form} onSubmit={(e) => void verify(e)} noValidate>
          <p className={styles.muted}>본인 확인을 위해 피보험자의 생년월일을 입력해 주세요.</p>
          <TextField label="생년월일" type="date" required value={birth} onChange={(e) => setBirth(e.target.value)} />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" block size="lg" loading={busy} disabled={!/^\d{4}-\d{2}-\d{2}$/.test(birth)}>
            확인
          </Button>
        </form>
      ) : null}
      {step === 'sign' && info ? (
        <div className={styles.form}>
          {info.roles.map((r) => (
            <section key={r} className={styles.form} aria-label={`${PARTY_ROLE_LABELS[r] ?? r} 서명`}>
              <TextField
                label={`${PARTY_ROLE_LABELS[r] ?? r} 이름`}
                required
                maxLength={50}
                autoComplete="name"
                value={names[r] ?? ''}
                onChange={(e) => setNames((n) => ({ ...n, [r]: e.target.value }))}
              />
              <SignaturePad
                label={PARTY_ROLE_LABELS[r] ?? r}
                onChange={(png) => setPads((p) => ({ ...p, [r]: png }))}
              />
            </section>
          ))}
          <p className={styles.muted}>서명 이미지는 이 휴대폰에서 암호화되어 담당 설계사만 열 수 있습니다.</p>
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button block size="lg" loading={busy} disabled={!ready} onClick={() => void submit()}>
            서명 제출
          </Button>
        </div>
      ) : null}
      {step === 'done' ? (
        <Notice role="status" tone="success">
          서명을 제출했습니다. 이 창을 닫아도 됩니다.
        </Notice>
      ) : null}
    </AuthCard>
  );
}

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { ENC_FIELD_TYPE_IDS } from '@inzent/shared';
import { Button, Notice, TextField, maskDate, parseIsoDate } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { apiErrorOf } from '../../../platform/api/client';
import { encryptBytesForRecipients, sha256Hex } from '../../../platform/keystore';
import { signApi, type OpenResult } from '../api';
import { previewText } from '../model/preview';
import { PARTY_ROLE_LABELS } from '../model/roles';
import { SignaturePad } from './SignaturePad';

const CLOSED: Record<string, string> = {
  submitted: '이미 서명을 제출한 링크입니다.',
  expired: '링크 유효 기간이 지났습니다. 담당 설계사에게 새 링크를 요청해 주세요.',
  revoked: '담당 설계사가 회수한 링크입니다.',
  locked: '본인 확인을 여러 번 틀려 잠긴 링크입니다. 담당 설계사에게 새 링크를 요청해 주세요.',
};
/** 고객용 비대면 서명(로그인 없음): 열람 → 생년월일 확인 → 손글씨 서명 → 이 브라우저에서 설계사 기기 키로 암호화해 제출 */
export function SignFlow() {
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
  // 지금 화면의 링크. 다른 링크로 바뀐 뒤 끝난 앞 링크의 응답(열기·제출)은 버린다
  const current = useRef(token);
  // 렌더가 아니라 커밋 뒤에 바꾼다(버려진 렌더가 화면의 링크 응답을 무효로 만들지 않게)
  useLayoutEffect(() => {
    current.current = token;
  }, [token]);

  useEffect(() => {
    // 링크가 바뀌면 앞 링크에서 받은 서명·이름·확인 상태를 버린다(다른 사람 링크에 앞 서명이 제출되지 않게)
    setInfo(null);
    setStep('loading');
    setMessage(null);
    setBirth('');
    setNames({});
    setPads({});
    setError(null);
    setBusy(false);
    if (!token) {
      setStep('closed');
      setMessage('링크가 올바르지 않습니다. 받은 문자의 링크를 다시 눌러 주세요.');
      return;
    }
    signApi
      .open(token)
      .then((o) => {
        if (current.current !== token) return;
        setInfo(o);
        if (o.status !== 'opened') return (setStep('closed'), setMessage(CLOSED[o.status] ?? '쓸 수 없는 링크입니다.'));
        setStep(o.verified ? 'sign' : 'verify');
      })
      .catch((e: unknown) => {
        if (current.current !== token) return;
        setStep('closed');
        setMessage(apiErrorOf(e).message);
      });
  }, [token]);

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    const mine = token;
    setBusy(true);
    setError(null);
    try {
      const r = await signApi.verify(token!, birth);
      if (current.current !== mine) return; // 그 사이 다른 링크로 바뀌었다
      if (r.ok) setStep('sign');
      else if (r.status === 'locked') {
        setStep('closed');
        setMessage(CLOSED.locked!);
      } else setError(`생년월일이 맞지 않습니다. 남은 기회 ${r.remainingAttempts}번`);
    } catch (err) {
      if (current.current === mine) setError(apiErrorOf(err).message);
    } finally {
      if (current.current === mine) setBusy(false);
    }
  };

  const ready = info !== null && info.roles.every((r) => (names[r] ?? '').trim() && pads[r]);
  const submit = async () => {
    if (!info || !ready) return;
    const mine = token;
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
      if (current.current !== mine) return;
      setPads({});
      setStep('done');
    } catch (err) {
      if (current.current === mine) setError(apiErrorOf(err).message);
    } finally {
      if (current.current === mine) setBusy(false);
    }
  };

  return (
    <>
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
        <form className={page.form} onSubmit={(e) => void verify(e)} noValidate>
          <p className={page.note}>본인 확인을 위해 피보험자의 생년월일을 입력해 주세요.</p>
          <TextField
            label="생년월일"
            required
            inputMode="numeric"
            autoComplete="bday"
            placeholder="예: 19900704"
            help="숫자 8자리로 적어 주세요."
            maxLength={10}
            value={birth}
            onChange={(e) => setBirth(maskDate(e.target.value))}
          />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" block size="lg" loading={busy} disabled={!parseIsoDate(birth)}>
            확인
          </Button>
        </form>
      ) : null}
      {step === 'sign' && info ? (
        <div className={page.form}>
          {info.roles.map((r) => (
            <section key={r} className={page.form} aria-label={`${PARTY_ROLE_LABELS[r] ?? r} 서명`}>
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
                onChange={(png) => {
                  if (token === current.current) setPads((p) => ({ ...p, [r]: png })); // 지난 링크의 칸에서 온 값은 버린다
                }}
              />
            </section>
          ))}
          <p className={page.note}>서명 이미지는 이 휴대폰에서 암호화되어 담당 설계사만 열 수 있습니다.</p>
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
    </>
  );
}

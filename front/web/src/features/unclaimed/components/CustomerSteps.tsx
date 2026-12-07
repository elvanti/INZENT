import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { encryptRsaPkcs1, uuidV7 } from '@inzent/crypto-core';
import { createCoverageMatcher, ENC_FIELD_TYPE_IDS, SAMPLE_COVERAGE_MASTER } from '@inzent/shared';
import { Button, Notice, Select, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { ApiError, apiErrorOf } from '../../../platform/api/client';
import { encryptBytesForRecipients, envelopeBytes, sha256Hex } from '../../../platform/keystore';
import { unclaimedPublicApi, type OpenResult } from '../publicApi';
import { AUTH_APPS, insuranceInput, medicalInput, registerInput, TELECOMS, type Person } from '../model/codefInputs';
import {
  afterCodef,
  buildSubmission,
  checkCredit4uId,
  checkCredit4uPassword,
  HIRA_YEARS,
  lookbackRange,
  twoWayExtra,
  type CodefApi,
  type Step,
} from '../model/customerFlow';
import styles from './CustomerSteps.module.css';

const CLOSED: Record<string, string> = {
  submitted: '이미 조회 결과를 보낸 링크입니다.',
  expired: '링크 유효 기간이 지났습니다. 담당 설계사에게 새 링크를 요청해 주세요.',
  revoked: '담당 설계사가 회수한 링크입니다.',
  locked: '본인 확인을 여러 번 틀려 잠긴 링크입니다. 담당 설계사에게 새 링크를 요청해 주세요.',
};
const DONE_TEXT = '조회가 끝났습니다. 담당 설계사가 확인합니다.';
const digits = (s: string) => s.replace(/\D/g, '');

/** 중계 오류 → 안내. 5xx 본문 code 는 서버가 가리므로 상태 번호로 나눈다 */
function relayError(e: unknown): { closed: boolean; message: string } {
  if (e instanceof ApiError && e.status === 503)
    return { closed: false, message: '지금은 조회할 수 없습니다. 담당 설계사에게 알려 주세요.' };
  if (e instanceof ApiError && e.status === 502)
    return { closed: false, message: '조회 기관 연결이 원활하지 않습니다. 잠시 뒤 다시 시도해 주세요.' };
  const err = apiErrorOf(e);
  if (err.code === 'link_unusable')
    return { closed: true, message: '더 쓸 수 없는 링크입니다. 담당 설계사에게 새 링크를 요청해 주세요.' };
  return { closed: false, message: err.message };
}

type Phase = 'loading' | 'closed' | 'verify' | 'steps' | 'done';

/** 고객용 미청구 조회(로그인 없음): 생년월일 확인 → 진료 내역 → 보험 계약 → 이 브라우저에서 설계사 기기 키로 암호화해 제출 */
export function CustomerSteps() {
  const { hash } = useLocation();
  const token = useMemo(() => /[#&]t=([A-Za-z0-9_-]{43})/.exec(hash)?.[1] ?? null, [hash]);
  const [info, setInfo] = useState<OpenResult | null>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [step, setStep] = useState<Step>({ kind: 'medical' });
  const [message, setMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [birth, setBirth] = useState('');
  const [person, setPerson] = useState<Person>({ name: '', rrn: '', phone: '', telecom: '0', authApp: '1' });
  const [acc, setAcc] = useState({ id: '', password: '', email: '' });
  const [answer, setAnswer] = useState('');
  // 2way 는 1차 입력을 그대로 다시 보내고 그 위에 추가 인증 값을 더한다(입력값은 이 화면 메모리에만)
  const firstInput = useRef<Partial<Record<CodefApi, Record<string, unknown>>>>({});
  const results = useRef<{ medical?: unknown; insurance?: unknown }>({});
  const range = useRef(lookbackRange(new Date(), HIRA_YEARS));
  const current = useRef(token);
  useLayoutEffect(() => {
    current.current = token;
  }, [token]);

  const close = (m: string) => {
    // 더 쓸 수 없는 링크면 입력한 주민번호·비밀번호·조회 결과를 바로 버린다(탭을 닫을 때까지 남기지 않게)
    forget();
    setPhase('closed');
    setMessage(m);
  };
  const forget = () => {
    firstInput.current = {};
    results.current = {};
    setPerson({ name: '', rrn: '', phone: '', telecom: '0', authApp: '1' });
    setAcc({ id: '', password: '', email: '' });
    setAnswer('');
  };

  useEffect(() => {
    // 링크가 바뀌면 앞 링크의 입력·조회 결과를 버린다(다른 사람 링크로 제출되지 않게)
    forget();
    setInfo(null);
    setPhase('loading');
    setStep({ kind: 'medical' });
    setMessage(null);
    setNotice(null);
    setBusy(false);
    setBirth('');
    if (!token) return close('링크가 올바르지 않습니다. 받은 문자의 링크를 다시 눌러 주세요.');
    unclaimedPublicApi
      .open(token)
      .then((o) => {
        if (current.current !== token) return;
        setInfo(o);
        if (o.status !== 'opened' && o.status !== 'pending') return close(CLOSED[o.status] ?? '쓸 수 없는 링크입니다.');
        if (!o.codefPublicKey) return close('지금은 조회할 수 없습니다. 담당 설계사에게 알려 주세요.');
        setPhase(o.verified ? 'steps' : 'verify');
      })
      .catch((e: unknown) => {
        if (current.current === token) close(apiErrorOf(e).message);
      });
  }, [token]);

  /** 화면 동작 하나: 진행 중 표시, 링크가 바뀌면 결과를 버린다 */
  const run = async (work: () => Promise<void>) => {
    const mine = token;
    setBusy(true);
    setNotice(null);
    try {
      await work();
    } catch (e) {
      if (current.current !== mine) return;
      const r = relayError(e);
      if (r.closed) close(r.message);
      else setNotice(r.message);
    } finally {
      if (current.current === mine) setBusy(false);
    }
  };

  const verify = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const r = await unclaimedPublicApi.verify(token!, birth);
      if (r.ok) setPhase('steps');
      else if (r.status === 'locked') close(CLOSED.locked!);
      else setNotice(`생년월일이 맞지 않습니다. 남은 기회 ${r.remainingAttempts}번`);
    });
  };

  const enc = (plain: string) => encryptRsaPkcs1(info!.codefPublicKey!, plain);

  /** CODEF 한 번 부르고 다음 단계로 */
  const call = async (api: CodefApi, input: Record<string, unknown>, twoWay: boolean) => {
    const mine = token;
    if (!twoWay) firstInput.current[api] = input;
    const body = twoWay ? { ...firstInput.current[api], ...input } : input;
    const res = await unclaimedPublicApi.codef(token!, api, twoWay, body);
    if (current.current !== mine) return;
    const t = afterCodef(api, step, res);
    if (t.done) results.current[t.done.api] = t.done.data;
    setAnswer('');
    setStep(t.step);
    setNotice(t.notice ?? null);
  };

  const personOk =
    person.name.trim().length > 0 && digits(person.rrn).length === 13 && /^01\d{8,9}$/.test(digits(person.phone));
  const cleanPerson = (): Person => ({
    ...person,
    name: person.name.trim(),
    rrn: digits(person.rrn),
    phone: digits(person.phone),
  });

  const requestMedical = (e: FormEvent) => {
    e.preventDefault();
    if (!personOk) return setNotice('이름·주민등록번호 13자리·휴대폰 번호를 확인해 주세요.');
    void run(() => call('medical', medicalInput(cleanPerson(), uuidV7()), false));
  };

  const requestInsurance = (e: FormEvent) => {
    e.preventDefault();
    if (step.kind !== 'insurance') return;
    const bad = checkCredit4uId(acc.id) ?? checkCredit4uPassword(acc.password);
    if (bad) return setNotice(bad);
    if (step.mode === 'register') {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(acc.email)) return setNotice('이메일 주소를 확인해 주세요.');
      void run(async () => call('register', await registerInput(acc, cleanPerson(), enc), false));
      return;
    }
    void run(async () =>
      call('insurance', await insuranceInput(acc, step.needIdentity ? cleanPerson() : null, enc), false),
    );
  };

  const continue2Way = (refresh = false) => {
    const api: CodefApi = step.kind === 'medicalWait' ? 'medical' : 'api' in step ? step.api : 'insurance';
    void run(() => call(api, twoWayExtra(step, answer.trim(), refresh), true));
  };

  const submit = () =>
    void run(async () => {
      const mine = token;
      const sub = buildSubmission(results.current.medical, results.current.insurance, {
        insuredName: person.name.trim(),
        range: range.current,
        matcher: createCoverageMatcher(SAMPLE_COVERAGE_MASTER),
        now: new Date(),
      });
      const bytes = new TextEncoder().encode(JSON.stringify(sub));
      const k = await unclaimedPublicApi.keys(token!);
      const { dataKey, envelopes } = await encryptBytesForRecipients(
        { tenantId: k.tenantId, generation: k.generation, recipients: k.keys },
        [{ fieldTypeId: ENC_FIELD_TYPE_IDS.file, bytes }],
      );
      const cipher = envelopes[0]!;
      await unclaimedPublicApi.submit(token!, dataKey, {
        cipher,
        sizeBytes: bytes.length,
        sha256Cipher: await sha256Hex(envelopeBytes(cipher)),
      });
      if (current.current !== mine) return;
      forget();
      setPhase('done');
    });

  const alert = notice ? (
    <Notice role="alert" tone="danger">
      {notice}
    </Notice>
  ) : null;

  return (
    <>
      {phase === 'loading' ? <p role="status">확인하는 중…</p> : null}
      {phase === 'closed' ? (
        <Notice role="alert" tone="warning">
          {message}
        </Notice>
      ) : null}
      {info && (phase === 'verify' || phase === 'steps') ? (
        <Notice>
          {info.customerName} 님의 진료 내역(최근 5년)과 보험 계약을 불러와 담당 설계사에게 보냅니다. 미청구 보험금과
          계약 전 알릴 의무(고지의무) 확인에 씁니다. {new Date(info.expiresAt).toLocaleString('ko-KR')}까지 유효합니다.
        </Notice>
      ) : null}

      {phase === 'verify' ? (
        <form className={page.form} onSubmit={verify} noValidate>
          <p className={page.note}>본인 확인을 위해 생년월일을 입력해 주세요.</p>
          <TextField label="생년월일" type="date" required value={birth} onChange={(e) => setBirth(e.target.value)} />
          {alert}
          <Button type="submit" block size="lg" loading={busy} disabled={!/^\d{4}-\d{2}-\d{2}$/.test(birth)}>
            확인
          </Button>
        </form>
      ) : null}

      {phase === 'steps' ? (
        <>
          <ol className={styles.progress} aria-label="진행 단계">
            <li data-active={step.kind === 'medical' || step.kind === 'medicalWait' || undefined}>진료 내역</li>
            <li data-active={['insurance', 'secure', 'sms', 'pass'].includes(step.kind) || undefined}>보험 계약</li>
            <li data-active={step.kind === 'ready' || undefined}>보내기</li>
          </ol>

          {step.kind === 'medical' ? (
            <form className={page.form} onSubmit={requestMedical} noValidate>
              <p className={page.note}>
                건강보험심사평가원 진료 내역(최근 5년)을 간편인증으로 불러옵니다. 요청하면 선택한 앱으로 인증 알림이
                갑니다.
              </p>
              <TextField
                label="이름"
                required
                autoComplete="name"
                maxLength={30}
                value={person.name}
                onChange={(e) => setPerson((p) => ({ ...p, name: e.target.value }))}
              />
              <TextField
                label="주민등록번호"
                required
                inputMode="numeric"
                autoComplete="off"
                maxLength={14}
                help="숫자 13자리. 조회에만 쓰고 저장하지 않습니다."
                value={person.rrn}
                onChange={(e) => setPerson((p) => ({ ...p, rrn: e.target.value }))}
              />
              <TextField
                label="휴대폰 번호"
                required
                inputMode="tel"
                autoComplete="tel"
                maxLength={13}
                value={person.phone}
                onChange={(e) => setPerson((p) => ({ ...p, phone: e.target.value }))}
              />
              <Select
                label="통신사"
                options={TELECOMS}
                value={person.telecom}
                onValueChange={(v) => setPerson((p) => ({ ...p, telecom: v }))}
              />
              <Select
                label="인증 앱"
                options={AUTH_APPS}
                value={person.authApp}
                onValueChange={(v) => setPerson((p) => ({ ...p, authApp: v }))}
              />
              {alert}
              <Button type="submit" block size="lg" loading={busy}>
                진료 내역 불러오기
              </Button>
            </form>
          ) : null}

          {step.kind === 'medicalWait' || step.kind === 'pass' ? (
            <div className={page.form}>
              <p className={page.note}>
                {step.kind === 'pass'
                  ? '휴대폰 PASS 앱에서 본인인증을 승인한 뒤 아래 버튼을 눌러 주세요.'
                  : '선택한 인증 앱에서 인증을 승인한 뒤 아래 버튼을 눌러 주세요.'}
              </p>
              {alert}
              <Button block size="lg" loading={busy} onClick={() => continue2Way()}>
                승인했어요
              </Button>
            </div>
          ) : null}

          {step.kind === 'insurance' ? (
            <form className={page.form} onSubmit={requestInsurance} noValidate>
              <p className={page.note}>
                {step.mode === 'register'
                  ? '내보험다보여 계정을 만듭니다. 휴대폰 본인인증을 거칩니다.'
                  : '내보험다보여(신용정보원) 계정으로 가입한 보험 계약과 실손 지급 내역을 불러옵니다.'}
              </p>
              {step.needIdentity ? (
                <p className={page.note}>앞에서 입력한 이름·주민등록번호·휴대폰으로 본인인증을 함께 진행합니다.</p>
              ) : null}
              <TextField
                label="내보험다보여 아이디"
                required
                autoComplete="username"
                maxLength={12}
                value={acc.id}
                onChange={(e) => setAcc((a) => ({ ...a, id: e.target.value }))}
              />
              <TextField
                label="비밀번호"
                type="password"
                required
                autoComplete={step.mode === 'register' ? 'new-password' : 'current-password'}
                maxLength={20}
                help="9~20자, 영문·숫자·특수문자를 섞어 주세요."
                value={acc.password}
                onChange={(e) => setAcc((a) => ({ ...a, password: e.target.value }))}
              />
              {step.mode === 'register' ? (
                <TextField
                  label="이메일"
                  type="email"
                  required
                  autoComplete="email"
                  value={acc.email}
                  onChange={(e) => setAcc((a) => ({ ...a, email: e.target.value }))}
                />
              ) : null}
              {alert}
              <Button type="submit" block size="lg" loading={busy}>
                {step.mode === 'register' ? '가입하기' : '보험 계약 불러오기'}
              </Button>
              <Button
                type="button"
                variant="ghost"
                block
                disabled={busy}
                onClick={() => {
                  setNotice(null);
                  setStep({
                    kind: 'insurance',
                    mode: step.mode === 'register' ? 'login' : 'register',
                    needIdentity: false,
                  });
                }}
              >
                {step.mode === 'register' ? '계정이 있어요' : '계정이 없어요'}
              </Button>
            </form>
          ) : null}

          {step.kind === 'secure' || step.kind === 'sms' ? (
            <form
              className={page.form}
              onSubmit={(e) => {
                e.preventDefault();
                continue2Way();
              }}
              noValidate
            >
              {step.kind === 'secure' ? (
                <>
                  <p className={page.note}>그림에 보이는 숫자를 입력해 주세요.</p>
                  <img className={styles.captcha} src={`data:image/png;base64,${step.image}`} alt="보안문자" />
                </>
              ) : (
                <p className={page.note}>휴대폰으로 받은 인증번호를 입력해 주세요.</p>
              )}
              <TextField
                label={step.kind === 'secure' ? '보안문자' : '인증번호'}
                required
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={10}
                value={answer}
                onChange={(e) => setAnswer(e.target.value)}
              />
              {alert}
              <Button type="submit" block size="lg" loading={busy} disabled={!answer.trim()}>
                확인
              </Button>
              {step.kind === 'secure' ? (
                <Button type="button" variant="ghost" block disabled={busy} onClick={() => continue2Way(true)}>
                  보안문자 새로 받기
                </Button>
              ) : null}
            </form>
          ) : null}

          {step.kind === 'ready' ? (
            <div className={page.form}>
              <p className={page.note}>
                진료 내역과 보험 계약을 모두 불러왔습니다. 이 휴대폰에서 암호화해 담당 설계사만 열 수 있게 보냅니다.
              </p>
              {alert}
              <Button block size="lg" loading={busy} onClick={submit}>
                설계사에게 보내기
              </Button>
            </div>
          ) : null}
        </>
      ) : null}

      {phase === 'done' ? (
        <Notice role="status" tone="success">
          {DONE_TEXT}
        </Notice>
      ) : null}
    </>
  );
}

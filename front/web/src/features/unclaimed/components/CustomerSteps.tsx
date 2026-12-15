import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useLocation } from 'react-router';
import { CryptoCoreError, encryptRsaPkcs1, uuidV7 } from '@inzent/crypto-core';
import { createCoverageMatcher, ENC_FIELD_TYPE_IDS, SAMPLE_COVERAGE_MASTER, type DamoaCar } from '@inzent/shared';
import { Button, Notice, Select, TextField, maskDate, parseIsoDate } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { ApiError, apiErrorOf } from '../../../platform/api/client';
import { encryptBytesForRecipients, envelopeBytes, sha256Hex } from '../../../platform/keystore';
import { unclaimedPublicApi, type ConsentDocumentsResult, type OpenResult } from '../publicApi';
import { compareCars } from '../model/carCompare';
import {
  AUTH_APPS,
  carInput,
  DAMOA_AUTH_APPS,
  damoaAuthApp,
  insuranceInput,
  medicalInput,
  phoneView,
  registerInput,
  TELECOMS,
  type Person,
} from '../model/codefInputs';
import {
  afterCodef,
  buildSubmission,
  checkCredit4uEmail,
  checkCredit4uId,
  checkCredit4uNewAccount,
  checkCredit4uPassword,
  HIRA_YEARS,
  lookbackRange,
  mergeTwoWay,
  twoWayExtra,
  type CodefApi,
  type Step,
} from '../model/customerFlow';
import { ConsentStep } from './ConsentStep';
import styles from './CustomerSteps.module.css';

const CLOSED: Record<string, string> = {
  submitted: '이미 조회 결과를 보낸 링크입니다.',
  expired: '링크 유효 기간이 지났습니다. 담당 설계사에게 새 링크를 요청해 주세요.',
  revoked: '담당 설계사가 회수한 링크입니다.',
  locked: '본인 확인을 여러 번 틀려 잠긴 링크입니다. 담당 설계사에게 새 링크를 요청해 주세요.',
};
const DONE_TEXT = '조회가 끝났습니다. 담당 설계사가 확인합니다.';
const digits = (s: string) => s.replace(/\D/g, '');
/** 주민번호를 000000-0000000 모양으로(숫자 13자리까지) */
const rrnView = (s: string) => {
  const d = digits(s).slice(0, 13);
  return d.length > 6 ? `${d.slice(0, 6)}-${d.slice(6)}` : d;
};

/** 중계 오류 → 안내. 5xx 본문 code 는 서버가 가리므로 상태 번호로 나눈다 */
function relayError(e: unknown): { closed: boolean; message: string } {
  // 비밀번호 암호화 실패(서버의 CODEF 공개키 설정 문제). 네트워크 문제로 보이지 않게 따로 안내한다
  if (e instanceof CryptoCoreError)
    return { closed: false, message: '지금은 조회할 수 없습니다. 담당 설계사에게 알려 주세요.' };
  if (e instanceof ApiError && e.status === 503)
    return { closed: false, message: '지금은 조회할 수 없습니다. 담당 설계사에게 알려 주세요.' };
  if (e instanceof ApiError && e.status === 502)
    return { closed: false, message: '조회 기관 연결이 원활하지 않습니다. 잠시 뒤 다시 시도해 주세요.' };
  const err = apiErrorOf(e);
  if (err.code === 'link_unusable')
    return { closed: true, message: '더 쓸 수 없는 링크입니다. 담당 설계사에게 새 링크를 요청해 주세요.' };
  return { closed: false, message: err.message };
}

type Phase = 'loading' | 'closed' | 'verify' | 'consent' | 'steps' | 'done';

/** 고객용 미청구 조회(로그인 없음): 생년월일 확인 → 동의(이미 했으면 건너뜀) → 진료 내역 → 보험 계약 → 이 브라우저에서 설계사 기기 키로 암호화해 제출 */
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
  const [consents, setConsents] = useState<ConsentDocumentsResult | null>(null);
  const [person, setPerson] = useState<Person>({ name: '', rrn: '', phone: '', telecom: '0', authApp: 'sms' });
  const [acc, setAcc] = useState({ id: '', password: '', email: '' });
  const [passwordAgain, setPasswordAgain] = useState('');
  const [answer, setAnswer] = useState('');
  // 2way 는 1차 입력을 그대로 다시 보내고 그 위에 추가 인증 값을 더한다(입력값은 이 화면 메모리에만)
  const firstInput = useRef<Partial<Record<CodefApi, Record<string, unknown>>>>({});
  const twoWayAcc = useRef<Partial<Record<CodefApi, Record<string, unknown>>>>({});
  const results = useRef<{ medical?: unknown; insurance?: unknown; damoa?: DamoaCar[] }>({});
  const range = useRef(lookbackRange(new Date(), HIRA_YEARS));
  const current = useRef(token);
  /** 두 조회가 끝나면 한 번만 자동으로 보낸다(실패하면 [다시 보내기]) */
  const sent = useRef(false);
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
    twoWayAcc.current = {};
    results.current = {};
    setPerson({ name: '', rrn: '', phone: '', telecom: '0', authApp: 'sms' });
    setAcc({ id: '', password: '', email: '' });
    setPasswordAgain('');
    setAnswer('');
  };

  /** 확인 뒤: 동의서 5종을 받아 이미 동의한 고객이면 바로 조회로, 아니면 동의 화면 */
  const toConsent = async (tok: string) => {
    const c = await unclaimedPublicApi.consentDocuments(tok);
    if (current.current !== tok) return;
    setConsents(c);
    setPhase(c.consented ? 'steps' : 'consent');
  };

  const agree = (ids: string[]) =>
    void run(async () => {
      const mine = token!;
      try {
        await unclaimedPublicApi.consent(mine, ids);
      } catch (e) {
        // 그사이 동의서가 개정되면 새 본문을 다시 보여 준다(안내는 run 이 띄운다)
        if (e instanceof ApiError && e.status === 409) await toConsent(mine);
        throw e;
      }
      if (current.current !== mine) return;
      setConsents((c) => c && { ...c, consented: true });
      setPhase('steps');
    });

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
    setConsents(null);
    sent.current = false;
    if (!token) return close('링크가 올바르지 않습니다. 받은 문자의 링크를 다시 눌러 주세요.');
    unclaimedPublicApi
      .open(token)
      .then((o) => {
        if (current.current !== token) return;
        setInfo(o);
        if (o.status !== 'opened' && o.status !== 'pending') return close(CLOSED[o.status] ?? '쓸 수 없는 링크입니다.');
        if (!o.codefPublicKey) return close('지금은 조회할 수 없습니다. 담당 설계사에게 알려 주세요.');
        if (!o.verified) return setPhase('verify');
        return toConsent(token);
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
      // 동의가 유효하지 않으면(그사이 재동의가 필요한 개정 등) 서버가 조회·제출을 받지 않는다 → 동의 화면으로
      if (apiErrorOf(e).code === 'consent_required' && mine) {
        await toConsent(mine).catch(() => undefined);
        setNotice(apiErrorOf(e).message);
        return;
      }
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
      const mine = token!;
      const r = await unclaimedPublicApi.verify(mine, birth);
      // 그사이 다른 링크로 바뀌었으면 늦은 응답은 버린다(이전 링크의 잠김이 지금 화면을 닫지 않게)
      if (current.current !== mine) return;
      if (r.ok) await toConsent(mine);
      // 화면을 연 뒤 만료·회수되면 생년월일이 맞아도 ok=false 로 온다
      else if (CLOSED[r.status]) close(CLOSED[r.status]!);
      else setNotice(`생년월일이 맞지 않습니다. 남은 기회 ${r.remainingAttempts}번`);
    });
  };

  const enc = (plain: string) => encryptRsaPkcs1(info!.codefPublicKey!, plain);

  /** CODEF 한 번 부르고 다음 단계로 */
  const call = async (
    api: CodefApi,
    input: Record<string, unknown>,
    twoWay: boolean,
    from: Step = step,
  ): Promise<void> => {
    const mine = token;
    if (!twoWay) {
      firstInput.current[api] = input;
      twoWayAcc.current[api] = {};
    }
    // 2way: 1차 입력 + 앞 추가 인증 값(보안문자 등) + 이번 값(CODEF "추가인증 처리방식")
    const body = twoWay ? { ...firstInput.current[api], ...twoWayAcc.current[api], ...input } : input;
    const res = await unclaimedPublicApi.codef(token!, api, twoWay, body);
    if (current.current !== mine) return;
    if (twoWay) twoWayAcc.current[api] = mergeTwoWay(twoWayAcc.current[api] ?? {}, input);
    // 본인인증 필요(처음이거나 1년 지남): 고객이 다시 누르지 않게 앞에서 넣은 본인 정보를 붙여 바로 다시 부른다
    if (api === 'insurance' && !twoWay && res.code === 'CF-12831' && !('identity' in input))
      return call('insurance', await insuranceInput(acc, cleanPerson(), enc), false, {
        kind: 'insurance',
        mode: 'login',
        needIdentity: true,
      });
    const t = afterCodef(api, from, res);
    // 가입이 끝나면 고객이 다시 넣지 않게 같은 아이디·비밀번호로 바로 계약을 조회한다
    if (t.registered)
      return call('insurance', await insuranceInput(acc, null, enc), false, {
        kind: 'insurance',
        mode: 'login',
        needIdentity: false,
      });
    if (t.done?.api === 'car') {
      // 소유자동차가 끝나면 그 세션으로 담보·보험료를 이어 받는다(추가 인증 없음). 차량별 실패는 제출본에 사유로 남긴다
      const cars = await compareCars(
        t.done.data,
        firstInput.current.car ?? {},
        (next, body) => unclaimedPublicApi.codef(token!, next, false, body),
        lookbackRange(new Date(), 0).to,
      );
      if (current.current !== mine) return;
      results.current.damoa = cars;
    } else if (t.done) results.current[t.done.api] = t.done.data;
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
      const badNew = checkCredit4uNewAccount(acc, cleanPerson());
      if (badNew) return setNotice(badNew);
      if (passwordAgain !== acc.password) return setNotice('비밀번호 확인이 비밀번호와 다릅니다.');
      const badEmail = checkCredit4uEmail(acc.email);
      if (badEmail) return setNotice(badEmail);
      void run(async () => call('register', await registerInput(acc, cleanPerson(), enc), false));
      return;
    }
    void run(async () =>
      call('insurance', await insuranceInput(acc, step.needIdentity ? cleanPerson() : null, enc), false),
    );
  };

  const onMedical = step.kind === 'medical' || step.kind === 'medicalWait' || ('api' in step && step.api === 'medical');
  const onCar = step.kind === 'car' || ('api' in step && step.api === 'car');

  const requestCar = () => void run(async () => call('car', await carInput(cleanPerson(), enc), false));
  const skipCar = () => {
    setNotice(null);
    setStep({ kind: 'ready' });
  };

  const continue2Way = (refresh = false) => {
    const api: CodefApi = step.kind === 'medicalWait' ? 'medical' : 'api' in step ? step.api : 'insurance';
    void run(() => call(api, twoWayExtra(step, answer.trim(), refresh), true));
  };

  const submit = () =>
    void run(async () => {
      sent.current = true;
      const mine = token;
      const sub = buildSubmission(results.current.medical, results.current.insurance, {
        insuredName: person.name.trim(),
        range: range.current,
        matcher: createCoverageMatcher(SAMPLE_COVERAGE_MASTER),
        now: new Date(),
        ...(results.current.damoa && { damoa: results.current.damoa }),
      });
      const bytes = new TextEncoder().encode(JSON.stringify(sub));
      const send = async () => {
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
      };
      try {
        await send();
      } catch (e) {
        // 키를 받은 뒤 설계사 기기가 바뀌었다: 조회 결과는 버리지 않고 새 키로 한 번 더 암호화해 보낸다
        if (apiErrorOf(e).code !== 'recipients_changed' || current.current !== mine) throw e;
        await send();
      }
      if (current.current !== mine) return;
      forget();
      setPhase('done');
    });

  // 고객은 인증만 한다: 두 조회가 끝나면 결과를 보여 주지 않고 바로 설계사에게 보낸다(한 번만, sent)
  useEffect(() => {
    if (phase === 'steps' && step.kind === 'ready' && !sent.current) submit();
  }, [phase, step.kind]); // submit 은 매 렌더 새로 만들어지지만 sent 로 한 번만 부른다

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
      {info && (phase === 'verify' || phase === 'consent' || phase === 'steps') ? (
        <Notice>
          {info.customerName} 님의 진료 내역(최근 5년)과 보험 계약(자동차보험 포함)을 불러와 담당 설계사에게 보냅니다.
          보장분석, 미청구 보험금, 계약 전 알릴 의무(고지의무), 자동차보험 갱신 보험료 비교에 씁니다.{' '}
          {new Date(info.expiresAt).toLocaleString('ko-KR')}까지 유효합니다.
        </Notice>
      ) : null}

      {phase === 'verify' ? (
        <form className={page.form} onSubmit={verify} noValidate>
          <p className={page.note}>본인 확인을 위해 생년월일을 입력해 주세요.</p>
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
          {alert}
          <Button type="submit" block size="lg" loading={busy} disabled={!parseIsoDate(birth)}>
            확인
          </Button>
        </form>
      ) : null}

      {phase === 'consent' && consents ? (
        <ConsentStep
          key={consents.documents.map((d) => d.id).join()}
          documents={consents.documents}
          busy={busy}
          alert={alert}
          onAgree={agree}
        />
      ) : null}

      {phase === 'steps' ? (
        <>
          {consents?.consented ? (
            <p className={styles.consented} role="status">
              개인정보 처리 동의 완료
            </p>
          ) : null}
          <ol className={styles.progress} aria-label="진행 단계">
            <li data-active={onMedical || undefined}>진료 내역</li>
            <li
              data-active={
                (!onMedical && !onCar && ['insurance', 'secure', 'sms', 'pass', 'email'].includes(step.kind)) ||
                undefined
              }
            >
              보험 계약
            </li>
            <li data-active={onCar || undefined}>자동차보험</li>
            <li data-active={step.kind === 'ready' || undefined}>보내기</li>
          </ol>
          {/* 보내기 전 단계의 진행 중 = 조회 기관 자료 수집 대기(서버 CODEF 대기 한도 300초). 응답이 늦어도 다시 누르거나 새로고침하지 않게 */}
          {busy && step.kind !== 'ready' ? (
            <p className={page.note} role="status">
              조회 기관에서 자료를 모으고 있습니다. 최대 5분까지 걸릴 수 있어요. 새로고침하지 않아도 끝나면 다음 단계로
              넘어가니 이 화면을 열어 둔 채 기다려 주세요.
            </p>
          ) : null}

          {step.kind === 'medical' ? (
            <form className={page.form} onSubmit={requestMedical} noValidate>
              <p className={page.note}>
                건강보험심사평가원 진료 내역(최근 5년)을 불러옵니다. 휴대폰 문자를 고르면 인증번호 문자가, 인증 앱을
                고르면 그 앱으로 인증 알림이 갑니다.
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
                placeholder="000000-0000000"
                help="조회에만 쓰고 저장하지 않습니다."
                value={person.rrn}
                onChange={(e) => setPerson((p) => ({ ...p, rrn: rrnView(e.target.value) }))}
              />
              <TextField
                label="휴대폰 번호"
                required
                inputMode="tel"
                autoComplete="tel"
                maxLength={13}
                placeholder="010-0000-0000"
                value={person.phone}
                onChange={(e) => setPerson((p) => ({ ...p, phone: phoneView(e.target.value) }))}
              />
              <Select
                label="통신사"
                options={TELECOMS}
                value={person.telecom}
                onValueChange={(v) => setPerson((p) => ({ ...p, telecom: v }))}
              />
              <Select
                label="인증 방법"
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
                {step.kind === 'pass' && step.api !== 'car'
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
                <>
                  <p className={page.note}>
                    앞에서 입력한 이름·주민등록번호·휴대폰으로 본인인증을 함께 진행합니다. 알뜰폰이면 통신사를 망에 맞게
                    골라 주세요.
                  </p>
                  <Select
                    label="통신사"
                    options={TELECOMS}
                    value={person.telecom}
                    onValueChange={(v) => setPerson((p) => ({ ...p, telecom: v }))}
                  />
                </>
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
                  label="비밀번호 확인"
                  type="password"
                  required
                  autoComplete="new-password"
                  maxLength={20}
                  value={passwordAgain}
                  onChange={(e) => setPasswordAgain(e.target.value)}
                />
              ) : null}
              {step.mode === 'register' ? (
                <TextField
                  label="이메일"
                  type="email"
                  required
                  autoComplete="email"
                  help="naver.com, daum.net, hanmail.net, kakao.com, nate.com 등만 됩니다. 이 메일로 인증번호가 갑니다."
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

          {step.kind === 'secure' || step.kind === 'sms' || step.kind === 'email' ? (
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
              ) : step.kind === 'email' ? (
                <p className={page.note}>가입할 때 넣은 이메일로 받은 인증번호를 입력해 주세요.</p>
              ) : (
                <p className={page.note}>휴대폰으로 받은 인증번호를 입력해 주세요.</p>
              )}
              <TextField
                label={step.kind === 'secure' ? '보안문자' : step.kind === 'email' ? '이메일 인증번호' : '인증번호'}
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

          {step.kind === 'car' ? (
            <div className={page.form}>
              <p className={page.note}>
                자동차보험이 있으면 보험다모아에서 갱신 보험료를 보험사별로 비교해 함께 보냅니다. 앞에서 입력한 본인
                정보로 인증합니다. 보험료 비교는 만기 30일 안 차량만 됩니다.
              </p>
              <Select
                label="인증 방법"
                options={DAMOA_AUTH_APPS}
                value={damoaAuthApp(person.authApp)}
                onValueChange={(v) => setPerson((p) => ({ ...p, authApp: v }))}
              />
              {alert}
              <Button block size="lg" loading={busy} onClick={requestCar}>
                자동차보험 비교하기
              </Button>
              <Button type="button" variant="ghost" block disabled={busy} onClick={skipCar}>
                자동차보험 없음 · 건너뛰기
              </Button>
            </div>
          ) : null}

          {step.kind === 'ready' ? (
            <div className={page.form}>
              <p className={page.note} role="status">
                인증이 끝났습니다. 불러온 내용은 이 기기에서 암호화해 담당 설계사에게만 보냅니다.
              </p>
              {alert}
              {notice ? (
                <Button block size="lg" loading={busy} onClick={submit}>
                  다시 보내기
                </Button>
              ) : null}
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

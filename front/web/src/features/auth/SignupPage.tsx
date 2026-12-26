import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router';
import { AuthSplit, Button, CircleCheckIcon, Notice, Stepper } from '@yuzu/ui';
import { normalizeJoinCode } from '@yuzu/shared';
import { useFinishLogin } from './components/useFinishLogin';
import { SocialLogin } from './components/SocialLogin';
import { rememberLoginMethod } from './browser';
import { PROVIDER_LABELS } from './model/oauth';
import type { OAuthSignupState } from './OAuthCallbackPage';
import { AccountStep, CodeStep, DoneStep, KindStep, OrgStep, ReviewStep } from './components/SignupSteps';
import styles from './components/SignupSteps.module.css';
import {
  canProceed,
  emptyDraft,
  moveStep,
  STEP_LABELS,
  stepErrors,
  stepForError,
  stepNote,
  stepsFor,
  stepTitle,
  type SignupDraft,
  type StepId,
} from './model/signupWizard';
import { apiErrorOf, authApi } from '../../platform/api';
import { selectIsAuthenticated } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';

/**
 * 단계형 가입(절차적 UX): 가입 방법 → (조직 이름 | 조직 코드) → 계정 → 확인 → 완료.
 * 한 화면에 한 가지만 묻고, 단계를 옮겨도 입력은 남는다. 확인 단계에서 한 번에 보내고, 서버가 거절하면 고칠 단계로 돌아간다.
 * 가입 링크(/join?code=…&team=…)로 오면 '조직에 참여'로 시작하고, 초대 링크에서 왔으면 개인 가입(계정 → 확인)만 한다.
 */
export function SignupPage() {
  const authed = useAppSelector(selectIsAuthenticated);
  // 초대 링크 등에서 넘어왔으면 가입 후 그곳으로(초대 수락 화면이 그 조직으로 전환)
  const location = useLocation();
  const navigate = useNavigate();
  const from = (location.state as { from?: string } | null)?.from;
  // 소셜 로그인에서 연동된 계정이 없어 넘어왔으면 업체가 알려 준 이름·이메일로 채우고, 가입하면 그 소셜 계정을 붙인다
  const oauth = (location.state as { oauth?: OAuthSignupState } | null)?.oauth;
  const [params] = useSearchParams();
  const linkCode = normalizeJoinCode(params.get('code') ?? '') ? params.get('code') : null;
  const fromLink = Boolean(linkCode);
  // 보호된 화면에서 로그인으로 밀려온 경우(from='/' 등)는 초대가 아니다. 초대 수락 화면에서 온 것만 초대 가입
  const fromInvite = Boolean(from?.startsWith('/invite')) && !fromLink;

  const finish = useFinishLogin();
  const [draft, setDraft] = useState<SignupDraft>(() => ({
    ...emptyDraft({ code: linkCode, teamId: linkCode ? params.get('team') : null }),
    ...(fromInvite ? { kind: 'solo' as const } : {}),
    ...(oauth ? { name: oauth.name ?? '', email: oauth.email ?? '' } : {}),
  }));
  const steps: StepId[] = fromInvite ? ['account', 'review'] : stepsFor(draft.kind, fromLink);
  const [step, setStep] = useState<StepId>(steps[0]!);
  const [orgLabel, setOrgLabel] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState<string | null>(null);
  const [signedUp, setSignedUp] = useState<{ token: string; tenantId?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // 가입은 됐는데 로그인에서 실패했으면 다시 누를 때 로그인만 한다(같은 이메일로 다시 가입하면 email_taken)
  const [created, setCreated] = useState<{ tenantId?: string } | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // 단계가 바뀌면 그 단계 제목으로 초점을 옮긴다(화면 읽기 프로그램이 새 단계를 읽는다). 첫 화면은 그대로
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else heading.current?.focus();
  }, [step]);

  if (authed && !signedUp) return <Navigate to={from ?? '/'} replace />;

  const patch = (p: Partial<SignupDraft>) => setDraft((d) => ({ ...d, ...p }));
  const errors = stepErrors(step, draft);
  const go = (s: StepId) => {
    if (busy || created) return; // 보내는 중이거나 이미 가입됐으면 입력을 바꾸지 못한다
    setError(null);
    setStep(s);
  };
  const isFirst = steps.indexOf(step) === 0;
  // 진행 표시는 완료 화면을 빼고 센다(시안: 가입 방법 · 조직 정보 · 계정 · 확인)
  const shown = steps.filter((s) => s !== 'done');
  // 가입 링크에서 로그인으로 가면 로그인 뒤 같은 링크(코드·팀)로 돌아와 참여 신청을 잇는다
  const loginState = { from: from ?? (fromLink ? `${location.pathname}${location.search}` : undefined) };
  const notes = stepNote(step, draft.kind);

  const submit = async () => {
    setBusy(true);
    setError(null);
    const cred = {
      name: draft.name.trim(),
      email: draft.email.trim(),
      password: draft.password,
      ...(oauth ? { oauthToken: oauth.token } : {}),
    };
    try {
      let tenantId = created?.tenantId;
      if (created) {
        // 로그인만 다시
      } else if (draft.kind === 'create') {
        const r = await authApi.signupOrg({ ...cred, orgName: draft.orgName.trim() });
        setJoinCode(r.joinCode);
        tenantId = r.tenantId;
      } else if (draft.kind === 'join') {
        await authApi.signupJoin({
          ...cred,
          code: draft.verifiedCode!,
          teamId: draft.teamId,
          parentUserId: draft.parentUserId,
        });
      } else {
        tenantId = (await authApi.signup(cred)).tenantId;
      }
      if (!created) setCreated({ tenantId });
      const l = await authApi.login({ email: cred.email, password: cred.password });
      if ('mfaRequired' in l) throw new Error('unexpected_mfa'); // 새 계정은 TOTP가 없다
      rememberLoginMethod(oauth?.provider ?? 'email');
      if (!steps.includes('done')) return await finish(l.accessToken, { preferredTenantId: tenantId, from });
      // 완료 화면(코드·승인 대기 안내)을 보여 준 뒤 [시작하기]로 들어간다. 비밀번호는 더 들고 있지 않는다
      setSignedUp({ token: l.accessToken, tenantId });
      patch({ password: '', confirm: '' });
      setStep('done');
    } catch (err) {
      const e = apiErrorOf(err);
      const back = stepForError(e.code);
      setError(e.message);
      if (back && steps.includes(back) && !created) setStep(back);
    } finally {
      setBusy(false);
    }
  };

  const onForm = (e: FormEvent) => {
    e.preventDefault();
    if (step === 'review') void submit();
    else if (canProceed(step, draft)) go(moveStep(steps, step, 1));
  };

  return (
    <AuthSplit
      width="md"
      art="ring"
      back={
        step === 'done'
          ? undefined
          : isFirst
            ? { label: '로그인으로', disabled: busy, onClick: () => navigate('/login', { state: loginState }) }
            : { label: '이전 단계', disabled: busy, onClick: () => go(moveStep(steps, step, -1)) }
      }
    >
      {step === 'done' ? null : (
        <Stepper steps={shown.map((s) => STEP_LABELS[s])} current={shown.indexOf(step)} label="가입 단계" />
      )}
      <div className={styles.head}>
        {step === 'done' ? (
          <span className={styles.doneIcon} aria-hidden="true">
            <CircleCheckIcon />
          </span>
        ) : null}
        <h1 ref={heading} tabIndex={-1} className={styles.stepTitle}>
          {stepTitle(step, draft.kind)}
        </h1>
        {notes.length ? (
          <p className={styles.stepNote}>
            {notes.map((n, i) => (
              <span key={n}>
                {i ? <br /> : null}
                {n}
              </span>
            ))}
          </p>
        ) : null}
      </div>
      {oauth && step !== 'done' ? (
        <Notice tone="info">
          {PROVIDER_LABELS[oauth.provider]} 계정 정보로 이름·이메일을 채웠습니다. 가입하면 다음부터{' '}
          {PROVIDER_LABELS[oauth.provider]}로 로그인할 수 있습니다. 비밀번호는 따로 정해 주세요.
        </Notice>
      ) : null}
      <form className={styles.form} onSubmit={onForm} noValidate>
        {step === 'kind' ? <KindStep value={draft.kind} onChange={(kind) => patch({ kind })} /> : null}
        {step === 'org' ? <OrgStep draft={draft} patch={patch} errors={errors} /> : null}
        {step === 'code' ? <CodeStep draft={draft} patch={patch} errors={errors} onVerified={setOrgLabel} /> : null}
        {step === 'account' ? <AccountStep draft={draft} patch={patch} errors={errors} /> : null}
        {step === 'review' ? (
          <ReviewStep draft={draft} orgLabel={orgLabel} fromLink={fromLink || fromInvite} onEdit={go} />
        ) : null}
        {step === 'done' ? <DoneStep kind={draft.kind ?? 'solo'} joinCode={joinCode} orgLabel={orgLabel} /> : null}
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
        {step === 'done' ? (
          <Button
            block
            size="lg"
            loading={busy}
            onClick={() => {
              setBusy(true);
              const opts = { preferredTenantId: signedUp!.tenantId, from };
              // 완료 화면에 오래 머물러 access 토큰이 만료됐으면 refresh 쿠키로 새로 받아 한 번 더
              void finish(signedUp!.token, opts)
                .catch(async (e) => {
                  if ((e as { status?: unknown }).status !== 401) throw e;
                  return finish((await authApi.refresh()).accessToken, opts);
                })
                .catch((e) => {
                  setError(apiErrorOf(e).message);
                  setBusy(false);
                });
            }}
          >
            시작하기
          </Button>
        ) : (
          <div className={styles.actions}>
            <div className={styles.nav}>
              {isFirst ? null : (
                <Button variant="secondary" size="lg" disabled={busy} onClick={() => go(moveStep(steps, step, -1))}>
                  이전
                </Button>
              )}
              <Button type="submit" size="lg" loading={busy} disabled={step !== 'review' && !canProceed(step, draft)}>
                {step === 'review' ? '가입하기' : '다음'}
              </Button>
            </div>
            {isFirst && !created ? (
              <p className={styles.loginLink}>
                이미 계정이 있나요?
                <Link to="/login" state={loginState}>
                  로그인
                </Link>
              </p>
            ) : null}
          </div>
        )}
      </form>
      {!oauth && isFirst && !created ? (
        <SocialLogin from={from} signupPath={`${location.pathname}${location.search}`} verb="가입" showRecent={false} />
      ) : null}
    </AuthSplit>
  );
}

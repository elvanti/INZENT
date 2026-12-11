import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router';
import { AuthCard, Button, Notice } from '@inzent/ui';
import { normalizeJoinCode } from '@inzent/shared';
import page from '@inzent/ui/styles/page.module.css';
import { useRequestJoinMutation } from './api';
import { CodeStep } from './components/SignupSteps';
import { SignupPage } from './SignupPage';
import { canProceed, emptyDraft, stepErrors, type SignupDraft } from './model/signupWizard';
import { errorOf } from '../../platform/api/errors';
import { selectIsAuthenticated } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';

/** 가입 링크(/join?code=…&team=…). 로그인 전이면 단계형 가입(조직에 참여), 이미 로그인했으면 코드로 참여 신청만 */
export function JoinPage() {
  const authed = useAppSelector(selectIsAuthenticated);
  return authed ? <JoinRequestCard /> : <SignupPage />;
}

function JoinRequestCard() {
  const [params] = useSearchParams();
  const linkCode = normalizeJoinCode(params.get('code') ?? '') ? params.get('code') : null;
  const [draft, setDraft] = useState<SignupDraft>(() =>
    emptyDraft({ code: linkCode ?? '', teamId: linkCode ? params.get('team') : null }),
  );
  const [orgLabel, setOrgLabel] = useState<string | null>(null);
  const [request, state] = useRequestJoinMutation();
  const [error, setError] = useState<string | null>(null);
  const patch = (p: Partial<SignupDraft>) => setDraft((d) => ({ ...d, ...p }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canProceed('code', draft)) return;
    setError(null);
    try {
      await request({
        body: { code: draft.verifiedCode!, teamId: draft.teamId, parentUserId: draft.parentUserId },
      }).unwrap();
    } catch (err) {
      setError(errorOf(err).message);
    }
  };

  return (
    <AuthCard title="조직 참여 신청" footer={<Link to="/select-tenant">조직 선택으로</Link>}>
      {state.isSuccess ? (
        <Notice tone="info" role="status">
          <strong>{orgLabel}</strong>에 참여를 신청했습니다. 대표자나 팀장이 승인하면 조직 선택 화면에서 고를 수
          있습니다.
        </Notice>
      ) : (
        <form className={page.form} onSubmit={submit} noValidate>
          <CodeStep draft={draft} patch={patch} errors={stepErrors('code', draft)} onVerified={setOrgLabel} />
          {error ? (
            <Notice role="alert" tone="danger">
              {error}
            </Notice>
          ) : null}
          <Button type="submit" block size="lg" loading={state.isLoading} disabled={!canProceed('code', draft)}>
            참여 신청
          </Button>
        </form>
      )}
    </AuthCard>
  );
}

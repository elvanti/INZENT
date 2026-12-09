import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { findUnclaimed, tidyPolicies, type UnclaimedCandidate } from '@inzent/shared';
import { Notice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { ResultLists } from './components/ResultLists';
import { loadDecisions, saveDecisions, type SavedDecisions } from './flows';
import { lookbackRange, medicalOf } from './model/customerFlow';
import { claimedKeys, dismissedKeys, type DecisionChanges } from './model/decisions';
import type { CustomerSubmission } from './useCustomerSubmission';

const NO_DECISIONS =
  '해당 없음·청구 결정을 불러오지 못해 결정 없이 판정했습니다. 결정은 바꿀 수 없습니다. 새로고침해 다시 시도해 주세요.';

/** 미청구 보험금 결과: 고객 제출본으로 판정 → [청구]·[해당 없음] */
export function UnclaimedTab({ customerId, data }: { customerId: string; data: CustomerSubmission }) {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const fileId = data.kind === 'ok' ? data.fileId : null;
  /** null = 결정 묶음을 이 기기에서 풀지 못함(결과는 보이되 결정은 바꾸지 않는다) */
  const [saved, setSaved] = useState<{ fileId: string; value: SavedDecisions | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!fileId) return;
    let alive = true;
    // 결정 묶음을 못 풀어도 제출본 결과는 보인다(둘을 묶으면 결정 파일 하나 때문에 결과 전체가 안 보인다)
    void dispatch(loadDecisions(customerId))
      .catch(() => null)
      .then((value) => {
        if (!alive) return;
        setSaved({ fileId, value });
        setError(value ? null : NO_DECISIONS);
      });
    return () => {
      alive = false;
    };
  }, [dispatch, customerId, fileId]);

  const decisions = saved && saved.fileId === fileId ? saved : null;
  const submission = data.kind === 'ok' ? data.submission : null;
  const result = useMemo(() => {
    if (!submission || !decisions) return null;
    const medical = medicalOf(submission);
    return findUnclaimed({
      today: lookbackRange(new Date()).to,
      visits: medical.visits,
      procedures: medical.procedures,
      // 이미 저장된 제출본에도 적용되게 판정할 때 정리한다(겹친 특약·수술 아닌 CI 등)
      policies: tidyPolicies(submission.insurance.policies),
      payments: submission.insurance.payments,
      priorClaims: [],
      dismissedKeys: decisions.value ? dismissedKeys(decisions.value.set) : [],
    });
  }, [submission, decisions]);
  const claimed = useMemo(() => new Set(decisions?.value ? claimedKeys(decisions.value.set) : []), [decisions]);

  const change = async (key: string, changes: DecisionChanges): Promise<boolean> => {
    if (!decisions?.value || !fileId) return false;
    setBusyKey(key);
    setError(null);
    try {
      const value = await dispatch(saveDecisions(customerId, decisions.value, changes));
      setSaved((s) => (s && s.fileId === fileId ? { fileId, value } : s));
      return true;
    } catch (e) {
      setError(errorOf(e).message);
      return false;
    } finally {
      setBusyKey(null);
    }
  };
  const now = () => new Date().toISOString();
  const claim = async (c: UnclaimedCandidate) => {
    if (!(await change(c.key, { [c.key]: { decision: 'claim', decidedAt: now() } }))) return;
    const insurer = submission?.insurance.policies.find((p) => p.policyId === c.policyId)?.insurerName ?? '';
    const q = new URLSearchParams({ customerId, ...(insurer ? { insurer } : {}), accidentDate: c.event.date });
    void navigate(`/claims/new?${q.toString()}`);
  };

  const shownError = data.kind === 'error' ? data.message : error;
  return (
    <div className={page.stack}>
      {shownError ? (
        <Notice role="alert" tone="danger">
          {shownError}
        </Notice>
      ) : null}
      {data.kind === 'none' ? (
        <Panel title="미청구 보험금">
          <p className={page.muted}>고객이 조회 결과를 보내면 여기에 두 목록이 나옵니다.</p>
        </Panel>
      ) : submission && result ? (
        <ResultLists
          result={result}
          submission={submission}
          claimed={claimed}
          busyKey={decisions?.value ? busyKey : 'decisions-unavailable'}
          onClaim={(c) => void claim(c)}
          onDismiss={(c) => void change(c.key, { [c.key]: { decision: 'not_applicable', decidedAt: now() } })}
          onRestore={(key) => void change(key, { [key]: null })}
        />
      ) : data.kind === 'error' ? null : (
        <p role="status">결과를 여는 중…</p>
      )}
    </div>
  );
}

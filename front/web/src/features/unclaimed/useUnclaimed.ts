// 미청구 판정: 고객 제출본 + 해당 없음·청구 결정(판정 결정 파일)으로 후보를 찾는다. [미청구 보험금] 전체 화면·고객 상세 카드·고객 목록 할 일이 같이 쓴다.
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { findUnclaimed, tidyPolicies, type UnclaimedCandidate } from '@yuzu/shared';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { useStepUp } from '../security';
import type { LapsedPolicy } from './components/ResultLists';
import { loadDecisions, saveDecisions, type SavedDecisions } from './flows';
import { lookbackRange, medicalOf } from './model/customerFlow';
import { claimedKeys, dismissedKeys, type DecisionChanges, type PolicyEndChanges } from './model/decisions';
import { aliveAtLeastUntil, withPolicyEnds } from './model/lapse';
import { forgetSummary } from './model/summaryCache';
import type { CustomerSubmission } from './useCustomerSubmission';

const NO_DECISIONS =
  '해당 없음·청구 결정을 불러오지 못해 결정 없이 판정했습니다. 결정은 바꿀 수 없습니다. 새로고침해 다시 시도해 주세요.';

/**
 * quiet: 본인 확인 창을 띄우지 않는다(고객 목록처럼 여러 고객을 한꺼번에 열 때). 결정을 못 풀면 결정 없이 판정한다.
 */
export type UnclaimedState = ReturnType<typeof useUnclaimed>;

export function useUnclaimed(
  customerId: string,
  data: CustomerSubmission,
  { quiet = false }: { quiet?: boolean } = {},
) {
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const ensureStepUp = useStepUp();
  const fileId = data.kind === 'ok' ? data.fileId : null;
  /** null = 결정 묶음을 이 기기에서 풀지 못함(결과는 보이되 결정은 바꾸지 않는다) */
  const [saved, setSaved] = useState<{ fileId: string; value: SavedDecisions | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!fileId) return;
    let alive = true;
    // 결정 묶음을 못 풀어도 제출본 결과는 보인다(둘을 묶으면 결정 파일 하나 때문에 결과 전체가 안 보인다).
    // 키 요청이 최근 2단계 인증을 요구하면(mfa_required) 본인 확인 뒤 한 번 다시 연다. 그 밖의 실패는 읽기 전용
    const open = () => dispatch(loadDecisions(customerId));
    void open()
      .catch(async (e: unknown) => {
        if (!alive || quiet || errorOf(e).code !== 'mfa_required') throw e;
        if (!(await ensureStepUp({ force: true })) || !alive) throw e;
        return open();
      })
      .catch(() => null)
      .then((value) => {
        if (!alive) return;
        setSaved({ fileId, value });
        setError(value ? null : NO_DECISIONS);
      });
    return () => {
      alive = false;
    };
  }, [dispatch, ensureStepUp, customerId, fileId, quiet]);

  const decisions = saved && saved.fileId === fileId ? saved : null;
  const submission = data.kind === 'ok' ? data.submission : null;
  const policyEnds = decisions?.value?.set.policyEnds;
  // 이미 저장된 제출본에도 적용되게 판정할 때 정리한다(겹친 특약·수술 아닌 CI 등)
  const tidied = useMemo(
    () => (submission ? tidyPolicies(submission.insurance.policies, fileId ?? undefined) : []),
    [submission, fileId],
  );
  const policies = useMemo(() => withPolicyEnds(tidied, policyEnds), [tidied, policyEnds]);
  const result = useMemo(() => {
    if (!submission || !decisions) return null;
    const medical = medicalOf(submission);
    return findUnclaimed({
      today: lookbackRange(new Date()).to,
      visits: medical.visits,
      procedures: medical.procedures,
      policies,
      payments: submission.insurance.payments,
      priorClaims: [],
      dismissedKeys: decisions.value ? dismissedKeys(decisions.value.set) : [],
    });
  }, [submission, decisions, policies]);
  // 해지일을 물을 계약: 해지·실효 상태이고, 해지일 확인이 필요한 후보가 있거나 이미 해지일을 넣은 것
  const lapsedPolicies = useMemo((): LapsedPolicy[] => {
    if (!submission || !result) return [];
    const withCandidate = new Set(result.candidates.map((c) => c.policyId));
    const riderWithCandidate = new Set(result.candidates.map((c) => c.riderId));
    const contracts = tidied
      .filter((p) => p.status && (withCandidate.has(p.policyId) || policyEnds?.[p.policyId]))
      .map((p) => ({
        policy: p,
        end: policyEnds?.[p.policyId] ?? null,
        aliveUntil: aliveAtLeastUntil(p, submission.insurance.payments),
      }));
    // 계약은 정상인데 특약만 소멸: 그 특약 종료일을 따로 묻는다(계약이 해지·실효면 계약 날짜를 먼저 묻는다)
    const riders = tidied
      .filter((p) => !p.status || policyEnds?.[p.policyId])
      .flatMap((p) =>
        p.riders
          .filter((r) => r.status && (riderWithCandidate.has(r.riderId) || policyEnds?.[r.riderId]))
          .map((r) => ({ policy: p, rider: r, end: policyEnds?.[r.riderId] ?? null, aliveUntil: null })),
      );
    return [...contracts, ...riders];
  }, [submission, result, tidied, policyEnds]);
  const claimed = useMemo(() => new Set(decisions?.value ? claimedKeys(decisions.value.set) : []), [decisions]);

  const change = async (key: string, changes: DecisionChanges, ends: PolicyEndChanges = {}): Promise<boolean> => {
    if (!decisions?.value || !fileId) return false;
    setBusyKey(key);
    setError(null);
    try {
      const value = await dispatch(saveDecisions(customerId, decisions.value, changes, ends));
      setSaved((s) => (s && s.fileId === fileId ? { fileId, value } : s));
      forgetSummary(customerId);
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
    // 후보의 policyId 는 정리한(tidied) 계약 기준이다(겹친 id 를 가른 예전 제출본)
    const insurer = tidied.find((p) => p.policyId === c.policyId)?.insurerName ?? '';
    const q = new URLSearchParams({ customerId, ...(insurer ? { insurer } : {}), accidentDate: c.event.date });
    void navigate(`/claims/new?${q.toString()}`);
  };

  return {
    decisions,
    error,
    submission,
    tidied,
    policies,
    policyEnds,
    result,
    lapsedPolicies,
    claimed,
    busyKey,
    change,
    claim,
    now,
  };
}

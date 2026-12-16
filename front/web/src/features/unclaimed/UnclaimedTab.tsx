import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { findUnclaimed, lacksSilsonPeriods, tidyPolicies, type UnclaimedCandidate } from '@inzent/shared';
import { Notice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { useStepUp } from '../security';
import { ResultLists, type LapsedPolicy } from './components/ResultLists';
import { loadDecisions, saveDecisions, type SavedDecisions } from './flows';
import { lookbackRange, medicalOf } from './model/customerFlow';
import { claimedKeys, dismissedKeys, type DecisionChanges, type PolicyEndChanges } from './model/decisions';
import { aliveAtLeastUntil, withPolicyEnds } from './model/lapse';
import type { CustomerSubmission } from './useCustomerSubmission';

const NO_DECISIONS =
  '해당 없음·청구 결정을 불러오지 못해 결정 없이 판정했습니다. 결정은 바꿀 수 없습니다. 새로고침해 다시 시도해 주세요.';

/** 미청구 보험금 결과: 고객 제출본으로 판정 → [청구]·[해당 없음] */
export function UnclaimedTab({ customerId, data }: { customerId: string; data: CustomerSubmission }) {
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
        if (!alive || errorOf(e).code !== 'mfa_required') throw e;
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
  }, [dispatch, ensureStepUp, customerId, fileId]);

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

  return (
    <div className={page.stack}>
      {/* 제출본 열기 오류는 탭 묶음이 한 번만 알린다 */}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      {data.kind === 'none' ? (
        <Panel title="미청구 보험금">
          <p className={page.muted}>고객이 조회 결과를 보내면 여기에 두 목록이 나옵니다.</p>
        </Panel>
      ) : submission && result ? (
        <>
          {Object.keys(policyEnds ?? {}).some(
            (id) =>
              id.startsWith('credit4u:') &&
              id.includes('#') &&
              !tidied.some((p) => p.riders.some((r) => r.riderId === id)),
          ) ? (
            <Notice tone="warning">
              이전 특약과 일치하는지 확인할 수 없는 실효일은 적용하지 않았습니다. 해당 특약의 종료일을 다시 확인해
              주세요.
            </Notice>
          ) : null}
          {/* 정리 전 계약으로 본다(정리가 겹친 담보를 지우면 담보 수를 덜 셀 수 있다) */}
          {lacksSilsonPeriods(submission.insurance.policies) ? (
            <Notice>
              예전 조회 결과라 실손 담보별 보장 기간 없이 계약 기간으로 판정했습니다. 고객에게 새 링크를 보내 다시
              조회하면 담보 기간으로 판정합니다.
            </Notice>
          ) : null}
          <ResultLists
            result={result}
            submission={submission}
            claimed={claimed}
            busyKey={decisions?.value ? busyKey : 'decisions-unavailable'}
            onClaim={(c) => void claim(c)}
            onDismiss={(c) => void change(c.key, { [c.key]: { decision: 'not_applicable', decidedAt: now() } })}
            onRestore={(key) => void change(key, { [key]: null })}
            policies={policies}
            lapsedPolicies={lapsedPolicies}
            onSetEnd={decisions?.value ? (id, end) => void change(`end:${id}`, {}, { [id]: end }) : undefined}
          />
        </>
      ) : data.kind === 'error' ? null : (
        <p role="status">결과를 여는 중…</p>
      )}
    </div>
  );
}

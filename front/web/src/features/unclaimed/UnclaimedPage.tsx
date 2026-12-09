import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { findUnclaimed, tidyPolicies, type UnclaimedCandidate } from '@inzent/shared';
import { Notice, PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { useGetCustomerQuery } from '../customers';
import { useStepUp } from '../security';
import { useListUnclaimedLinksQuery } from './api';
import { LinkPanel } from './components/LinkPanel';
import { ResultLists } from './components/ResultLists';
import { loadDecisions, loadSubmission, saveDecisions, type SavedDecisions } from './flows';
import { lookbackRange, medicalOf, type UnclaimedSubmission } from './model/customerFlow';
import { claimedKeys, dismissedKeys, type DecisionChanges } from './model/decisions';

/** 미청구 보험금 찾기(/customers/:id/unclaimed): 조회 링크 → 고객 제출본을 이 기기에서 풀어 판정 → [청구]·[해당 없음] */
export function UnclaimedPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const customer = useGetCustomerQuery({ id }, { skip: !id });
  const links = useListUnclaimedLinksQuery({ id }, { skip: !id });
  const inputFileId = links.data?.items.find((l) => l.status === 'submitted' && l.inputFileId)?.inputFileId ?? null;
  const [data, setData] = useState<{
    fileId: string;
    submission: UnclaimedSubmission;
    /** null = 결정 묶음을 이 기기에서 풀지 못함(결과는 보이되 결정은 바꾸지 않는다) */
    saved: SavedDecisions | null;
  } | null>(null);
  const ensureStepUp = useStepUp();
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!inputFileId) return;
    let alive = true;
    setError(null);
    // 결정 묶음을 못 풀어도 제출본 결과는 보인다(둘을 묶으면 결정 파일 하나 때문에 결과 전체가 안 보인다)
    const decisions = dispatch(loadDecisions(id)).catch(() => null);
    // 제출본 키는 최근 2단계 인증을 요구한다(mfa_required) → 본인 확인 창을 띄우고 한 번만 다시 연다
    const open = () => dispatch(loadSubmission(inputFileId));
    open()
      .catch(async (e: unknown) => {
        if (errorOf(e).code !== 'mfa_required' || !(await ensureStepUp({ force: true }))) throw e;
        return open();
      })
      .then(async (submission) => {
        const saved = await decisions;
        if (!alive) return;
        setData({ fileId: inputFileId, submission, saved });
        if (!saved)
          setError(
            '해당 없음·청구 결정을 불러오지 못해 결정 없이 판정했습니다. 결정은 바꿀 수 없습니다. 새로고침해 다시 시도해 주세요.',
          );
      })
      .catch((e: unknown) => alive && setError(errorOf(e).message));
    return () => {
      alive = false;
    };
  }, [dispatch, ensureStepUp, id, inputFileId]);

  const current = data && data.fileId === inputFileId ? data : null;
  const result = useMemo(() => {
    if (!current) return null;
    const medical = medicalOf(current.submission);
    const { insurance } = current.submission;
    return findUnclaimed({
      today: lookbackRange(new Date()).to,
      visits: medical.visits,
      procedures: medical.procedures,
      // 이미 저장된 제출본에도 적용되게 판정할 때 정리한다(겹친 특약·수술 아닌 CI 등)
      policies: tidyPolicies(insurance.policies),
      payments: insurance.payments,
      priorClaims: [],
      dismissedKeys: current.saved ? dismissedKeys(current.saved.set) : [],
    });
  }, [current]);
  const claimed = useMemo(() => new Set(current?.saved ? claimedKeys(current.saved.set) : []), [current]);

  const change = async (key: string, changes: DecisionChanges): Promise<boolean> => {
    if (!current?.saved) return false;
    const base = current.saved;
    setBusyKey(key);
    setError(null);
    try {
      const saved = await dispatch(saveDecisions(id, base, changes));
      setData((d) => (d && d.fileId === current.fileId ? { ...d, saved } : d));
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
    const insurer = current?.submission.insurance.policies.find((p) => p.policyId === c.policyId)?.insurerName ?? '';
    const q = new URLSearchParams({ customerId: id, ...(insurer ? { insurer } : {}), accidentDate: c.event.date });
    void navigate(`/claims/new?${q.toString()}`);
  };

  return (
    <div className={page.stack}>
      <p>
        <Link to={`/customers/${id}`}>← 고객 상세</Link>
      </p>
      <PageHeader title="미청구 보험금 찾기" description={customer.data?.name} />
      <LinkPanel customerId={id} />
      {current && current.submission.version !== 1 ? (
        // 같은 조회(심평원 5년)를 고지의무 화면에서 따로 본다(spec §10)
        <p>
          <Link to={`/tools/disclosure?customer=${id}`}>같은 조회 결과로 고지의무 보기 →</Link>
        </p>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
      {!inputFileId ? (
        <Panel title="② 결과">
          <p className={page.muted}>고객이 조회 결과를 보내면 여기에 두 목록이 나옵니다.</p>
        </Panel>
      ) : current && result ? (
        <ResultLists
          result={result}
          submission={current.submission}
          claimed={claimed}
          busyKey={current.saved ? busyKey : 'decisions-unavailable'}
          onClaim={(c) => void claim(c)}
          onDismiss={(c) => void change(c.key, { [c.key]: { decision: 'not_applicable', decidedAt: now() } })}
          onRestore={(key) => void change(key, { [key]: null })}
        />
      ) : error ? null : (
        <p role="status">결과를 여는 중…</p>
      )}
    </div>
  );
}

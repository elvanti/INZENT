import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { findUnclaimed, type UnclaimedCandidate } from '@inzent/shared';
import { Notice, PageHeader, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../platform/api/errors';
import { useAppDispatch } from '../../state/store';
import { useGetCustomerQuery } from '../customers';
import { useListUnclaimedLinksQuery } from './api';
import { LinkPanel } from './components/LinkPanel';
import { ResultLists } from './components/ResultLists';
import { loadDecisions, loadSubmission, saveDecisions, type SavedDecisions } from './flows';
import { lookbackRange, type UnclaimedSubmission } from './model/customerFlow';
import { claimedKeys, dismissedKeys, type DecisionChanges } from './model/decisions';

/** 미청구 보험금 찾기(/customers/:id/unclaimed): 조회 링크 → 고객 제출본을 이 기기에서 풀어 판정 → [청구]·[해당 없음] */
export function UnclaimedPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();
  const customer = useGetCustomerQuery({ id }, { skip: !id });
  const links = useListUnclaimedLinksQuery({ id }, { skip: !id });
  const inputFileId = links.data?.items.find((l) => l.status === 'submitted' && l.inputFileId)?.inputFileId ?? null;
  const [data, setData] = useState<{ fileId: string; submission: UnclaimedSubmission; saved: SavedDecisions } | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    if (!inputFileId) return;
    let alive = true;
    setError(null);
    Promise.all([dispatch(loadSubmission(inputFileId)), dispatch(loadDecisions(id))])
      .then(([submission, saved]) => alive && setData({ fileId: inputFileId, submission, saved }))
      .catch((e: unknown) => alive && setError(errorOf(e).message));
    return () => {
      alive = false;
    };
  }, [dispatch, id, inputFileId]);

  const current = data && data.fileId === inputFileId ? data : null;
  const result = useMemo(() => {
    if (!current) return null;
    const { medical, insurance } = current.submission;
    return findUnclaimed({
      today: lookbackRange(new Date()).to,
      visits: medical.visits,
      procedures: medical.procedures,
      policies: insurance.policies,
      payments: insurance.payments,
      priorClaims: [],
      dismissedKeys: dismissedKeys(current.saved.set),
    });
  }, [current]);
  const claimed = useMemo(() => new Set(current ? claimedKeys(current.saved.set) : []), [current]);

  const change = async (key: string, changes: DecisionChanges): Promise<boolean> => {
    if (!current) return false;
    setBusyKey(key);
    setError(null);
    try {
      const saved = await dispatch(saveDecisions(id, current.saved, changes));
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
          busyKey={busyKey}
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

import { useState } from 'react';
import {
  CONTRACT_STATUS_LABELS,
  buildPerformanceDashboard,
  type PerformanceContract,
  type PerformanceRow,
  type RetentionResult,
} from '@inzent/shared';
import { Button, EmptyState, InlineNotice, PageHeader, Panel, StatusBadge } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import {
  useCreateSalesContractMutation,
  useDeleteSalesContractMutation,
  useGetPerformanceSourcesQuery,
  useListSalesContractsQuery,
  useUpdateSalesContractMutation,
  type ListSalesContractsApiResponse,
} from './api';
import { ContractForm, type ContractBody } from './components/ContractForm';
import styles from './components/sales.module.css';
import { monthLabel, shiftMonth, todayKst, won } from './model/time';
import { errorOf } from '../../platform/api/errors';
import { useAppSelector } from '../../state/store';
import { selectActiveMembership, selectSession } from '../../state/sessionSlice';

type Contract = ListSalesContractsApiResponse['items'][number];
const pct = (r: RetentionResult) => (r.rate === null ? '-' : `${r.rate}%`);

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
    </div>
  );
}

function RowsTable({ label, rows }: { label: string; rows: PerformanceRow[] }) {
  return (
    <div className={page.tableWrap}>
      <table className={page.table} aria-label={label}>
        <thead>
          <tr>
            <th>이름</th>
            <th>성립</th>
            <th>성립 월납</th>
            <th>전월 대비</th>
            <th>예정</th>
            <th>13회차 유지율</th>
            <th>25회차 유지율</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id || 'none'}>
              <td>
                {r.name}
                {r.inactive ? ' (퇴사)' : ''}
              </td>
              <td>{r.current.completedCount}건</td>
              <td>{won(r.current.completedPremium)}</td>
              <td>{`${r.premiumDelta >= 0 ? '+' : ''}${won(r.premiumDelta)}`}</td>
              <td>
                {r.current.plannedCount}건 · {won(r.current.plannedPremium)}
              </td>
              <td>
                {pct(r.retention13)} {r.lowRetention ? <StatusBadge tone="warning">낮음</StatusBadge> : null}
              </td>
              <td>{pct(r.retention25)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 실적·유지율: 이달 성립·예정 실적과 13·25회차 유지율, 볼 수 있는 범위(조직·팀·본인)의 설계사별 표, 내 실적 계약 관리 */
export function PerformancePage() {
  const me = useAppSelector(selectSession).me;
  const membership = useAppSelector(selectActiveMembership);
  const [ym, setYm] = useState(() => todayKst().slice(0, 7));
  const [editing, setEditing] = useState<Contract | 'new' | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sources = useGetPerformanceSourcesQuery();
  const list = useListSalesContractsQuery();
  const [create, creating] = useCreateSalesContractMutation();
  const [update, updating] = useUpdateSalesContractMutation();
  const [remove] = useDeleteSalesContractMutation();

  const act = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(errorOf(e).message);
      return false;
    }
  };
  async function save(v: ContractBody) {
    const ok = await act(() =>
      editing === 'new'
        ? create({ body: v }).unwrap()
        : update({
            id: editing!.id,
            body: { ...v, customerId: editing!.customerId, version: editing!.version },
          }).unwrap(),
    );
    if (ok) setEditing(null);
  }

  const data = sources.currentData;
  const dash =
    data && me && membership
      ? buildPerformanceDashboard(
          {
            tenantId: membership.tenantId,
            userId: me.user.id,
            role: membership.role,
            assignedPlannerIds: data.assignedPlannerIds,
          },
          {
            members: data.members,
            teams: data.teams,
            contracts: data.contracts.map((c): PerformanceContract => ({
              ...c,
              insurerName: c.insurerName ?? undefined,
              productName: c.productName ?? undefined,
            })),
          },
          { month: ym },
        )
      : null;
  const mine = (list.currentData?.items ?? []).filter((c) => c.plannerUserId === me?.user.id);

  return (
    <>
      <PageHeader title="실적·유지율" actions={<Button onClick={() => setEditing('new')}>실적 계약 등록</Button>} />
      <div className={page.stack}>
        {error ? (
          <InlineNotice role="alert" tone="danger">
            {error}
          </InlineNotice>
        ) : null}
        {editing ? (
          <Panel title={editing === 'new' ? '실적 계약 등록' : '실적 계약 수정'}>
            <ContractForm
              key={editing === 'new' ? 'new' : editing.id}
              initial={editing === 'new' ? null : editing}
              busy={creating.isLoading || updating.isLoading}
              submitLabel={editing === 'new' ? '등록' : '저장'}
              onSubmit={(v) => void save(v)}
              onCancel={() => setEditing(null)}
            />
          </Panel>
        ) : null}

        <div className={styles.toolbar}>
          <Button variant="secondary" onClick={() => setYm((m) => shiftMonth(m, -1))} aria-label="이전 달">
            ‹
          </Button>
          <span className={styles.month} aria-live="polite">
            {monthLabel(ym)}
          </span>
          <Button variant="secondary" onClick={() => setYm((m) => shiftMonth(m, 1))} aria-label="다음 달">
            ›
          </Button>
        </div>

        {sources.isError ? (
          <InlineNotice role="alert" tone="danger">
            {errorOf(sources.error).message}
          </InlineNotice>
        ) : !dash ? (
          <p role="status" className={page.note}>
            불러오는 중…
          </p>
        ) : (
          <>
            <div className={styles.stats} aria-label="이달 실적">
              <Stat label="성립" value={`${dash.total.current.completedCount}건`} />
              <Stat label="성립 월납보험료" value={won(dash.total.current.completedPremium)} />
              <Stat
                label="전월 대비"
                value={`${dash.total.premiumDelta >= 0 ? '+' : ''}${won(dash.total.premiumDelta)}`}
              />
              <Stat
                label="예정"
                value={`${dash.total.current.plannedCount}건 · ${won(dash.total.current.plannedPremium)}`}
              />
              <Stat label="13회차 유지율" value={pct(dash.total.retention13)} />
              <Stat label="25회차 유지율" value={pct(dash.total.retention25)} />
            </div>
            <p className={page.hint}>
              유지율은 보험료 기준입니다: n회차 납입 달이 지난 계약의 월납보험료 중 n회차까지 낸 계약의 몫(최근 12개월,
              유예 1개월).
            </p>
            {dash.scope !== 'self' && dash.teams.length > 0 ? (
              <Panel title="팀별">
                <RowsTable label="팀별 실적" rows={dash.teams} />
              </Panel>
            ) : null}
            {dash.scope !== 'self' && dash.planners.length > 0 ? (
              <Panel title="설계사별">
                <RowsTable label="설계사별 실적" rows={dash.planners} />
              </Panel>
            ) : null}
          </>
        )}

        <Panel title="내 실적 계약">
          {list.isError ? (
            <InlineNotice role="alert" tone="danger">
              {errorOf(list.error).message}
            </InlineNotice>
          ) : mine.length === 0 ? (
            <EmptyState title="등록한 실적 계약이 없습니다." />
          ) : (
            <div className={page.tableWrap}>
              <table className={page.table} aria-label="내 실적 계약">
                <thead>
                  <tr>
                    <th>상태</th>
                    <th>상품</th>
                    <th>월납보험료</th>
                    <th>계약일·예정일</th>
                    <th>낸 회차</th>
                    <th>
                      <span className={page.label}>관리</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {mine.map((c) => (
                    <tr key={c.id}>
                      <td>{CONTRACT_STATUS_LABELS[c.status]}</td>
                      <td className={page.cellWrap}>
                        {[c.insurerName, c.productName].filter(Boolean).join(' ') || '-'}
                        {c.customerName ? ` (${c.customerName})` : ''}
                      </td>
                      <td>{won(c.monthlyPremium)}</td>
                      <td>{c.contractDate ?? `${c.expectedDate} 예정`}</td>
                      <td>{c.contractDate ? `${c.paidInstallments}회` : '-'}</td>
                      <td>
                        <div className={styles.actions}>
                          <Button variant="secondary" onClick={() => setEditing(c)}>
                            수정
                          </Button>
                          {confirmId === c.id ? (
                            <Button variant="danger" onClick={() => void act(() => remove({ id: c.id }).unwrap())}>
                              삭제 확인
                            </Button>
                          ) : (
                            <Button variant="ghost" onClick={() => setConfirmId(c.id)}>
                              삭제
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </>
  );
}

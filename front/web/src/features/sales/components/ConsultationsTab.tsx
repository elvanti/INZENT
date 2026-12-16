import { useState } from 'react';
import { Link } from 'react-router';
import {
  CONSULT_STAGE_LABELS,
  CONSULT_STATE_LABELS,
  consultationState,
  summarizeConsultations,
  type Consultation,
  type ConsultationInput,
  type ConsultRemindMinutes,
} from '@inzent/shared';
import { Button, EmptyState, InlineNotice, Panel, Select, StatusBadge } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import {
  useCreateConsultationMutation,
  useDeleteConsultationMutation,
  useGetPerformanceSourcesQuery,
  useListConsultationsQuery,
  useSetConsultationStatusMutation,
  useUpdateConsultationMutation,
  type ListConsultationsApiResponse,
} from '../api';
import { ConsultationForm, consultationToForm, emptyConsultation } from './ConsultationForm';
import { STATE_TONE, consultWhen } from '../model/consultation';
import styles from './sales.module.css';
import { monthLabel, monthRange, nowKst, shiftMonth, todayKst } from '../model/time';
import { errorOf } from '../../../platform/api/errors';
import { useAppSelector } from '../../../state/store';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';

type Row = ListConsultationsApiResponse['items'][number];
const toBody = (v: ConsultationInput, remindMinutes: ConsultRemindMinutes | null) => ({
  customerId: v.customerId,
  customerName: v.customerName,
  phone: v.phone,
  stage: v.stage,
  at: v.at,
  memo: v.memo,
  placeAddress: v.place?.address ?? null,
  placeDetail: v.place?.detail ?? null,
  remindMinutes,
});
const asEngine = (r: Row): Consultation => ({
  ...r,
  place: r.placeAddress ? { address: r.placeAddress, detail: r.placeDetail ?? undefined } : null,
});

/** 상담 기록(영업 7단계): 달마다 목록·단계별 집계, 등록·수정·완료 표시·취소 */
export function ConsultationsTab() {
  const role = useAppSelector(selectActiveMembership)?.role;
  const userId = useAppSelector(selectSession).me?.user.id ?? '';
  const [ym, setYm] = useState(() => todayKst().slice(0, 7));
  const [stage, setStage] = useState('');
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [planner, setPlanner] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const range = monthRange(ym);
  const list = useListConsultationsQuery(range);
  const perf = useGetPerformanceSourcesQuery({ month: todayKst().slice(0, 7) }, { skip: role !== 'assistant' });
  const [create, creating] = useCreateConsultationMutation();
  const [update, updating] = useUpdateConsultationMutation();
  const [setStatus] = useSetConsultationStatusMutation();
  const [remove] = useDeleteConsultationMutation();
  const now = nowKst();

  const rows = (list.currentData?.items ?? []).slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  const shown = stage ? rows.filter((r) => r.stage === stage) : rows;
  const summary = summarizeConsultations(rows.map(asEngine), range, now);
  const assigned = perf.currentData
    ? perf.currentData.members.filter((m) => perf.currentData!.assignedPlannerIds.includes(m.userId))
    : [];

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

  async function save(v: ConsultationInput, remind: ConsultRemindMinutes | null) {
    const ok = await act(() =>
      editing === 'new'
        ? create({ body: { ...toBody(v, remind), ...(role === 'assistant' && { plannerUserId: planner }) } }).unwrap()
        : update({
            id: editing!.id,
            body: { ...toBody(v, remind), version: editing!.version },
          }).unwrap(),
    );
    if (ok) setEditing(null);
  }

  return (
    <div className={page.stack}>
      {error ? (
        <InlineNotice role="alert" tone="danger">
          {error}
        </InlineNotice>
      ) : null}
      {editing ? (
        <Panel title={editing === 'new' ? '상담 등록' : '상담 수정'}>
          <ConsultationForm
            key={editing === 'new' ? 'new' : editing.id}
            initial={editing === 'new' ? emptyConsultation(todayKst()) : consultationToForm(editing)}
            submitLabel={editing === 'new' ? '등록' : '저장'}
            busy={creating.isLoading || updating.isLoading}
            plannerPicker={
              editing === 'new' && role === 'assistant' ? (
                <Select
                  label="담당 설계사"
                  required
                  options={assigned.map((m) => ({ value: m.userId, label: m.name }))}
                  value={planner}
                  onValueChange={setPlanner}
                />
              ) : undefined
            }
            ownerId={editing !== 'new' ? editing.plannerUserId : role === 'assistant' ? planner : userId}
            onSubmit={(v, remind) => void save(v, remind)}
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
        <select
          aria-label="단계로 거르기"
          value={stage}
          onChange={(e) => setStage(e.target.value)}
          className={page.label}
        >
          <option value="">전체 단계</option>
          {summary.stages.map((s) => (
            <option key={s.stage} value={s.stage}>
              {CONSULT_STAGE_LABELS[s.stage]}
            </option>
          ))}
        </select>
        <Button className={styles.toolbarEnd} onClick={() => setEditing('new')}>
          상담 등록
        </Button>
      </div>

      <div className={styles.stats} aria-label="이달 상담 집계">
        <div className={styles.stat}>
          <span className={styles.statLabel}>상담 고객</span>
          <span className={styles.statValue}>{summary.customerCount}명</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>완료</span>
          <span className={styles.statValue}>{summary.doneCount}건</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>예정</span>
          <span className={styles.statValue}>{summary.scheduledCount}건</span>
        </div>
        <div className={styles.stat}>
          <span className={styles.statLabel}>완료 표시 누락</span>
          <span className={styles.statValue}>{summary.overdueCount}건</span>
        </div>
        {summary.stages.map((s) => (
          <div key={s.stage} className={styles.stat}>
            <span className={styles.statLabel}>{CONSULT_STAGE_LABELS[s.stage]}</span>
            <span className={styles.statValue}>
              {s.done}/{s.done + s.scheduled}
            </span>
          </div>
        ))}
      </div>

      {list.isError ? (
        <InlineNotice role="alert" tone="danger">
          {errorOf(list.error).message}
        </InlineNotice>
      ) : !list.currentData ? (
        <p role="status" className={page.note}>
          불러오는 중…
        </p>
      ) : shown.length === 0 ? (
        <EmptyState title={`${monthLabel(ym)} 상담 기록이 없습니다.`} />
      ) : (
        <div className={page.tableWrap}>
          <table className={page.table} aria-label="상담 목록">
            <thead>
              <tr>
                <th>일시</th>
                <th>고객</th>
                <th>단계</th>
                <th>상태</th>
                <th>내용</th>
                <th>
                  <span className={page.label}>관리</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const st = consultationState(r, now);
                const busy = (status: 'scheduled' | 'done' | 'canceled') =>
                  void act(() => setStatus({ id: r.id, body: { status, version: r.version } }).unwrap());
                return (
                  <tr key={r.id}>
                    <td>{consultWhen(r.at)}</td>
                    <td>
                      {r.customerId ? (
                        <Link to={`/customers/${r.customerId}?tab=consultations`}>{r.customerName}</Link>
                      ) : (
                        r.customerName
                      )}
                    </td>
                    <td>{CONSULT_STAGE_LABELS[r.stage]}</td>
                    <td>
                      <StatusBadge tone={STATE_TONE[st]}>{CONSULT_STATE_LABELS[st]}</StatusBadge>
                    </td>
                    <td className={page.cellWrap}>{r.memo}</td>
                    <td>
                      <div className={styles.actions}>
                        {r.status === 'scheduled' ? (
                          <>
                            <Button variant="secondary" onClick={() => busy('done')}>
                              완료
                            </Button>
                            <Button variant="secondary" onClick={() => busy('canceled')}>
                              취소
                            </Button>
                          </>
                        ) : (
                          <Button variant="secondary" onClick={() => busy('scheduled')}>
                            예정으로
                          </Button>
                        )}
                        <Button variant="secondary" onClick={() => setEditing(r)}>
                          수정
                        </Button>
                        {confirmId === r.id ? (
                          <Button variant="danger" onClick={() => void act(() => remove({ id: r.id }).unwrap())}>
                            삭제 확인
                          </Button>
                        ) : (
                          <Button variant="ghost" onClick={() => setConfirmId(r.id)}>
                            삭제
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

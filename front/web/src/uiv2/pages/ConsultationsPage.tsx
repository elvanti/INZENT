import { useState } from 'react';
import {
  CONSULT_STAGE_LABELS,
  CONSULT_STATE_LABELS,
  consultationState,
  summarizeConsultations,
  type ConsultStage,
  type ConsultState,
} from '@inzent/shared';
// sales feature 공개 면은 v1 화면까지 끌고 와서 생성 API 를 바로 쓴다
import { generatedApi } from '../../platform/api/generated';
import { errorOf } from '../../platform/api/errors';
import { PlusIcon } from '../ui/icons';
import { EmptyRow, LinkButton, MonthNav, PageHead } from '../ui/kit';
import s from './ConsultationsPage.module.css';

// 상담 등록·고치기·지우기는 아직 v1 상담 기록 화면에서 한다
const V1 = '/my?tab=consultations';
const TONE: Record<ConsultState, string> = { upcoming: 'info', overdue: 'warning', done: 'success', canceled: 'muted' };
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// 상담 시각은 한국 시각(LocalDateTime)이라 비교도 한국 시각으로
const nowKst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16);
const when = new Intl.DateTimeFormat('ko-KR', { month: 'numeric', day: 'numeric', weekday: 'short' });
const time = new Intl.DateTimeFormat('ko-KR', { hour: 'numeric', minute: '2-digit' });

/** 상담 탭(영업 단계): 이달 집계 · 단계별 진행 · 상담 줄(완료·취소 바로 표시) */
export function ConsultationsPage() {
  const today = new Date();
  const [month, setMonth] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [stage, setStage] = useState<ConsultStage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const range = { from: dayKey(month), to: dayKey(new Date(month.getFullYear(), month.getMonth() + 1, 0)) };
  const res = generatedApi.useListConsultationsQuery(range);
  const [setStatus, setting] = generatedApi.useSetConsultationStatusMutation();
  const now = nowKst();

  const rows = (res.currentData?.items ?? []).slice().sort((a, b) => a.at.localeCompare(b.at));
  const shown = stage ? rows.filter((r) => r.stage === stage) : rows;
  const summary = summarizeConsultations(
    rows.map((r) => ({ ...r, place: r.placeAddress ? { address: r.placeAddress } : null })),
    range,
    now,
  );

  async function mark(id: string, version: number, status: 'scheduled' | 'done' | 'canceled') {
    setError(null);
    try {
      await setStatus({ id, body: { status, version } }).unwrap();
      // v2 묶음에는 sales 의 캐시 무효화 표가 없어서 목록을 직접 다시 받는다
      await res.refetch();
    } catch (e) {
      setError(errorOf(e).message);
    }
  }

  const stats = [
    { label: '상담 고객', value: summary.customerCount, unit: '명' },
    { label: '완료', value: summary.doneCount, unit: '건' },
    { label: '예정', value: summary.scheduledCount, unit: '건' },
    { label: '완료 표시 누락', value: summary.overdueCount, unit: '건', warn: summary.overdueCount > 0 },
  ];

  return (
    <>
      <PageHead title="상담" sub={`${month.getMonth() + 1}월 영업 단계별 상담 기록`}>
        <LinkButton href={V1} icon={<PlusIcon size={18} />}>
          상담 등록
        </LinkButton>
      </PageHead>

      <div className={s.tools}>
        <MonthNav month={month} onMonth={setMonth} />
      </div>

      <div className={s.stats} aria-label="이달 상담 집계">
        {stats.map((x) => (
          <div key={x.label} className={s.stat} data-warn={x.warn ? '' : undefined}>
            <span>{x.label}</span>
            <b>
              {x.value}
              <small>{x.unit}</small>
            </b>
          </div>
        ))}
      </div>

      <div className={s.stages} role="group" aria-label="단계로 거르기">
        {summary.stages.map((x) => {
          const total = x.done + x.scheduled;
          return (
            <button
              key={x.stage}
              type="button"
              className={s.stage}
              aria-pressed={stage === x.stage}
              onClick={() => setStage(stage === x.stage ? null : x.stage)}
            >
              <span>{CONSULT_STAGE_LABELS[x.stage]}</span>
              <b>
                {x.done}
                <small>/{total}</small>
              </b>
              <progress className={s.bar} max={total || 1} value={x.done} aria-hidden="true" />
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}

      <ul className={s.rows} aria-label="상담 목록">
        {res.isError ? (
          <EmptyRow>상담 기록을 불러오지 못했어요</EmptyRow>
        ) : !res.currentData ? (
          <EmptyRow>불러오는 중이에요</EmptyRow>
        ) : shown.length === 0 ? (
          <EmptyRow>
            {month.getMonth() + 1}월 {stage ? `${CONSULT_STAGE_LABELS[stage]} ` : ''}상담 기록이 없어요
          </EmptyRow>
        ) : (
          shown.map((r) => {
            const st = consultationState(r, now);
            const d = new Date(r.at);
            return (
              <li key={r.id} className={s.row} data-state={st}>
                <span className={s.when}>
                  <b>{when.format(d)}</b>
                  <small>{time.format(d)}</small>
                </span>
                <span className={s.who}>
                  {r.customerId ? (
                    <a href={`/customers/${r.customerId}?tab=consultations`}>{r.customerName}</a>
                  ) : (
                    <b>{r.customerName}</b>
                  )}
                  <small>{CONSULT_STAGE_LABELS[r.stage]}</small>
                </span>
                <span className={s.memo}>{r.memo}</span>
                <span className={s.badge} data-tone={TONE[st]}>
                  {CONSULT_STATE_LABELS[st]}
                </span>
                <span className={s.acts}>
                  {r.status === 'scheduled' ? (
                    <>
                      <button
                        type="button"
                        data-tone="ok"
                        disabled={setting.isLoading}
                        onClick={() => void mark(r.id, r.version, 'done')}
                      >
                        완료
                      </button>
                      <button
                        type="button"
                        disabled={setting.isLoading}
                        onClick={() => void mark(r.id, r.version, 'canceled')}
                      >
                        취소
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={setting.isLoading}
                      onClick={() => void mark(r.id, r.version, 'scheduled')}
                    >
                      예정으로
                    </button>
                  )}
                  <a href={V1}>고치기</a>
                </span>
              </li>
            );
          })
        )}
      </ul>
    </>
  );
}

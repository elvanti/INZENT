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
import { LinkButton, MonthNav, PageHead } from '../ui/kit';
import s from './ConsultationsPage.module.css';

// 상담 등록·고치기·지우기는 아직 v1 상담 기록 화면에서 한다
const V1 = '/my?tab=consultations';
const TONE: Record<ConsultState, string> = { upcoming: 'info', overdue: 'warning', done: 'success', canceled: 'muted' };
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
// 상담 시각은 한국 시각(LocalDateTime)이라 비교도 한국 시각으로
const nowKst = () => new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 16);
const day = new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' });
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

  // 날짜별 묶음
  const days: [string, typeof shown][] = [];
  for (const r of shown) {
    const k = r.at.slice(0, 10);
    const last = days[days.length - 1];
    if (last && last[0] === k) last[1].push(r);
    else days.push([k, [r]]);
  }
  const todayKey = now.slice(0, 10);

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

      {/* 집계: 카드 없이 이름 위 · 큰 숫자 아래 한 줄 */}
      <div className={s.summary}>
        <MonthNav month={month} onMonth={setMonth} />
        <dl className={s.figs} aria-label="이달 상담 집계">
          {stats.map((x) => (
            <div key={x.label} data-warn={x.warn ? '' : undefined}>
              <dt>{x.label}</dt>
              <dd>
                {x.value}
                <small>{x.unit}</small>
              </dd>
            </div>
          ))}
        </dl>
      </div>

      {/* 단계: 알약. 기록이 있는 단계는 흰 알약, 없는 단계는 흐린 알약 */}
      <div className={s.stages} role="group" aria-label="단계로 거르기">
        <button type="button" className={s.pill} aria-pressed={stage === null} onClick={() => setStage(null)}>
          전체 <small>{rows.length}</small>
        </button>
        {summary.stages.map((x) => {
          const total = x.done + x.scheduled;
          return (
            <button
              key={x.stage}
              type="button"
              className={s.pill}
              data-empty={total === 0 ? '' : undefined}
              aria-pressed={stage === x.stage}
              onClick={() => setStage(stage === x.stage ? null : x.stage)}
              aria-label={`${CONSULT_STAGE_LABELS[x.stage]} 완료 ${x.done}건, 전체 ${total}건`}
            >
              {CONSULT_STAGE_LABELS[x.stage]}
              {total > 0 && (
                <small>
                  {x.done}/{total}
                </small>
              )}
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className={s.error}>
          {error}
        </p>
      )}

      {/* 목록: 판 하나에 날짜 머리 + 가는 선으로 나눈 줄 */}
      <div className={s.sheet}>
        {res.isError ? (
          <p className={s.none}>상담 기록을 불러오지 못했어요</p>
        ) : !res.currentData ? (
          <p className={s.none}>불러오는 중이에요</p>
        ) : shown.length === 0 ? (
          <p className={s.none}>
            {month.getMonth() + 1}월 {stage ? `${CONSULT_STAGE_LABELS[stage]} ` : ''}상담 기록이 없어요
          </p>
        ) : (
          days.map(([k, list]) => (
            <section key={k} aria-label={day.format(new Date(`${k}T00:00`))}>
              <h3 className={s.dayHead} data-today={k === todayKey ? '' : undefined}>
                {day.format(new Date(`${k}T00:00`))}
                {k === todayKey && <span>오늘</span>}
              </h3>
              <ul className={s.rows}>
                {list.map((r) => {
                  const st = consultationState(r, now);
                  return (
                    <li key={r.id} className={s.row} data-state={st}>
                      <span className={s.time}>{time.format(new Date(r.at))}</span>
                      <span className={s.who}>
                        {r.customerId ? (
                          <a href={`/customers/${r.customerId}?tab=consultations`}>{r.customerName}</a>
                        ) : (
                          <b>{r.customerName}</b>
                        )}
                        <span className={s.tag}>{CONSULT_STAGE_LABELS[r.stage]}</span>
                      </span>
                      <span className={s.memo}>{r.memo}</span>
                      <span className={s.state} data-tone={TONE[st]}>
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
                })}
              </ul>
            </section>
          ))
        )}
      </div>
    </>
  );
}

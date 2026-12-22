import { useState, type FormEvent } from 'react';
import { buildPerformanceDashboard, type PerformanceContract, type PerformanceRow } from '@inzent/shared';
// sales feature 공개 면은 v1 화면까지 끌고 와서 생성 API 를 바로 쓴다
import { generatedApi, type GetPerformanceSourcesApiResponse } from '../../platform/api/generated';
import { errorOf } from '../../platform/api/errors';
import { selectActiveMembership, selectSession } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';
import { ChevronRightIcon } from '../ui/icons';
import { EmptyRow, MonthNav, PageHead } from '../ui/kit';
import s from './PerformancePage.module.css';

const KEEP = { in_force: '유지', lapsed: '실효', terminated: '해지' } as const;
const KEEP_TONE = { in_force: 'success', lapsed: 'warning', terminated: 'muted' } as const;
const pad = (n: number) => String(n).padStart(2, '0');
const ymOf = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
const won = (n: number) => `${n.toLocaleString('ko-KR')}원`;
const delta = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toLocaleString('ko-KR')}원`;
// 막대 높이용 짧은 금액(만원)
const man = (n: number) =>
  n >= 10_000 ? `${Math.round(n / 10_000).toLocaleString('ko-KR')}만` : n.toLocaleString('ko-KR');

/** API 신규 계약(증권) → 엔진 입력. 납입을 추적하지 않으므로 회차·첫 납입일은 없다(v1 sales/model/performance 와 같은 변환) */
const toEngine = (d: GetPerformanceSourcesApiResponse): PerformanceContract[] =>
  d.contracts.map((c) => ({
    id: c.id,
    tenantId: c.tenantId,
    plannerUserId: c.plannerUserId,
    status: c.status,
    monthlyPremium: c.monthlyPremium,
    expectedDate: null,
    contractDate: c.contractDate,
    firstPaidDate: null,
    paidInstallments: 0,
    insurerName: c.insurerName ?? undefined,
    productName: c.productName,
  }));

/**
 * 실적 탭: 신규 계약(고객 [가입내역] 증권) 건수와 월납보험료(2026-12-15 결정).
 * 실효·해지돼도 계약한 달 실적에 남고 따로 센다. 납입은 추적하지 않아 유지율은 없다.
 */
export function PerformancePage() {
  const me = useAppSelector(selectSession).me;
  const membership = useAppSelector(selectActiveMembership);
  const now = new Date();
  const [month, setMonth] = useState(() => new Date(now.getFullYear(), now.getMonth(), 1));
  const ym = ymOf(month);
  const res = generatedApi.useGetPerformanceSourcesQuery({ month: ym });
  const data = res.currentData;
  const assistant = membership?.role === 'assistant';

  const dash =
    data && me && membership
      ? buildPerformanceDashboard(
          {
            tenantId: membership.tenantId,
            userId: me.user.id,
            role: membership.role,
            assignedPlannerIds: data.assignedPlannerIds,
          },
          { members: data.members, teams: data.teams, contracts: toEngine(data) },
          { month: ym, targets: data.targets },
        )
      : null;
  const mine = (data?.contracts ?? []).filter(
    (c) => c.contractDate.startsWith(ym) && (assistant || c.plannerUserId === me?.user.id),
  );
  const target = data?.targets.find((t) => t.userId === me?.user.id && t.month === ym)?.premium ?? null;

  return (
    <>
      <PageHead title="실적" sub="고객 [가입내역]에 넣은 신규 계약 기준 · 실효·해지돼도 계약한 달 실적에 남아요" />
      <div className={s.tools}>
        <MonthNav month={month} onMonth={setMonth} />
      </div>

      {res.isError ? (
        <ul className={s.list}>
          <EmptyRow>{errorOf(res.error).message}</EmptyRow>
        </ul>
      ) : !dash ? (
        <ul className={s.list}>
          <EmptyRow>불러오는 중이에요</EmptyRow>
        </ul>
      ) : (
        <>
          <div className={s.top}>
            <section className={s.hero} aria-label="이달 월납보험료">
              <span className={s.eyebrow}>{month.getMonth() + 1}월 월납보험료</span>
              <b className={s.big}>{won(dash.total.current.completedPremium)}</b>
              <span className={s.delta} data-down={dash.total.premiumDelta < 0 ? '' : undefined}>
                전월 대비 {delta(dash.total.premiumDelta)}
              </span>
              {!assistant && me && (
                <Target
                  key={ym}
                  month={ym}
                  target={target}
                  done={
                    dash.planners.find((p) => p.id === me.user.id)?.current.completedPremium ??
                    dash.total.current.completedPremium
                  }
                  onSaved={() => void res.refetch()}
                />
              )}
            </section>
            <div className={s.side}>
              <div className={s.stat}>
                <span>신규 계약</span>
                <b>
                  {dash.total.current.completedCount}
                  <small>건</small>
                </b>
              </div>
              <div className={s.stat} data-warn={dash.total.current.lostCount > 0 ? '' : undefined}>
                <span>그중 실효·해지</span>
                <b>
                  {dash.total.current.lostCount}
                  <small>건</small>
                </b>
              </div>
            </div>
            <Trend trend={dash.trend} current={ym} />
          </div>

          {data?.team && (
            <section className={s.block}>
              <h2>
                {data.team.name}
                <small>{data.team.lead ? '내가 팀장인 팀' : '내 팀'}</small>
              </h2>
              <TeamRow team={data.team} month={ym} members={data.members} lead={data.team.lead} />
            </section>
          )}

          {dash.scope === 'organization' && dash.teams.some((t) => t.id !== '') && (
            <section className={s.block}>
              <h2>팀별</h2>
              <Rows rows={dash.teams} />
            </section>
          )}
          {(dash.scope === 'organization' || dash.scope === 'assigned') && dash.planners.length > 0 && (
            <section className={s.block}>
              <h2>설계사별</h2>
              <Rows rows={dash.planners} targets />
            </section>
          )}

          <section className={s.block}>
            <h2>{assistant ? '담당 설계사 신규 계약' : '내 신규 계약'}</h2>
            <ul className={s.list}>
              {mine.length === 0 ? (
                <EmptyRow>{month.getMonth() + 1}월 신규 계약이 없어요</EmptyRow>
              ) : (
                mine.map((c) => (
                  <li key={c.id}>
                    <a className={s.contract} href={`/customers/${c.customerId}?tab=policies`}>
                      <span className={s.cdate}>{c.contractDate.slice(5).replace('-', '.')}</span>
                      <span className={s.product}>
                        <b>{c.productName}</b>
                        {c.insurerName && <small>{c.insurerName}</small>}
                      </span>
                      <span className={s.premium}>{won(c.monthlyPremium)}</span>
                      <span className={s.badge} data-tone={KEEP_TONE[c.status]}>
                        {KEEP[c.status]}
                      </span>
                      <ChevronRightIcon size={16} className={s.chev} />
                    </a>
                  </li>
                ))
              )}
            </ul>
          </section>
        </>
      )}
    </>
  );
}

/** 파란 판 안 목표: 달성 막대 + [목표 정하기] 작은 입력 */
function Target({
  month,
  target,
  done,
  onSaved,
}: {
  month: string;
  target: number | null;
  done: number;
  onSaved: () => void;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [save, saving] = generatedApi.useSetPerformanceTargetMutation();
  const rate = target ? Math.round((done / target) * 100) : null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const digits = (value ?? '').replace(/[,\s원]/g, '');
    const premium = digits === '' ? null : Number(digits);
    if (premium !== null && (!Number.isInteger(premium) || premium < 1 || premium > 1_000_000_000))
      return setError('1원 이상 10억 원 이하 숫자로 넣어 주세요');
    setError(null);
    try {
      await save({ month, body: { premium } }).unwrap();
      setValue(null);
      onSaved();
    } catch (err) {
      setError(errorOf(err).message);
    }
  }

  if (value !== null)
    return (
      <form className={s.targetForm} noValidate onSubmit={(e) => void submit(e)}>
        <label>
          <span>내 월 목표(원)</span>
          <input
            inputMode="numeric"
            maxLength={14}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder="비우면 목표를 지워요"
          />
        </label>
        <button type="submit" data-tone="yuzu" disabled={saving.isLoading}>
          저장
        </button>
        <button type="button" disabled={saving.isLoading} onClick={() => setValue(null)}>
          닫기
        </button>
        {error && (
          <p role="alert" className={s.targetError}>
            {error}
          </p>
        )}
      </form>
    );

  return (
    <div className={s.target}>
      {target === null ? (
        <span>내 월 목표가 없어요</span>
      ) : (
        <>
          <span>
            목표 {won(target)} · <b>{rate}%</b>
          </span>
          <progress max={100} value={Math.min(rate ?? 0, 100)} aria-label={`목표 달성률 ${rate}%`} />
        </>
      )}
      <button type="button" onClick={() => setValue(target === null ? '' : String(target))}>
        {target === null ? '목표 정하기' : '목표 바꾸기'}
      </button>
    </div>
  );
}

/** 최근 6개월 월납보험료 막대(SVG 속성으로 높이를 준다: 인라인 스타일 없이) */
function Trend({
  trend,
  current,
}: {
  trend: { month: string; figures: { completedPremium: number } }[];
  current: string;
}) {
  const max = Math.max(1, ...trend.map((t) => t.figures.completedPremium));
  const H = 96;
  return (
    <section className={s.trend} aria-label="최근 6개월 월납보험료">
      <span className={s.eyebrowDark}>최근 6개월</span>
      <svg viewBox={`0 0 ${trend.length * 60} ${H + 46}`} role="img" aria-label="월별 막대">
        {trend.map((t, i) => {
          const h = Math.max(3, Math.round((t.figures.completedPremium / max) * H));
          const on = t.month === current;
          return (
            <g key={t.month}>
              <rect x={i * 60 + 14} y={H - h + 24} width={32} height={h} rx={8} className={on ? s.barOn : s.barOff} />
              {on && (
                <text x={i * 60 + 30} y={H - h + 16} textAnchor="middle" className={s.barVal}>
                  {man(t.figures.completedPremium)}
                </text>
              )}
              <text x={i * 60 + 30} y={H + 42} textAnchor="middle" className={on ? s.barLabelOn : s.barLabel}>
                {Number(t.month.slice(5))}월
              </text>
            </g>
          );
        })}
      </svg>
    </section>
  );
}

function Rows({ rows, targets = false }: { rows: PerformanceRow[]; targets?: boolean }) {
  return (
    <ul className={s.list}>
      {rows.map((r) => (
        <li key={r.id || 'none'} className={s.prow}>
          <span className={s.av}>{r.name.slice(0, 1)}</span>
          <span className={s.pname}>
            <b>
              {r.name}
              {r.inactive ? ' (퇴사)' : ''}
            </b>
            <small>
              신규 {r.current.completedCount}건 · 실효·해지 {r.current.lostCount}건
            </small>
          </span>
          <span className={s.premium}>{won(r.current.completedPremium)}</span>
          <span className={s.pdelta} data-down={r.premiumDelta < 0 ? '' : undefined}>
            {delta(r.premiumDelta)}
          </span>
          {targets && (
            <span className={s.prate}>
              {r.target === null ? (
                <small>목표 없음</small>
              ) : (
                <>
                  <small>{r.targetRate}%</small>
                  <progress
                    max={100}
                    value={Math.min(r.targetRate ?? 0, 100)}
                    aria-label={`목표 달성률 ${r.targetRate}%`}
                  />
                </>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

type Team = NonNullable<GetPerformanceSourcesApiResponse['team']>;
/** 내 팀 합계(팀장이면 팀원 숫자까지 서버가 준다. 여기서는 합계만) */
function TeamRow({
  team,
  month,
  members,
  lead,
}: {
  team: Team;
  month: string;
  members: GetPerformanceSourcesApiResponse['members'];
  lead: boolean;
}) {
  const cur = team.rows.filter((r) => r.month === month);
  const count = cur.reduce((n, r) => n + r.count, 0);
  const premium = cur.reduce((n, r) => n + r.premium, 0);
  const lost = cur.reduce((n, r) => n + r.lostCount, 0);
  const people = members.filter((m) => m.teamId === team.id && m.active && m.role !== 'assistant');
  return (
    <div className={s.teamCard}>
      <span className={s.faces}>
        {people.slice(0, 5).map((p) => (
          <i key={p.userId} title={p.name}>
            {p.name.slice(0, 1)}
          </i>
        ))}
      </span>
      <span className={s.pname}>
        <b>팀원 {people.length}명</b>
        <small>{lead ? '팀원별 숫자는 v1 실적 화면에서 볼 수 있어요' : '팀 합계만 보여요'}</small>
      </span>
      <span className={s.teamFig}>
        신규 <b>{count}</b>건 · 실효·해지 <b>{lost}</b>건
      </span>
      <span className={s.premium}>{won(premium)}</span>
    </div>
  );
}

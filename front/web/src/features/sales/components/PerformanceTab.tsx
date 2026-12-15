import { useState } from 'react';
import { buildPerformanceDashboard, type PerformanceRow } from '@inzent/shared';
import { Button, EmptyState, InlineNotice, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { Link } from 'react-router';
import { useGetPerformanceSourcesQuery, type GetPerformanceSourcesApiResponse } from '../api';
import { Stat } from './Stat';
import { TargetEditor } from './TargetEditor';
import styles from './sales.module.css';
import { KEEP_STATUS_LABELS, targetOf, teamSummary, toEngineContracts } from '../model/performance';
import { monthLabel, shiftMonth, todayKst, won } from '../model/time';
import { errorOf } from '../../../platform/api/errors';
import { useAppSelector } from '../../../state/store';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';

const delta = (n: number) => `${n >= 0 ? '+' : ''}${won(n)}`;

/** targets: 목표 달성률 열(목표는 사람마다 정하므로 설계사별 표에만) */
function RowsTable({ label, rows, targets = false }: { label: string; rows: PerformanceRow[]; targets?: boolean }) {
  return (
    <div className={page.tableWrap}>
      <table className={page.table} aria-label={label}>
        <thead>
          <tr>
            <th>이름</th>
            <th>신규 계약</th>
            <th>월납보험료</th>
            <th>전월 대비</th>
            {targets ? <th>목표 달성률</th> : null}
            <th>실효·해지</th>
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
              <td>{delta(r.premiumDelta)}</td>
              {targets ? <td>{r.target === null ? '-' : `${r.targetRate}% (${won(r.target)})`}</td> : null}
              <td>{r.current.lostCount}건</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 내 팀 실적(0078): 팀원은 팀 합계, 팀장은 팀원별 표도. 고객·상품은 보이지 않는다 */
function TeamPanel({
  team,
  members,
  ym,
}: {
  team: NonNullable<GetPerformanceSourcesApiResponse['team']>;
  members: GetPerformanceSourcesApiResponse['members'];
  ym: string;
}) {
  const { total, rows } = teamSummary(team, members, ym, shiftMonth(ym, -1));
  return (
    <Panel title={`우리 팀 · ${team.name}`}>
      <div className={page.stack}>
        <div className={styles.stats} aria-label="이달 팀 실적">
          <Stat label="팀 신규 계약" value={`${total.count}건`} />
          <Stat label="팀 월납보험료" value={won(total.premium)} />
          <Stat label="전월 대비" value={delta(total.premiumDelta)} />
          <Stat label="그중 실효·해지" value={`${total.lostCount}건`} />
        </div>
        {rows.length > 0 ? (
          <div className={page.tableWrap}>
            <table className={page.table} aria-label="팀원별 실적">
              <thead>
                <tr>
                  <th>이름</th>
                  <th>신규 계약</th>
                  <th>월납보험료</th>
                  <th>전월 대비</th>
                  <th>실효·해지</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.userId}>
                    <td>
                      {r.name}
                      {r.inactive ? ' (퇴사)' : ''}
                    </td>
                    <td>{r.count}건</td>
                    <td>{won(r.premium)}</td>
                    <td>{delta(r.premiumDelta)}</td>
                    <td>{r.lostCount}건</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </Panel>
  );
}

/**
 * 실적: 달마다 신규 계약 건수와 월납보험료 합계(2026-12-15 사용자 결정). 신규 계약은 고객 [가입내역]의 증권이다(0078).
 * 실효·해지돼도 계약한 달 실적에 남고 따로 센다. 납입은 추적하지 않아 유지율은 없다.
 */
export function PerformanceTab() {
  const me = useAppSelector(selectSession).me;
  const membership = useAppSelector(selectActiveMembership);
  const [ym, setYm] = useState(() => todayKst().slice(0, 7));
  const sources = useGetPerformanceSourcesQuery({ month: ym });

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
          { members: data.members, teams: data.teams, contracts: toEngineContracts(data) },
          { month: ym, targets: data.targets },
        )
      : null;
  // 보조는 배정 설계사 것 전부(서버가 보여 주는 만큼), 그 밖에는 본인 것
  const assistant = membership?.role === 'assistant';
  const mine = (data?.contracts ?? []).filter(
    (c) => c.contractDate.startsWith(ym) && (assistant || c.plannerUserId === me?.user.id),
  );

  return (
    <div className={page.stack}>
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
            <Stat label="신규 계약" value={`${dash.total.current.completedCount}건`} />
            <Stat label="월납보험료" value={won(dash.total.current.completedPremium)} />
            <Stat label="전월 대비" value={delta(dash.total.premiumDelta)} />
            <Stat label="그중 실효·해지" value={`${dash.total.current.lostCount}건`} />
          </div>
          {data && me && !assistant ? <TargetEditor key={ym} month={ym} {...targetOf(data, me.user.id, ym)} /> : null}
          <p className={page.hint}>
            고객 상세 [가입내역]에서 증권을 &lsquo;신규 계약&rsquo;으로 넣으면 계약일의 달 실적이 됩니다. 실효·해지돼도
            계약한 달 실적에 남습니다.
          </p>
          {data?.team ? <TeamPanel team={data.team} members={data.members} ym={ym} /> : null}
          {/* 팀장은 팀원 계약을 받지 않으므로(숫자만, 위 팀 패널) 엔진 표는 조직(대표·관리자)과 배정(보조) 범위에서만 */}
          {dash.scope === 'organization' && dash.teams.length > 0 ? (
            <Panel title="팀별">
              <RowsTable label="팀별 실적" rows={dash.teams} />
            </Panel>
          ) : null}
          {(dash.scope === 'organization' || dash.scope === 'assigned') && dash.planners.length > 0 ? (
            <Panel title="설계사별">
              <RowsTable label="설계사별 실적" rows={dash.planners} targets />
            </Panel>
          ) : null}
          <Panel title={assistant ? '담당 설계사 신규 계약' : '내 신규 계약'}>
            {mine.length === 0 ? (
              <EmptyState title={`${monthLabel(ym)} 신규 계약이 없습니다.`} />
            ) : (
              <div className={page.tableWrap}>
                <table className={page.table} aria-label="이달 신규 계약">
                  <thead>
                    <tr>
                      <th>계약일</th>
                      <th>상품</th>
                      <th>월납보험료</th>
                      <th>상태</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mine.map((c) => (
                      <tr key={c.id}>
                        <td>{c.contractDate}</td>
                        <td className={page.cellWrap}>
                          <Link to={`/customers/${c.customerId}?tab=policies`}>
                            {[c.insurerName, c.productName].filter(Boolean).join(' ')}
                          </Link>
                        </td>
                        <td>{won(c.monthlyPremium)}</td>
                        <td>{KEEP_STATUS_LABELS[c.status]}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
}

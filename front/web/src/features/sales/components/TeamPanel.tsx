import { Badge, Panel } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import type { GetPerformanceSourcesApiResponse } from '../api';
import { teamSummary, type TeamFigures } from '../model/performance';
import { shiftMonth, won } from '../model/time';
import { Stat } from './Stat';
import styles from './sales.module.css';

const delta = (n: number) => `${n >= 0 ? '+' : ''}${won(n)}`;
type Person = ReturnType<typeof teamSummary>['members'][number];

function PersonCard({ p }: { p: Person }) {
  return (
    <li className={styles.person} data-me={p.me ? '' : undefined} aria-label={`${p.name}${p.me ? '(나)' : ''}`}>
      <span className={styles.avatar} aria-hidden>
        {p.name.slice(0, 1)}
      </span>
      <span className={styles.personBody}>
        <span className={styles.personName}>
          <strong>{p.name}</strong>
          <Badge tone="info">{p.leader ? '팀장' : '설계사'}</Badge>
          {p.me ? <span className={styles.meBadge}>ME</span> : null}
          {p.inactive ? <span className={page.muted}>(퇴사)</span> : null}
        </span>
        {p.figures ? <Figures f={p.figures} /> : null}
      </span>
    </li>
  );
}

function Figures({ f }: { f: TeamFigures }) {
  return (
    <span className={styles.personFigures}>
      <span>신규 {f.count}건</span>
      <strong className={styles.personPremium}>{won(f.premium)}</strong>
      <span className={page.muted}>전월 대비 {delta(f.premiumDelta)}</span>
      {f.lostCount > 0 ? <Badge tone="warning">실효·해지 {f.lostCount}건</Badge> : null}
    </span>
  );
}

/**
 * 내 팀 실적(0078)을 조직도 카드로(2026-12-15 참조 시안): 팀 합계, TEAM LEADER, MEMBERS.
 * 팀장은 사람마다 그달 숫자를 보고, 팀원은 이름만 본다(개인 숫자는 팀장만, 2026-12-15 사용자 결정). 고객·상품은 보이지 않는다
 */
export function TeamPanel({
  team,
  teams,
  members,
  me,
  ym,
}: {
  team: NonNullable<GetPerformanceSourcesApiResponse['team']>;
  teams: GetPerformanceSourcesApiResponse['teams'];
  members: GetPerformanceSourcesApiResponse['members'];
  me: string;
  ym: string;
}) {
  const leaderUserId = teams.find((t) => t.id === team.id)?.leaderUserId ?? null;
  const s = teamSummary(team, leaderUserId, members, me, ym, shiftMonth(ym, -1));
  return (
    <Panel title={`우리 팀 · ${team.name}`}>
      <div className={page.stack}>
        <div className={styles.stats} aria-label="이달 팀 실적">
          <Stat label="팀 신규 계약" value={`${s.total.count}건`} />
          <Stat label="팀 월납보험료" value={won(s.total.premium)} />
          <Stat label="전월 대비" value={delta(s.total.premiumDelta)} />
          <Stat label="그중 실효·해지" value={`${s.total.lostCount}건`} />
        </div>
        <div className={styles.orgChart} aria-label={team.lead ? '팀원별 실적' : '팀 구성'} role="group">
          {s.leader ? (
            <section className={styles.orgLeader} aria-label="팀장">
              <h3 className={styles.orgLabel}>TEAM LEADER</h3>
              <ul className={styles.people}>
                <PersonCard p={s.leader} />
              </ul>
            </section>
          ) : null}
          {s.members.length > 0 ? (
            <section className={styles.orgMembers} aria-label="팀원">
              <h3 className={styles.orgLabel}>MEMBERS</h3>
              <ul className={styles.people}>
                {s.members.map((p) => (
                  <PersonCard key={p.userId} p={p} />
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

import { lazy, Suspense, useCallback, useMemo, useState } from 'react';
import { canPlace, roleCan, APPROVAL_DENIED_MESSAGES } from '@inzent/shared';
import { Badge, Button, Dialog, EmptyState, Notice, Panel, Select } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { ROLE_LABELS } from '../../auth';
import { useGetOrgChartQuery, usePlaceMemberMutation } from '../api';
import { chartTree, parentCandidates, type Chart, type ChartMember, type ChartNode } from '../model/orgChart';
import styles from './OrgChartSection.module.css';

// 그래프 라이브러리는 조직도를 열 때만 받는다
const OrgGraph = lazy(() => import('./OrgGraph').then((m) => ({ default: m.OrgGraph })));
import { useOrgActor } from './useOrgActor';

const ALL = 'all';
const NO_TEAM = 'none';
type View = 'graph' | 'list';

/**
 * 조직도: 상위자 기준 트리. 그래프(React Flow)가 기본이고, 목록(세로 들여쓰기)은 사람이 많을 때·화면 읽기 프로그램용.
 * 팀으로 좁혀 볼 수 있고, 배치 권한이 있으면 팀·상위자를 바꾼다.
 */
export function OrgChartSection() {
  const chart = useGetOrgChartQuery();
  const actor = useOrgActor(chart.data);
  const [team, setTeam] = useState(ALL);
  const [view, setView] = useState<View>('graph');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [placing, setPlacing] = useState<ChartMember | null>(null);

  const tree = useMemo(() => {
    if (!chart.data) return [];
    const members = chart.data.members.filter(
      (m) => team === ALL || (team === NO_TEAM ? m.teamId === null : m.teamId === team),
    );
    // 좁혀 본 범위 밖의 상위자는 없는 것으로 본다(그 사람이 뿌리가 된다)
    return chartTree({ ...chart.data, members });
  }, [chart.data, team]);

  const toggle = useCallback(
    (id: string) =>
      setCollapsed((s) => {
        const next = new Set(s);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      }),
    [],
  );

  const { userId, role, ledTeamId } = actor;
  const mayPlace = useCallback(
    (m: ChartMember) => roleCan(role, 'member.place') && canPlace({ userId, role, ledTeamId }, m, m.teamId).allowed,
    [userId, role, ledTeamId],
  );

  const renderNode = (n: ChartNode) => {
    const open = !collapsed.has(n.member.userId);
    return (
      <li key={n.member.userId}>
        <div className={styles.node}>
          {n.children.length ? (
            <button
              type="button"
              className={styles.toggle}
              aria-expanded={open}
              aria-label={`${n.member.name} 아래 ${n.children.length}명 ${open ? '접기' : '펼치기'}`}
              onClick={() => toggle(n.member.userId)}
            >
              <span aria-hidden>{open ? '▾' : '▸'}</span>
            </button>
          ) : (
            <span className={styles.leaf} aria-hidden />
          )}
          <strong>{n.member.name}</strong>
          <Badge tone={n.member.role === 'owner' || n.member.role === 'team_lead' ? 'info' : 'neutral'}>
            {ROLE_LABELS[n.member.role]}
          </Badge>
          {n.teamName ? <span className={page.muted}>{n.teamName}</span> : null}
          {mayPlace(n.member) ? (
            <Button
              variant="ghost"
              className={styles.action}
              aria-label={`${n.member.name} 배치 바꾸기`}
              onClick={() => setPlacing(n.member)}
            >
              배치
            </Button>
          ) : null}
        </div>
        {n.children.length && open ? <ul className={styles.children}>{n.children.map(renderNode)}</ul> : null}
      </li>
    );
  };

  const teams = chart.data?.teams ?? [];
  return (
    <Panel title="조직도">
      {chart.isError ? (
        <Notice role="alert" tone="danger">
          {errorOf(chart.error).message}
        </Notice>
      ) : null}
      {chart.isLoading ? <p role="status">불러오는 중…</p> : null}
      {chart.data ? (
        <>
          <div className={page.spread}>
            <Select
              label="팀"
              options={[
                { value: ALL, label: `전체 (${chart.data.members.length}명)` },
                ...teams.map((t) => ({ value: t.id, label: t.name })),
                { value: NO_TEAM, label: '팀 없음' },
              ]}
              value={team}
              onValueChange={(v) => setTeam(v || ALL)}
            />
            <Select
              label="보기"
              options={[
                { value: 'graph', label: '그래프' },
                { value: 'list', label: '목록' },
              ]}
              value={view}
              onValueChange={(v) => v && setView(v as View)}
            />
          </div>
          {!tree.length ? null : view === 'graph' ? (
            <Suspense fallback={<p role="status">조직도를 그리는 중…</p>}>
              <OrgGraph
                roots={tree}
                collapsed={collapsed}
                onToggle={toggle}
                placeable={mayPlace}
                onPlace={setPlacing}
              />
            </Suspense>
          ) : (
            <ul className={styles.tree} aria-label="조직도">
              {tree.map(renderNode)}
            </ul>
          )}
          {tree.length ? null : <EmptyState title="이 범위에 구성원이 없습니다." />}
        </>
      ) : null}
      {placing && chart.data ? (
        <PlaceDialog chart={chart.data} member={placing} onClose={() => setPlacing(null)} />
      ) : null}
    </Panel>
  );
}

function PlaceDialog({ chart, member, onClose }: { chart: Chart; member: ChartMember; onClose: () => void }) {
  const actor = useOrgActor(chart);
  const [place, { isLoading }] = usePlaceMemberMutation();
  const [teamId, setTeamId] = useState(member.teamId ?? '');
  const [parentId, setParentId] = useState(member.parentUserId ?? '');
  const [error, setError] = useState<string | null>(null);
  // 팀장은 자기 팀 안에서만 옮긴다
  const teams = actor.role === 'team_lead' ? chart.teams.filter((t) => t.id === actor.ledTeamId) : chart.teams;
  const decision = canPlace(actor, member, teamId || null);
  const save = async () => {
    setError(null);
    try {
      await place({ userId: member.userId, body: { teamId: teamId || null, parentUserId: parentId || null } }).unwrap();
      onClose();
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  return (
    <Dialog
      open
      variant="center"
      onOpenChange={(o) => !o && onClose()}
      title={`${member.name} 배치`}
      description="상위자는 조직도 관계를 정합니다. 팀은 승인·배치 범위도 정해서, 팀장은 자기 팀 구성원만 배치할 수 있습니다."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button loading={isLoading} disabled={!decision.allowed} onClick={() => void save()}>
            저장
          </Button>
        </>
      }
    >
      <div className={page.stack}>
        <Select
          label="팀"
          placeholder="팀 없음"
          options={teams.map((t) => ({ value: t.id, label: t.name }))}
          value={teamId}
          onValueChange={setTeamId}
        />
        <Select
          label="상위자"
          placeholder="상위자 없음"
          options={parentCandidates(chart, member.userId).map((m) => ({
            value: m.userId,
            label: `${m.name} (${ROLE_LABELS[m.role]})`,
          }))}
          value={parentId}
          onValueChange={setParentId}
        />
        {!decision.allowed ? <Notice tone="warning">{APPROVAL_DENIED_MESSAGES[decision.reason]}</Notice> : null}
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
      </div>
    </Dialog>
  );
}

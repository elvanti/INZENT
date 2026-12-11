import { useState, type FormEvent } from 'react';
import { roleCan } from '@inzent/shared';
import { Button, Dialog, EmptyState, Notice, Panel, Select, Textarea, TextField } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { ROLE_LABELS } from '../../auth';
import {
  useAppointTeamLeaderMutation,
  useCreateTeamMutation,
  useDeleteTeamMutation,
  useGetOrgChartQuery,
  useUpdateTeamMutation,
} from '../api';
import { teamMemberCount, type Chart, type ChartTeam } from '../model/orgChart';
import { useOrgActor } from './useOrgActor';

/** 팀: 만들기·지우기(대표자·관리자), 이름·설명 고치기(+ 자기 팀 팀장), 팀장 임명(대표자) */
export function TeamsSection() {
  const chart = useGetOrgChartQuery();
  const actor = useOrgActor(chart.data);
  const [editing, setEditing] = useState<ChartTeam | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ChartTeam | null>(null);
  const canManage = roleCan(actor.role, 'team.manage');
  const canEdit = (t: ChartTeam) => canManage || (roleCan(actor.role, 'team.update') && t.id === actor.ledTeamId);
  const nameOf = (id: string | null) => chart.data?.members.find((m) => m.userId === id)?.name ?? '없음';
  const teams = chart.data?.teams ?? [];

  return (
    <Panel title="팀" actions={canManage ? <Button onClick={() => setEditing('new')}>팀 만들기</Button> : null}>
      {chart.isError ? (
        <Notice role="alert" tone="danger">
          {errorOf(chart.error).message}
        </Notice>
      ) : null}
      {chart.data && !teams.length ? <EmptyState title="아직 팀이 없습니다." /> : null}
      <ul className={page.list} aria-label="팀 목록">
        {teams.map((t) => (
          <li key={t.id} className={page.stack}>
            <div className={page.spread}>
              <span>
                <strong>{t.name}</strong>
                <span className={page.muted}>
                  {' '}
                  · 팀장 {nameOf(t.leaderUserId)} · {teamMemberCount(chart.data!, t.id)}명
                </span>
              </span>
              <span>
                {canEdit(t) ? (
                  <Button variant="ghost" aria-label={`${t.name} 고치기`} onClick={() => setEditing(t)}>
                    고치기
                  </Button>
                ) : null}
                {canManage ? (
                  <Button variant="ghost" aria-label={`${t.name} 지우기`} onClick={() => setDeleting(t)}>
                    지우기
                  </Button>
                ) : null}
              </span>
            </div>
            {t.description ? <p className={page.muted}>{t.description}</p> : null}
            {roleCan(actor.role, 'team.lead.appoint') && chart.data ? (
              <LeaderSelect chart={chart.data} team={t} />
            ) : null}
          </li>
        ))}
      </ul>
      {editing ? <TeamDialog team={editing === 'new' ? null : editing} onClose={() => setEditing(null)} /> : null}
      {deleting ? <DeleteDialog team={deleting} onClose={() => setDeleting(null)} /> : null}
    </Panel>
  );
}

/** 팀장 후보: 설계사·보조자와 이 팀의 지금 팀장. 다른 팀 팀장은 그 팀에서 먼저 내려야 한다(DB 가 한 사람 한 팀만 허용) */
function LeaderSelect({ chart, team }: { chart: Chart; team: ChartTeam }) {
  const [appoint, { isLoading }] = useAppointTeamLeaderMutation();
  const [error, setError] = useState<string | null>(null);
  const candidates = chart.members.filter(
    (m) => m.role === 'planner' || m.role === 'assistant' || m.userId === team.leaderUserId,
  );
  const change = async (userId: string) => {
    setError(null);
    try {
      await appoint({ teamId: team.id, body: { userId: userId || null } }).unwrap();
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  return (
    <>
      <Select
        label={`${team.name} 팀장`}
        placeholder="팀장 없음"
        disabled={isLoading}
        help="임명하면 그 사람의 역할이 팀장이 되고 이 팀으로 옮겨집니다. 이 팀 팀원은 새 팀장 아래로 들어가고(팀원 아래에 있는 사람은 그대로), 이전 팀장은 설계사가 됩니다."
        options={candidates.map((m) => ({ value: m.userId, label: `${m.name} (${ROLE_LABELS[m.role]})` }))}
        value={team.leaderUserId ?? ''}
        onValueChange={(v) => void change(v)}
      />
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </>
  );
}

function TeamDialog({ team, onClose }: { team: ChartTeam | null; onClose: () => void }) {
  const [create, c] = useCreateTeamMutation();
  const [update, u] = useUpdateTeamMutation();
  const [name, setName] = useState(team?.name ?? '');
  const [description, setDescription] = useState(team?.description ?? '');
  const [error, setError] = useState<string | null>(null);
  const submit = async (e?: FormEvent) => {
    e?.preventDefault();
    setError(null);
    const body = { name: name.trim(), description: description.trim() || null };
    try {
      if (team) await update({ teamId: team.id, body }).unwrap();
      else await create({ body }).unwrap();
      onClose();
    } catch (err) {
      setError(errorOf(err).message);
    }
  };
  return (
    <Dialog
      open
      variant="center"
      onOpenChange={(o) => !o && onClose()}
      title={team ? `${team.name} 고치기` : '팀 만들기'}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button loading={c.isLoading || u.isLoading} disabled={!name.trim()} onClick={() => void submit()}>
            저장
          </Button>
        </>
      }
    >
      <form className={page.stack} onSubmit={(e) => void submit(e)} noValidate>
        <TextField label="팀 이름" required value={name} onChange={(e) => setName(e.target.value)} />
        <Textarea label="설명" value={description} onChange={(e) => setDescription(e.target.value)} />
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
      </form>
    </Dialog>
  );
}

function DeleteDialog({ team, onClose }: { team: ChartTeam; onClose: () => void }) {
  const [remove, { isLoading }] = useDeleteTeamMutation();
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setError(null);
    try {
      await remove({ teamId: team.id }).unwrap();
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
      title={`${team.name} 지우기`}
      description="팀원은 '팀 없음'이 되고, 이 팀의 실적 통계도 함께 지워집니다. 조직 통계는 남습니다. 되돌릴 수 없습니다."
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button variant="danger" loading={isLoading} onClick={() => void run()}>
            지우기
          </Button>
        </>
      }
    >
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Dialog>
  );
}

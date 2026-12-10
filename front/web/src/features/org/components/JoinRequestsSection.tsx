import { useState } from 'react';
import { Button, Checkbox, EmptyState, Notice, Panel, Select } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import { ROLE_LABELS } from '../../auth';
import {
  useApproveJoinRequestsMutation,
  useGetOrgChartQuery,
  useListJoinRequestsQuery,
  useRejectJoinRequestsMutation,
} from '../api';
import { chunk, grantableRoles } from '../model/orgChart';
import { useOrgActor } from './useOrgActor';

/** "신청한 팀대로" — 신청자마다 고른 팀을 그대로 쓴다 */
const AS_REQUESTED = 'requested';
const NO_TEAM = 'none';

interface Outcome {
  ok: number;
  failed: { name: string; message: string }[];
}

/**
 * 승인 대기: 골라서 한꺼번에 승인·거절. 서버 한도(100건)로 나눠 보내고, 한 건이 실패해도 나머지는 반영된다.
 * 팀장은 자기 팀 신청만 보이고(서버가 거른다) 자기 팀으로만 들인다.
 */
export function JoinRequestsSection() {
  const list = useListJoinRequestsQuery();
  const chart = useGetOrgChartQuery();
  const actor = useOrgActor(chart.data);
  const [approve] = useApproveJoinRequestsMutation();
  const [reject] = useRejectJoinRequestsMutation();
  const roles = grantableRoles(actor);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [role, setRole] = useState<string>('planner');
  const [team, setTeam] = useState(AS_REQUESTED);
  const [busy, setBusy] = useState<'approve' | 'reject' | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

  const requests = list.data?.requests ?? [];
  const teams = chart.data?.teams ?? [];
  const teamName = (id: string | null) => (id ? (teams.find((t) => t.id === id)?.name ?? '알 수 없는 팀') : '팀 없음');
  const nameOf = (id: string) => requests.find((r) => r.userId === id)?.name ?? id;
  // 이미 처리돼 목록에서 빠진 사람은 고른 것에서도 뺀다
  const picked = requests.filter((r) => selected.has(r.userId));
  const allChecked = requests.length > 0 && picked.length === requests.length;

  const toggle = (id: string, on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const teamFor = (requested: string | null) =>
    actor.role === 'team_lead' ? actor.ledTeamId : team === AS_REQUESTED ? requested : team === NO_TEAM ? null : team;

  const run = async (kind: 'approve' | 'reject') => {
    setBusy(kind);
    setOutcome(null);
    const result: Outcome = { ok: 0, failed: [] };
    try {
      for (const part of chunk(picked)) {
        const r =
          kind === 'approve'
            ? await approve({
                body: {
                  items: part.map((p) => ({
                    userId: p.userId,
                    role: role as (typeof roles)[number],
                    teamId: teamFor(p.teamId),
                  })),
                },
              }).unwrap()
            : await reject({ body: { userIds: part.map((p) => p.userId) } }).unwrap();
        for (const x of r.results) {
          if (x.ok) result.ok += 1;
          else result.failed.push({ name: nameOf(x.userId), message: x.message ?? '처리하지 못했습니다.' });
        }
      }
    } catch (e) {
      result.failed.push({ name: '요청', message: errorOf(e).message });
    } finally {
      setOutcome(result);
      setSelected(new Set());
      setBusy(null);
    }
  };

  return (
    <Panel title="승인 대기">
      {list.isError ? (
        <Notice role="alert" tone="danger">
          {errorOf(list.error).message}
        </Notice>
      ) : null}
      {list.isLoading ? <p role="status">불러오는 중…</p> : null}
      {outcome ? (
        <Notice role="status" tone={outcome.failed.length ? 'warning' : 'success'}>
          {busyLabel(outcome)}
          {outcome.failed.length ? (
            <ul className={page.bullets}>
              {outcome.failed.map((f, i) => (
                <li key={i}>
                  {f.name}: {f.message}
                </li>
              ))}
            </ul>
          ) : null}
        </Notice>
      ) : null}
      {list.data && !requests.length ? <EmptyState title="승인을 기다리는 사람이 없습니다." /> : null}
      {requests.length ? (
        <>
          <Checkbox
            label={`전체 선택 (${requests.length}명)`}
            checked={allChecked ? true : picked.length ? 'indeterminate' : false}
            onCheckedChange={(on) => setSelected(on ? new Set(requests.map((r) => r.userId)) : new Set())}
          />
          <ul className={page.list} aria-label="승인 대기 목록">
            {requests.map((r) => (
              <li key={r.userId}>
                <Checkbox
                  label={
                    <span>
                      <strong>{r.name}</strong> <span className={page.muted}>{r.email}</span>
                    </span>
                  }
                  help={`${teamName(r.teamId)} · ${new Date(r.requestedAt).toLocaleDateString('ko-KR')} 신청`}
                  checked={selected.has(r.userId)}
                  onCheckedChange={(on) => toggle(r.userId, on)}
                />
              </li>
            ))}
          </ul>
          <div className={page.stack}>
            <Select
              label="승인할 때 줄 역할"
              required
              options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
              value={role}
              onValueChange={(v) => v && setRole(v)}
            />
            {actor.role === 'team_lead' ? (
              <p className={page.muted}>내 팀({teamName(actor.ledTeamId)})으로 들어옵니다.</p>
            ) : (
              <Select
                label="들어갈 팀"
                required
                help="상위자는 그 팀의 팀장으로 정해집니다. 조직도에서 바꿀 수 있습니다."
                options={[
                  { value: AS_REQUESTED, label: '신청한 팀대로' },
                  ...teams.map((t) => ({ value: t.id, label: t.name })),
                  { value: NO_TEAM, label: '팀 없음' },
                ]}
                value={team}
                onValueChange={(v) => v && setTeam(v)}
              />
            )}
            <div className={page.spread}>
              <Button
                variant="secondary"
                disabled={!picked.length || busy !== null}
                loading={busy === 'reject'}
                onClick={() => void run('reject')}
              >
                선택한 {picked.length}명 거절
              </Button>
              <Button
                disabled={!picked.length || !roles.includes(role as (typeof roles)[number]) || busy !== null}
                loading={busy === 'approve'}
                onClick={() => void run('approve')}
              >
                선택한 {picked.length}명 승인
              </Button>
            </div>
          </div>
        </>
      ) : null}
    </Panel>
  );
}

const busyLabel = (o: Outcome) =>
  o.failed.length ? `${o.ok}명 처리, ${o.failed.length}건 실패:` : `${o.ok}명을 처리했습니다.`;

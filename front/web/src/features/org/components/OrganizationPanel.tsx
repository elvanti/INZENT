import { useState, type FormEvent } from 'react';
import { canChangeMemberRole, roleCan } from '@inzent/shared';
import { Avatar, Badge, Button, Notice, Panel, Select, TextField, useToast } from '@inzent/ui';
import listStyles from '@inzent/ui/styles/list.module.css';
import page from '@inzent/ui/styles/page.module.css';
import { errorOf } from '../../../platform/api/errors';
import type { TenantRole } from '../../../platform/api/auth';
import type { ListMembersApiResponse } from '../../../platform/api/generated';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';
import { useAppSelector } from '../../../state/store';
import { ROLE_LABELS } from '../../auth';
import { CouponDistributeSection } from '../../coupons';
import {
  useAssignAssistantMutation,
  useChangeMemberRoleMutation,
  useCreateInvitationMutation,
  useListAssistantAssignmentsQuery,
  useListMembersQuery,
  useRevokeAssistantAssignmentMutation,
} from '../api';
import { FaxSettingSection } from './FaxSettingSection';

type Member = ListMembersApiResponse['members'][number];

/** 조직 관리(대표자·관리자): 구성원 역할, 쿠폰 나눠 주기, 초대, 보조자 배정, 팩스(팝빌) 설정 */
export function OrganizationPanel() {
  const active = useAppSelector(selectActiveMembership);
  if (!active || !roleCan(active.role, 'member.manage'))
    return <Notice>조직 관리는 대표자와 관리자만 할 수 있습니다.</Notice>;
  return (
    <div className={page.stack}>
      <MembersSection myRole={active.role} />
      <CouponDistributeSection />
      <InviteSection myRole={active.role} />
      <AssignSection />
      {roleCan(active.role, 'tenant.settings') ? <FaxSettingSection personal={active.kind !== 'org'} /> : null}
    </div>
  );
}

/** 초대로 줄 수 있는 역할. 대표는 임명으로, 팀장은 팀장 임명으로만 준다 */
type InviteRole = 'admin' | 'planner' | 'assistant';

function MembersSection({ myRole }: { myRole: TenantRole }) {
  const toast = useToast();
  const me = useAppSelector(selectSession).me?.user.id;
  const members = useListMembersQuery();
  const [changeRole] = useChangeMemberRoleMutation();
  // D-030: shared canChangeMemberRole이 허용하는 역할만 보인다(대표자 역할은 대표자 임명·해임 전용, 관리자는 설계사↔보조자만)
  const ROLES: TenantRole[] = ['admin', 'planner', 'assistant'];
  const choicesFor = (m: Member) =>
    ROLES.filter(
      (r) =>
        r === m.role ||
        canChangeMemberRole({
          actorRole: myRole,
          actorUserId: me ?? '',
          targetUserId: m.userId,
          targetCurrentRole: m.role,
          nextRole: r,
        }).allowed,
    );
  const change = async (m: Member, role: TenantRole) => {
    try {
      await changeRole({ userId: m.userId, body: { role } }).unwrap();
      toast.show({ tone: 'success', title: '역할을 바꿨습니다.' });
    } catch (e) {
      toast.show({ tone: 'danger', title: errorOf(e).message });
    }
  };
  return (
    <Panel title="구성원">
      {members.isError ? (
        <Notice role="alert" tone="danger">
          {errorOf(members.error).message}
        </Notice>
      ) : null}
      <ul className={page.list} aria-label="구성원 목록">
        {members.data?.members.map((m) => {
          const choices = choicesFor(m);
          const editable = choices.some((r) => r !== m.role);
          return (
            <li key={m.userId} className={page.memberRow}>
              <span className={listStyles.nameCell}>
                <Avatar name={m.name} />
                <span>
                  <strong>{m.name}</strong>
                  <span className={page.muted}> {m.email}</span>
                </span>
              </span>
              {editable ? (
                <Select
                  label={`${m.name} 역할`}
                  options={choices.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
                  value={m.role}
                  onValueChange={(v) => v && v !== m.role && void change(m, v as TenantRole)}
                />
              ) : (
                <Badge>{ROLE_LABELS[m.role]}</Badge>
              )}
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function InviteSection({ myRole }: { myRole: TenantRole }) {
  const roles: InviteRole[] = myRole === 'owner' ? ['admin', 'planner', 'assistant'] : ['planner', 'assistant'];
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<InviteRole>('planner');
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [invite, { isLoading: busy }] = useCreateInvitationMutation();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setDone(null);
    try {
      const r = await invite({ body: { email: email.trim(), role } }).unwrap();
      if (!r.mailSent) {
        // 초대는 만들어졌지만 메일이 나가지 않았다. 같은 주소로 다시 보내면 새 링크로 재발송된다(서버가 이전 초대를 교체)
        setError('초대 메일을 보내지 못했습니다. 잠시 뒤 같은 주소로 다시 보내 주세요.');
        return;
      }
      setDone(`초대 메일을 보냈습니다. ${new Date(r.expiresAt).toLocaleDateString('ko-KR')}까지 수락할 수 있습니다.`);
      setEmail('');
    } catch (err) {
      setError(errorOf(err).message);
    }
  };
  return (
    <Panel title="구성원 초대">
      <form className={page.stack} onSubmit={(e) => void submit(e)} noValidate>
        <TextField
          label="이메일"
          type="email"
          required
          autoComplete="off"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Select
          label="역할"
          required
          options={roles.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          value={role}
          onValueChange={(v) => v && setRole(v as InviteRole)}
        />
        {done ? (
          <Notice role="status" tone="success">
            {done}
          </Notice>
        ) : null}
        {error ? (
          <Notice role="alert" tone="danger">
            {error}
          </Notice>
        ) : null}
        <Button type="submit" loading={busy} disabled={!email.trim()}>
          초대 보내기
        </Button>
      </form>
    </Panel>
  );
}

function AssignSection() {
  const members = useListMembersQuery();
  const list = useListAssistantAssignmentsQuery();
  const [assign] = useAssignAssistantMutation();
  const [unassign] = useRevokeAssistantAssignmentMutation();
  const [assistant, setAssistant] = useState('');
  const [planner, setPlanner] = useState('');
  const [error, setError] = useState<string | null>(null);
  const all = members.data?.members ?? [];
  const nameOf = (id: string) => all.find((m) => m.userId === id)?.name ?? '알 수 없음';
  const assistants = all.filter((m) => m.role === 'assistant');
  const planners = all.filter((m) => m.role === 'planner');
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(errorOf(e).message);
    }
  };
  const activeItems = (list.data?.items ?? []).filter((a) => !a.revokedAt);
  return (
    <Panel title="보조자 배정">
      <p className={page.muted}>
        보조자는 배정된 설계사의 고객·청구를 함께 다룹니다(민감 정보 복호화는 설계사 기기에서만).
      </p>
      {members.isLoading || list.isLoading ? <p role="status">불러오는 중…</p> : null}
      {/* 목록을 못 받았으면 '배정 없음'과 구분해 알린다 */}
      {(list.isError && !list.data) || (members.isError && !members.data) ? (
        <Notice role="alert" tone="danger">
          배정 목록을 불러오지 못했습니다. 잠시 뒤 다시 열어 주세요.
        </Notice>
      ) : null}
      {activeItems.length ? (
        <ul className={page.list} aria-label="배정 목록">
          {activeItems.map((a) => (
            <li key={`${a.assistantUserId}-${a.plannerUserId}`} className={page.spread}>
              <span>
                {nameOf(a.assistantUserId)} → {nameOf(a.plannerUserId)}
              </span>
              <Button
                variant="ghost"
                onClick={() =>
                  void run(() =>
                    unassign({ body: { assistantUserId: a.assistantUserId, plannerUserId: a.plannerUserId } }).unwrap(),
                  )
                }
              >
                해제
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {assistants.length && planners.length ? (
        <>
          <Select
            label="보조자"
            options={assistants.map((m) => ({ value: m.userId, label: m.name }))}
            value={assistant}
            onValueChange={setAssistant}
          />
          <Select
            label="설계사"
            options={planners.map((m) => ({ value: m.userId, label: m.name }))}
            value={planner}
            onValueChange={setPlanner}
          />
          <Button
            variant="secondary"
            disabled={!assistant || !planner}
            onClick={() =>
              void run(() => assign({ body: { assistantUserId: assistant, plannerUserId: planner } }).unwrap())
            }
          >
            배정
          </Button>
        </>
      ) : members.data ? (
        // 구성원을 받기 전에는 '없다'고 말하지 않는다
        <Notice>배정하려면 보조자와 설계사 구성원이 각각 한 명 이상 있어야 합니다.</Notice>
      ) : null}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </Panel>
  );
}

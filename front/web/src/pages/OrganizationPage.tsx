import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { canChangeMemberRole, roleCan } from '@bozone/shared';
import { Badge, Button, Notice, Select, TextField, useToast } from '@bozone/ui';
import { orgApi, type Member } from '../features/org/api';
import { apiErrorOf } from '../platform/api';
import type { TenantRole } from '../platform/api/auth';
import { selectActiveMembership, useSessionStore } from '../state/session';
import { ROLE_LABELS } from './SelectTenantPage';
import styles from './Page.module.css';

/** 조직 관리(소유자·관리자): 구성원 역할, 초대, 보조자 배정 */
export function OrganizationPage() {
  const active = useSessionStore(selectActiveMembership);
  if (!active || !roleCan(active.role, 'member.manage'))
    return (
      <>
        <h1 className={styles.title}>조직 관리</h1>
        <Notice>조직 관리는 소유자와 관리자만 할 수 있습니다.</Notice>
      </>
    );
  return (
    <>
      <h1 className={styles.title}>조직 관리</h1>
      <div className={styles.stack}>
        <MembersSection myRole={active.role} />
        <InviteSection myRole={active.role} />
        <AssignSection />
      </div>
    </>
  );
}

function useMembers() {
  return useQuery({ queryKey: ['members'], queryFn: () => orgApi.members() });
}

function MembersSection({ myRole }: { myRole: TenantRole }) {
  const qc = useQueryClient();
  const toast = useToast();
  const me = useSessionStore((s) => s.me?.user.id);
  const members = useMembers();
  // D-030: shared canChangeMemberRole이 허용하는 역할만 보인다(소유자 역할은 소유권 이전 전용, 관리자는 설계사↔보조자만)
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
      await orgApi.changeRole(m.userId, role);
      await qc.invalidateQueries({ queryKey: ['members'] });
      toast.show({ tone: 'success', title: '역할을 바꿨습니다.' });
    } catch (e) {
      toast.show({ tone: 'danger', title: apiErrorOf(e).message });
    }
  };
  return (
    <section className={styles.panel} aria-labelledby="mem-h">
      <h2 id="mem-h" className={styles.subtitle}>
        구성원
      </h2>
      {members.isError ? (
        <Notice role="alert" tone="danger">
          {apiErrorOf(members.error).message}
        </Notice>
      ) : null}
      <ul className={styles.list} aria-label="구성원 목록">
        {members.data?.members.map((m) => {
          const choices = choicesFor(m);
          const editable = choices.some((r) => r !== m.role);
          return (
            <li key={m.userId} className={styles.memberRow}>
              <span>
                <strong>{m.name}</strong>
                <span className={styles.muted}> {m.email}</span>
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
    </section>
  );
}

function InviteSection({ myRole }: { myRole: TenantRole }) {
  const roles: Exclude<TenantRole, 'owner'>[] =
    myRole === 'owner' ? ['admin', 'planner', 'assistant'] : ['planner', 'assistant'];
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Exclude<TenantRole, 'owner'>>('planner');
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await orgApi.invite(email.trim(), role);
      if (!r.mailSent) {
        // 초대는 만들어졌지만 메일이 나가지 않았다. 같은 주소로 다시 보내면 새 링크로 재발송된다(서버가 이전 초대를 교체)
        setError('초대 메일을 보내지 못했습니다. 잠시 뒤 같은 주소로 다시 보내 주세요.');
        return;
      }
      setDone(`초대 메일을 보냈습니다. ${new Date(r.expiresAt).toLocaleDateString('ko-KR')}까지 수락할 수 있습니다.`);
      setEmail('');
    } catch (err) {
      setError(apiErrorOf(err).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className={styles.panel} aria-labelledby="inv-h">
      <h2 id="inv-h" className={styles.subtitle}>
        구성원 초대
      </h2>
      <form className={styles.stack} onSubmit={(e) => void submit(e)} noValidate>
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
          onValueChange={(v) => v && setRole(v as Exclude<TenantRole, 'owner'>)}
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
    </section>
  );
}

function AssignSection() {
  const qc = useQueryClient();
  const members = useMembers();
  const list = useQuery({ queryKey: ['assignments'], queryFn: () => orgApi.assignments() });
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
      await qc.invalidateQueries({ queryKey: ['assignments'] });
    } catch (e) {
      setError(apiErrorOf(e).message);
    }
  };
  const activeItems = (list.data?.items ?? []).filter((a) => !a.revokedAt);
  return (
    <section className={styles.panel} aria-labelledby="as-h">
      <h2 id="as-h" className={styles.subtitle}>
        보조자 배정
      </h2>
      <p className={styles.muted}>
        보조자는 배정된 설계사의 고객·청구를 함께 다룹니다(민감 정보 복호화는 설계사 기기에서만).
      </p>
      {activeItems.length ? (
        <ul className={styles.list} aria-label="배정 목록">
          {activeItems.map((a) => (
            <li key={`${a.assistantUserId}-${a.plannerUserId}`} className={styles.panelHead}>
              <span>
                {nameOf(a.assistantUserId)} → {nameOf(a.plannerUserId)}
              </span>
              <Button
                variant="ghost"
                onClick={() => void run(() => orgApi.unassign(a.assistantUserId, a.plannerUserId))}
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
            onClick={() => void run(() => orgApi.assign(assistant, planner))}
          >
            배정
          </Button>
        </>
      ) : (
        <Notice>배정하려면 보조자와 설계사 구성원이 각각 한 명 이상 있어야 합니다.</Notice>
      )}
      {error ? (
        <Notice role="alert" tone="danger">
          {error}
        </Notice>
      ) : null}
    </section>
  );
}

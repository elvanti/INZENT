// SQL만(0057 조직·팀·구성원, 0058 통계). tx를 첫 인자로 받고 PG 오류는 매핑하지 않는다(매핑은 service의 트랜잭션 경계).
// 권한·범위(팀장은 자기 팀)·순환·대표 유지의 최종 강제는 DB 함수·정책·트리거다.
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../../db.js';

export interface TeamRow {
  id: string;
  name: string;
  description: string | null;
  leaderUserId: string | null;
}
const TEAM_COLS = sql.raw(`id, name, description, leader_user_id as "leaderUserId"`);

// ───────── 로그인 전·사용자 컨텍스트(DEFINER 함수) ─────────

export async function signupOrg(tx: Tx, email: string, pwHash: string, name: string, orgName: string, code: string) {
  return rowsOf<{ userId: string; tenantId: string }>(
    await tx.execute(sql`select user_id as "userId", tenant_id as "tenantId"
                           from app.signup_org(${email}, ${pwHash}, ${name}, ${orgName}, ${code})`),
  )[0]!;
}

export async function signupJoin(
  tx: Tx,
  email: string,
  pwHash: string,
  name: string,
  code: string,
  teamId: string | null,
  parentUserId: string | null,
) {
  return rowsOf<{ userId: string; tenantId: string }>(
    await tx.execute(sql`select user_id as "userId", tenant_id as "tenantId"
                           from app.signup_join(${email}, ${pwHash}, ${name}, ${code}, ${teamId}::uuid, ${parentUserId}::uuid)`),
  )[0]!;
}

export async function joinPreview(tx: Tx, code: string) {
  return rowsOf<{ tenantId: string; tenantName: string; teamId: string | null; teamName: string | null }>(
    await tx.execute(sql`select tenant_id as "tenantId", tenant_name as "tenantName", team_id as "teamId", team_name as "teamName"
                           from app.join_preview(${code})`),
  );
}

export async function joinMembers(tx: Tx, code: string, teamId: string | null) {
  return rowsOf<{ userId: string; name: string }>(
    await tx.execute(sql`select user_id as "userId", name from app.join_team_members(${code}, ${teamId}::uuid)`),
  );
}

export async function requestJoin(tx: Tx, code: string, teamId: string | null, parentUserId: string | null) {
  return rowsOf<{ tenantId: string }>(
    await tx.execute(sql`select app.request_join(${code}, ${teamId}::uuid, ${parentUserId}::uuid) as "tenantId"`),
  )[0]!.tenantId;
}

export async function myJoinRequests(tx: Tx) {
  return rowsOf<{ tenantId: string; tenantName: string; teamName: string | null; requestedAt: string }>(
    await tx.execute(sql`select tenant_id as "tenantId", tenant_name as "tenantName", team_name as "teamName",
                                requested_at::text as "requestedAt" from app.my_join_requests()`),
  );
}

// ───────── 조직(테넌트 컨텍스트) ─────────

export async function orgOf(tx: Tx, tenantId: string) {
  // 코드는 정책 code_read 가 보조에게 0행으로 숨긴다(left join → null)
  return rowsOf<{
    tenantId: string;
    kind: 'solo' | 'org';
    name: string;
    phone: string | null;
    intro: string | null;
    joinCode: string | null;
  }>(
    await tx.execute(sql`select t.id as "tenantId", t.kind::text as kind, t.name, t.phone, t.intro, c.code as "joinCode"
                           from app.tenant t left join app.tenant_join_code c on c.tenant_id = t.id
                          where t.id = ${tenantId}`),
  )[0];
}

export async function officersOf(tx: Tx) {
  return rowsOf<{ userId: string; name: string; office: 'owner' | 'admin' }>(
    await tx.execute(sql`select o.user_id as "userId", u.name, o.office
                           from app.tenant_officer o join app.app_user u on u.id = o.user_id
                          order by o.office desc, u.name`),
  );
}

export async function updateOrg(tx: Tx, tenantId: string, p: { name?: string; phone?: string; intro?: string }) {
  // 빈 문자열 = 지우기(null). 안 준 항목은 그대로
  const r = await tx.execute(sql`update app.tenant set
      name  = coalesce(${p.name ?? null}, name),
      phone = case when ${p.phone !== undefined}::boolean then nullif(${p.phone ?? ''}, '') else phone end,
      intro = case when ${p.intro !== undefined}::boolean then nullif(${p.intro ?? ''}, '') else intro end
    where id = ${tenantId} returning 1`);
  return rowsOf(r).length;
}

export async function rotateJoinCode(tx: Tx, tenantId: string, userId: string, code: string) {
  // 코드 행이 없던 조직(0057 이전 개인 조직 등)은 새로 넣는다
  const r =
    await tx.execute(sql`insert into app.tenant_join_code (tenant_id, code, rotated_by) values (${tenantId}, ${code}, ${userId})
      on conflict (tenant_id) do update set code = excluded.code, rotated_by = excluded.rotated_by, rotated_at = now()
      returning 1`);
  return rowsOf(r).length;
}

// ───────── 조직도·승인 대기 ─────────

export async function teamsOf(tx: Tx) {
  return rowsOf<TeamRow>(await tx.execute(sql`select ${TEAM_COLS} from app.team order by name`));
}

export async function activeMembers(tx: Tx) {
  return rowsOf<{ userId: string; name: string; role: string; teamId: string | null; parentUserId: string | null }>(
    await tx.execute(sql`select m.user_id as "userId", u.name, m.role::text as role, m.team_id as "teamId",
                                m.parent_user_id as "parentUserId"
                           from app.membership m join app.app_user u on u.id = m.user_id
                          where m.tenant_id = app.current_tenant() and m.status = 'active' order by u.name`),
  );
}

/**
 * 승인 대기. ledTeamId 가 있으면 그 팀 신청만(팀장). 정책 join_applicant_read 가 이름·이메일 가시성을 최종 판정.
 * 현재 조직 조건은 따로 건다: self_read 정책이 다른 조직의 본인 행도 보여 준다
 */
export async function pendingRequests(tx: Tx, ledTeamId: string | null) {
  return rowsOf<{
    userId: string;
    name: string;
    email: string;
    teamId: string | null;
    parentUserId: string | null;
    requestedAt: string;
  }>(
    await tx.execute(sql`select m.user_id as "userId", u.name, u.email::text as email, m.team_id as "teamId",
                                m.parent_user_id as "parentUserId",
                                coalesce(m.requested_at, m.created_at)::text as "requestedAt"
                           from app.membership m join app.app_user u on u.id = m.user_id
                          where m.tenant_id = app.current_tenant() and m.status = 'pending'
                            and (${ledTeamId}::uuid is null or m.team_id = ${ledTeamId}::uuid)
                          order by coalesce(m.requested_at, m.created_at), m.user_id`),
  );
}

export async function ledTeamOf(tx: Tx, userId: string) {
  return (
    rowsOf<{ id: string }>(await tx.execute(sql`select id from app.team where leader_user_id = ${userId}`))[0]?.id ??
    null
  );
}

export async function approveJoin(
  tx: Tx,
  userId: string,
  role: string,
  teamId: string | null,
  parentUserId: string | null,
) {
  await tx.execute(
    sql`select app.approve_join(${userId}, ${role}::app.tenant_role, ${teamId}::uuid, ${parentUserId}::uuid)`,
  );
}
export async function rejectJoin(tx: Tx, userId: string) {
  await tx.execute(sql`select app.reject_join(${userId})`);
}
export async function placeMember(tx: Tx, userId: string, teamId: string | null, parentUserId: string | null) {
  await tx.execute(sql`select app.place_member(${userId}, ${teamId}::uuid, ${parentUserId}::uuid)`);
}
export async function setOfficer(tx: Tx, userId: string, office: 'owner' | 'admin' | null) {
  await tx.execute(sql`select app.set_officer(${userId}, ${office})`);
}

// ───────── 팀 ─────────

export async function createTeam(tx: Tx, tenantId: string, name: string, description: string | null) {
  return rowsOf<TeamRow>(
    await tx.execute(sql`insert into app.team (tenant_id, name, description) values (${tenantId}, ${name}, ${description})
                         returning ${TEAM_COLS}`),
  )[0]!;
}
export async function updateTeam(tx: Tx, teamId: string, p: { name?: string; description?: string | null }) {
  return rowsOf<TeamRow>(
    await tx.execute(sql`update app.team set
        name = coalesce(${p.name ?? null}, name),
        description = case when ${p.description !== undefined}::boolean then nullif(${p.description ?? ''}, '') else description end
      where id = ${teamId} returning ${TEAM_COLS}`),
  )[0];
}
export async function deleteTeam(tx: Tx, teamId: string) {
  // 팀을 지우면 트리거가 팀장·팀원 행을 고친다. 구성원 쓰기 잠금을 팀 잠금보다 먼저 잡는다(0057 app.org_lock)
  await tx.execute(sql`select app.org_lock(app.current_tenant())`);
  return rowsOf(await tx.execute(sql`delete from app.team where id = ${teamId} returning 1`)).length;
}
export async function appointLeader(tx: Tx, teamId: string, userId: string | null) {
  await tx.execute(sql`select app.appoint_team_lead(${teamId}, ${userId}::uuid)`);
}

// ───────── 통계 ─────────

export async function metricOf(tx: Tx, key: string) {
  return rowsOf<{ unit: 'count' | 'ratio' | 'krw' }>(
    await tx.execute(sql`select unit from ref.stat_metric where key = ${key}`),
  )[0];
}
export async function statPoints(tx: Tx, metric: string, from: string, to: string, teamId: string | null) {
  // PK(tenant_id|team_id, metric, day) 범위 스캔. numeric → float8(그래프용, 정밀 합산은 배치가 한다)
  const q = teamId
    ? sql`select day::text as day, value::float8 as value, base::float8 as base from app.team_daily_stat
           where team_id = ${teamId} and metric = ${metric} and day between ${from}::date and ${to}::date order by day`
    : sql`select day::text as day, value::float8 as value, base::float8 as base from app.tenant_daily_stat
           where metric = ${metric} and day between ${from}::date and ${to}::date order by day`;
  return rowsOf<{ day: string; value: number; base: number | null }>(await tx.execute(q));
}

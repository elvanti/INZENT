// 유스케이스(조직 가입·참여·승인·배치·팀·통계)와 트랜잭션 경계, PG 오류 → HTTP 매핑.
// 트랜잭션은 짧게: 비밀번호 해시(argon2)는 호출자가 트랜잭션 밖에서 끝내 온다. 감사 기록(audit.append)은 조직별 체인 머리 행을
// FOR UPDATE 로 잡아 커밋까지 쥐므로 트랜잭션의 마지막에 남긴다(같은 조직의 다른 감사 대상 요청이 그만큼만 기다린다).
import { randomBytes } from 'node:crypto';
import type { TenantCtx } from '@inzent/db';
import { generateJoinCode } from '@inzent/shared';
import type { FastifyRequest } from 'fastify';
import { audit } from '../../audit.js';
import { pgCause, type DbRunner, type Tx } from '../../db.js';
import { HttpError } from '../../http-error.js';
import * as repo from './repo.js';
import { STATS_MAX_DAYS } from './schemas.js';

/** 코드가 겹칠 때 새 코드로 다시 시도하는 횟수(32^8 공간이라 사실상 한 번에 끝난다) */
const CODE_ATTEMPTS = 3;
const DAY_MS = 86_400_000;

const notFound = (what = '대상을') => new HttpError(404, 'not_found', `${what} 찾을 수 없습니다.`);

/** PG 오류 → HTTP. 모르는 오류는 undefined(호출자가 그대로 던진다) */
function httpOf(e: unknown): HttpError | undefined {
  const c = pgCause(e);
  const msg = c.message ?? '';
  switch (c.code) {
    case '42501':
      return new HttpError(403, 'forbidden', '권한이 없습니다.');
    case 'P0001':
      if (msg.includes('not acceptable'))
        return new HttpError(
          409,
          'join_not_acceptable',
          '참여 신청할 수 없습니다. 코드를 확인하거나 이미 구성원인지 확인해 주세요.',
        );
      if (msg.includes('not found')) return notFound();
      return undefined;
    case '23505':
      if (c.constraint === 'app_user_email_key') return new HttpError(409, 'email_taken', '이미 가입된 이메일입니다.');
      if (c.constraint === 'team_tenant_id_name_key')
        return new HttpError(409, 'team_name_taken', '같은 이름의 팀이 있습니다.');
      if (c.constraint === 'team_tenant_id_leader_user_id_key')
        return new HttpError(409, 'leader_busy', '이미 다른 팀을 이끄는 구성원입니다.');
      return undefined;
    case '23514':
      return new HttpError(
        400,
        'invalid_placement',
        '상위자·팀 지정이 올바르지 않습니다(자기 자신·순환·대표의 상위자는 안 됩니다).',
      );
    case '23503':
      return new HttpError(400, 'invalid_reference', '이 조직에 없는 팀이나 구성원입니다.');
    case '22023':
      return new HttpError(400, 'invalid', '입력 값이 올바르지 않습니다.');
  }
  return undefined;
}
const mapped = (e: unknown): never => {
  throw httpOf(e) ?? e;
};
const isCodeClash = (e: unknown) => {
  const c = pgCause(e);
  return c.code === '23505' && c.constraint === 'tenant_join_code_code_key';
};

export type BulkResult = { userId: string; ok: boolean; code?: string; message?: string };

export class OrganizationService {
  constructor(
    private readonly db: DbRunner,
    private readonly random: (n: number) => Uint8Array = randomBytes,
  ) {}

  private newCode(): string {
    return generateJoinCode(this.random);
  }

  /** 겹치면 새 코드로 다시(유일 위반은 트랜잭션을 깨므로 시도마다 새 트랜잭션) */
  private async withFreshCode<T>(run: (code: string) => Promise<T>): Promise<T> {
    for (let i = 1; ; i++) {
      try {
        return await run(this.newCode());
      } catch (e) {
        if (!isCodeClash(e) || i >= CODE_ATTEMPTS) throw e;
      }
    }
  }

  // ───────── 가입·참여(로그인 전·본인) ─────────

  async signupOrg(email: string, pwHash: string, name: string, orgName: string) {
    return this.withFreshCode(async (code) => {
      const r = await this.db
        .anon((tx) => repo.signupOrg(tx, email, pwHash, name, orgName, code))
        .catch((e) => {
          if (isCodeClash(e)) throw e;
          return mapped(e);
        });
      return { ...r, joinCode: code };
    });
  }

  async signupJoin(
    req: FastifyRequest,
    email: string,
    pwHash: string,
    name: string,
    code: string,
    teamId: string | null,
    parentUserId: string | null,
  ) {
    return this.db
      .anon(async (tx) => {
        const r = await repo.signupJoin(tx, email, pwHash, name, code, teamId, parentUserId);
        // 로그인 전·조직 선택 전 이벤트는 플랫폼 체인에만 쓸 수 있다(0011 가드). 어느 조직인지는 대상 칸에 남긴다
        await audit(tx, req, { action: 'join_request', actorId: r.userId, entityType: 'tenant', entityId: r.tenantId });
        return r;
      })
      .catch(mapped);
  }

  /** 코드 미리보기. 없는 코드·개인 조직·활동 중이 아닌 조직은 모두 같은 404(코드 존재 여부를 구분해 주지 않는다) */
  async preview(code: string) {
    const rows = await this.db.anon((tx) => repo.joinPreview(tx, code));
    if (!rows[0]) throw notFound('조직 코드를');
    return {
      tenantName: rows[0].tenantName,
      teams: rows.filter((r) => r.teamId).map((r) => ({ id: r.teamId!, name: r.teamName! })),
    };
  }

  async joinMembers(code: string, teamId: string | null) {
    return { members: await this.db.anon((tx) => repo.joinMembers(tx, code, teamId)) };
  }

  async requestJoin(
    req: FastifyRequest,
    userId: string,
    code: string,
    teamId: string | null,
    parentUserId: string | null,
  ) {
    return this.db
      .user(userId, async (tx) => {
        const tenantId = await repo.requestJoin(tx, code, teamId, parentUserId);
        await audit(tx, req, { action: 'join_request', actorId: userId, entityType: 'tenant', entityId: tenantId });
        return { tenantId };
      })
      .catch(mapped);
  }

  async myJoinRequests(userId: string) {
    return { requests: await this.db.user(userId, (tx) => repo.myJoinRequests(tx)) };
  }

  // ───────── 조직 ─────────

  async org(ctx: TenantCtx) {
    return this.db.tenant(ctx, async (tx) => {
      const o = await repo.orgOf(tx, ctx.tenantId);
      if (!o) throw notFound('조직을');
      return { ...o, officers: await repo.officersOf(tx) };
    });
  }

  async updateOrg(ctx: TenantCtx, patch: { name?: string; phone?: string; intro?: string }) {
    await this.db
      .tenant(ctx, async (tx) => {
        if (!(await repo.updateOrg(tx, ctx.tenantId, patch))) throw new HttpError(403, 'forbidden', '권한이 없습니다.');
      })
      .catch(mapped);
    return this.org(ctx);
  }

  async rotateJoinCode(req: FastifyRequest, ctx: TenantCtx) {
    return this.withFreshCode((code) =>
      this.db
        .tenant(ctx, async (tx) => {
          if (!(await repo.rotateJoinCode(tx, ctx.tenantId, ctx.userId, code)))
            throw new HttpError(403, 'forbidden', '권한이 없습니다.');
          await audit(tx, req, { action: 'join_code_rotate', tenantId: ctx.tenantId, actorId: ctx.userId });
          return { joinCode: code };
        })
        .catch((e) => {
          if (isCodeClash(e)) throw e;
          return mapped(e);
        }),
    );
  }

  // ───────── 조직도·승인 ─────────

  async chart(ctx: TenantCtx) {
    return this.db.tenant(ctx, async (tx) => ({
      teams: await repo.teamsOf(tx),
      members: await repo.activeMembers(tx),
    }));
  }

  async pending(ctx: TenantCtx) {
    return this.db.tenant(ctx, async (tx) => {
      if (ctx.role !== 'team_lead') return { requests: await repo.pendingRequests(tx, null) };
      const led = await repo.ledTeamOf(tx, ctx.userId);
      return { requests: led ? await repo.pendingRequests(tx, led) : [] };
    });
  }

  /**
   * 일괄 처리: 한 트랜잭션, 건마다 savepoint(하나가 실패해도 나머지는 반영). 사람 id 순으로 잠가
   * 두 승인자가 겹치는 목록을 동시에 처리해도 교착하지 않는다. 감사는 처리를 다 끝낸 뒤 한꺼번에 남긴다.
   */
  private async bulk<T extends { userId: string }>(
    req: FastifyRequest,
    ctx: TenantCtx,
    items: readonly T[],
    run: (tx: Tx, item: T) => Promise<void>,
    auditOf: (item: T) => Parameters<typeof audit>[2],
  ): Promise<{ results: BulkResult[] }> {
    const byUser = new Map(items.map((i) => [i.userId, i]));
    const sorted = [...byUser.values()].sort((a, b) => (a.userId < b.userId ? -1 : 1));
    const results = await this.db.tenant(ctx, async (tx) => {
      const out: BulkResult[] = [];
      for (const item of sorted) {
        try {
          await tx.transaction((sp) => run(sp as Tx, item));
          out.push({ userId: item.userId, ok: true });
        } catch (e) {
          const h = httpOf(e);
          if (!h) throw e;
          out.push({ userId: item.userId, ok: false, code: h.code, message: h.message });
        }
      }
      for (const item of sorted) if (out.find((r) => r.userId === item.userId)?.ok) await audit(tx, req, auditOf(item));
      return out;
    });
    return { results };
  }

  approve(
    req: FastifyRequest,
    ctx: TenantCtx,
    items: readonly { userId: string; role: string; teamId: string | null; parentUserId?: string | null }[],
  ) {
    return this.bulk(
      req,
      ctx,
      items,
      (tx, i) => repo.approveJoin(tx, i.userId, i.role, i.teamId, i.parentUserId ?? null),
      (i) => ({
        action: 'join_approve',
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        entityType: 'membership',
        entityId: i.userId,
        meta: { role: i.role },
      }),
    );
  }

  reject(req: FastifyRequest, ctx: TenantCtx, userIds: readonly string[]) {
    return this.bulk(
      req,
      ctx,
      userIds.map((userId) => ({ userId })),
      (tx, i) => repo.rejectJoin(tx, i.userId),
      (i) => ({
        action: 'join_reject',
        tenantId: ctx.tenantId,
        actorId: ctx.userId,
        entityType: 'membership',
        entityId: i.userId,
      }),
    );
  }

  async place(req: FastifyRequest, ctx: TenantCtx, userId: string, teamId: string | null, parentUserId: string | null) {
    await this.db
      .tenant(ctx, async (tx) => {
        await repo.placeMember(tx, userId, teamId, parentUserId);
        await audit(tx, req, {
          action: 'member_place',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'membership',
          entityId: userId,
        });
      })
      .catch(mapped);
  }

  async setOffice(req: FastifyRequest, ctx: TenantCtx, userId: string, office: 'owner' | 'admin' | null) {
    await this.db
      .tenant(ctx, async (tx) => {
        await repo.setOfficer(tx, userId, office);
        await audit(tx, req, {
          action: 'officer_change',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'membership',
          entityId: userId,
          meta: { to_role: office ?? 'none' },
        });
      })
      .catch(mapped);
  }

  // ───────── 팀 ─────────

  async createTeam(req: FastifyRequest, ctx: TenantCtx, name: string, description: string | null) {
    return this.db
      .tenant(ctx, async (tx) => {
        const t = await repo.createTeam(tx, ctx.tenantId, name, description || null);
        await audit(tx, req, {
          action: 'team_change',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'team',
          entityId: t.id,
          meta: { outcome: 'created' },
        });
        return t;
      })
      .catch(mapped);
  }

  async updateTeam(
    req: FastifyRequest,
    ctx: TenantCtx,
    teamId: string,
    patch: { name?: string; description?: string | null },
  ) {
    return this.db
      .tenant(ctx, async (tx) => {
        // 정책상 못 고치는 팀(남의 팀)과 없는 팀은 같은 404
        const t = await repo.updateTeam(tx, teamId, patch);
        if (!t) throw notFound('팀을');
        await audit(tx, req, {
          action: 'team_change',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'team',
          entityId: teamId,
          meta: { outcome: 'updated' },
        });
        return t;
      })
      .catch(mapped);
  }

  async deleteTeam(req: FastifyRequest, ctx: TenantCtx, teamId: string) {
    await this.db
      .tenant(ctx, async (tx) => {
        if (!(await repo.deleteTeam(tx, teamId))) throw notFound('팀을');
        await audit(tx, req, {
          action: 'team_change',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'team',
          entityId: teamId,
          meta: { outcome: 'deleted' },
        });
      })
      .catch(mapped);
  }

  async appointLeader(req: FastifyRequest, ctx: TenantCtx, teamId: string, userId: string | null) {
    await this.db
      .tenant(ctx, async (tx) => {
        await repo.appointLeader(tx, teamId, userId);
        await audit(tx, req, {
          action: 'team_lead_appoint',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'team',
          entityId: teamId,
        });
      })
      .catch(mapped);
  }

  // ───────── 통계 ─────────

  async stats(ctx: TenantCtx, q: { metric: string; from: string; to: string; teamId?: string }) {
    const days = (Date.parse(q.to) - Date.parse(q.from)) / DAY_MS;
    if (!(days >= 0 && days < STATS_MAX_DAYS))
      throw new HttpError(400, 'invalid_range', `기간은 시작일부터 ${STATS_MAX_DAYS}일 안이어야 합니다.`);
    return this.db.tenant(ctx, async (tx) => {
      const m = await repo.metricOf(tx, q.metric);
      if (!m) throw notFound('지표를');
      return {
        metric: q.metric,
        unit: m.unit,
        points: await repo.statPoints(tx, q.metric, q.from, q.to, q.teamId ?? null),
      };
    });
  }
}

// 키 파기(D-053 T1-2, FN-057, N31 (a)~(d)): 분실 유예가 끝난 키 세대를 DB 함수(0018, DEFINER)로 파기하고 저장소 객체를 지운다.
// 단계마다 트랜잭션 하나(배치 단위 커밋) — 중간에 죽어도 다시 돌리면 이어서 한다(멱등). 할 일 세대 전부의 begin(래핑본 삭제·
// 세션 폐기 = 보안상 핵심)을 먼저 돌리고 배치는 그 뒤에 한다. 세대마다 실패를 격리해 한 세대가 막혀도 다른 세대·객체 삭제는 계속한다:
//   ① key_shred_begin: loss_pending → shredding(그 세대 기기 폐기 = 래핑본 삭제, 열린 서명 링크·사용자 세션 폐기). 취소된 세대(active)는 건너뜀
//   ② key_shred_batch 반복: DEK p_limit개씩 정리(진행 중 청구 draft 복귀·민감 필드 NULL·재입력 표시·파일 삭제 표시) → DEK shredded
//   ③ key_shred_finish: active DEK 0이면 shredded
//   ④ 객체: key_shred_objects 목록을 저장소에서 지우고 key_shred_object_purged. 저장소가 없으면(설정 없음) 남겨 두고 수만 보고
// 감사(key_shred·purge)는 그 일을 한 트랜잭션 안에서 audit.append로: 시작·완료는 플랫폼 체인, 배치·객체는 테넌트 체인.
// meta는 수치(와 결과 코드)만 — 개인정보·저장소 키·고객 id를 넣지 않는다(N31 (d)).
// 실행 역할: bz_jobs(파기 함수 EXECUTE와 audit.append만). 사용자 컨텍스트 없이, 감사 때만 테넌트 컨텍스트를 건다.
import { checkAuditMetaKeys, type ObjectStore } from '@bozone/shared';
import type { Sql } from '../sql.js';

/** key_shred·purge 감사 meta 허용 키(값은 수치, outcome만 코드값) */
export const SHRED_AUDIT_KEYS = [
  'outcome',
  'data_keys',
  'records',
  'claims',
  'files',
  'reentries',
  'devices',
  'links',
  'sessions',
] as const;

export interface ShredReport {
  /** 이번 실행에서 손댄 세대(시작·재개) */
  generations: number;
  /** 이번 실행에서 shredded가 된 세대 */
  shredded: number;
  dataKeys: number;
  objectsDeleted: number;
  /** 지우지 못했거나(저장소 오류·저장소 설정 없음) 남은 객체 수(이번 실행에서 본 것) */
  objectsPending: number;
  /** 이번 실행에서 실패한 세대 수(다음 실행에서 이어서 한다). 오류 내용은 onError로만 */
  failed: number;
}

interface BatchRow {
  tenant_id: string;
  data_keys: number;
  records: number;
  claims: number;
  files: number;
  reentries: number;
}

async function inTx<T>(db: Sql, role: 'bz_jobs' | undefined, fn: () => Promise<T>): Promise<T> {
  await db.query('begin');
  try {
    if (role) await db.query(`set local role ${role}`);
    await db.query(`select set_config('app.tenant_id', '', true), set_config('app.user_id', '', true)`);
    const out = await fn();
    await db.query('commit');
    return out;
  } catch (e) {
    await db.query('rollback');
    throw e;
  }
}

/** 감사 1건(트랜잭션 안). tenantId가 있으면 그 테넌트 체인(컨텍스트를 잠시 건다), 없으면 플랫폼 체인 */
async function shredAudit(
  db: Sql,
  e: {
    action: 'key_shred' | 'purge';
    tenantId: string | null;
    entityType: string;
    entityId: string | null;
    meta: Record<string, string | number>;
  },
): Promise<void> {
  const bad = checkAuditMetaKeys(e.meta, SHRED_AUDIT_KEYS);
  if (bad.length) throw new Error(`audit meta keys not allowed: ${bad.join(',')}`);
  await db.query(`select set_config('app.tenant_id', $1, true)`, [e.tenantId ?? '']);
  await db.query(
    `select audit.append($1::uuid, 'system', null, $2, $3, $4::uuid, null, null, null, null, null, null, $5::jsonb)`,
    [e.tenantId, e.action, e.entityType, e.entityId, JSON.stringify(e.meta)],
  );
  await db.query(`select set_config('app.tenant_id', '', true)`);
}

export async function runKeyShred(
  db: Sql,
  store: Pick<ObjectStore, 'delete'> | null,
  opts: {
    batch?: number;
    role?: 'bz_jobs';
    onError?: (e: { stage: 'begin' | 'batch'; error: unknown }) => void;
    /** 객체 하나의 삭제 실패(대기로 남는다) */
    onObjectError?: (error: unknown) => void;
    /** 끊기면 객체 삭제를 멈춘다(나머지는 다음 실행) */
    signal?: AbortSignal;
  } = {},
): Promise<ShredReport> {
  const batch = opts.batch ?? 100;
  const role = opts.role;
  const report: ShredReport = {
    generations: 0,
    shredded: 0,
    dataKeys: 0,
    objectsDeleted: 0,
    objectsPending: 0,
    failed: 0,
  };
  const fail = (stage: 'begin' | 'batch', error: unknown) => {
    report.failed += 1;
    opts.onError?.({ stage, error });
  };

  const due = await inTx(
    db,
    role,
    async () =>
      (
        await db.query<{ user_id: string; generation: number }>(
          `select user_id, generation from app.key_shred_due(500)`,
        )
      ).rows,
  );

  // ① begin 전부 먼저(세대마다 격리)
  const started: { userId: string; generation: number; genId: string }[] = [];
  for (const g of due) {
    try {
      const b = await inTx(db, role, async () => {
        const r = (
          await db.query<{
            key_generation_id: string;
            status: string;
            started: boolean;
            devices: number;
            links: number;
            sessions: number;
          }>(`select * from app.key_shred_begin($1, $2)`, [g.user_id, g.generation])
        ).rows[0]!;
        if (r.started)
          await shredAudit(db, {
            action: 'key_shred',
            tenantId: null,
            entityType: 'key_generation',
            entityId: r.key_generation_id,
            meta: { outcome: 'started', devices: r.devices, links: r.links, sessions: r.sessions },
          });
        return r;
      });
      // 취소됨(active)·이미 끝남(shredded)은 건너뛴다
      if (b.status === 'shredding')
        started.push({ userId: g.user_id, generation: g.generation, genId: b.key_generation_id });
    } catch (e) {
      fail('begin', e);
    }
  }

  // ②③ 세대별 배치·마무리(한 세대 실패가 다른 세대를 막지 않는다)
  for (const g of started) {
    report.generations += 1;
    try {
      for (;;) {
        const rows = await inTx(db, role, async () => {
          const rs = (
            await db.query<BatchRow>(`select * from app.key_shred_batch($1, $2, $3)`, [g.userId, g.generation, batch])
          ).rows;
          for (const r of rs)
            await shredAudit(db, {
              action: 'key_shred',
              tenantId: r.tenant_id,
              entityType: 'key_generation',
              entityId: g.genId,
              meta: {
                data_keys: r.data_keys,
                records: r.records,
                claims: r.claims,
                files: r.files,
                reentries: r.reentries,
              },
            });
          return rs;
        });
        if (!rows.length) break;
        report.dataKeys += rows.reduce((n, r) => n + r.data_keys, 0);
      }
      await inTx(db, role, async () => {
        const f = (
          await db.query<{ status: string; changed: boolean; data_keys: number }>(
            `select * from app.key_shred_finish($1, $2)`,
            [g.userId, g.generation],
          )
        ).rows[0]!;
        if (f.changed) {
          report.shredded += 1;
          await shredAudit(db, {
            action: 'key_shred',
            tenantId: null,
            entityType: 'key_generation',
            entityId: g.genId,
            meta: { outcome: 'shredded', data_keys: f.data_keys },
          });
        }
      });
    } catch (e) {
      fail('batch', e);
    }
  }

  // 객체 삭제: 페이지마다 저장소에서 지우고(트랜잭션 밖, 없는 키도 성공) 지운 것만 purged 표시 + 테넌트별 감사.
  // 실패가 섞이면 같은 목록이 다시 나오므로 그 실행은 거기서 멈춘다(다음 실행에서 재시도)
  for (;;) {
    const objs = await inTx(
      db,
      role,
      async () =>
        (
          await db.query<{ file_id: string; tenant_id: string; storage_key: string }>(
            `select * from app.key_shred_objects($1)`,
            [batch],
          )
        ).rows,
    );
    if (!objs.length) break;
    if (!store) {
      report.objectsPending += objs.length;
      break;
    }
    const done: typeof objs = [];
    for (const [i, o] of objs.entries()) {
      if (opts.signal?.aborted) {
        report.objectsPending += objs.length - i;
        break;
      }
      try {
        await store.delete(o.storage_key);
        done.push(o);
      } catch (e) {
        report.objectsPending += 1;
        opts.onObjectError?.(e);
        // 저장소가 응답하지 않으면 남은 객체마다 제한 시간을 기다리지 않는다
        if ((e as { unreachable?: boolean } | null)?.unreachable) {
          report.objectsPending += objs.length - i - 1;
          break;
        }
      }
    }
    await inTx(db, role, async () => {
      const perTenant = new Map<string, number>();
      for (const o of done) {
        const ok = (await db.query<{ p: boolean }>(`select app.key_shred_object_purged($1) p`, [o.file_id])).rows[0]!.p;
        if (ok) perTenant.set(o.tenant_id, (perTenant.get(o.tenant_id) ?? 0) + 1);
      }
      for (const [tenantId, n] of perTenant)
        await shredAudit(db, {
          action: 'purge',
          tenantId,
          entityType: 'file_object',
          entityId: null,
          meta: { files: n },
        });
      report.objectsDeleted += [...perTenant.values()].reduce((a, b) => a + b, 0);
    });
    if (done.length < objs.length) break;
  }
  return report;
}

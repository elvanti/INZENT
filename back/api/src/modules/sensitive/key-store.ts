// TenantKeyStore 의 DB 구현(SE-03 남은 이슈 1, schema §11-1): data_key 테넌트 키 행(scope='tenant')·tenant_key_ensure.
// bz_crypto 풀(db.crypto)만 wrapped_kek 를 읽는다(0030 열 GRANT). 키 관리는 사람이 아니라 시스템 동작이라
// 테넌트 격리(RLS)만 걸고 사용자는 시스템 자리값으로 둔다(생성 감사는 0030 트리거가 actor system 으로 남긴다).
// 업무 트랜잭션과 따로 돈다: 호출자는 업무 트랜잭션 밖에서 키를 빌린다(PGlite 단일 연결에서 중첩 트랜잭션 교착 방지).
import { TENANT_KEY_DB_PURPOSE, type TenantKeyPurpose } from '@bozone/shared';
import { sql } from 'drizzle-orm';
import { rowsOf, type DbRunner } from '../../db.js';
import { HttpError } from '../../plugins/auth.js';
import type { TenantKeyRecord, TenantKeyStore } from './keyring.js';

const SYSTEM = '00000000-0000-0000-0000-000000000000';
const sys = (tenantId: string) => ({ tenantId, userId: SYSTEM, role: 'owner' as const, deviceId: SYSTEM });
const fromDb = (p: string): TenantKeyPurpose =>
  (Object.entries(TENANT_KEY_DB_PURPOSE).find(([, v]) => v === p)?.[0] as TenantKeyPurpose | undefined) ??
  (() => {
    throw new Error('unknown data_key purpose');
  })();

type Row = { id: string; tenantId: string; purpose: string; wrapped: Uint8Array };
const rec = (r: Row): TenantKeyRecord => ({
  id: r.id,
  tenantId: r.tenantId,
  purpose: fromDb(r.purpose),
  wrapped: r.wrapped,
});
const COLS = sql.raw(`id, tenant_id as "tenantId", purpose, wrapped_kek as wrapped`);

export class DbTenantKeyStore implements TenantKeyStore {
  constructor(private readonly db: DbRunner) {}

  async findActive(tenantId: string, purpose: TenantKeyPurpose): Promise<TenantKeyRecord | null> {
    const r = await this.db.crypto(sys(tenantId), async (tx) =>
      rowsOf<Row>(
        await tx.execute(sql`select ${COLS} from app.data_key where tenant_id = ${tenantId} and scope = 'tenant'
                               and purpose = ${TENANT_KEY_DB_PURPOSE[purpose]} and status = 'active'`),
      ),
    );
    return r[0] ? rec(r[0]) : null;
  }

  async findById(sessionTenantId: string, id: string): Promise<TenantKeyRecord | null> {
    const r = await this.db.crypto(sys(sessionTenantId), async (tx) =>
      rowsOf<Row>(await tx.execute(sql`select ${COLS} from app.data_key where id = ${id} and scope = 'tenant'`)),
    );
    return r[0] ? rec(r[0]) : null;
  }

  async ensureActive(k: TenantKeyRecord): Promise<TenantKeyRecord> {
    return this.db.crypto(sys(k.tenantId), async (tx) => {
      const v = rowsOf<{ id: number }>(
        await tx.execute(sql`select id from ref.kms_key_version where purpose = 'tenant_kek' and status = 'active'`),
      )[0];
      // 운영 필수 ref 행(jobs bootstrap). 없으면 민감 값을 저장할 수 없다
      if (!v)
        throw new HttpError(503, 'kek_unavailable', '암호화 키가 준비되지 않았습니다. 잠시 후 다시 시도해 주세요.');
      const r = rowsOf<{ id: string; wrapped: Uint8Array }>(
        await tx.execute(sql`select id, wrapped_kek as wrapped from app.tenant_key_ensure(${k.tenantId}, ${TENANT_KEY_DB_PURPOSE[k.purpose]},
                               ${k.id}, ${Buffer.from(k.wrapped)}::bytea, ${v.id}::smallint)`),
      )[0]!;
      return { id: r.id, tenantId: k.tenantId, purpose: k.purpose, wrapped: r.wrapped };
    });
  }
}

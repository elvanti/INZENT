import { createHash } from 'node:crypto';
import { PGlite } from '@electric-sql/pglite';
import { citext } from '@electric-sql/pglite/contrib/citext';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { loadMigrations, migrate, MIGRATIONS_DIR } from '@inzent/db';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { addOperator, disableOperator, OperatorError } from '../src/tasks/operator';

// operator:add·disable(0044): 설정 토큰 원문은 출력에만, DB 에는 해시. 재발급은 비밀번호·TOTP 를 지우고 pending
let pg: PGlite;
beforeAll(async () => {
  pg = await PGlite.create({ extensions: { pgcrypto, citext, pg_trgm } });
  await migrate(pg, loadMigrations(MIGRATIONS_DIR));
}, 120_000);
afterAll(async () => {
  await pg?.close();
});

const row = async (email: string) =>
  (
    await pg.query<{ status: string; h: string | null; pw: string | null; totp: Uint8Array | null }>(
      `select status, encode(setup_token_hash, 'hex') h, password_hash pw, totp_secret_enc totp from app.operator_account where email = $1`,
      [email],
    )
  ).rows[0];

describe('운영자 계정 CLI 작업', () => {
  it('발급: pending + 설정 토큰(해시만 저장), 활동 기록', async () => {
    const r = await addOperator(pg, { email: 'op@example.com', name: '운영자' });
    expect(r).toMatchObject({ email: 'op@example.com', status: 'pending', reset: false, expiresInHours: 24 });
    const got = await row('op@example.com');
    expect(got?.h).toBe(createHash('sha256').update(r.setupToken).digest('hex'));
    expect(got?.status).toBe('pending');
    const ev = await pg.query<{ action: string }>(`select action from app.operator_event`);
    expect(ev.rows.map((x) => x.action)).toEqual(['account.issue']);
  });

  it('재발급: 설정을 마친 계정도 비밀번호·TOTP 를 지우고 pending, 새 토큰', async () => {
    await pg.exec(
      `update app.operator_account set password_hash = 'h', totp_secret_enc = '\\x01', setup_token_hash = null, setup_expires_at = null, status = 'active' where email = 'op@example.com'`,
    );
    const r = await addOperator(pg, { email: 'op@example.com', name: '운영자' });
    expect(r.reset).toBe(true);
    expect(await row('op@example.com')).toMatchObject({ status: 'pending', pw: null, totp: null });
  });

  it('비활성화, 없는 계정·잘못된 입력은 사용법 오류', async () => {
    expect(await disableOperator(pg, 'op@example.com')).toEqual({ email: 'op@example.com', status: 'disabled' });
    expect(await row('op@example.com')).toMatchObject({ status: 'disabled', h: null });
    await expect(disableOperator(pg, 'none@example.com')).rejects.toBeInstanceOf(OperatorError);
    await expect(addOperator(pg, { email: 'nope', name: 'x' })).rejects.toBeInstanceOf(OperatorError);
    await expect(addOperator(pg, { email: 'a@example.com', name: ' ' })).rejects.toBeInstanceOf(OperatorError);
  });
});

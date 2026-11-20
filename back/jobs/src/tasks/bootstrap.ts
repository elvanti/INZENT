// bootstrap 명령(R48 ① 골격): 마이그레이션이 넣지 않는 운영 필수 ref 행을 멱등으로 넣는다. 접속 역할은 마이그레이터(ref 쓰기는 소유자만).
// 지금은 TOTP 키 버전(ref.kms_key_version, purpose totp_secret) 한 행. api 의 BZ_TOTP_KMS_VERSION 과 같은 값을 쓴다.
// kms_key_arn 'local' = 현재 api 가 쓰는 LocalKeyProvider(BZ_TOTP_KEY). 운영 KMS 어댑터가 생기면 그 ARN 으로 바꾼다.
// 보험사·양식 데이터는 넣지 않는다(R48 ②, 작성 주체 결정 대기 — 들어오면 data/ + seed:import 경로).
import type { Sql } from '../sql.js';

export interface BootstrapReport {
  kmsKeyVersion: { id: number; inserted: number };
}

export class BootstrapError extends Error {
  override name = 'BootstrapError';
}

export async function bootstrap(db: Sql, opts: { totpKmsVersion: number }): Promise<BootstrapReport> {
  const id = opts.totpKmsVersion;
  const ins = await db.query<{ id: number }>(
    `insert into ref.kms_key_version (id, purpose, kms_key_arn, status) values ($1, 'totp_secret', 'local', 'active')
     on conflict do nothing returning id`,
    [id],
  );
  const cur = (
    await db.query<{ purpose: string; status: string }>(
      `select purpose, status from ref.kms_key_version where id = $1`,
      [id],
    )
  ).rows[0];
  // 같은 id 가 다른 용도이거나, 다른 id 의 active totp_secret 이 있어(kms_one_active) 넣지 못한 경우
  if (cur?.purpose !== 'totp_secret' || cur.status !== 'active')
    throw new BootstrapError(
      `ref.kms_key_version ${id}이 active totp_secret 행이 아니다 — 이미 다른 active 키 버전이 있으면 BZ_TOTP_KMS_VERSION 을 그 값으로 맞춘다`,
    );
  return { kmsKeyVersion: { id, inserted: ins.rows.length } };
}

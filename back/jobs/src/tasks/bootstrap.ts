// bootstrap 명령(R48 ① 골격): 마이그레이션이 넣지 않는 운영 필수 ref 행을 멱등으로 넣는다. 접속 역할은 마이그레이터(ref 쓰기는 소유자만).
// TOTP 키 버전(ref.kms_key_version, purpose totp_secret) 한 행과 테넌트 KEK 버전(purpose tenant_kek) 한 행. api 의 BZ_TOTP_KMS_VERSION 과 같은 값을 쓴다.
// kms_key_arn 'local' = 현재 api 가 쓰는 LocalKeyProvider(BZ_TOTP_KEY). 운영 KMS 어댑터가 생기면 그 ARN 으로 바꾼다.
// 보험사·양식 데이터는 넣지 않는다(R48 ②, 작성 주체 결정 대기 — 들어오면 data/ + seed:import 경로).
import type { Sql } from '../sql.js';

export interface BootstrapReport {
  kmsKeyVersion: { id: number; inserted: number };
  /** 테넌트 DEK KEK 버전(purpose tenant_kek, SE-06). active 가 없을 때만 다음 id 로 넣는다 */
  tenantKek: { inserted: number };
  /** DB 환경 표식(ref.deployment_env, 0038). BZ_ENV 가 비운영 값일 때만 쓴다 — 운영은 쓰지 않으므로 없다 */
  deploymentEnv?: string;
  /** 비운영이 아닌 bootstrap 이 남아 있던 비운영 표식을 지웠다 */
  deploymentEnvCleared?: true;
}

class BootstrapError extends Error {
  override name = 'BootstrapError';
}

export async function bootstrap(db: Sql, opts: { totpKmsVersion: number; env?: string }): Promise<BootstrapReport> {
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
  // 테넌트 DEK 를 래핑하는 KEK 의 버전 행(D-060 ②, api modules/sensitive 가 tenant_key_ensure 에 넘긴다).
  // id 는 TOTP 버전(BZ_TOTP_KMS_VERSION, 작은 수)과 겹치지 않게 101 부터의 대역을 쓴다(SE-06 리뷰 m5).
  // kms_key_arn 은 표시용 자리값이다(api 의 BZ_KEK_PROVIDER·BZ_KMS_KEY_ID 가 실제 KEK, jobs 는 KEK 를 쓰지 않는다)
  const kek = await db.query<{ id: number }>(
    `insert into ref.kms_key_version (id, purpose, kms_key_arn, status)
     select (select coalesce(max(id), 100) + 1 from ref.kms_key_version where purpose = 'tenant_kek'), 'tenant_kek', 'kek', 'active'
      where not exists (select 1 from ref.kms_key_version where purpose = 'tenant_kek' and status = 'active')
     returning id`,
  );
  const report: BootstrapReport = {
    kmsKeyVersion: { id, inserted: ins.rows.length },
    tenantKek: { inserted: kek.rows.length },
  };
  // 비운영 표식(S6-b): seed:import --overwrite-published 의 DB 함수가 이 행이 있을 때만 동작한다.
  // 비운영이 아니면(운영·미설정) 남아 있는 표식을 지운다 — 스테이징 DB 를 운영으로 올린 경우 옛 표식이 덮어쓰기를 열어 두지 않게
  if (opts.env && ['development', 'staging', 'test'].includes(opts.env)) {
    await db.query(
      `insert into ref.deployment_env (env) values ($1) on conflict (only_row) do update set env = excluded.env`,
      [opts.env],
    );
    report.deploymentEnv = opts.env;
  } else {
    const cleared = await db.query(`delete from ref.deployment_env returning env`);
    if (cleared.rows.length) report.deploymentEnvCleared = true;
  }
  return report;
}

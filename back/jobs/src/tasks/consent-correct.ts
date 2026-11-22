// 동의 기록 정정(R66, review/R03a 비차단 1): 미래 시각(granted_at > now)으로 잘못 들어간 동의 기록의 granted_at 만 고친다.
// 그런 기록이 있으면 그 시각이 지날 때까지 동의 종류가 invalid 이고 재동의·철회(CHECK revoked_at >= granted_at)도 막힌다.
// API 로는 생기지 않는다(마이그레이션·직접 INSERT 만). 실행 역할은 bz_migrator(소유자 구성원, UPDATE 상속). RLS 때문에 테넌트 컨텍스트를 건다.
// 같은 트랜잭션에서 audit.append('consent_correct'). meta 는 record·before·after·reason·operator 만(개인정보 금지).
import { checkAuditMetaKeys } from '@bozone/shared';
import { inJobTenant, type Sql } from '../sql.js';

export const CONSENT_CORRECT_AUDIT_KEYS = ['record', 'before', 'after', 'reason', 'operator'] as const;
export const REASON_MAX = 500;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** 엄격한 ISO 8601: 날짜·시각·타임존(Z 또는 ±hh:mm) 모두 필수 */
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;
/** reason 에 넣으면 안 되는 개인정보 패턴: 주민번호 13자리, 전화번호, 이메일 */
const PII = [
  /(?<![0-9A-Za-z])\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])-?[1-8]\d{6}(?![0-9A-Za-z])/,
  /(?<![0-9A-Za-z])(0\d{1,2}[-.\s]\d{3,4}[-.\s]\d{4}|01[016789]\d{7,8})(?![0-9A-Za-z])/,
  /[^\s@]+@[^\s@]+\.[^\s@]+/,
];

export class ConsentCorrectError extends Error {
  override name = 'ConsentCorrectError';
}

export interface ConsentCorrectInput {
  tenantId: string;
  recordId: string;
  grantedAt: string;
  reason: string;
  operator: string;
  dryRun?: boolean;
}

export interface ConsentCorrectResult {
  record: string;
  before: string;
  after: string;
  dryRun: boolean;
  applied: boolean;
}

export async function correctConsent(db: Sql, i: ConsentCorrectInput): Promise<ConsentCorrectResult> {
  const reason = i.reason.trim();
  const operator = i.operator.trim();
  if (!reason || reason.length > REASON_MAX) throw new ConsentCorrectError(`--reason 은 1~${REASON_MAX}자`);
  if (!operator) throw new ConsentCorrectError('--operator 필요');
  if (PII.some((re) => re.test(reason)))
    throw new ConsentCorrectError('--reason 에 개인정보(주민번호·전화번호·이메일)를 적지 않는다');
  if (!UUID.test(i.tenantId)) throw new ConsentCorrectError('--tenant 는 UUID');
  if (!UUID.test(i.recordId)) throw new ConsentCorrectError('--record 는 UUID');
  const after = ISO.test(i.grantedAt) ? new Date(i.grantedAt) : new Date(NaN);
  // 2026-02-30 같은 없는 날짜가 다음 달로 넘어가는 것을 막는다(날짜 부분을 입력 오프셋 기준으로 다시 만들어 비교)
  if (!Number.isNaN(after.getTime())) {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(i.grantedAt)!;
    const d = new Date(Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!));
    if (d.getUTCMonth() !== +m[2]! - 1 || d.getUTCDate() !== +m[3]!)
      throw new ConsentCorrectError('--granted-at 에 없는 날짜');
  }
  if (Number.isNaN(after.getTime())) throw new ConsentCorrectError('--granted-at 은 타임존을 포함한 ISO 8601');
  const dryRun = i.dryRun === true;

  return inJobTenant(db, i.tenantId, async () => {
    // 서버 시각 기준(now()). 허용 구간: 동의서 효력 시작(effective_at) <= after < 동의서 은퇴(retired_at) 이고 after <= least(now, created_at).
    // 하한은 ref.consent_document.effective_at(그 동의서 버전이 쓰이기 전의 동의는 shared 가 outside_document_period 로 무효 처리), 상한에 created_at 을 쓰는 건 기록이 입력되기 전에 받았다고 할 수는 있어도 입력 뒤에 받았다고 할 수는 없어서.
    // 행 잠금으로 동시 정정을 막는다.
    const row = (
      await db.query<{ before: string; future: boolean; lo_ok: boolean; hi_ok: boolean }>(
        `select to_char(r.granted_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as before,
                r.granted_at > now() as future,
                ($3::timestamptz >= d.effective_at and (d.retired_at is null or $3::timestamptz < d.retired_at)) as lo_ok,
                $3::timestamptz <= least(now(), r.created_at) as hi_ok
           from app.consent_record r join ref.consent_document d on d.id = r.consent_document_id
          where r.id = $1 and r.tenant_id = $2 for update of r`,
        [i.recordId, i.tenantId, after.toISOString()],
      )
    ).rows[0];
    if (!row) throw new ConsentCorrectError('해당 테넌트에 그 동의 기록이 없다');
    if (!row.future)
      throw new ConsentCorrectError('미래 시각 기록이 아니다(이 명령은 granted_at > now 인 기록만 고친다)');
    if (!row.lo_ok) throw new ConsentCorrectError('--granted-at 이 동의서 효력 기간(effective_at~retired_at) 밖이다');
    if (!row.hi_ok)
      throw new ConsentCorrectError('--granted-at 이 서버 현재 시각 또는 기록 생성 시각(created_at)보다 뒤다');
    const result: ConsentCorrectResult = {
      record: i.recordId,
      before: row.before,
      after: after.toISOString(),
      dryRun,
      applied: !dryRun,
    };
    if (dryRun) return result;

    await db.query(`update app.consent_record set granted_at = $3::timestamptz where id = $1 and tenant_id = $2`, [
      i.recordId,
      i.tenantId,
      result.after,
    ]);
    const meta = { record: i.recordId, before: result.before, after: result.after, reason, operator };
    const bad = checkAuditMetaKeys(meta, CONSENT_CORRECT_AUDIT_KEYS);
    if (bad.length) throw new Error(`audit meta keys not allowed: ${bad.join(',')}`);
    await db.query(
      `select audit.append($1::uuid, 'operator', null, 'consent_correct', 'consent_record', $2::uuid,
                           'granted_at', null, null, null, null, null, $3::jsonb)`,
      [i.tenantId, i.recordId, JSON.stringify(meta)],
    );
    return result;
  });
}

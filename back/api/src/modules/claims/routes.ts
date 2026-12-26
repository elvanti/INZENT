// 청구 API(TASK-062): 작성 중 청구 생성·수정, 대상 보험사(1~3), 상태 전이, 재청구(A03), 목록(F15 탭)·상세, soft 삭제.
// 규칙의 최종 강제는 DB(0007·0008: 전이 표, draft에서만 내용 수정, 대상 1~3사, crypto 전용 전이, 전송 중 삭제 금지)다.
// API는 템플릿 값 검증(shared validateValues)·권한(shared rbac)으로 먼저 막고, DB 오류를 의미 있는 응답으로 바꾼다.
// 민감 템플릿 값(D-060, SE-06): values 에 민감 필드를 평문으로 보내면 api 가 테넌트 DEK 로 암호화해 저장한다(열 이름·암호화는 sensitive 모듈).
// 민감 필드가 하나라도 오면 민감 값 전체를 그것으로 바꾸고(빈 값뿐이면 지움), 하나도 없으면 그대로 둔다 — 바뀐 때만 보낸다.
// 옛 경로(전환기, SE-17·20 전): 브라우저가 DEK로 암호화한 봉투(valuesEnc)와 래핑본(dataKey). 두 경로를 섞으면 400.
// 민감 값이 바뀌면 DB(0023)가 commitment가 맞지 않는 서명을 무효 표시한다(재서명). 읽기는 GET /claims/:id/sensitive-view(sensitive).
// 서명 뒤 draft의 비민감 내용·대상·당사자가 실제로 바뀌어도 DB(0024)가 서명을 무효화하고 열린 서명 링크를 회수한다(D-054).
import {
  claimExportRows,
  claimTabOf,
  claimTabStatuses,
  CLAIM_BULK_MAX,
  CLAIM_BULK_SKIP_LABELS,
  CLAIM_STATUSES,
  CLAIM_TABS,
  type ClaimTab,
  matchesName,
  planBulkSend,
  type ClaimBulkSkipReason,
  type ClaimRecord,
  deriveClaimPrefillContext,
  parseTemplate,
  SELECTABLE_LINES,
  RECLAIMABLE_STATUSES,
  splitBySensitivity,
  validateValues,
  type ClaimStatus,
  updateClaimNotes,
} from '@yuzu/shared';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { audit } from '../../audit.js';
import { rowsOf, type Tx, pgCause } from '../../db.js';
import { B64, DataKeyBundle, insertDataKey, mapKeyError } from '../../keys.js';
import { requireAccess } from '../../plugins/auth.js';
import { requireSignatures } from '../claim-parties/index.js';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';
import { claimValuesEncWrite, sealClaimValues } from '../sensitive';

const LINES = ['non_life', 'life', 'pet', 'liability', 'dental', 'mutual', 'other'] as const;
const STATUSES = [
  'draft',
  'awaiting_signature',
  'signed',
  'document_ready',
  'sending',
  'sent',
  'partially_failed',
  'failed',
  'canceled',
] as const;
/**
 * 재청구가 "열린" 상태(멱등성 I-2, review/R17-0018_review.md B-1). 같은 원본에서 열린 재청구는 1개이고, 다시 요청하면 그것을 돌려준다.
 * 0019 claim_one_open_reclaim 인덱스의 WHERE 와 같아야 한다(back/db 0019 테스트가 대조).
 * - draft·awaiting_signature·signed·document_ready: 보내기 전(draft 로 되돌릴 수 있다)
 * - sending: 발송 중에 새 재청구를 막는다 / failed: 새 재청구 대신 기존 재청구를 다시 보낸다
 *   (sending·failed 는 사용자 결정 대기 — Master 추천으로 열림에 넣었다. 바꾸려면 이 목록과 0019 인덱스만 고친다)
 * - partially_failed: 전이표(partially_failed→sending) 정합성 때문에 열림(R17-8). 닫힘으로 두면 새 재청구 뒤 R1 재발송이 23505 로 막힌다
 */
export const OPEN_RECLAIM_STATUSES = [
  'draft',
  'awaiting_signature',
  'signed',
  'document_ready',
  'sending',
  'failed',
  'partially_failed',
] as const;

/** DB 규칙 위반(P0001 트리거)·권한(42501)·제약(23xxx)을 응답으로 */
/**
 * 미성년 여부(템플릿 조건 insured_is_minor). 피보험 고객 생년월일·사고일로 정해지면 그 값이 우선이다(클라이언트 값으로
 * 등록 미성년의 보호자 서명을 빼거나 성인에게 친권 서명을 요구하지 못하게). 정해지지 않을 때만 클라이언트 값,
 * 그것도 없으면 저장된 친권 행사 값(미성년일 때만 있음)으로 정한다
 */
async function insuredIsMinor(
  tx: Tx,
  b: {
    insuredIsMinor?: boolean;
    insuredCustomerId?: string | null;
    accidentDate?: string | null;
    values?: Record<string, unknown>;
  },
  nowIso: string,
): Promise<boolean> {
  const birth = b.insuredCustomerId
    ? (rowsOf<{ d: string | null }>(
        await tx.execute(sql`select birth_date::text as d from app.customer where id = ${b.insuredCustomerId}`),
      )[0]?.d ?? null)
    : null;
  const derived = deriveClaimPrefillContext({
    insuredBirthDate: birth,
    accidentDate: b.accidentDate ?? null,
    now: nowIso,
  });
  return derived.insured_is_minor ?? b.insuredIsMinor ?? b.values?.guardian_mode != null;
}

function mapDbError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  mapKeyError(e); // 민감 값 DEK: 분실 유예 423, 남의·옛 DEK 409(keys.ts)
  const c = pgCause(e).code;
  const m = pgCause(e).message ?? '';
  if (c === 'BZS01') throw new HttpError(409, 'signatures_missing', '필수 당사자마다 서명을 받아 주세요.');
  if (c === 'BZS02')
    throw new HttpError(
      409,
      'beneficiary_relation_mismatch',
      '수익자를 따로 지정했으면 수익자 관계를 본인이 아닌 값으로 고쳐 주세요.',
    );
  if (c === 'BZS03')
    throw new HttpError(409, 'guardian_required', '미성년 피보험자는 친권 행사를 정하고 보호자 서명을 받아 주세요.');
  if (c === 'BZT01') throw new HttpError(409, 'targets_required', '청구할 보험사를 먼저 고르세요.');
  if (c === 'BZR01')
    throw new HttpError(409, 'template_review_required', '바뀐 청구 양식에서 내용을 확인하고 저장해 주세요.');
  if (c === '42501') throw new HttpError(403, 'forbidden', '이 청구를 바꿀 권한이 없습니다.');
  if (c === 'P0001' && (m.includes('only in draft') || m.includes('only draft')))
    throw new HttpError(409, 'claim_locked', '작성 중(draft) 상태에서만 수정할 수 있습니다.');
  if (c === 'P0001' && m.includes('illegal claim transition'))
    throw new HttpError(409, 'illegal_transition', '이 상태로 바꿀 수 없습니다.');
  if (c === 'P0001' && m.includes('bz_crypto'))
    throw new HttpError(409, 'illegal_transition', '문서 생성 경로에서만 할 수 있는 전이입니다.');
  if (c === 'P0001' && m.includes('document_ready'))
    throw new HttpError(409, 'documents_missing', '모든 보험사 문서가 준비되어야 합니다.');
  if (c === 'P0001' && m.includes('deleted while sending'))
    throw new HttpError(409, 'claim_sending', '전송 중인 청구는 삭제할 수 없습니다.');
  if (c === 'P0001' && m.includes('template'))
    throw new HttpError(400, 'template_unavailable', '게시된 청구 양식이 없습니다.');
  if (c === 'P0001') throw new HttpError(409, 'claim_rule', '청구 규칙에 맞지 않습니다.');
  // 멱등성 리뷰 I-2: 같은 원본의 열린 재청구 경쟁(잠금 뒤 확인으로 대부분 막히고, 이 인덱스는 마지막 장치)
  if (c === '23505' && pgCause(e).constraint === 'claim_one_open_reclaim')
    throw new HttpError(409, 'reclaim_exists', '이 청구의 작성 중인 재청구가 이미 있습니다.');
  if (c === '23514' || c === '23505' || c === '23503')
    throw new HttpError(400, 'claim_invalid', '청구 값이 올바르지 않습니다.');
  throw e;
}

const ClaimSummaryOut = z.object({
  id: z.uuid(),
  claimNo: z.number().int(),
  line: z.enum(LINES),
  status: z.enum(STATUSES),
  tab: z.string().nullable(),
  insuredName: z.string(),
  insuredCustomerId: z.uuid().nullable(),
  ownerUserId: z.uuid(),
  targetCount: z.number().int(),
  /** 보험사 짧은 이름(대상 순서대로) */
  insurerNames: z.array(z.string()),
  /** 가장 최근 전송의 방식. 보낸 적 없으면 null */
  channel: z.enum(['self_manual', 'popbill_fax']).nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
const TargetOut = z.object({
  seq: z.number().int(),
  insurerId: z.number().int(),
  insurerName: z.string(),
  faxNumber: z.string().nullable(),
  isGroupInsurance: z.boolean(),
  status: z.string(),
  /** 대상을 정할 때 고른 그 보험사 게시 양식(원본 PDF 배치). 없으면 자체 서식 */
  formLayoutId: z.string().nullable(),
});
/** 목록 행에만 싣는 진행 상황(다음 할 일 안내용). 평문 칸만 읽는다 */
const ClaimListItemOut = ClaimSummaryOut.extend({
  /** 지우지 않은 첨부 서류 수 */
  attachmentCount: z.number().int(),
  /** 열린(pending·opened) 서명 링크의 만료 시각. 열린 링크가 없으면 null */
  signExpiresAt: z.string().nullable(),
  /** 전송에 실패한 보험사 짧은 이름(대상 순서대로) */
  failedInsurerNames: z.array(z.string()),
  /** 가장 최근 실패 전송의 팩스 결과 코드(팝빌)·실패 시각. 실패가 없으면 null */
  faxResultCode: z.number().int().nullable(),
  failedAt: z.string().nullable(),
});
const ClaimOut = ClaimSummaryOut.extend({
  templateId: z.uuid(),
  templateVersion: z.number().int(),
  templateSchema: z.record(z.string(), z.unknown()),
  templateReviewRequired: z.boolean(),
  signMode: z.enum(['in_person', 'untact']),
  source: z.string(),
  reclaimOfId: z.uuid().nullable(),
  accidentType: z.enum(['disease', 'injury', 'traffic']).nullable(),
  accidentDate: z.string().nullable(),
  values: z.record(z.string(), z.unknown()),
  /** 민감 템플릿 값(암호문)이 저장돼 있는지. 값·암호문은 sensitive GET /claims/:id/sensitive-values로만 */
  hasSensitiveValues: z.boolean(),
  memo: z.string().nullable(),
  /** 지급액(원)·지급일(FN-064). 청구 완료(sent·partially_failed) 뒤에만 적는다 */
  paidAmountKrw: z.number().int().nullable(),
  paidAt: z.string().nullable(),
  version: z.number().int(),
  targets: z.array(TargetOut),
});

type SummaryRow = {
  id: string;
  claimNo: number;
  line: (typeof LINES)[number];
  status: ClaimStatus;
  insuredName: string;
  insuredCustomerId: string | null;
  ownerUserId: string;
  targetCount: number;
  insurerNames: string[];
  channel: 'self_manual' | 'popbill_fax' | null;
  createdAt: string;
  updatedAt: string;
};
const CHANNEL_OF = `select tr.channel::text from app.claim_transmission tr join app.claim_target t on t.id = tr.claim_target_id
  where t.claim_id = c.id order by tr.created_at desc, tr.id desc limit 1`;
/** 목록 정렬 열. 값은 SQL 식(별칭 c = app.claim) */
const CLAIM_SORTS = ['date', 'name', 'line', 'insurer', 'status', 'channel'] as const;
const SORT_KEYS: Record<(typeof CLAIM_SORTS)[number], string> = {
  date: 'c.created_at',
  name: 'c.insured_name',
  line: 'c.line::text',
  insurer:
    '(select i.short_name from app.claim_target t join ref.insurer i on i.id = t.insurer_id where t.claim_id = c.id order by t.seq limit 1)',
  status: 'c.status',
  channel: `(${CHANNEL_OF})`,
};
const SUMMARY =
  sql.raw(`c.id, c.claim_no::int as "claimNo", c.line::text as line, c.status::text as status, c.insured_name as "insuredName",
  c.insured_customer_id as "insuredCustomerId", c.owner_user_id as "ownerUserId",
  (select count(*)::int from app.claim_target t where t.claim_id = c.id) as "targetCount",
  array(select i.short_name from app.claim_target t join ref.insurer i on i.id = t.insurer_id where t.claim_id = c.id order by t.seq) as "insurerNames",
  (${CHANNEL_OF}) as channel,
  c.created_at::text as "createdAt", c.updated_at::text as "updatedAt"`);
type ListRow = SummaryRow & {
  attachmentCount: number;
  signExpiresAt: string | null;
  failedInsurerNames: string[];
  faxResultCode: number | null;
  failedAt: string | null;
};
const LAST_FAILED = `from app.claim_transmission tr join app.claim_target t on t.id = tr.claim_target_id
  where t.claim_id = c.id and tr.status = 'failed' order by tr.completed_at desc, tr.id desc limit 1`;
const OPEN_LINK = `from app.signature_request r where r.claim_id = c.id and r.status in ('pending', 'opened')`;
/** 목록 행의 진행 상황 칸(SUMMARY 뒤에 붙인다) */
const PROGRESS =
  sql.raw(`(select count(*)::int from app.claim_attachment a where a.claim_id = c.id and a.deleted_at is null) as "attachmentCount",
  (select r.expires_at::text ${OPEN_LINK} order by r.expires_at desc limit 1) as "signExpiresAt",
  array(select i.short_name from app.claim_target t join ref.insurer i on i.id = t.insurer_id
    where t.claim_id = c.id and t.status = 'failed' order by t.seq) as "failedInsurerNames",
  (select tr.vendor_result_code ${LAST_FAILED}) as "faxResultCode",
  (select tr.completed_at::text ${LAST_FAILED}) as "failedAt"`);
/** 급한 일: 전송 실패, 또는 하루 안에 끝나는(이미 끝난) 서명 링크를 기다리는 청구 */
const URGENT_WHERE = sql.raw(`c.deleted_at is null and (c.status in ('failed', 'partially_failed')
  or (c.status = 'awaiting_signature' and exists (select 1 ${OPEN_LINK} and r.expires_at < now() + interval '1 day')))`);
const URGENT_MAX = 10;
/** 엑셀 한 번에 내보낼 최대 건수(넘으면 최근 것부터) */
const EXPORT_MAX = 5000;
const CLAIM_BULK_SKIP_REASONS = Object.keys(CLAIM_BULK_SKIP_LABELS) as [ClaimBulkSkipReason, ...ClaimBulkSkipReason[]];
const BulkItem = z.object({
  id: z.uuid(),
  claimNo: z.number().int(),
  insuredName: z.string(),
  status: z.string(),
  targetCount: z.number().int(),
});

/** 내보내기·일괄 점검에 쓰는 청구 기록(평문 칸만. 민감 입력·계좌는 읽지 않는다) */
async function claimRecords(tx: Tx, where: ReturnType<typeof sql>, limit: number): Promise<ClaimRecord[]> {
  const rows = rowsOf<ClaimRecord & { targets: { seq: number; insurerName: string; status: string }[] }>(
    await tx.execute(sql`select c.id, c.tenant_id as "tenantId", c.owner_user_id as "ownerUserId", c.claim_no::int as "claimNo",
        c.line::text as line, c.status::text as status, c.insured_name as "insuredName", c.accident_type as "accidentType",
        c.accident_date::text as "accidentDate", c.reclaim_of_id as "reclaimOfId", c.paid_amount_krw::float8 as "paidAmountKrw",
        c.paid_at::text as "paidAt", c.submitted_at::text as "submittedAt", c.completed_at::text as "completedAt",
        c.created_at::text as "createdAt", c.deleted_at::text as "deletedAt", '' as memo,
        coalesce((select json_agg(json_build_object('seq', t.seq, 'insurerName', i.short_name, 'status', t.status::text) order by t.seq)
                    from app.claim_target t join ref.insurer i on i.id = t.insurer_id where t.claim_id = c.id), '[]'::json) as targets
      from app.claim c where ${where} order by c.created_at desc, c.id limit ${limit}`),
  );
  return rows;
}

const summaryOut = <R extends SummaryRow>(r: R) => ({
  ...r,
  tab: claimTabOf(r.status),
  createdAt: new Date(r.createdAt).toISOString(),
  updatedAt: new Date(r.updatedAt).toISOString(),
});
const iso = (v: string | null) => (v === null ? null : new Date(v).toISOString());
const listOut = (r: ListRow) => ({ ...summaryOut(r), signExpiresAt: iso(r.signExpiresAt), failedAt: iso(r.failedAt) });

async function loadClaim(tx: Tx, id: string) {
  const c = rowsOf<
    SummaryRow & {
      templateId: string;
      templateVersion: number;
      templateSchema: Record<string, unknown>;
      templateReviewRequired: boolean;
      signMode: 'in_person' | 'untact';
      source: string;
      reclaimOfId: string | null;
      accidentType: 'disease' | 'injury' | 'traffic' | null;
      accidentDate: string | null;
      values: Record<string, unknown>;
      hasSensitiveValues: boolean;
      memo: string | null;
      paidAmountKrw: number | null;
      paidAt: string | null;
      version: number;
      deletedAt: string | null;
    }
  >(
    await tx.execute(sql`select ${SUMMARY}, c.template_id as "templateId", t.version as "templateVersion", t.schema as "templateSchema", c.template_review_required as "templateReviewRequired", c.sign_mode as "signMode", c.source, c.reclaim_of_id as "reclaimOfId",
        c.accident_type as "accidentType", c.accident_date::text as "accidentDate", c.values,
        c.has_sensitive_values as "hasSensitiveValues", c.memo, c.paid_amount_krw::float8 as "paidAmountKrw", c.paid_at::text as "paidAt",
        c.version, c.deleted_at::text as "deletedAt"
      from app.claim c join ref.claim_template t on t.id = c.template_id where c.id = ${id}`),
  )[0];
  if (!c || c.deletedAt) return null;
  const targets = rowsOf<z.infer<typeof TargetOut>>(
    await tx.execute(sql`select t.seq, t.insurer_id as "insurerId", i.short_name as "insurerName", t.fax_number_snapshot as "faxNumber",
        t.is_group_insurance as "isGroupInsurance", t.status::text as status, t.form_layout_id::text as "formLayoutId"
      from app.claim_target t join ref.insurer i on i.id = t.insurer_id where t.claim_id = ${id} order by t.seq`),
  );
  const rest: Omit<typeof c, 'deletedAt'> & { deletedAt?: string | null } = { ...c };
  delete rest.deletedAt;
  return {
    ...summaryOut(rest),
    ...rest,
    updatedAt: new Date(c.updatedAt).toISOString(),
    tab: claimTabOf(c.status),
    targets,
  };
}

// 내부 도구의 게시와 같은 잠금을 사용해 양식 확인과 청구 저장 사이에 다른 버전이 끼지 않게 한다.
async function lockPublishedTemplate(tx: Tx, line: string) {
  await tx.execute(sql`select pg_advisory_xact_lock_shared(hashtext('claim_template:' || ${line}::text))`);
  return latestTemplate(tx, line);
}
const templateChanged = () =>
  new HttpError(409, 'template_changed', '청구 양식이 바뀌었습니다. 새로고침한 뒤 새 양식에서 다시 작성해 주세요.');

/** 업권의 최신 게시 템플릿 */
async function latestTemplate(tx: Tx, line: string) {
  const t = rowsOf<{ id: string; schema: unknown; version: number }>(
    await tx.execute(sql`select id, schema, version from ref.claim_template where line = ${line}::app.insurance_line and status = 'published'
                          order by version desc limit 1`),
  )[0];
  if (!t) throw new HttpError(400, 'template_unavailable', '이 업권의 게시된 청구 양식이 없습니다.');
  return t;
}

/**
 * 템플릿 값 검증. 민감 필드가 하나라도 오면 민감 필드까지 검증하고 { plain, sensitive } 로 나눈다.
 * 민감 필드가 없으면(바꾸지 않음) 민감 필드 오류는 보지 않고 sensitive = undefined. 오류에는 키·코드만 싣는다(값 없음).
 */
function checkValues(schema: unknown, values: Record<string, unknown>, context: Record<string, unknown>) {
  const p = parseTemplate(schema, { lines: 'any' });
  if (!p.ok) throw new HttpError(500, 'template_broken', '청구 양식 정의가 올바르지 않습니다.');
  const provided = Object.keys(splitBySensitivity(p.template, values).sensitive).length > 0;
  const secret = new Set(p.template.fields.filter((f) => f.sensitive).map((f) => f.key));
  const v = validateValues(p.template, values, { context });
  const issues = provided ? v.issues : v.issues.filter((i) => !secret.has(i.key));
  if (issues.length) throw new HttpError(400, 'invalid_values', issues.map((i) => `${i.key}:${i.code}`).join(', '));
  const out = splitBySensitivity(p.template, v.values);
  return { plain: out.plain, sensitive: provided ? out.sensitive : undefined };
}

/** 이 저장이 실제로 무효로 한 서명·회수한 서명 링크 수(FN-058 I9). 저장 전 조회와 저장 사이에 바뀐 것까지 포함한다 */
const EffectsOut = z.object({ invalidatedSignatures: z.number().int(), revokedLinks: z.number().int() });

/**
 * 청구 행을 먼저 잠그고(0024 잠금 순서: 청구 행이 먼저, 쓸 권한이 없으면 0행이라 잠그지 않는다) 회수된 링크 수를 센다.
 * 회수 수는 전후 차이라 두 조회 사이에 다른 트랜잭션(설계사 회수·파기 잡)이 회수한 링크가 섞일 수 있다(알림 문구에만 쓴다).
 * 돌려준 함수를 쓰기 뒤에 부르면 이 트랜잭션의 무효·회수 건수. 무효화 트리거는 invalidated_at = now()(트랜잭션 시각)를 쓴다.
 */
async function trackEffects(tx: Tx, claimId: string) {
  const revoked = async () =>
    rowsOf<{ n: number }>(
      await tx.execute(
        sql`select count(*)::int as n from app.signature_request where claim_id = ${claimId} and status = 'revoked'`,
      ),
    )[0]!.n;
  await tx.execute(sql`select 1 from app.claim where id = ${claimId} for no key update`);
  const before = await revoked();
  return async (): Promise<z.infer<typeof EffectsOut>> => ({
    invalidatedSignatures: rowsOf<{ n: number }>(
      await tx.execute(
        sql`select count(*)::int as n from app.signature where claim_id = ${claimId} and invalidated_at = now()`,
      ),
    )[0]!.n,
    revokedLinks: (await revoked()) - before,
  });
}

/** 민감 값 쓰기 준비(옛 경로): 봉투 검사(sensitive) → 새 DEK가 있으면 청구 소유자 앞으로 넣는다. server = 서버 암호화 조각(있으면 그것) */
async function prepareValuesEnc(
  tx: Tx,
  req: FastifyRequest,
  ownerUserId: string,
  b: { valuesEnc?: string | null; dataKey?: DataKeyBundle },
  server: Awaited<ReturnType<typeof sealClaimValues>>,
) {
  if (server) return server;
  if (b.dataKey && b.valuesEnc == null)
    throw new HttpError(400, 'nothing_to_write', '새 키(dataKey)는 민감 값(valuesEnc)과 함께 보냅니다.');
  const enc = claimValuesEncWrite(b.valuesEnc, b.dataKey?.id ?? null);
  if (b.dataKey) await insertDataKey(tx, req, ownerUserId, b.dataKey);
  return enc;
}

const ContentIn = z.object({
  signMode: z.enum(['in_person', 'untact']),
  insuredCustomerId: z.uuid().nullable().optional(),
  insuredName: z.string().trim().min(1).max(100),
  accidentType: z.enum(['disease', 'injury', 'traffic']).nullable().optional(),
  // 달력에 있는 날짜만(2026-02-31 같은 값이 ::date 에서 22008 → 500 이 되지 않게)
  accidentDate: z.iso.date().nullable().optional(),
  insuredIsMinor: z.boolean().optional(),
  /** 템플릿 값. 민감 필드는 평문으로 보내면 서버가 암호화한다(위 머리말 규칙) */
  values: z.record(z.string(), z.unknown()).default({}),
  /** @deprecated 옛 브라우저 암호화 경로(SE-17 전환 뒤 제거). 민감 템플릿 값 봉투. null = 지움, 생략 = 그대로 */
  valuesEnc: B64.nullable().optional(),
  /** @deprecated 옛 브라우저 암호화 경로. valuesEnc를 새 DEK로 만들었으면 그 DEK와 청구 소유 planner의 active 기기 래핑본 */
  dataKey: DataKeyBundle.optional(),
});

export function claimRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });
  const run = <T>(req: FastifyRequest, fn: (tx: Tx) => Promise<T>) => deps.db.tenant(ctxOf(req), fn).catch(mapDbError);
  /** 서버 경로 민감 값 암호화. 옛 봉투(valuesEnc·dataKey)와 섞으면 400 */
  const serverValues = async (
    req: FastifyRequest,
    b: { valuesEnc?: string | null; dataKey?: DataKeyBundle },
    sensitive: Record<string, unknown> | undefined,
  ) => {
    if (sensitive && (b.valuesEnc !== undefined || b.dataKey))
      throw new HttpError(400, 'mixed_encryption', '평문 민감 값과 암호문(valuesEnc)을 함께 보낼 수 없습니다.');
    return sealClaimValues(deps, req.tenant!.tenantId, sensitive);
  };

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/claim-templates',
      {
        preHandler: pre,
        schema: {
          operationId: 'listClaimTemplates',
          tags: ['claims'],
          response: {
            200: z.object({
              items: z.array(
                z.object({ line: z.enum(LINES), version: z.number().int(), schema: z.record(z.string(), z.unknown()) }),
              ),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        return run(req, async (tx) => ({
          items: rowsOf<{ line: (typeof LINES)[number]; version: number; schema: Record<string, unknown> }>(
            await tx.execute(sql`
        select distinct on (t.line) t.line::text as line,t.version,t.schema from ref.claim_template t
        where t.status='published' and t.line::text in (${sql.join(
          SELECTABLE_LINES.map((l) => sql`${l}`),
          sql`, `,
        )})
        order by t.line, t.version desc`),
          ),
        }));
      },
    );

    app.get(
      '/claims',
      {
        preHandler: pre,
        schema: {
          operationId: 'listClaims',
          tags: ['claims'],
          querystring: z.object({
            tab: z.enum(CLAIM_TABS).default('all'),
            customerId: z.uuid().optional(),
            /** 피보험자 이름(초성·부분, 고객 검색과 같은 규칙) */
            q: z.string().trim().max(50).optional(),
            line: z.enum(LINES).optional(),
            insurerId: z.coerce.number().int().positive().optional(),
            /** 청구일: 최근 며칠 안에 만든 청구만 */
            days: z.coerce.number().int().min(1).max(366).optional(),
            sort: z.enum(CLAIM_SORTS).default('date'),
            dir: z.enum(['asc', 'desc']).default('desc'),
            limit: z.coerce.number().int().min(1).max(100).default(50),
            offset: z.coerce.number().int().min(0).default(0),
          }),
          response: {
            200: z.object({
              items: z.array(ClaimListItemOut),
              total: z.number().int(),
              /** 탭 말고 다른 조건(검색·업권·보험사·고객·청구일)을 적용한 탭별 건수 */
              tabCounts: z.object(
                Object.fromEntries(CLAIM_TABS.map((t) => [t, z.number().int()])) as Record<ClaimTab, z.ZodNumber>,
              ),
              /** tabCounts 와 같은 조건의 상태별 건수(탭에 없는 전송 중·취소를 보이려고) */
              statusCounts: z.object(
                Object.fromEntries(CLAIM_STATUSES.map((s) => [s, z.number().int()])) as Record<
                  ClaimStatus,
                  z.ZodNumber
                >,
              ),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const { tab, customerId, q, line, insurerId, days, sort, dir, limit, offset } = req.query;
        // 필터·페이지는 SQL 로(조직 청구 전체를 읽지 않는다). 탭→상태 표는 shared 하나
        const base = sql`c.deleted_at is null
          ${customerId ? sql`and c.insured_customer_id = ${customerId}` : sql``}
          ${line ? sql`and c.line = ${line}::app.insurance_line` : sql``}
          ${insurerId ? sql`and exists (select 1 from app.claim_target t where t.claim_id = c.id and t.insurer_id = ${insurerId})` : sql``}
          ${days ? sql`and c.created_at >= now() - make_interval(days => ${days}::int)` : sql``}`;
        const inTab =
          tab === 'all'
            ? sql``
            : sql`and c.status::text in (${sql.join(
                claimTabStatuses(tab).map((s) => sql`${s}`),
                sql`, `,
              )})`;
        const order = sql.raw(
          `${SORT_KEYS[sort]} ${dir}${sort === 'date' ? '' : `, c.created_at ${dir}`}, c.id ${dir}`,
        );
        const countsOf = (statuses: { status: ClaimStatus; n: number }[]) => {
          const tabCounts = Object.fromEntries(CLAIM_TABS.map((t) => [t, 0])) as Record<ClaimTab, number>;
          const statusCounts = Object.fromEntries(CLAIM_STATUSES.map((s) => [s, 0])) as Record<ClaimStatus, number>;
          for (const { status, n } of statuses) {
            tabCounts.all += n;
            statusCounts[status] += n;
            const t = claimTabOf(status);
            if (t) tabCounts[t] += n;
          }
          return { tabCounts, statusCounts };
        };
        return run(req, async (tx) => {
          if (!q) {
            const rows = rowsOf<ListRow>(
              await tx.execute(sql`select ${SUMMARY}, ${PROGRESS} from app.claim c where ${base} ${inTab}
                order by ${order} limit ${limit} offset ${offset}`),
            );
            const counts = countsOf(
              rowsOf<{ status: ClaimStatus; n: number }>(
                await tx.execute(sql`select c.status::text as status, count(*)::int as n from app.claim c
                  where ${base} group by c.status`),
              ),
            );
            return { items: rows.map(listOut), total: counts.tabCounts[tab], ...counts };
          }
          // 이름 검색은 초성·부분을 지원하는 shared 규칙이라 SQL 로 옮길 수 없다(고객 검색과 같은 방식):
          // 조건에 맞는 id·이름·상태만 정렬해 읽고 거른 뒤 그 페이지 행만 가져온다
          const light = rowsOf<{ id: string; name: string; status: ClaimStatus }>(
            await tx.execute(sql`select c.id, c.insured_name as name, c.status::text as status from app.claim c
              where ${base} order by ${order}`),
          ).filter((r) => matchesName(r.name, q));
          const counts = countsOf(light.map((r) => ({ status: r.status, n: 1 })));
          const inThisTab = tab === 'all' ? light : light.filter((r) => claimTabOf(r.status) === tab);
          const ids = inThisTab.slice(offset, offset + limit).map((r) => r.id);
          const rows = ids.length
            ? rowsOf<ListRow>(
                await tx.execute(
                  sql`select ${SUMMARY}, ${PROGRESS} from app.claim c where c.id in (${sql.join(
                    ids.map((id) => sql`${id}`),
                    sql`, `,
                  )})`,
                ),
              )
            : [];
          const byId = new Map(rows.map((r) => [r.id, r]));
          // 두 조회 사이에 지워진 행은 빠진다
          const items = ids.flatMap((id) => (byId.has(id) ? [listOut(byId.get(id)!)] : []));
          return { items, total: inThisTab.length, ...counts };
        });
      },
    );

    // 급한 일(목록 위 카드): 전송 실패(최근 실패 순) 다음 곧 끝나는 서명 링크(먼저 끝나는 순). 볼 수 있는 청구만(RLS)
    app.get(
      '/claims/urgent',
      {
        preHandler: pre,
        schema: {
          operationId: 'listUrgentClaims',
          tags: ['claims'],
          response: { 200: z.object({ items: z.array(ClaimListItemOut), max: z.number().int() }) },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const rows = await run(req, async (tx) =>
          rowsOf<ListRow>(
            await tx.execute(sql`select ${SUMMARY}, ${PROGRESS} from app.claim c where ${URGENT_WHERE}
              order by (c.status in ('failed', 'partially_failed')) desc,
                (select tr.completed_at ${sql.raw(LAST_FAILED)}) desc nulls last,
                (select r.expires_at ${sql.raw(OPEN_LINK)} order by r.expires_at desc limit 1), c.id
              limit ${URGENT_MAX}`),
          ),
        );
        return { items: rows.map(listOut), max: URGENT_MAX };
      },
    );

    // 청구내역 엑셀(A05): 가린 표만 내린다(피보험자 이름 가운데 가림, 메모 없음). 평문 내보내기는 두지 않는다.
    // 브라우저는 이 표를 CSV 로 바꿔 내려받는다. 내보낸 사실(건수)을 감사에 남긴다
    app.get(
      '/claims/export',
      {
        preHandler: pre,
        schema: {
          operationId: 'exportClaims',
          tags: ['claims'],
          querystring: z.object({ tab: z.enum(CLAIM_TABS).default('all') }),
          response: { 200: z.object({ rows: z.array(z.array(z.union([z.string(), z.number()]))) }) },
        },
      },
      async (req) => {
        permit(req, 'claim.export', now());
        const { tab } = req.query;
        return run(req, async (tx) => {
          const list = await claimRecords(
            tx,
            sql`c.deleted_at is null ${
              tab === 'all'
                ? sql``
                : sql`and c.status::text in (${sql.join(
                    claimTabStatuses(tab).map((s) => sql`${s}`),
                    sql`, `,
                  )})`
            }`,
            EXPORT_MAX,
          );
          await audit(tx, req, {
            tenantId: req.tenant!.tenantId,
            actorId: req.auth!.sub,
            action: 'export',
            entityType: 'claim',
            meta: { method: 'masked_csv', outcome: String(list.length) },
          });
          return { rows: claimExportRows(list, { masked: true }) };
        });
      },
    );

    // 일괄 전송 점검(A08): 고른 청구 중 보낼 수 있는 것·다시 보낼 것·못 보내는 이유. 실제 전송은 각 청구 화면에서 한다
    app.post(
      '/claims/bulk-check',
      {
        preHandler: pre,
        schema: {
          operationId: 'checkClaimsBulkSend',
          tags: ['claims'],
          body: z.object({ ids: z.array(z.uuid()).min(1).max(100) }),
          response: {
            200: z.object({
              send: z.array(BulkItem),
              retry: z.array(BulkItem),
              skipped: z.array(BulkItem.extend({ reason: z.enum(CLAIM_BULK_SKIP_REASONS) })),
              targetCount: z.number().int(),
              max: z.number().int(),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const ids = [...new Set(req.body.ids)];
        const found = await run(req, (tx) =>
          claimRecords(
            tx,
            sql`c.id in (${sql.join(
              ids.map((i) => sql`${i}`),
              sql`, `,
            )})`,
            ids.length,
          ),
        );
        const byId = new Map(found.map((c) => [c.id, c]));
        // 고른 순서를 지킨다. 안 보이는(남의·없는) 청구는 빼고 알리지 않는다
        const selected = ids.flatMap((i) => (byId.has(i) ? [byId.get(i)!] : []));
        const viewer = { tenantId: req.tenant!.tenantId, userId: req.auth!.sub, role: req.tenant!.role };
        const plan = planBulkSend(viewer, selected);
        const item = (c: ClaimRecord) => ({
          id: c.id,
          claimNo: c.claimNo,
          insuredName: c.insuredName,
          status: c.status,
          targetCount: c.targets.filter((t) => t.status !== 'canceled').length,
        });
        return {
          send: plan.send.map(item),
          retry: plan.retry.map(item),
          skipped: plan.skipped.map((s) => ({ ...item(s.claim), reason: s.reason })),
          targetCount: plan.targetCount,
          max: CLAIM_BULK_MAX,
        };
      },
    );

    app.get(
      '/claims/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'getClaim',
          tags: ['claims'],
          params: z.object({ id: z.uuid() }),
          response: { 200: ClaimOut },
        },
      },
      async (req) => {
        permit(req, 'claim.read', now());
        const c = await run(req, (tx) => loadClaim(tx, req.params.id));
        if (!c) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
        return c;
      },
    );

    app.post(
      '/claims',
      {
        preHandler: pre,
        schema: {
          operationId: 'createClaim',
          tags: ['claims'],
          body: ContentIn.extend({
            line: z.enum(LINES),
            templateVersion: z.number().int().positive().optional(),
            ownerUserId: z.uuid().optional(),
          }),
          response: { 201: ClaimOut },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const b = req.body;
        // 민감 값 암호화는 업무 트랜잭션 밖에서 한다(키 대여): 양식을 먼저 읽어 검증·분리한다
        const { t, minor } = await run(req, async (tx) => ({
          t: await latestTemplate(tx, b.line),
          minor: await insuredIsMinor(tx, b, new Date(now()).toISOString()),
        }));
        if (b.templateVersion !== undefined && b.templateVersion !== t.version) throw templateChanged();
        const { plain: values, sensitive } = checkValues(t.schema, b.values, {
          accident_type: b.accidentType ?? null,
          insured_is_minor: minor,
        });
        const server = await serverValues(req, b, sensitive);
        const c = await run(req, async (tx) => {
          if ((await lockPublishedTemplate(tx, b.line)).id !== t.id) throw templateChanged();
          const owner = b.ownerUserId ?? req.auth!.sub;
          const enc = await prepareValuesEnc(tx, req, owner, b, server);
          const id = rowsOf<{ id: string }>(
            await tx.execute(sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode,
                insured_customer_id, insured_name, accident_type, accident_date, values ${enc?.column ?? sql``})
              values (${req.tenant!.tenantId}, ${owner}, ${req.auth!.sub}, ${b.line}::app.insurance_line, ${t.id},
                ${b.signMode}, ${b.insuredCustomerId ?? null}, ${b.insuredName}, ${b.accidentType ?? null}, ${b.accidentDate ?? null}::date,
                ${JSON.stringify(values)}::jsonb ${enc?.value ?? sql``})
              returning id`),
          )[0]!.id;
          return (await loadClaim(tx, id))!;
        });
        return reply.status(201).send(c);
      },
    );

    // 내용 수정: draft에서만(DB). signed·awaiting_signature 청구를 고치려면 revertToDraft — 서명은 무효 표시, 열린 서명 링크는 회수(0007).
    app.patch(
      '/claims/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'updateClaim',
          tags: ['claims'],
          params: z.object({ id: z.uuid() }),
          body: ContentIn.extend({
            // 수정은 통째 교체라 생략을 '비움'으로 받지 않는다(빠뜨린 호출이 비민감 값을 모두 지우지 않게)
            values: z.record(z.string(), z.unknown()),
            version: z.number().int().positive(),
            revertToDraft: z.boolean().default(false),
            memo: z.string().max(4000).nullable().optional(),
          }),
          response: { 200: ClaimOut.extend({ effects: EffectsOut }) },
        },
      },
      async (req) => {
        permit(req, 'claim.write', now());
        const b = req.body;
        // 양식 읽기·검증·민감 값 암호화는 업무 트랜잭션 밖(키 대여). 동시 수정은 아래 version 조건이 막는다
        const { schema, minor } = await run(req, async (tx) => {
          const cur = await loadClaim(tx, req.params.id);
          if (!cur) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          return {
            schema: cur.templateSchema,
            minor: await insuredIsMinor(tx, b, new Date(now()).toISOString()),
          };
        });
        const { plain: values, sensitive } = checkValues(schema, b.values, {
          accident_type: b.accidentType ?? null,
          insured_is_minor: minor,
        });
        const server = await serverValues(req, b, sensitive);
        return run(req, async (tx) => {
          const cur = await loadClaim(tx, req.params.id);
          if (!cur) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          const insuredChanged = (cur.insuredCustomerId ?? null) !== (b.insuredCustomerId ?? null);
          // 피보험 고객이 바뀌었는데 새 민감 값을 보내지 않았으면 이전 사람의 민감 값(지급 계좌번호 등)을 지운다
          const enc =
            (await prepareValuesEnc(tx, req, cur.ownerUserId, b, server)) ??
            (insuredChanged ? claimValuesEncWrite(null, null) : null);
          // DEK 저장(키 세대 잠금) 뒤에 청구를 잠근다: 파기 잡(0018)과 같은 순서
          const effects = await trackEffects(tx, req.params.id);
          const n = rowsOf<{ id: string }>(
            await tx.execute(sql`update app.claim set
                ${b.revertToDraft ? sql`status = 'draft',` : sql``}
                template_review_required = false, sign_mode = ${b.signMode}, insured_customer_id = ${b.insuredCustomerId ?? null}, insured_name = ${b.insuredName},
                accident_type = ${b.accidentType ?? null}, accident_date = ${b.accidentDate ?? null}::date, values = ${JSON.stringify(values)}::jsonb
                ${enc?.set ?? sql``}
                ${b.memo !== undefined ? sql`, memo = ${b.memo}` : sql``}
              where id = ${req.params.id} and version = ${b.version} returning id`),
          );
          if (!n[0])
            throw new HttpError(
              cur.version !== b.version ? 409 : 403,
              cur.version !== b.version ? 'version_conflict' : 'forbidden',
              cur.version !== b.version ? '다른 곳에서 먼저 수정했습니다.' : '이 청구를 수정할 권한이 없습니다.',
            );
          // 피보험 고객이 바뀌면 이전 피보험자로 저장한 당사자 행을 지운다. 남겨 두면 새 고객의 서명 링크·문서에 이전 사람이 실린다
          if (insuredChanged)
            await tx.execute(sql`delete from app.claim_party where claim_id = ${req.params.id}
              and (role = 'insured' ${cur.insuredCustomerId ? sql`or customer_id = ${cur.insuredCustomerId}` : sql``})`);
          return { ...(await loadClaim(tx, req.params.id))!, effects: await effects() };
        });
      },
    );

    // 메모·지급액(FN-064). 서명이 덮는 내용이 아니라(0024 제외 열) 상태와 관계없이 고치고 서명은 그대로다. 규칙은 shared updateClaimNotes.
    app.put(
      '/claims/:id/notes',
      {
        preHandler: pre,
        schema: {
          operationId: 'setClaimNotes',
          tags: ['claims'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            version: z.number().int().positive(),
            // NUL은 text 열에 넣을 수 없다
            memo: z
              .string()
              .max(4000)
              .refine((x) => !x.includes('\u0000'), '메모에 쓸 수 없는 문자가 있습니다.')
              .optional(),
            paidAmountKrw: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER).nullable().optional(),
            paidAt: z
              .string()
              .regex(/^(19|20)\d{2}-\d{2}-\d{2}$/)
              .nullable()
              .optional(),
          }),
          response: { 200: ClaimOut },
        },
      },
      async (req) => {
        permit(req, 'claim.write', now());
        const { version, ...patch } = req.body;
        if (Object.values(patch).every((x) => x === undefined))
          throw new HttpError(400, 'nothing_to_write', '바꿀 값이 없습니다.');
        return run(req, async (tx) => {
          const cur = await loadClaim(tx, req.params.id);
          if (!cur) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          if (cur.version !== version) throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다.');
          const r = updateClaimNotes({ ...cur, memo: cur.memo ?? '', deletedAt: null }, patch, cur.updatedAt);
          if (!r.ok)
            throw r.errors.includes('paid_before_sent')
              ? new HttpError(409, 'paid_before_sent', '지급액은 청구를 보낸 뒤에 적을 수 있습니다.')
              : new HttpError(400, 'invalid_notes', r.errors.join(', '));
          const n = rowsOf<{ id: string }>(
            await tx.execute(sql`update app.claim set memo = ${r.claim.memo || null}, paid_amount_krw = ${r.claim.paidAmountKrw}::bigint,
                paid_at = ${r.claim.paidAt}::date
              where id = ${req.params.id} and version = ${version} and deleted_at is null returning id`),
          );
          if (!n[0]) {
            // 사전 확인과 쓰기 사이에 바뀌었으면 409, 아니면 권한(RLS)
            const after = await loadClaim(tx, req.params.id);
            if (!after || after.version !== version)
              throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다.');
            throw new HttpError(403, 'forbidden', '이 청구를 수정할 권한이 없습니다.');
          }
          return (await loadClaim(tx, req.params.id))!;
        });
      },
    );

    // 대상 보험사(1~3, D-006a): 통째로 교체. 접수 팩스번호는 작성 시점 스냅숏(ref.insurer_line), 양식 배치는 그 보험사 게시본 또는 범용.
    app.put(
      '/claims/:id/targets',
      {
        preHandler: pre,
        schema: {
          operationId: 'setClaimTargets',
          tags: ['claims'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            targets: z
              .array(z.object({ insurerId: z.number().int().positive(), isGroupInsurance: z.boolean().default(false) }))
              .min(1)
              .max(3),
          }),
          response: { 200: ClaimOut },
        },
      },
      async (req) => {
        permit(req, 'claim.write', now());
        const ids = req.body.targets.map((x) => x.insurerId);
        if (new Set(ids).size !== ids.length)
          throw new HttpError(400, 'duplicate_insurer', '같은 보험사를 두 번 넣을 수 없습니다.');
        return run(req, async (tx) => {
          const cur = await loadClaim(tx, req.params.id);
          if (!cur) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          type Row = {
            seq: number;
            insurerId: number;
            formLayoutId: string | null;
            faxNumber: string | null;
            isGroupInsurance: boolean;
          };
          const want = rowsOf<Row>(
            await tx.execute(
              sql`${sql.join(
                req.body.targets.map(
                  (t, i) => sql`select ${i + 1}::int as seq, ${t.insurerId}::int as "insurerId",
                  (select l.id::text from ref.claim_form_layout l where l.template_id = ${cur.templateId} and l.status = 'published'
                     and (l.insurer_id = ${t.insurerId} or l.insurer_id is null) order by l.insurer_id nulls last, l.version desc limit 1) as "formLayoutId",
                  (select il.claim_fax_number from ref.insurer_line il where il.insurer_id = ${t.insurerId} and il.line = ${cur.line}::app.insurance_line) as "faxNumber",
                  ${t.isGroupInsurance}::boolean as "isGroupInsurance"`,
                ),
                sql` union all `,
              )} order by seq`,
            ),
          );
          const have = rowsOf<Row>(
            await tx.execute(sql`select seq::int as seq, insurer_id::int as "insurerId", form_layout_id::text as "formLayoutId",
                fax_number_snapshot as "faxNumber", is_group_insurance as "isGroupInsurance"
              from app.claim_target where claim_id = ${req.params.id} order by seq`),
          );
          // 같은 대상(순번·보험사·양식·팩스 스냅숏·단체 여부)이면 지우고 다시 넣지 않는다: 행 삭제·추가는 DB(0024)가 서명 대상 변경으로 보고
          // 서명을 무효화한다(D-054). draft가 아니거나 쓸 권한(owner_writable)이 없으면 그대로 교체를 시도해 기존 응답(409 claim_locked·403)을 받는다.
          if (cur.status === 'draft' && JSON.stringify(want) === JSON.stringify(have)) {
            const writable = rowsOf<{ ok: boolean }>(
              await tx.execute(
                sql`select app.owner_writable(owner_user_id) as ok from app.claim where id = ${req.params.id}`,
              ),
            )[0]?.ok;
            // 처음 읽은 cur 가 아니라 지금 값을 돌려준다(그사이 다른 요청이 같은 대상으로 바꿨으면 cur 는 옛 목록)
            if (writable) return (await loadClaim(tx, req.params.id))!;
          }
          await tx.execute(sql`delete from app.claim_target where claim_id = ${req.params.id}`);
          for (const w of want) {
            await tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id, form_layout_id, fax_number_snapshot, is_group_insurance)
              values (${req.tenant!.tenantId}, ${req.params.id}, ${w.seq}, ${w.insurerId}, ${w.formLayoutId}::uuid, ${w.faxNumber}, ${w.isGroupInsurance})`);
          }
          return (await loadClaim(tx, req.params.id))!;
        });
      },
    );

    // 상태 전이. 전이 표·crypto 전용 전이(document_ready)·문서 완비는 DB가 강제한다. 전송 시작은 claim.send(MFA 필요).
    app.post(
      '/claims/:id/status',
      {
        preHandler: pre,
        schema: {
          operationId: 'transitionClaim',
          tags: ['claims'],
          params: z.object({ id: z.uuid() }),
          body: z.object({
            to: z.enum(['draft', 'awaiting_signature', 'signed', 'sending', 'canceled']),
            version: z.number().int().positive(),
          }),
          response: { 200: ClaimOut },
        },
      },
      async (req) => {
        permit(req, req.body.to === 'sending' ? 'claim.send' : 'claim.write', now());
        return run(req, async (tx) => {
          const cur = await loadClaim(tx, req.params.id);
          if (!cur) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          let version = req.body.version;
          if (req.body.to === 'signed' && ['draft', 'awaiting_signature'].includes(cur.status)) {
            const lock = rowsOf<{ version: number }>(
              await tx.execute(sql`select version from app.claim where id=${cur.id} for no key update`),
            )[0];
            if (!lock) throw new HttpError(403, 'forbidden', '상태를 바꿀 수 없습니다.');
            if (lock.version !== version)
              throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다.');
            const roles = await requireSignatures(tx, cur.id, new Date(now()).toISOString());
            if (!roles.length && cur.signMode === 'untact') {
              // 예전 비대면 초안도 가짜 서명이나 서명 일치 증명 없이 문서를 준비한다.
              version = rowsOf<{ version: number }>(
                await tx.execute(sql`update app.claim set status='draft',sign_mode='in_person'
                where id=${cur.id} returning version`),
              )[0]!.version;
            }
          }
          const n = rowsOf<{ id: string }>(
            await tx.execute(sql`update app.claim set status = ${req.body.to}::app.claim_status
                                  where id = ${req.params.id} and version = ${version} returning id`),
          );
          if (!n[0])
            throw new HttpError(
              cur.version !== req.body.version ? 409 : 403,
              cur.version !== req.body.version ? 'version_conflict' : 'forbidden',
              '상태를 바꿀 수 없습니다.',
            );
          return (await loadClaim(tx, req.params.id))!;
        });
      },
    );

    // 재청구(A03): 청구 완료(sent·partially_failed) 원본을 복제한 새 draft. 서명·첨부·문서는 새로 받는다.
    app.post(
      '/claims/:id/reclaim',
      {
        preHandler: pre,
        schema: {
          operationId: 'reclaimClaim',
          tags: ['claims'],
          params: z.object({ id: z.uuid() }),
          response: { 201: ClaimOut },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.write', now());
        const c = await run(req, async (tx) => {
          const o = await loadClaim(tx, req.params.id);
          if (!o) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
          if (!RECLAIMABLE_STATUSES.includes(o.status))
            throw new HttpError(409, 'not_reclaimable', '청구 완료된 건만 재청구할 수 있습니다.');
          // 멱등(I-2): 원본 단위로 직렬화한 뒤, 같은 원본에서 열린 재청구가 있으면 새로 만들지 않고 그것을 돌려준다
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtextextended(${`claim_reclaim:${o.id.toLowerCase()}`}, 0))`,
          );
          const open = rowsOf<{ id: string }>(
            await tx.execute(sql`select id from app.claim
              where reclaim_of_id = ${o.id} and deleted_at is null
                and status = any(${sql.raw(`array[${OPEN_RECLAIM_STATUSES.map((s) => `'${s}'`).join(',')}]`)}::app.claim_status[])`),
          )[0];
          if (open) return (await loadClaim(tx, open.id))!;
          const template = await lockPublishedTemplate(tx, o.line);
          let values = o.values;
          if (template.id !== o.templateId) {
            const parsed = parseTemplate(template.schema, { lines: 'any' });
            if (!parsed.ok) throw new HttpError(500, 'template_broken', '청구 양식 정의가 올바르지 않습니다.');
            // 사라졌거나 형식이 달라진 값과 새로 민감해진 값은 복제하지 않는다. 누락은 내용 수정에서 검토한다.
            const checked = validateValues(parsed.template, values, {
              context: { accident_type: o.accidentType, insured_is_minor: o.values.guardian_mode != null },
            });
            values = splitBySensitivity(parsed.template, checked.values).plain;
          }
          const id = rowsOf<{ id: string }>(
            await tx.execute(sql`insert into app.claim (tenant_id, owner_user_id, created_by_user_id, line, template_id, sign_mode, source,
                reclaim_of_id, insured_customer_id, insured_name, accident_type, accident_date, values)
              select tenant_id, owner_user_id, ${req.auth!.sub}, line, ${template.id}, sign_mode, 'reclaim', id, insured_customer_id,
                insured_name, accident_type, accident_date, ${JSON.stringify(values)}::jsonb from app.claim where id = ${o.id}
                 and status = any(${sql.raw(`array[${RECLAIMABLE_STATUSES.map((s) => `'${s}'`).join(',')}]`)}::app.claim_status[])
              returning id`),
          )[0]?.id;
          // 위 확인과 복사 사이에 원본이 다시 전송(sending)되면 복사하지 않는다 — 전송 중인 청구의 사본을 또 보낼 수 있다
          if (!id) throw new HttpError(409, 'not_reclaimable', '청구 완료된 건만 재청구할 수 있습니다.');
          await tx.execute(sql`insert into app.claim_target (tenant_id, claim_id, seq, insurer_id, form_layout_id, fax_number_snapshot, is_group_insurance)
            select a.tenant_id, ${id}, a.seq, a.insurer_id,
              (select l.id from ref.claim_form_layout l where l.template_id=${template.id} and l.status='published'
               and (l.insurer_id=a.insurer_id or l.insurer_id is null) order by l.insurer_id nulls last,l.version desc limit 1),
              (select il.claim_fax_number from ref.insurer_line il where il.insurer_id=a.insurer_id and il.line=${o.line}::app.insurance_line),
              a.is_group_insurance from app.claim_target a where a.claim_id = ${o.id}`);
          return (await loadClaim(tx, id))!;
        });
        return reply.status(201).send(c);
      },
    );

    app.delete(
      '/claims/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'deleteClaim',
          tags: ['claims'],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'claim.delete', now());
        const n = await run(req, async (tx) => {
          const r = rowsOf<{ id: string }>(
            await tx.execute(
              sql`update app.claim set deleted_at = now() where id = ${req.params.id} and deleted_at is null returning id`,
            ),
          );
          if (r[0]) {
            // 삭제한 청구의 서명 링크로 고객이 들어오지 못하게 같은 트랜잭션에서 회수한다
            await tx.execute(
              sql`update app.signature_request set status = 'revoked' where claim_id = ${r[0].id} and status in ('pending', 'opened')`,
            );
            await audit(tx, req, {
              action: 'delete',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'claim',
              entityId: r[0].id,
            });
          }
          return r.length;
        });
        if (n !== 1) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
        return reply.status(204).send(null);
      },
    );
  };
}

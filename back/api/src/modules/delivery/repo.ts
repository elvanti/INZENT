// SQL만(0020 claim_transmission). tx를 첫 인자로 받고 PG 오류는 매핑하지 않는다(매핑은 service의 트랜잭션 경계).
// 규칙(전이 표·문서·증빙 파일·상태 집계)의 최종 강제는 DB 트리거다.
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../../db.js';
import type { DeliveryChannelCode } from '../../adapters/delivery/index.js';

export interface TransmissionRow {
  id: string;
  claimTargetId: string;
  channel: DeliveryChannelCode;
  requestNo: string;
  status: 'queued' | 'sending' | 'delivered' | 'failed' | 'canceled';
  attempt: number;
  receiverNumber: string | null;
  note: string | null;
  evidenceFileId: string | null;
  /** 팩스 업체 결과 코드(popbill_fax, 결과 확인 뒤) */
  vendorResultCode: number | null;
  recordedAt: string;
}
const COLS =
  sql.raw(`x.id, x.claim_target_id as "claimTargetId", x.channel::text as channel, x.request_no as "requestNo",
  x.status::text as status, x.attempt::int as attempt, x.receiver_number as "receiverNumber", x.result_note as note,
  x.evidence_file_id as "evidenceFileId", x.vendor_result_code as "vendorResultCode", coalesce(x.completed_at, x.created_at)::text as "recordedAt"`);

export interface TargetRow {
  id: string;
  claimId: string;
  status: string;
  claimStatus: string;
  /** 청구 때 고정한 보험사 접수 팩스(숫자만) */
  faxNumber: string | null;
}
/** 대상 + 청구 상태(RLS: 담당자 가시성 밖이면 없다) */
export async function targetOf(tx: Tx, targetId: string): Promise<TargetRow | undefined> {
  return rowsOf<TargetRow>(
    await tx.execute(sql`select t.id, t.claim_id as "claimId", t.status::text as status, c.status::text as "claimStatus", t.fax_number_snapshot as "faxNumber"
                           from app.claim_target t join app.claim c on c.id = t.claim_id
                          where t.id = ${targetId} and c.deleted_at is null`),
  )[0];
}

/** 같은 (테넌트, requestNo)를 트랜잭션 끝까지 직렬화(advisory, 키 문자열은 테스트가 탐침으로 확인한다) */
export async function lockRequest(tx: Tx, tenantId: string, requestNo: string): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${'bz:delivery-req:' + tenantId + ':' + requestNo}, 0))`,
  );
}

export async function findByRequestNo(tx: Tx, requestNo: string): Promise<TransmissionRow | undefined> {
  return rowsOf<TransmissionRow>(
    await tx.execute(sql`select ${COLS} from app.claim_transmission x where x.request_no = ${requestNo}`),
  )[0];
}

/** 대상의 살아 있는 fax_bundle 문서 */
export async function liveDocument(tx: Tx, targetId: string): Promise<string | undefined> {
  return rowsOf<{ id: string }>(
    await tx.execute(sql`select d.id from app.claim_document d where d.claim_target_id = ${targetId} and d.kind = 'fax_bundle'
                            and d.superseded_by is null and d.invalidated_at is null`),
  )[0]?.id;
}

/** 대상의 살아 있는 fax_bundle 과 그 평문 PDF 해시(hex). 팩스로 넘길 PDF 가 생성본과 같은지 서버가 확인한다 */
export async function liveDocumentHash(tx: Tx, targetId: string): Promise<{ id: string; sha256: string } | undefined> {
  return rowsOf<{ id: string; sha256: string }>(
    await tx.execute(sql`select d.id, encode(d.pdf_sha256, 'hex') as sha256 from app.claim_document d
                          where d.claim_target_id = ${targetId} and d.kind = 'fax_bundle'
                            and d.superseded_by is null and d.invalidated_at is null`),
  )[0];
}

export interface NewTransmission {
  tenantId: string;
  userId: string;
  targetId: string;
  documentId: string;
  channel: DeliveryChannelCode;
  requestNo: string;
  receiverNumber: string | null;
  note: string | null;
  evidenceFileId: string | null;
  /** popbill_fax: 전송을 맡긴 팝빌 계정(결과 확인이 같은 계정으로 묻는다) */
  vendorAccount?: { corpNum: string; testMode: boolean };
}
/** queued로 만든다(대상도 queued로 따라간다). 같은 requestNo가 이미 있으면(동시 요청 포함) undefined */
export async function insertQueued(tx: Tx, n: NewTransmission): Promise<string | undefined> {
  return rowsOf<{ id: string }>(
    await tx.execute(sql`insert into app.claim_transmission (tenant_id, claim_target_id, claim_document_id, channel, request_no,
                           receiver_number, result_note, evidence_file_id, recorded_by_user_id, vendor_corp_num, vendor_test_mode)
                         values (${n.tenantId}, ${n.targetId}, ${n.documentId}, ${n.channel}::app.delivery_channel, ${n.requestNo},
                           ${n.receiverNumber}, ${n.note}, ${n.evidenceFileId}, ${n.userId}, ${n.vendorAccount?.corpNum ?? null}, ${n.vendorAccount?.testMode ?? null})
                         on conflict (tenant_id, request_no) do nothing returning id`),
  )[0]?.id;
}

/** 전송 기록을 잠그고 지금 상태(업체 응답 뒤 기록 전에 결과 확인 작업이 먼저 정리했을 수 있다) */
export async function lockStatus(tx: Tx, id: string): Promise<TransmissionRow['status']> {
  return rowsOf<{ status: TransmissionRow['status'] }>(
    await tx.execute(sql`select status::text as status from app.claim_transmission where id = ${id} for no key update`),
  )[0]!.status;
}

export async function setStatus(tx: Tx, id: string, status: TransmissionRow['status']): Promise<void> {
  await tx.execute(sql`update app.claim_transmission set status = ${status}::app.delivery_status where id = ${id}`);
}

/** popbill_fax: 업체 접수 번호와 함께 sending */
export async function setVendorReceipt(tx: Tx, id: string, receiptNo: string): Promise<void> {
  await tx.execute(
    sql`update app.claim_transmission set vendor_receipt_no = ${receiptNo}, status = 'sending' where id = ${id}`,
  );
}

export async function load(tx: Tx, id: string): Promise<TransmissionRow> {
  return rowsOf<TransmissionRow>(
    await tx.execute(sql`select ${COLS} from app.claim_transmission x where x.id = ${id}`),
  )[0]!;
}

/** 기록 후 대상·청구 상태(DB 트리거가 집계한 값) */
export async function statusesAfter(tx: Tx, targetId: string): Promise<{ targetStatus: string; claimStatus: string }> {
  return rowsOf<{ targetStatus: string; claimStatus: string }>(
    await tx.execute(sql`select t.status::text as "targetStatus", c.status::text as "claimStatus"
                           from app.claim_target t join app.claim c on c.id = t.claim_id where t.id = ${targetId}`),
  )[0]!;
}

export async function claimStatus(tx: Tx, claimId: string): Promise<string | undefined> {
  return rowsOf<{ s: string }>(
    await tx.execute(sql`select status::text as s from app.claim where id = ${claimId} and deleted_at is null`),
  )[0]?.s;
}

export async function targetsOf(tx: Tx, claimId: string) {
  return rowsOf<{
    claimTargetId: string;
    seq: number;
    insurerId: number;
    status: string;
    documentFileId: string | null;
  }>(
    await tx.execute(sql`select t.id as "claimTargetId", t.seq::int as seq, t.insurer_id::int as "insurerId", t.status::text as status,
                                (select d.file_id from app.claim_document d where d.claim_target_id = t.id and d.kind = 'fax_bundle'
                                    and d.superseded_by is null and d.invalidated_at is null) as "documentFileId"
                           from app.claim_target t where t.claim_id = ${claimId} order by t.seq`),
  );
}

export async function transmissionsOf(tx: Tx, claimId: string): Promise<TransmissionRow[]> {
  return rowsOf<TransmissionRow>(
    await tx.execute(sql`select ${COLS} from app.claim_transmission x join app.claim_target t on t.id = x.claim_target_id
                          where t.claim_id = ${claimId} order by t.seq, x.attempt`),
  );
}

/** 조직 팩스 설정(0048). 감싼 비밀 키는 업체를 만들 때만 쓰고 응답에 싣지 않는다 */
export interface FaxSettingRow {
  linkId: string;
  secretSealed: Uint8Array;
  corpNum: string;
  senderNumber: string;
  testMode: boolean;
  updatedAt: string;
}
export async function faxSettingOf(tx: Tx): Promise<FaxSettingRow | undefined> {
  // bytea: pg 는 Buffer, PGlite 는 Uint8Array(둘 다 Uint8Array)
  return rowsOf<FaxSettingRow>(
    await tx.execute(sql`select link_id as "linkId", secret_sealed as "secretSealed", corp_num as "corpNum",
                                sender_number as "senderNumber", test_mode as "testMode", updated_at::text as "updatedAt"
                           from app.tenant_fax_setting`),
  )[0];
}

export async function upsertFaxSetting(
  tx: Tx,
  s: {
    tenantId: string;
    userId: string;
    linkId: string;
    secretSealed: Uint8Array | null;
    corpNum: string;
    senderNumber: string;
    testMode: boolean;
  },
): Promise<boolean> {
  // 비밀 키를 안 보내면(null) 저장된 값을 그대로 둔다. 처음 저장인데 없으면 0행 → 호출부가 거절
  const r = await tx.execute(
    s.secretSealed
      ? sql`insert into app.tenant_fax_setting (tenant_id, link_id, secret_sealed, corp_num, sender_number, test_mode, updated_by_user_id)
            values (${s.tenantId}, ${s.linkId}, ${Buffer.from(s.secretSealed)}::bytea, ${s.corpNum}, ${s.senderNumber}, ${s.testMode}, ${s.userId})
            on conflict (tenant_id) do update set link_id = excluded.link_id, secret_sealed = excluded.secret_sealed,
              corp_num = excluded.corp_num, sender_number = excluded.sender_number, test_mode = excluded.test_mode,
              updated_by_user_id = excluded.updated_by_user_id returning 1`
      : sql`update app.tenant_fax_setting set link_id = ${s.linkId}, corp_num = ${s.corpNum}, sender_number = ${s.senderNumber},
              test_mode = ${s.testMode}, updated_by_user_id = ${s.userId} returning 1`,
  );
  return rowsOf(r).length > 0;
}

export async function deleteFaxSetting(tx: Tx): Promise<boolean> {
  const r = await tx.execute(sql`delete from app.tenant_fax_setting returning 1`);
  return rowsOf(r).length > 0;
}

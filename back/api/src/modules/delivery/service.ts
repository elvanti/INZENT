// 유스케이스: 수기 결과 기록(recordDeliveryOutcome), 청구 전달 현황(대상 상태 집계).
// 트랜잭션은 요청당 한 번, 감사는 그 트랜잭션 안에서(일이 롤백되면 기록도 없다). 감사 meta는 코드값(outcome·method)만 —
// 수신처·메모·파일 id를 넣지 않는다. 멱등: 같은 requestNo + 같은 내용은 새로 만들지 않고 같은 결과(replayed), 다른 내용은 409.
// R30 이전 경로: AppError·mapPgError(core/)가 아직 없어 HttpError(http-error.ts)와 이 파일의 mapDeliveryError를 쓴다.
import type { TenantCtx } from '@inzent/db';
import { FaxRejectedError, type FaxVendor, type TenantFaxVendors } from '@inzent/server-core';
import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import { DELIVERY_CHANNELS, DeliveryInputError } from '../../adapters/delivery/index.js';
import { audit } from '../../audit.js';
import { pgCause, type DbRunner, type Tx } from '../../db.js';
import { HttpError } from '../../http-error.js';
import {
  claimStatus,
  deleteFaxSetting,
  faxSettingOf,
  findByRequestNo,
  insertQueued,
  liveDocument,
  liveDocumentHash,
  lockRequest,
  lockStatus,
  load,
  setStatus,
  setVendorReceipt,
  statusesAfter,
  targetOf,
  targetsOf,
  transmissionsOf,
  upsertFaxSetting,
  type FaxSettingRow,
  type TransmissionRow,
} from './repo.js';
import type {
  ClaimDeliveryDto,
  FaxSettingBody,
  FaxSettingDto,
  RecordOutcomeBody,
  RecordOutcomeDto,
  TransmissionDto,
} from './schemas.js';

/** 0020 규칙 거부(사용자 정의 SQLSTATE BZD01~BZD08)·권한(42501)을 도메인 오류로. 문구가 아니라 코드로 매핑한다 */
function mapDeliveryError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pgCause(e);
  switch (c.code) {
    case '42501':
      throw new HttpError(403, 'forbidden', '이 청구의 전달 결과를 기록할 권한이 없습니다.');
    case 'BZD01':
      throw new HttpError(409, 'claim_not_sending', '청구가 전송 중(sending)일 때만 전달 결과를 기록할 수 있습니다.');
    case 'BZD02':
      throw new HttpError(409, 'target_not_sendable', '이 보험사 대상은 지금 전달 결과를 기록할 수 없는 상태입니다.');
    case 'BZD03':
      throw new HttpError(404, 'not_found', '청구 대상을 찾을 수 없습니다.');
    case 'BZD04':
      throw new HttpError(409, 'documents_missing', '이 대상에 전송할 문서가 없습니다.');
    case 'BZD05':
      throw new HttpError(400, 'bad_evidence_file', '증빙 파일이 이 청구 담당자의 사용 가능한 파일이 아닙니다.');
    case 'BZD06':
    case 'BZD07':
      throw new HttpError(409, 'delivery_final', '이미 끝난 전달 기록은 바꿀 수 없습니다.');
    case 'BZD08':
      throw new HttpError(409, 'delivery_rule', '전달 기록 규칙에 맞지 않습니다.');
    case '23505':
      if ((c.message ?? '').includes('claim_transmission_open'))
        throw new HttpError(409, 'delivery_in_progress', '이 보험사 대상에 진행 중인 전달 기록이 있습니다.');
      break;
    case '23514':
      throw new HttpError(400, 'delivery_invalid', '전달 결과 값이 올바르지 않습니다.');
    case 'P0001':
      throw new HttpError(409, 'delivery_rule', '전달 기록 규칙에 맞지 않습니다.');
  }
  throw e;
}

const iso = (ts: string) => new Date(ts).toISOString();
const dto = (r: TransmissionRow): TransmissionDto => ({ ...r, recordedAt: iso(r.recordedAt) });

const faxUnavailable = () =>
  new HttpError(
    409,
    'fax_unavailable',
    '팩스 키가 등록되지 않았습니다. 개인은 본인이, 조직은 대표·관리자가 팩스(팝빌) 설정에서 등록해 주세요. 지금은 팩스 앱으로 보내고 결과를 기록할 수 있습니다.',
  );

/** 팩스로 보낼 PDF 최대 크기(팝빌은 상한을 밝히지 않는다. 청구서 묶음은 보통 수 MB) */
export const FAX_PDF_MAX_BYTES = 20 * 1024 * 1024;
const isPdf = (b: Uint8Array) => b.length > 5 && Buffer.from(b.subarray(0, 5)).toString('latin1') === '%PDF-';

export class DeliveryService {
  constructor(
    private readonly db: DbRunner,
    private readonly faxVendors?: TenantFaxVendors,
  ) {}

  /** 조직 설정으로 업체를 연다. 설정이 없으면 409, 서버 키가 바뀌어 열 수 없으면 409(설정을 다시 저장해야 한다) */
  private async vendorOf(tenantId: string, setting: FaxSettingRow | undefined): Promise<FaxVendor> {
    if (!this.faxVendors || !setting) throw faxUnavailable();
    try {
      return await this.faxVendors.open(tenantId, setting);
    } catch {
      throw new HttpError(
        409,
        'fax_setting_broken',
        '조직 팩스 설정을 읽을 수 없습니다. 관리자가 조직 화면에서 팝빌 키를 다시 저장해 주세요.',
      );
    }
  }

  /**
   * 팝빌 팩스 전송: queued 기록을 커밋한 뒤 PDF를 업체에 넘기고(저장하지 않는다) 접수 번호와 함께 sending, 거절이면 failed.
   * 업체 응답을 못 받으면(네트워크·5xx) queued 로 두고 202 — 결과 확인 작업(jobs fax:poll)이 requestNo 로 업체에 물어 정리한다.
   * 같은 requestNo 재요청은 다시 보내지 않고 지금 상태를 돌려준다.
   */
  async sendFax(
    req: FastifyRequest,
    ctx: TenantCtx,
    targetId: string,
    requestNo: string,
    pdf: Uint8Array,
  ): Promise<{ out: RecordOutcomeDto; status: 200 | 201 | 202 }> {
    if (!this.faxVendors) throw faxUnavailable();
    if (!isPdf(pdf)) throw new HttpError(400, 'pdf_required', 'PDF 파일만 보낼 수 있습니다.');

    const started = await this.db
      .tenant(ctx, async (tx) => {
        await lockRequest(tx, ctx.tenantId, requestNo);
        const target = await targetOf(tx, targetId);
        if (!target) throw new HttpError(404, 'not_found', '청구 대상을 찾을 수 없습니다.');
        const prior = await findByRequestNo(tx, requestNo);
        if (prior) {
          if (prior.claimTargetId !== targetId || prior.channel !== 'popbill_fax')
            throw new HttpError(409, 'request_no_conflict', '같은 requestNo로 다른 내용이 이미 기록되었습니다.');
          return { kind: 'replay' as const, out: await this.result(tx, prior, true) };
        }
        if (!target.faxNumber)
          throw new HttpError(
            409,
            'fax_number_missing',
            '이 보험사는 접수 팩스 번호가 없습니다. 직접 보내고 결과를 기록해 주세요.',
          );
        const setting = await faxSettingOf(tx);
        const fax = await this.vendorOf(ctx.tenantId, setting);
        const doc = await liveDocumentHash(tx, targetId);
        if (!doc) throw new HttpError(409, 'documents_missing', '이 대상에 전송할 문서가 없습니다.');
        // 생성한 청구서 묶음 그대로만 보낸다(다른 PDF를 보험사 팩스로 보내는 경로가 되지 않게)
        if (createHash('sha256').update(pdf).digest('hex') !== doc.sha256)
          throw new HttpError(
            409,
            'pdf_mismatch',
            '보낼 PDF가 이 보험사용으로 만든 청구서와 다릅니다. 화면을 새로 고친 뒤 다시 보내 주세요.',
          );
        const id = await insertQueued(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          targetId,
          documentId: doc.id,
          channel: 'popbill_fax',
          requestNo,
          receiverNumber: target.faxNumber,
          note: null,
          evidenceFileId: null,
          vendorAccount: { corpNum: setting!.corpNum, testMode: setting!.testMode },
        });
        if (!id) throw new HttpError(409, 'request_no_conflict', '이미 사용된 requestNo입니다.');
        await audit(tx, req, {
          action: 'delivery_record',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'claim_transmission',
          entityId: id,
          meta: { outcome: 'queued', method: 'popbill_fax' },
        });
        return { kind: 'new' as const, id, receiver: target.faxNumber, fax };
      })
      .catch(mapDeliveryError);
    if (started.kind === 'replay') return { out: started.out, status: 200 };

    let next: { receiptNo: string } | { rejected: FaxRejectedError } | null;
    try {
      next = await started.fax.send({ pdf, fileName: `claim-${requestNo}.pdf`, receiver: started.receiver, requestNo });
    } catch (e) {
      if (e instanceof FaxRejectedError) next = { rejected: e };
      else {
        // 접수됐는지 모른다: queued 로 두고 결과 확인 작업에 맡긴다(오류 내용에 PDF·번호가 섞이지 않게 이름만 남긴다)
        req.log.warn({ err: { name: (e as Error)?.name } }, 'fax vendor send failed (outcome unknown)');
        next = null;
      }
    }
    const out = await this.db
      .tenant(ctx, async (tx) => {
        // 업체 응답을 기다리는 동안 결과 확인 작업이 먼저 접수·종결했으면 그 결과를 그대로 돌려준다(이미 끝난 기록을 바꾸려다 409 가 나지 않게)
        const now = await lockStatus(tx, started.id);
        if (now === 'queued') {
          if (next && 'receiptNo' in next) await setVendorReceipt(tx, started.id, next.receiptNo);
          else if (next) await setStatus(tx, started.id, 'failed');
        }
        return this.result(tx, await load(tx, started.id), false);
      })
      .catch(mapDeliveryError);
    if (next && 'rejected' in next)
      throw new HttpError(
        422,
        'fax_rejected',
        `팩스 업체가 접수를 거절했습니다(${next.rejected.code}). 다시 보내거나 직접 보내고 결과를 기록해 주세요.`,
      );
    return { out, status: next ? 201 : 202 };
  }

  /** 수기 결과 기록: queued → sending → delivered|failed를 한 트랜잭션에서(대상·청구 상태는 DB 트리거가 따라 움직인다) */
  async recordOutcome(
    req: FastifyRequest,
    ctx: TenantCtx,
    targetId: string,
    b: RecordOutcomeBody,
  ): Promise<{ out: RecordOutcomeDto; created: boolean }> {
    const channel = DELIVERY_CHANNELS[b.channel];
    let receiver: string | null;
    try {
      receiver = channel.normalizeReceiver(b.receiverNumber);
    } catch (e) {
      if (e instanceof DeliveryInputError)
        throw new HttpError(400, 'receiver_invalid', '보낸 곳 번호 형식이 올바르지 않습니다.');
      throw e;
    }
    const note = b.note?.trim() || null;
    const evidence = b.evidenceFileId ?? null;
    const same = (r: TransmissionRow, target: string) =>
      r.claimTargetId === target &&
      r.channel === b.channel &&
      r.status === b.outcome &&
      r.receiverNumber === receiver &&
      r.note === note &&
      r.evidenceFileId === evidence;

    return this.db
      .tenant(ctx, async (tx) => {
        // 같은 requestNo의 동시 요청을 줄 세운다(뒤 요청이 앞 요청의 커밋을 본 뒤 재생). guard가 ON CONFLICT보다 먼저 돌아 잠금 없이는 409가 난다
        await lockRequest(tx, ctx.tenantId, b.requestNo);
        const replay = async (r: TransmissionRow) => {
          if (!same(r, targetId))
            throw new HttpError(409, 'request_no_conflict', '같은 requestNo로 다른 내용이 이미 기록되었습니다.');
          return { out: await this.result(tx, r, true), created: false };
        };
        const target = await targetOf(tx, targetId);
        if (!target) throw new HttpError(404, 'not_found', '청구 대상을 찾을 수 없습니다.');
        const prior = await findByRequestNo(tx, b.requestNo);
        if (prior) return replay(prior);

        const documentId = await liveDocument(tx, targetId);
        if (!documentId) throw new HttpError(409, 'documents_missing', '이 대상에 전송할 문서가 없습니다.');
        const id = await insertQueued(tx, {
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          targetId,
          documentId,
          channel: b.channel,
          requestNo: b.requestNo,
          receiverNumber: receiver,
          note,
          evidenceFileId: evidence,
        });
        if (!id) {
          // 동시에 같은 키가 먼저 커밋됐거나, 보이지 않는 다른 청구의 키다
          const raced = await findByRequestNo(tx, b.requestNo);
          if (raced) return replay(raced);
          throw new HttpError(409, 'request_no_conflict', '이미 사용된 requestNo입니다.');
        }
        await setStatus(tx, id, 'sending');
        await setStatus(tx, id, b.outcome);
        await audit(tx, req, {
          action: 'delivery_record',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'claim_transmission',
          entityId: id,
          meta: { outcome: b.outcome, method: b.channel },
        });
        return { out: await this.result(tx, await load(tx, id), false), created: true };
      })
      .catch(mapDeliveryError);
  }

  private async result(tx: Tx, r: TransmissionRow, replayed: boolean): Promise<RecordOutcomeDto> {
    const s = await statusesAfter(tx, r.claimTargetId);
    return {
      transmission: dto(r),
      replayed,
      targetStatus: s.targetStatus as RecordOutcomeDto['targetStatus'],
      claimStatus: s.claimStatus as RecordOutcomeDto['claimStatus'],
    };
  }

  /** 청구의 대상별 상태·전달 기록 + 대상 상태 집계 */
  async claimDelivery(ctx: TenantCtx, claimId: string): Promise<ClaimDeliveryDto> {
    return this.db
      .tenant(ctx, async (tx) => {
        const cs = await claimStatus(tx, claimId);
        if (!cs) throw new HttpError(404, 'not_found', '청구를 찾을 수 없습니다.');
        const [targets, tx2] = [await targetsOf(tx, claimId), await transmissionsOf(tx, claimId)];
        const count = (...s: string[]) => targets.filter((t) => s.includes(t.status)).length;
        return {
          claimId,
          claimStatus: cs as ClaimDeliveryDto['claimStatus'],
          faxAutoSend: this.faxVendors !== undefined && (await faxSettingOf(tx)) !== undefined,
          summary: {
            total: targets.length,
            delivered: count('delivered'),
            failed: count('failed'),
            canceled: count('canceled'),
            inProgress: count('pending', 'document_ready', 'queued', 'sending'),
          },
          targets: targets.map((t) => ({
            ...t,
            status: t.status as ClaimDeliveryDto['targets'][number]['status'],
            transmissions: tx2.filter((x) => x.claimTargetId === t.claimTargetId).map(dto),
          })),
        };
      })
      .catch(mapDeliveryError);
  }

  /** 조직 팩스 설정(비밀 키 없이) */
  async faxSetting(ctx: TenantCtx): Promise<FaxSettingDto> {
    const row = await this.db.tenant(ctx, (tx) => faxSettingOf(tx));
    return {
      available: this.faxVendors !== undefined,
      configured: row !== undefined,
      linkId: row?.linkId ?? null,
      corpNum: row?.corpNum ?? null,
      senderNumber: row?.senderNumber ?? null,
      testMode: row?.testMode ?? false,
      updatedAt: row ? iso(row.updatedAt) : null,
    };
  }

  /**
   * 저장 전에 팝빌 토큰을 받아 키가 맞는지 확인한다(틀린 키를 저장해 두고 전송 때 실패하지 않게).
   * 비밀 키를 비우면 저장된 키로 확인하고 그대로 둔다. 키 평문은 확인·감싸기에만 쓰고 남기지 않는다.
   */
  async saveFaxSetting(req: FastifyRequest, ctx: TenantCtx, b: FaxSettingBody): Promise<FaxSettingDto> {
    const vendors = this.faxVendors;
    if (!vendors) throw new HttpError(409, 'fax_unavailable', '이 서버는 팩스 자동 전송을 쓰지 않습니다.');
    let secretKey = b.secretKey || null;
    if (!secretKey) {
      const prior = await this.db.tenant(ctx, (tx) => faxSettingOf(tx));
      if (!prior) throw new HttpError(400, 'secret_key_required', '처음 저장할 때는 비밀 키가 필요합니다.');
      secretKey = await vendors.unseal(prior.secretSealed).catch(() => {
        throw new HttpError(
          409,
          'fax_setting_broken',
          '저장된 비밀 키를 읽을 수 없습니다. 비밀 키를 다시 입력해 주세요.',
        );
      });
    }
    try {
      await vendors
        .unsaved({ linkId: b.linkId, secretKey, corpNum: b.corpNum, senderNumber: b.senderNumber, test: b.testMode })
        .verify();
    } catch (e) {
      if (e instanceof FaxRejectedError)
        throw new HttpError(
          422,
          'fax_setting_rejected',
          `팝빌이 이 연동 정보를 받지 않았습니다(${e.code}). 연동 아이디·비밀 키·사업자번호·테스트 환경 여부를 확인해 주세요.`,
        );
      req.log.warn({ err: { name: (e as Error)?.name } }, 'fax setting verify failed');
      throw new HttpError(502, 'fax_vendor_unreachable', '팝빌에 연결하지 못했습니다. 잠시 뒤 다시 저장해 주세요.');
    }
    const sealed = b.secretKey ? await vendors.seal(b.secretKey) : null;
    await this.db
      .tenant(ctx, async (tx) => {
        const ok = await upsertFaxSetting(tx, {
          ...b,
          tenantId: ctx.tenantId,
          userId: ctx.userId,
          secretSealed: sealed,
        });
        if (!ok) throw new HttpError(400, 'secret_key_required', '처음 저장할 때는 비밀 키가 필요합니다.');
        await audit(tx, req, {
          action: 'fax_setting',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'tenant',
          entityId: ctx.tenantId,
          meta: { outcome: 'saved' },
        });
      })
      .catch(mapFaxSettingError);
    vendors.forget(ctx.tenantId);
    return this.faxSetting(ctx);
  }

  async deleteFaxSetting(req: FastifyRequest, ctx: TenantCtx): Promise<void> {
    await this.db
      .tenant(ctx, async (tx) => {
        if (!(await deleteFaxSetting(tx))) return;
        await audit(tx, req, {
          action: 'fax_setting',
          tenantId: ctx.tenantId,
          actorId: ctx.userId,
          entityType: 'tenant',
          entityId: ctx.tenantId,
          meta: { outcome: 'deleted' },
        });
      })
      .catch(mapFaxSettingError);
    this.faxVendors?.forget(ctx.tenantId);
  }
}

function mapFaxSettingError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pgCause(e);
  if (c.code === '42501') throw new HttpError(403, 'forbidden', '조직 팩스 설정은 대표·관리자만 바꿀 수 있습니다.');
  if (c.code === '23514') throw new HttpError(400, 'fax_setting_invalid', '팩스 설정 값이 올바르지 않습니다.');
  throw e;
}

// 유스케이스: 수기 결과 기록(recordDeliveryOutcome), 청구 전달 현황(대상 상태 집계).
// 트랜잭션은 요청당 한 번, 감사는 그 트랜잭션 안에서(일이 롤백되면 기록도 없다). 감사 meta는 코드값(outcome·method)만 —
// 수신처·메모·파일 id를 넣지 않는다. 멱등: 같은 requestNo + 같은 내용은 새로 만들지 않고 같은 결과(replayed), 다른 내용은 409.
// R30 이전 경로: AppError·mapPgError(core/)가 아직 없어 HttpError(plugins/auth)와 이 파일의 mapDeliveryError를 쓴다.
import type { TenantCtx } from '@bozone/db';
import type { FastifyRequest } from 'fastify';
import { DELIVERY_CHANNELS, DeliveryInputError } from '../../adapters/delivery/index.js';
import { audit } from '../../audit.js';
import type { DbRunner, Tx } from '../../db.js';
import { HttpError } from '../../plugins/auth.js';
import {
  claimStatus,
  findByRequestNo,
  insertQueued,
  liveDocument,
  lockRequest,
  load,
  setStatus,
  statusesAfter,
  targetOf,
  targetsOf,
  transmissionsOf,
  type TransmissionRow,
} from './repo.js';
import type { ClaimDeliveryDto, RecordOutcomeBody, RecordOutcomeDto, TransmissionDto } from './schemas.js';

const pg = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};

/** 0020 규칙 거부(사용자 정의 SQLSTATE BZD01~BZD08)·권한(42501)을 도메인 오류로. 문구가 아니라 코드로 매핑한다 */
export function mapDeliveryError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pg(e);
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

export class DeliveryService {
  constructor(private readonly db: DbRunner) {}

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
}

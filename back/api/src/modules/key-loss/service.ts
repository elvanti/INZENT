// 유스케이스: 분실 선언 요청(메일 링크) → 링크로 선언(24시간 유예, 취소 링크 메일) → 본인 세션 또는 메일 링크로 취소.
// 트랜잭션은 요청당 한 번, 감사는 그 트랜잭션 안에서(일이 롤백되면 기록도 없다). 메일은 커밋 뒤에 보낸다 —
// 커밋 뒤 메일 실패는 응답을 바꾸지 않고 warn 로그만 남긴다(선언은 이미 확정, 재시도하면 링크 무효로 혼란. 취소는 세션으로 가능, L4).
// 메일 본문에는 링크(토큰)와 기한만 — 이름·이메일·고객 정보 등 개인정보를 넣지 않는다. 감사 meta는 코드값만.
// R30 이전 경로: AppError·mapPgError(core/)가 아직 없어 HttpError(plugins/auth)와 이 파일의 mapKeyLossError를 쓴다.
import type { Mailer } from '@bozone/shared';
import type { FastifyRequest } from 'fastify';
import { audit } from '../../audit.js';
import { hashToken, newToken } from '../../auth/crypto.js';
import type { DbRunner } from '../../db.js';
import { HttpError } from '../../plugins/auth.js';
import { cancelLoss, cancelLossByToken, declareLoss, latestGeneration, ownEmail, requestLoss } from './repo.js';
import type { KeyLossStatusDto } from './schemas.js';

const pg = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};

/** 0017 key_loss_* 거부(P0001)를 도메인 오류로. 모르는 P0001도 5xx가 아니라 409 key_loss_state(N4) */
export function mapKeyLossError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = pg(e);
  if (c.code === 'P0001') {
    const m = c.message ?? '';
    if (m.includes('key loss not accepted'))
      throw new HttpError(400, 'key_loss_link_invalid', '링크가 만료되었거나 이미 사용되었습니다.');
    if (m.includes('no active key generation'))
      throw new HttpError(
        409,
        'no_active_keys',
        '분실 선언할 키가 없습니다. 이미 분실 선언 중이거나 첫 기기를 아직 등록하지 않았습니다.',
      );
    if (m.includes('nothing to cancel'))
      throw new HttpError(409, 'key_loss_not_pending', '취소할 분실 선언이 없습니다(유예가 끝났거나 이미 취소됨).');
    throw new HttpError(409, 'key_loss_state', '분실 선언을 이 상태에서 진행할 수 없습니다.');
  }
  throw e;
}

const iso = (pgTs: string | null) => (pgTs ? new Date(pgTs).toISOString() : null);

/** 커밋 뒤 메일: 실패해도 요청은 성공으로 둔다(로그에는 수신자·본문을 남기지 않는다) */
async function sendAfterCommit(req: FastifyRequest, mailer: Mailer, m: Parameters<Mailer['send']>[0], what: string) {
  try {
    await mailer.send(m);
  } catch (e) {
    req.log.warn({ err: { name: (e as Error)?.name ?? 'Error' }, mail: what }, 'key-loss mail failed after commit');
  }
}

export class KeyLossService {
  constructor(
    private readonly db: DbRunner,
    private readonly mailer: Mailer,
    private readonly webBaseUrl: string,
  ) {}

  async status(userId: string): Promise<KeyLossStatusDto> {
    const g = await this.db.user(userId, (tx) => latestGeneration(tx));
    if (!g) return { generation: null, status: 'none', declaredAt: null, cooldownUntil: null, shreddedAt: null };
    return {
      generation: g.generation,
      status: g.status,
      declaredAt: iso(g.declaredAt),
      cooldownUntil: iso(g.cooldownUntil),
      shreddedAt: iso(g.shreddedAt),
    };
  }

  /** 1) 선언 링크 메일(호출자가 최근 TOTP를 확인한 뒤). 링크 30분, 이전 미사용 링크 무효 */
  async request(req: FastifyRequest, userId: string): Promise<{ expiresAt: string }> {
    const t = newToken();
    const r = await this.db
      .user(userId, async (tx) => {
        const expiresAt = await requestLoss(tx, t.hash);
        await audit(tx, req, {
          action: 'key_loss_declare',
          actorId: userId,
          entityType: 'app_user',
          entityId: userId,
          meta: { outcome: 'link_sent' },
        });
        return { expiresAt, to: await ownEmail(tx) };
      })
      .catch(mapKeyLossError);
    await sendAfterCommit(
      req,
      this.mailer,
      {
        to: r.to,
        subject: '[보존] 키 분실 선언 확인',
        text:
          `분실 선언을 확정하려면 30분 안에 아래 링크를 여세요.\n${this.webBaseUrl}/key-loss/declare#token=${t.raw}\n` +
          '확정하면 24시간 동안 민감정보 저장·비대면 서명 링크 발급이 멈추고, 그 안에는 취소할 수 있습니다. ' +
          '24시간이 지나면 잃은 키로 암호화된 정보는 다시 열 수 없게 정리됩니다.\n' +
          '요청하지 않았다면 링크를 열지 말고 비밀번호와 2단계 인증을 바꿔 주세요.',
      },
      'declare_link',
    );
    return { expiresAt: new Date(r.expiresAt).toISOString() };
  }

  /** 2) 메일 링크로 선언(로그인 불필요). 취소 링크를 메일로 보낸다(유예 끝까지 유효) */
  async declare(req: FastifyRequest, token: string): Promise<{ status: 'loss_pending'; cooldownUntil: string }> {
    const cancel = newToken();
    const d = await this.db
      .anon(async (tx) => {
        const r = await declareLoss(tx, hashToken(token), cancel.hash);
        await audit(tx, req, {
          action: 'key_loss_declare',
          actorId: r.userId,
          entityType: 'app_user',
          entityId: r.userId,
          meta: { outcome: 'declared' },
        });
        return r;
      })
      .catch(mapKeyLossError);
    const until = new Date(d.cooldownUntil).toISOString();
    const to = await this.db
      .user(d.userId, (tx) => ownEmail(tx))
      .catch(() => (req.log.warn({ mail: 'cancel_link' }, 'key-loss mail recipient lookup failed after commit'), null));
    if (to)
      await sendAfterCommit(
        req,
        this.mailer,
        {
          to,
          subject: '[보존] 키 분실 선언 접수 — 24시간 안에 취소할 수 있습니다',
          text:
            `분실 선언이 접수되었습니다. ${until}(UTC)까지 아래 링크로 취소할 수 있습니다.\n` +
            `${this.webBaseUrl}/key-loss/cancel#token=${cancel.raw}\n` +
            '본인이 선언하지 않았다면 바로 취소하고 비밀번호와 2단계 인증을 바꿔 주세요.',
        },
        'cancel_link',
      );
    return { status: 'loss_pending', cooldownUntil: until };
  }

  /** 3a) 본인 세션(최근 TOTP)에서 취소 */
  async cancel(req: FastifyRequest, userId: string): Promise<{ status: 'active' }> {
    await this.db
      .user(userId, async (tx) => {
        await cancelLoss(tx);
        await audit(tx, req, {
          action: 'key_loss_cancel',
          actorId: userId,
          entityType: 'app_user',
          entityId: userId,
          meta: { method: 'session' },
        });
      })
      .catch(mapKeyLossError);
    return { status: 'active' };
  }

  /** 3b) 메일 취소 링크(로그인 불필요) */
  async cancelByToken(req: FastifyRequest, token: string): Promise<{ status: 'active' }> {
    await this.db
      .anon(async (tx) => {
        const u = await cancelLossByToken(tx, hashToken(token));
        await audit(tx, req, {
          action: 'key_loss_cancel',
          actorId: u,
          entityType: 'app_user',
          entityId: u,
          meta: { method: 'mail_link' },
        });
      })
      .catch(mapKeyLossError);
    return { status: 'active' };
  }
}

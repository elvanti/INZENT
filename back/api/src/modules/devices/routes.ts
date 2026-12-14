// 기기 키(TASK-031 서버 부분, scope-draft §5 (a) 온보딩). 개인키는 브라우저 밖으로 나오지 않는다(non-extractable) — 서버는 공개키만 받는다.
// - 첫 기기: 키가 하나도 없는 본인만(DB 0012). 두 번째 기기부터는 승인·재래핑 경로(enrollment.ts, D-053 T1-1)
//   분실 선언(loss.ts, DB 0076) 유예가 끝나 이전 세대를 파기한 뒤의 재시작(DB 0018)은 최근 TOTP 필수 + 알림 메일 + 감사(method restart, T1-2 반박 검토 H1)
// - 세션 기기 연결: access 토큰의 dev 클레임 = 래핑본을 받을 기기. 본인 active 기기만
// - 수신자 공개키 목록: 쓰기 암호화용(소유 planner의 현재 세대 active 기기 전부), 같은 조직 active 구성원끼리(DB recipient_keys)
import { webcrypto } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { ACCESS_TTL_SEC, type AuthDeps } from '../../auth/config.js';
import { b64url, fromB64url } from '@inzent/server-core';
import { signJwt } from '../../auth/jwt.js';
import { audit } from '../../audit.js';
import { rowsOf } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { HttpError } from '../../http-error.js';
import { isMfaFresh, permit, requireTenant } from '../../plugins/tenant.js';

export const DEVICE_ALG = 'hpke-p256-sha256-aes256gcm';

/** P-256 비압축 공개키(65바이트)가 곡선 위의 점인지 WebCrypto로 확인 */
export async function assertP256(raw: Buffer): Promise<void> {
  if (raw.length !== 65 || raw[0] !== 4) throw new HttpError(400, 'bad_public_key', '공개키 형식이 올바르지 않습니다.');
  try {
    await webcrypto.subtle.importKey('raw', raw, { name: 'ECDH', namedCurve: 'P-256' }, true, []);
  } catch {
    throw new HttpError(400, 'bad_public_key', '공개키 형식이 올바르지 않습니다.');
  }
}

const DeviceOut = z.object({
  id: z.uuid(),
  generation: z.number().int(),
  alg: z.string(),
  platform: z.string(),
  label: z.string().nullable(),
  status: z.string(),
  storagePersisted: z.boolean().nullable(),
  createdAt: z.string(),
});

export function deviceRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const reissue = (req: FastifyRequest, dev: string) => {
    const iat = Math.floor(now() / 1000);
    return {
      accessToken: signJwt(deps.jwtSecret, { ...req.auth!, dev, iat, exp: iat + ACCESS_TTL_SEC }),
      expiresIn: ACCESS_TTL_SEC,
    };
  };
  const pgMsg = (e: unknown) => (e as { cause?: { message?: string } }).cause?.message ?? '';

  return async (app) => {
    const authed = requireAccess(deps.jwtSecret, now, deps.db);
    const TokenOut = z.object({ deviceId: z.uuid(), accessToken: z.string(), expiresIn: z.number().int() });

    app.post(
      '/devices/first',
      {
        preHandler: authed,
        schema: {
          operationId: 'registerFirstDevice',
          tags: ['devices'],
          body: z.object({
            publicKey: z.string().min(80).max(100),
            alg: z.literal(DEVICE_ALG),
            platform: z.enum(['browser', 'pwa', 'ios_webview', 'android_webview']),
            label: z.string().trim().max(50).optional(),
            storagePersisted: z.boolean().optional(),
          }),
          response: { 201: TokenOut },
        },
      },
      async (req, reply) => {
        const pk = fromB64url(req.body.publicKey);
        await assertP256(pk);
        const a = req.auth!;
        let id: string;
        let restartTo: string | null = null;
        try {
          id = await deps.db.user(a.sub, async (tx) => {
            // 이전 세대가 있으면 재시작: 파기 뒤 새 키 슬롯은 기기 승인과 같은 효력이라 최근 TOTP를 요구한다(N25 B)
            // (살아 있는 세대가 있으면 아래 DB 함수가 거부 → 409 keys_already_set_up, 기존 동작 그대로)
            // 분실 선언 유예가 끝났으면 이전 기기를 여기서 폐기한다(0076, 서버 cron 없이 새 기기를 만들 때 끝낸다)
            const shredded = rowsOf<{ g: number | null }>(
              await tx.execute(sql`select app.key_loss_finish_self() g`),
            )[0]!.g;
            if (shredded !== null)
              await audit(tx, req, { action: 'key_shred', actorId: a.sub, meta: { method: 'key_loss' } });
            const g = rowsOf<{ n: number; live: number; pending: number }>(
              await tx.execute(sql`select count(*)::int as n, count(*) filter (where status <> 'shredded')::int as live,
                                          count(*) filter (where status = 'loss_pending')::int as pending
                                     from app.key_generation where user_id = ${a.sub}`),
            )[0]!;
            if (g.pending > 0)
              throw new HttpError(
                409,
                'key_loss_pending',
                '기기 분실 선언 유예 중입니다. 24시간이 지난 뒤 새 기기를 등록할 수 있습니다.',
              );
            const prior = g.live === 0 ? g.n : 0;
            if (prior > 0 && !isMfaFresh(a.mfa_at, now()))
              throw new HttpError(403, 'mfa_required', '2단계 인증을 다시 확인해 주세요.');
            const d = rowsOf<{ id: string }>(
              await tx.execute(sql`select app.device_first_setup(${pk}::bytea, ${req.body.alg}, ${req.body.platform},
                                   ${req.body.label ?? null}, ${req.body.storagePersisted ?? null}) id`),
            )[0]!.id;
            await tx.execute(sql`select app.auth_session_bind_device(${a.sid}, ${d})`);
            await audit(tx, req, {
              action: 'device_register',
              actorId: a.sub,
              entityType: 'device_key',
              entityId: d,
              meta: { method: prior > 0 ? 'restart' : 'first_device' },
            });
            if (prior > 0)
              restartTo = rowsOf<{ email: string }>(
                await tx.execute(sql`select email::text as email from app.app_user where id = ${a.sub}`),
              )[0]!.email;
            return d;
          });
        } catch (e) {
          if (e instanceof HttpError) throw e;
          // 이 토큰의 세션이 이미 폐기됨(파기 시작·로그아웃 뒤 남은 무상태 액세스 토큰, T1-2 재검토 R1): 롤백됐으니 다시 로그인
          if (pgMsg(e).includes('bind device: session not found'))
            throw new HttpError(401, 'unauthorized', '다시 로그인해 주세요.');
          // 동시 재설정(0018 advisory 잠금 밖의 경합 대비): 같은 세대 번호 23505도 이미 설정된 것으로(L3)
          if (pgMsg(e).includes('already set up') || (e as { cause?: { code?: string } }).cause?.code === '23505')
            throw new HttpError(
              409,
              'keys_already_set_up',
              '이미 키를 등록했습니다. 새 기기는 기존 기기에서 승인해 추가합니다.',
            );
          throw e;
        }
        if (restartTo)
          // 커밋 뒤 알림. 본문에는 개인정보 없이 안내만, 실패해도 등록은 유지(warn)
          await deps.mailer
            .send({
              to: restartTo,
              subject: '[보존] 새 키로 다시 시작되었습니다',
              text:
                '분실 선언으로 이전 키가 파기된 계정에 새 기기 키가 등록되었습니다. 이후 저장하는 민감정보는 이 기기 키로 암호화됩니다.\n' +
                '본인이 한 것이 아니라면 바로 비밀번호와 2단계 인증을 바꾸고 다시 분실 선언을 해 주세요.',
            })
            .catch(() => req.log.warn({ mail: 'key_restart' }, 'device restart mail failed after commit'));
        return reply.status(201).send({ deviceId: id, ...reissue(req, id) });
      },
    );

    // 이 세션에서 쓸 기기(로그인할 때마다 브라우저가 IndexedDB의 기기 키 id로 호출)
    app.post(
      '/devices/:id/use',
      {
        preHandler: authed,
        schema: {
          operationId: 'useDevice',
          tags: ['devices'],
          params: z.object({ id: z.uuid() }),
          response: { 200: TokenOut },
        },
      },
      async (req) => {
        const a = req.auth!;
        const id = req.params.id.toLowerCase(); // dev 클레임은 DB 표기(소문자)와 같아야 승인·증명 비교가 맞는다
        try {
          await deps.db.user(a.sub, (tx) => tx.execute(sql`select app.auth_session_bind_device(${a.sid}, ${id})`));
        } catch (e) {
          if (pgMsg(e).includes('bind device: session not found'))
            throw new HttpError(401, 'unauthorized', '다시 로그인해 주세요.');
          if (!pgMsg(e).includes('bind device: not an active device')) throw e;
          throw new HttpError(404, 'device_not_found', '사용할 수 있는 기기가 아닙니다.');
        }
        return { deviceId: id, ...reissue(req, id) };
      },
    );

    app.get(
      '/devices',
      {
        preHandler: authed,
        schema: {
          operationId: 'listDevices',
          tags: ['devices'],
          response: { 200: z.object({ items: z.array(DeviceOut), keySetupDoneAt: z.string().nullable() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        return deps.db.user(a.sub, async (tx) => {
          const items = rowsOf<z.infer<typeof DeviceOut>>(
            await tx.execute(sql`select id, generation, alg, platform, label, status, storage_persisted as "storagePersisted", created_at::text as "createdAt"
                                   from app.device_key where user_id = ${a.sub} order by created_at`),
          );
          const u = rowsOf<{ k: string | null }>(
            await tx.execute(sql`select key_setup_done_at::text as k from app.app_user where id = ${a.sub}`),
          )[0]!;
          return {
            items: items.map((i) => ({ ...i, createdAt: new Date(i.createdAt).toISOString() })),
            keySetupDoneAt: u.k ? new Date(u.k).toISOString() : null,
          };
        });
      },
    );

    // '이 기기 키를 잃고 다른 기기도 없으면 민감정보는 복구되지 않는다' 고지 확인
    app.post(
      '/me/key-setup-ack',
      {
        preHandler: authed,
        schema: {
          operationId: 'ackKeySetup',
          tags: ['devices'],
          response: { 200: z.object({ keySetupDoneAt: z.string() }) },
        },
      },
      async (req) => {
        const a = req.auth!;
        try {
          const at = await deps.db.user(a.sub, async (tx) => {
            const r = rowsOf<{ at: string }>(await tx.execute(sql`select app.key_setup_ack()::text as at`))[0]!.at;
            await audit(tx, req, { action: 'key_setup', actorId: a.sub });
            return r;
          });
          return { keySetupDoneAt: new Date(at).toISOString() };
        } catch (e) {
          // 기기 없음 거부만 409. DB 연결 끊김 등은 그대로 던진다(다시 등록해도 고쳐지지 않는 실패를 no_device 로 가리지 않게)
          if (pgMsg(e).includes('key setup ack: no active device'))
            throw new HttpError(409, 'no_device', '먼저 이 기기 키를 등록해 주세요.');
          throw e;
        }
      },
    );

    // 쓰기 암호화 수신자: 소유 planner의 현재 세대 active 기기 공개키(새 DEK를 이 전부에 래핑해야 DB가 받는다)
    app.get(
      '/recipient-keys',
      {
        preHandler: [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)],
        schema: {
          operationId: 'recipientKeys',
          tags: ['devices'],
          querystring: z.object({ ownerUserId: z.uuid() }),
          response: {
            200: z.object({
              ownerUserId: z.uuid(),
              generation: z.number().int().nullable(),
              keys: z.array(z.object({ deviceKeyId: z.uuid(), alg: z.string(), publicKey: z.string() })),
            }),
          },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const t = req.tenant!;
        const r = await deps.db
          .tenant({ tenantId: t.tenantId, userId: req.auth!.sub, role: t.role }, async (tx) => {
            const keys = rowsOf<{ id: string; alg: string; public_key: Uint8Array }>(
              await tx.execute(sql`select id, alg, public_key from app.recipient_keys(${req.query.ownerUserId})`),
            );
            // key_generation 은 RLS 로 본인 행만 보인다 — 대리 입력(보조자·관리자)도 세대를 받게 SECURITY DEFINER 로 읽는다
            const g = rowsOf<{ g: number | null }>(
              await tx.execute(sql`select app.recipient_generation(${req.query.ownerUserId}) as g`),
            )[0];
            return { keys, generation: g?.g ?? null };
          })
          .catch((e: unknown) => {
            if (!pgMsg(e).includes('is not in the caller')) throw e;
            throw new HttpError(404, 'owner_not_found', '이 조직의 구성원이 아닙니다.');
          });
        return {
          ownerUserId: req.query.ownerUserId,
          generation: r.generation,
          keys: r.keys.map((k) => ({ deviceKeyId: k.id, alg: k.alg, publicKey: b64url(k.public_key) })),
        };
      },
    );
  };
}

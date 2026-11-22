// 기기 키(TASK-031 서버 부분, scope-draft §5 (a) 온보딩). 개인키는 브라우저 밖으로 나오지 않는다(non-extractable) — 서버는 공개키만 받는다.
// - 첫 기기: 키가 하나도 없는 본인만(DB 0012). 두 번째 기기부터는 승인·재래핑 경로(enrollment.ts, D-053 T1-1)
// - 세션 기기 연결: access 토큰의 dev 클레임 = 래핑본을 받을 기기. 본인 active 기기만
// - 수신자 공개키 목록: 쓰기 암호화용(소유 planner의 현재 세대 active 기기 전부), 같은 조직 active 구성원끼리(DB recipient_keys)
import { webcrypto } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import { ACCESS_TTL_SEC, type AuthDeps } from '../../auth/config.js';
import { b64url, fromB64url } from '../../auth/crypto.js';
import { signJwt } from '../../auth/jwt.js';
import { audit } from '../../audit.js';
import { rowsOf } from '../../db.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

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
    const authed = requireAccess(deps.jwtSecret, now);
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
        try {
          id = await deps.db.user(a.sub, async (tx) => {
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
              meta: { method: 'first_device' },
            });
            return d;
          });
        } catch (e) {
          if (pgMsg(e).includes('already set up'))
            throw new HttpError(
              409,
              'keys_already_set_up',
              '이미 키를 등록했습니다. 새 기기는 기존 기기에서 승인해 추가합니다.',
            );
          throw e;
        }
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
        try {
          await deps.db.user(a.sub, (tx) =>
            tx.execute(sql`select app.auth_session_bind_device(${a.sid}, ${req.params.id})`),
          );
        } catch {
          throw new HttpError(404, 'device_not_found', '사용할 수 있는 기기가 아닙니다.');
        }
        return { deviceId: req.params.id, ...reissue(req, req.params.id) };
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
          if (e instanceof HttpError) throw e;
          throw new HttpError(409, 'no_device', '먼저 이 기기 키를 등록해 주세요.');
        }
      },
    );

    // 쓰기 암호화 수신자: 소유 planner의 현재 세대 active 기기 공개키(새 DEK를 이 전부에 래핑해야 DB가 받는다)
    app.get(
      '/recipient-keys',
      {
        preHandler: [authed, requireTenant(deps.db)],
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
            const g = rowsOf<{ g: number }>(
              await tx.execute(
                sql`select generation as g from app.key_generation where user_id = ${req.query.ownerUserId} and status = 'active'`,
              ),
            )[0];
            return { keys, generation: g?.g ?? null };
          })
          .catch(() => {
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

// 약관·처리방침·위탁 동의 버전 관리(FN-070 / TASK-083, S07).
// - 공개(로그인 없음): 시행 중 문서 본문과 버전 이력. 본문은 seed:import가 data/legal에서 넣는다(0027, 버전은 바꿀 수 없음)
// - 본인: 동의 상태(재동의 필요 개정이면 다시 pending)와 동의 기록. 계정(사람) 단위라 조직 문맥이 없어도 된다(db.user)
// - 동의는 지금 시행 중인 문서에만(API 선검사 + DB 트리거), 수락 시각은 DB now(), 이미 동의한 문서는 그대로(멱등)
import { CONSENT_TYPE_LABELS, resolvePlannerLegal } from '@bozone/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import type { Tx } from '../../db.js';
import { HttpError, requireAccess } from '../../plugins/auth.js';
import { findLegalBodies, insertAcceptances, listAcceptances, listLegalDocuments, type LegalRow } from './repo.js';
import { AcceptBody, LegalDocumentOut, LegalDocumentsOut, MyLegalOut } from './schemas.js';

const cause = (e: unknown) => (e as { cause?: { code?: string; message?: string } }).cause ?? {};
function mapDbError(e: unknown): never {
  if (e instanceof HttpError) throw e;
  const c = cause(e);
  if ((c.code === 'P0001' && c.message?.includes('user_legal_acceptance')) || c.code === '23503')
    throw new HttpError(400, 'not_current', '지금 시행 중인 문서에만 동의할 수 있습니다. 화면을 새로 고쳐 주세요.');
  throw e;
}

const version = (d: LegalRow) => ({
  id: d.id,
  consentType: d.consentType,
  title: CONSENT_TYPE_LABELS[d.consentType],
  version: d.version,
  effectiveAt: d.effectiveAt,
  retiredAt: d.retiredAt,
  requiresReconsent: d.requiresReconsent,
});

/** 본인 동의 상태(GET /me/legal 응답). /me의 legalPending도 이것으로 계산한다 */
export async function myLegalStatus(tx: Tx, userId: string, nowIso: string): Promise<z.infer<typeof MyLegalOut>> {
  const statuses = resolvePlannerLegal(await listLegalDocuments(tx), await listAcceptances(tx, userId), nowIso);
  const items = statuses.map((s) => ({
    consentType: s.consentType,
    title: CONSENT_TYPE_LABELS[s.consentType],
    current: s.current && { id: s.current.id, version: s.current.version, effectiveAt: s.current.effectiveAt },
    acceptedVersion: s.accepted?.document.version ?? null,
    acceptedAt: s.accepted?.acceptedAt ?? null,
    pending: s.pending,
  }));
  return { pending: items.some((i) => i.pending), items };
}

export function legalRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const nowIso = () => new Date(now()).toISOString();
  return async (app) => {
    const authed = requireAccess(deps.jwtSecret, now);

    app.get(
      '/legal/documents',
      { schema: { operationId: 'listLegalDocuments', tags: ['legal'], response: { 200: LegalDocumentsOut } } },
      async () => {
        const at = nowIso();
        return deps.db.anon(async (tx) => {
          const docs = await listLegalDocuments(tx);
          const current = resolvePlannerLegal(docs, [], at).flatMap((s) => (s.current ? [s.current as LegalRow] : []));
          const bodies = await findLegalBodies(
            tx,
            current.map((d) => d.id),
          );
          const t = Date.parse(at);
          return {
            items: current.map((d) => ({ ...version(d), ...bodies.get(d.id)! })),
            versions: docs.filter((d) => Date.parse(d.effectiveAt) <= t).map(version),
          };
        });
      },
    );

    app.get(
      '/legal/documents/:id',
      {
        schema: {
          operationId: 'getLegalDocument',
          tags: ['legal'],
          params: z.object({ id: z.uuid() }),
          response: { 200: LegalDocumentOut },
        },
      },
      async (req) => {
        const t = now();
        const out = await deps.db.anon(async (tx) => {
          const d = (await listLegalDocuments(tx)).find(
            (x) => x.id === req.params.id && Date.parse(x.effectiveAt) <= t,
          );
          const body = d && (await findLegalBodies(tx, [d.id])).get(d.id);
          return d && body ? { ...version(d), ...body } : null;
        });
        if (!out) throw new HttpError(404, 'not_found', '문서를 찾을 수 없습니다.');
        return out;
      },
    );

    app.get(
      '/me/legal',
      { preHandler: authed, schema: { operationId: 'getMyLegal', tags: ['legal'], response: { 200: MyLegalOut } } },
      async (req) => deps.db.user(req.auth!.sub, (tx) => myLegalStatus(tx, req.auth!.sub, nowIso())),
    );

    app.post(
      '/me/legal/acceptances',
      {
        preHandler: authed,
        schema: {
          operationId: 'acceptLegalDocuments',
          tags: ['legal'],
          body: AcceptBody,
          response: { 200: MyLegalOut },
        },
      },
      async (req) => {
        const userId = req.auth!.sub;
        const ids = [...new Set(req.body.consentDocumentIds)];
        return deps.db
          .user(userId, async (tx) => {
            const at = nowIso();
            const current = new Set(
              resolvePlannerLegal(await listLegalDocuments(tx), [], at).flatMap((s) =>
                s.current ? [s.current.id] : [],
              ),
            );
            if (ids.some((id) => !current.has(id)))
              throw new HttpError(
                400,
                'not_current',
                '지금 시행 중인 문서에만 동의할 수 있습니다. 화면을 새로 고쳐 주세요.',
              );
            await insertAcceptances(tx, userId, ids);
            return myLegalStatus(tx, userId, at);
          })
          .catch(mapDbError);
      },
    );
  };
}

// 고객 CRUD·검색(TASK-041). 주민번호 13자리 같은 암호문 열은 민감 경로(sensitive 모듈)에서 다룬다. 이 모듈은 그 열을 읽지도 쓰지도 않는다.
// 진료 메모는 평문 칸(0054, 2026-12-10 사용자 결정)이라 여기서 읽고 쓴다. 옛 메모 암호문 비우기만 sensitive 조각을 쓴다.
// 가시성·쓰기 범위(소유 planner / owner·admin 열람 / 배정 assistant)는 DB 정책(0005)이 강제하고, 권한 이름은 shared rbac로 먼저 본다.
import {
  findDuplicatesOf,
  isPhoneQuery,
  DRIVING_TYPES,
  maskRrn,
  matchesName,
  validateCustomerInput,
  type Customer,
  type CustomerFields,
} from '@inzent/shared';
import { createHash } from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'drizzle-orm';
import { z } from 'zod';
import type { AuthDeps } from '../../auth/config.js';
import { audit } from '../../audit.js';
import { rowsOf, type Tx } from '../../db.js';
import { requireAccess } from '../../plugins/auth.js';
import { clearLegacyMedicalNote, clearStoredRrn } from '../sensitive';
import { HttpError } from '../../http-error.js';
import { permit, requireTenant } from '../../plugins/tenant.js';

/** 비민감 열만(bz_app SELECT 허용 열). 암호문 열은 여기 없다. */
const COLUMNS =
  sql.raw(`id, tenant_id as "tenantId", owner_user_id as "ownerUserId", created_by_user_id as "createdByUserId",
  customer_type as "customerType", name, phone, birth_date::text as "birthDate", gender, rrn_front6 as "rrnFront6",
  rrn_back1 as "rrnBack1", job_code as "jobCode", job_text as "jobText", workplace_name as "workplaceName",
  home_address as "homeAddress", home_address_detail as "homeAddressDetail", office_address as "officeAddress",
  office_address_detail as "officeAddressDetail", is_driver as "isDriver", driving_type as "drivingType", rrn_stored as "rrnStored", memo, medical_note as "medicalNote",
  medical_note_stored as "medicalNoteLegacy", created_via as "createdVia", version,
  created_at::text as "createdAt", updated_at::text as "updatedAt", deleted_at::text as "deletedAt"`);

type Row = Omit<Customer, 'rrnEnc' | 'medicalNoteEnc'> & {
  rrnStored?: boolean;
  medicalNote?: string | null;
  medicalNoteLegacy?: boolean;
};

const CustomerOut = z.object({
  id: z.uuid(),
  ownerUserId: z.uuid(),
  createdByUserId: z.uuid(),
  customerType: z.string(),
  name: z.string(),
  phone: z.string().nullable(),
  birthDate: z.string().nullable(),
  gender: z.enum(['M', 'F']).nullable(),
  /** 앞6+뒤1 마스킹 표시만(원본 앞6·뒤1도 응답하지 않는다) */
  rrnMasked: z.string(),
  /** 주민번호 13자리가 (이 기기 암호화로) 저장돼 있는지(0036). 원본 청구서에 필요 */
  rrnStored: z.boolean(),
  jobCode: z.string().nullable(),
  jobText: z.string().nullable(),
  workplaceName: z.string().nullable(),
  homeAddress: z.string().nullable(),
  homeAddressDetail: z.string().nullable(),
  officeAddress: z.string().nullable(),
  officeAddressDetail: z.string().nullable(),
  isDriver: z.boolean().nullable(),
  /** 운전 구분(0032): commercial 영업용 · private 자가용 · none 비운전. null = 모름 */
  drivingType: z.enum(DRIVING_TYPES).nullable(),
  memo: z.string().nullable(),
  /** 진료 메모(평문, 0054) */
  medicalNote: z.string().nullable(),
  /** 평문으로 옮기기 전 옛 기기 키 암호문 진료 메모가 남아 있다(키가 있는 기기에서 열면 옮긴다) */
  medicalNoteLegacy: z.boolean(),
  createdVia: z.string(),
  version: z.number().int(),
  updatedAt: z.string(),
});
const ListItem = CustomerOut.pick({
  id: true,
  name: true,
  phone: true,
  birthDate: true,
  gender: true,
  rrnMasked: true,
  ownerUserId: true,
  updatedAt: true,
});

const out = (r: Row) => ({
  id: r.id,
  ownerUserId: r.ownerUserId,
  createdByUserId: r.createdByUserId,
  customerType: r.customerType,
  name: r.name,
  phone: r.phone,
  birthDate: r.birthDate,
  gender: r.gender,
  rrnMasked: maskRrn(r.rrnFront6, r.rrnBack1),
  rrnStored: r.rrnStored === true,
  jobCode: r.jobCode,
  jobText: r.jobText,
  workplaceName: r.workplaceName,
  homeAddress: r.homeAddress,
  homeAddressDetail: r.homeAddressDetail,
  officeAddress: r.officeAddress,
  officeAddressDetail: r.officeAddressDetail,
  isDriver: r.isDriver,
  drivingType: r.drivingType,
  memo: r.memo,
  medicalNote: r.medicalNote ?? null,
  medicalNoteLegacy: r.medicalNoteLegacy === true,
  createdVia: r.createdVia,
  version: r.version,
  updatedAt: new Date(r.updatedAt).toISOString(),
});

/** 입력 검증 실패 → 400, 필드별 한글 메시지 */
function validated(input: unknown): CustomerFields {
  const v = validateCustomerInput(input);
  if (!v.ok)
    throw Object.assign(
      new HttpError(400, 'invalid_customer', v.errors.map((e) => `${String(e.field)}: ${e.message}`).join(' / ')),
      {},
    );
  return v.value;
}

/** 같은 담당자의 살아 있는 고객 중 중복 후보(경고용, schema §5-6 — 유니크 아님) */
async function duplicatesOf(tx: Tx, ownerUserId: string, f: CustomerFields, excludeId?: string): Promise<string[]> {
  if (!f.birthDate || !f.gender || !f.phone) return [];
  const rows = rowsOf<Row>(
    await tx.execute(sql`select ${COLUMNS} from app.customer where owner_user_id = ${ownerUserId} and deleted_at is null
                          and birth_date = ${f.birthDate}::date and phone = ${f.phone}`),
  );
  return findDuplicatesOf(
    f,
    rows.map((r) => ({ ...r, rrnEnc: null, medicalNoteEnc: null }) as Customer),
    excludeId,
  ).map((c) => c.id);
}

const FieldsIn = z.record(z.string(), z.unknown());

/**
 * version 조건 UPDATE 가 0행일 때: 다른 사람이 먼저 고쳤거나(버전 불일치) 볼 수는 있어도 고칠 수 없다(admin·owner 열람 전용).
 * 처음 읽은 version 이 아니라 지금 version 과 비교한다(읽은 뒤 다른 수정이 커밋되면 403 이 아니라 409 로 새로고침을 안내)
 */
async function notUpdated(tx: Tx, id: string, version: number): Promise<never> {
  const live = rowsOf<{ version: number }>(
    await tx.execute(sql`select version from app.customer where id = ${id} and deleted_at is null`),
  )[0];
  if (!live) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
  if (live.version !== version)
    throw new HttpError(409, 'version_conflict', '다른 곳에서 먼저 수정했습니다. 새로고침 후 다시 시도해 주세요.');
  throw new HttpError(403, 'forbidden', '이 고객을 수정할 권한이 없습니다.');
}

export function customerRoutes(deps: AuthDeps): FastifyPluginAsyncZod {
  const now = deps.now ?? Date.now;
  const ctxOf = (req: FastifyRequest) => ({
    tenantId: req.tenant!.tenantId,
    userId: req.auth!.sub,
    role: req.tenant!.role,
  });

  return async (app) => {
    const pre = [requireAccess(deps.jwtSecret, now), requireTenant(deps.db)];

    app.get(
      '/customers',
      {
        preHandler: pre,
        schema: {
          operationId: 'listCustomers',
          tags: ['customers'],
          querystring: z.object({
            q: z.string().trim().max(50).optional(),
            /** 한 담당 설계사의 고객만(대표·관리자·보조는 여러 설계사의 고객이 보인다) */
            ownerUserId: z.uuid().optional(),
            sort: z.enum(['name', 'recent']).default('name'),
            limit: z.coerce.number().int().min(1).max(100).default(50),
            // 상한 없음: total 이 넘는 고객도 모두 페이지로 닿아야 한다(상한 5000 이면 그 뒤 고객은 목록에 나오지 않았다)
            offset: z.coerce.number().int().min(0).default(0),
          }),
          response: { 200: z.object({ items: z.array(ListItem), total: z.number().int() }) },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const { q, ownerUserId, sort, limit, offset } = req.query;
        const owned = ownerUserId ? sql`and owner_user_id = ${ownerUserId}` : sql``;
        const order = sort === 'recent' ? sql`updated_at desc, id` : sql`name, id`;
        return deps.db.tenant(ctxOf(req), async (tx) => {
          // 이름 검색은 초성('ㄱㄷ')·부분('길동')을 지원하는 shared 규칙으로(서버가 같은 결과를 내도록).
          // SQL 로 옮길 수 없어 id·이름만 전부 읽어 거른 뒤 그 페이지 행만 가져온다(건수 상한 없이 누락 없게)
          if (q && !isPhoneQuery(q)) {
            const names = rowsOf<{ id: string; name: string }>(
              await tx.execute(
                sql`select id, name from app.customer where deleted_at is null ${owned} order by ${order}`,
              ),
            ).filter((r) => matchesName(r.name, q));
            const ids = names.slice(offset, offset + limit).map((r) => r.id);
            const rows = ids.length
              ? rowsOf<Row>(
                  await tx.execute(
                    sql`select ${COLUMNS} from app.customer where deleted_at is null and id in (${sql.join(
                      ids.map((id) => sql`${id}`),
                      sql`, `,
                    )})`,
                  ),
                )
              : [];
            const byId = new Map(rows.map((r) => [r.id, r]));
            // 두 조회 사이에 지워진 행은 빠진다
            const items = ids.flatMap((id) => (byId.has(id) ? [out(byId.get(id)!)] : []));
            return { items, total: names.length };
          }
          const where = sql`deleted_at is null ${owned}
            ${q ? sql`and phone like ${`%${q.replace(/\D/g, '')}%`}` : sql``}`;
          const rows = rowsOf<Row>(
            await tx.execute(
              sql`select ${COLUMNS} from app.customer where ${where} order by ${order} limit ${limit} offset ${offset}`,
            ),
          );
          const total = rowsOf<{ n: number }>(
            await tx.execute(sql`select count(*)::int as n from app.customer where ${where}`),
          )[0]!.n;
          return { items: rows.map(out), total };
        });
      },
    );

    app.get(
      '/customers/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'getCustomer',
          tags: ['customers'],
          params: z.object({ id: z.uuid() }),
          response: { 200: CustomerOut },
        },
      },
      async (req) => {
        permit(req, 'customer.read', now());
        const r = await deps.db.tenant(ctxOf(req), async (tx) =>
          rowsOf<Row>(
            await tx.execute(
              sql`select ${COLUMNS} from app.customer where id = ${req.params.id} and deleted_at is null`,
            ),
          ),
        );
        if (!r[0]) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
        return out(r[0]);
      },
    );

    app.post(
      '/customers',
      {
        preHandler: pre,
        schema: {
          operationId: 'createCustomer',
          tags: ['customers'],
          body: z.object({
            /**
             * 클라이언트가 폼을 열 때 만든 고객 id(멱등 키, 멱등성 리뷰 I-5). 같은 id 로 다시 보내면 새로 만들지 않고 첫 결과를 돌려준다.
             * 생략하면 서버가 만든다(이전 클라이언트 호환. 그때는 재전송 중복을 막지 못한다)
             */
            id: z.uuid({ version: 'v7' }).optional(), // v7 만(R17-3: nil·고정 id 로 전역 PK 를 선점하지 못하게)
            fields: FieldsIn,
            /** assistant 대리 입력: 배정된 planner id. planner 본인 등록이면 생략 */
            ownerUserId: z.uuid().optional(),
            /** 중복 후보가 있어도 등록(경고 확인 후) */
            allowDuplicate: z.boolean().default(false),
            /** 등록 경로. 엑셀 일괄 등록 화면은 excel */
            createdVia: z.enum(['manual', 'excel']).default('manual'),
          }),
          response: {
            201: CustomerOut,
            409: z.union([
              z.object({
                error: z.object({
                  code: z.literal('duplicate_candidates'),
                  message: z.string(),
                  requestId: z.string(),
                }),
                duplicateIds: z.array(z.uuid()),
              }),
              // I-5: 같은 id 를 다른 내용으로 다시 썼다(재전송이 아님)
              z.object({
                error: z.object({
                  code: z.literal('customer_id_conflict'),
                  message: z.string(),
                  requestId: z.string(),
                }),
              }),
            ]),
          },
        },
      },
      async (req, reply) => {
        permit(req, 'customer.write', now());
        const f = validated(req.body.fields);
        const owner = req.body.ownerUserId ?? req.auth!.sub;
        const clientId = req.body.id;
        // 같은 id 로 이미 만들어진 고객: 같은 요청의 재전송이면 첫 결과(201), 다른 내용이면 409(id 재사용)
        // 첫 요청의 해시를 행에 남겨 재전송을 "지금 행"이 아니라 "첫 요청"과 비교한다(그사이 다른 사람이 고쳐도 재전송은 201, 다른 내용은 409)
        const keys = (Object.keys(f) as (keyof typeof f)[]).sort();
        const requestHash = createHash('sha256')
          .update(JSON.stringify([owner, keys.map((k) => [k, f[k] ?? null])]))
          .digest();
        const replay = (row: Row & { requestHash?: Buffer | null }) => {
          // 해시가 없는 예전 행: 정규화한 입력 필드 전부를 지금 행과 비교한다(R17-6: 일부만 비교하면 응답을 잃은 뒤 고친 내용이 201 로 조용히 버려진다)
          const stored = row as unknown as Record<string, unknown>;
          const same = row.requestHash
            ? Buffer.from(row.requestHash).equals(requestHash)
            : row.ownerUserId === owner && keys.every((k) => (stored[k] ?? null) === (f[k] ?? null));
          if (!same) throw new HttpError(409, 'customer_id_conflict', '이 고객 id 는 다른 내용으로 이미 쓰였습니다.');
          return { kind: 'row' as const, row };
        };
        const byId = async (tx: Tx) =>
          clientId
            ? rowsOf<Row & { requestHash: Buffer | null }>(
                await tx.execute(
                  sql`select ${COLUMNS}, create_request_sha256 as "requestHash" from app.customer where id = ${clientId} and deleted_at is null`,
                ),
              )[0]
            : undefined;
        try {
          const res = await deps.db.tenant(ctxOf(req), async (tx) => {
            // 멱등(I-5): 재전송은 중복 후보 검사보다 먼저 본다(첫 요청으로 만든 고객이 자기 자신의 중복 후보로 잡히지 않게)
            const prev = await byId(tx);
            if (prev) return replay(prev);
            const dups = await duplicatesOf(tx, owner, f);
            if (dups.length && !req.body.allowDuplicate) return { kind: 'dups' as const, dups };
            const r = rowsOf<Row>(
              await tx.execute(sql`insert into app.customer (id, tenant_id, owner_user_id, created_by_user_id, customer_type, name, phone,
                  birth_date, gender, rrn_front6, rrn_back1, job_code, job_text, workplace_name, home_address, home_address_detail,
                  office_address, office_address_detail, is_driver, driving_type, memo, created_via, create_request_sha256)
                values (${clientId ?? sql`gen_random_uuid()`}, ${req.tenant!.tenantId}, ${owner}, ${req.auth!.sub}, ${f.customerType}, ${f.name}, ${f.phone}, ${f.birthDate}::date,
                  ${f.gender}, ${f.rrnFront6}, ${f.rrnBack1}, ${f.jobCode}, ${f.jobText}, ${f.workplaceName}, ${f.homeAddress},
                  ${f.homeAddressDetail}, ${f.officeAddress}, ${f.officeAddressDetail}, ${f.isDriver}, ${f.drivingType}, ${f.memo}, ${req.body.createdVia}, ${clientId ? sql`${requestHash}::bytea` : null})
                returning ${COLUMNS}`),
            );
            return { kind: 'row' as const, row: r[0]! };
          });
          if (res.kind === 'dups')
            return reply.status(409).send({
              error: {
                code: 'duplicate_candidates' as const,
                message: '같은 이름·생년월일·성별·연락처의 고객이 있습니다.',
                requestId: req.id,
              },
              duplicateIds: res.dups,
            });
          return reply.status(201).send(out(res.row));
        } catch (e) {
          if (e instanceof HttpError) throw e;
          const cause = (e as { cause?: { code?: string; constraint?: string } }).cause;
          if (cause?.code === '42501') throw new HttpError(403, 'forbidden', '이 담당자로 고객을 등록할 수 없습니다.');
          // 같은 id 가 동시에 두 번 들어왔다(한쪽이 먼저 커밋). 커밋된 행을 읽어 재전송과 같이 처리한다. 보이지 않으면(다른 담당자·조직) 409
          if (cause?.code === '23505' && cause.constraint === 'customer_pkey' && clientId) {
            const prev = await deps.db.tenant(ctxOf(req), byId);
            if (prev) return reply.status(201).send(out(replay(prev).row));
            throw new HttpError(409, 'customer_id_conflict', '이 고객 id 는 이미 쓰였습니다.');
          }
          throw e;
        }
      },
    );

    app.patch(
      '/customers/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'updateCustomer',
          tags: ['customers'],
          params: z.object({ id: z.uuid() }),
          body: z.object({ version: z.number().int().positive(), fields: FieldsIn }),
          response: { 200: CustomerOut },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const f = validated(req.body.fields);
        const r = await deps.db.tenant(ctxOf(req), async (tx) => {
          const cur = rowsOf<Row>(
            await tx.execute(
              sql`select ${COLUMNS} from app.customer where id = ${req.params.id} and deleted_at is null`,
            ),
          )[0];
          if (!cur) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
          // 앞6·뒤1이 바뀌면 저장된 13자리(암호문)는 다른 번호다 — 같은 UPDATE 에서 지운다(새 전체 번호는 민감 경로로 다시 넣는다).
          // version 조건이 맞을 때만 반영되므로 cur 는 고치는 그 행이다
          const prefixChanged =
            (cur.rrnFront6 ?? null) !== (f.rrnFront6 ?? null) || (cur.rrnBack1 ?? null) !== (f.rrnBack1 ?? null);
          const clearRrn = prefixChanged && cur.rrnStored ? clearStoredRrn() : sql``;
          const upd = rowsOf<Row>(
            await tx.execute(sql`update app.customer set customer_type = ${f.customerType}, name = ${f.name}, phone = ${f.phone},
                birth_date = ${f.birthDate}::date, gender = ${f.gender}, rrn_front6 = ${f.rrnFront6}, rrn_back1 = ${f.rrnBack1},
                job_code = ${f.jobCode}, job_text = ${f.jobText}, workplace_name = ${f.workplaceName}, home_address = ${f.homeAddress},
                home_address_detail = ${f.homeAddressDetail}, office_address = ${f.officeAddress},
                office_address_detail = ${f.officeAddressDetail}, is_driver = ${f.isDriver}, driving_type = ${f.drivingType}, memo = ${f.memo}
                ${clearRrn}
              where id = ${req.params.id} and version = ${req.body.version} and deleted_at is null
              returning ${COLUMNS}`),
          );
          return upd[0] ?? (await notUpdated(tx, req.params.id, req.body.version));
        });
        return out(r);
      },
    );

    // 진료 메모(평문, 0054). null·빈 값이면 지운다. 옛 기기 키 암호문은 같은 UPDATE 로 비운다(브라우저가 풀어 옮길 때도 이 경로)
    app.put(
      '/customers/:id/medical-note',
      {
        preHandler: pre,
        schema: {
          operationId: 'putCustomerMedicalNote',
          tags: ['customers'],
          params: z.object({ id: z.uuid() }),
          body: z.object({ version: z.number().int().positive(), medicalNote: z.string().max(4000).nullable() }),
          response: { 200: CustomerOut },
        },
      },
      async (req) => {
        permit(req, 'customer.write', now());
        const note = req.body.medicalNote?.trim() ? req.body.medicalNote : null;
        const r = await deps.db.tenant(ctxOf(req), async (tx) => {
          const upd = rowsOf<Row>(
            await tx.execute(sql`update app.customer set medical_note = ${note} ${clearLegacyMedicalNote()}
              where id = ${req.params.id} and version = ${req.body.version} and deleted_at is null
              returning ${COLUMNS}`),
          );
          return upd[0] ?? (await notUpdated(tx, req.params.id, req.body.version));
        });
        return out(r);
      },
    );

    app.delete(
      '/customers/:id',
      {
        preHandler: pre,
        schema: {
          operationId: 'deleteCustomer',
          tags: ['customers'],
          params: z.object({ id: z.uuid() }),
          response: { 204: z.null() },
        },
      },
      async (req, reply) => {
        permit(req, 'customer.delete', now());
        const n = await deps.db.tenant(ctxOf(req), async (tx) => {
          const r = rowsOf<{ id: string }>(
            await tx.execute(
              sql`update app.customer set deleted_at = now() where id = ${req.params.id} and deleted_at is null returning id`,
            ),
          );
          if (r[0])
            await audit(tx, req, {
              action: 'delete',
              tenantId: req.tenant!.tenantId,
              actorId: req.auth!.sub,
              entityType: 'customer',
              entityId: r[0].id,
            });
          return r.length;
        });
        if (n !== 1) throw new HttpError(404, 'not_found', '고객을 찾을 수 없습니다.');
        return reply.status(204).send(null);
      },
    );
  };
}

// SQL만(app.claim_party). tx를 첫 인자로 받고 PG 오류는 매핑하지 않는다(매핑은 routes 트랜잭션 경계).
import type { PrefillCustomer, PrefillRelation } from '@inzent/shared';
import { sql } from 'drizzle-orm';
import { rowsOf, type Tx } from '../../db.js';
import type { Party } from './schemas.js';

export interface ClaimLite {
  id: string;
  tenantId: string;
  ownerUserId: string;
  writable: boolean;
  status: string;
  insuredCustomerId: string | null;
  accidentType: string | null;
  accidentDate: string | null;
  values: Record<string, unknown>;
  schema: unknown;
  insuredBirthDate: string | null;
  templateReviewRequired: boolean;
  signMode: string;
}

/** 쓸 수 없는 청구는 RLS로 0행(잠그지 않음). 호출부는 claim 조회와 함께 404·403을 가른다 */
export async function lockClaim(tx: Tx, id: string): Promise<boolean> {
  return (
    rowsOf<{ id: string }>(
      await tx.execute(sql`select id from app.claim where id = ${id} and deleted_at is null for no key update`),
    ).length > 0
  );
}

export async function findClaim(tx: Tx, id: string): Promise<ClaimLite | undefined> {
  return rowsOf<ClaimLite>(
    await tx.execute(sql`select c.id, c.tenant_id as "tenantId", c.owner_user_id as "ownerUserId",
        app.owner_writable(c.owner_user_id) as writable, c.status::text as status,
        c.insured_customer_id as "insuredCustomerId", c.accident_type as "accidentType",
        c.accident_date::text as "accidentDate", c.values, t.schema, c.template_review_required as "templateReviewRequired",c.sign_mode as "signMode",
        (select cu.birth_date::text from app.customer cu where cu.id = c.insured_customer_id) as "insuredBirthDate"
      from app.claim c join ref.claim_template t on t.id = c.template_id where c.id = ${id} and c.deleted_at is null`),
  )[0];
}

export async function listParties(tx: Tx, claimId: string): Promise<Party[]> {
  return rowsOf<Party>(
    await tx.execute(sql`select role::text as role, same_as_role::text as "sameAsRole", customer_id as "customerId", name, phone,
        relation_code as "relationCode", job_text as "jobText", workplace, address
      from app.claim_party where claim_id = ${claimId} order by role`),
  );
}

export async function listRelations(tx: Tx, insuredCustomerId: string): Promise<PrefillRelation[]> {
  return rowsOf<PrefillRelation>(
    await tx.execute(sql`select customer_id as "customerId", related_customer_id as "relatedCustomerId", relation_code as "relationCode"
      from app.customer_relation where customer_id = ${insuredCustomerId}`),
  );
}

/** 청구 담당자의 고객만(0007 RLS와 같은 규칙: 다른 담당자의 고객은 당사자로 저장할 수 없다) */
export async function listPrefillCustomers(
  tx: Tx,
  insuredCustomerId: string,
  ownerUserId: string,
): Promise<PrefillCustomer[]> {
  return rowsOf<PrefillCustomer>(
    await tx.execute(sql`select id, tenant_id as "tenantId", deleted_at::text as "deletedAt", name, phone, birth_date::text as "birthDate",
        null::text as "rrnFront6", null::text as "rrnBack1", false as "hasRrnEnc", job_code as "jobCode", job_text as "jobText",
        workplace_name as "workplaceName", home_address as "homeAddress", home_address_detail as "homeAddressDetail"
      from app.customer where owner_user_id = ${ownerUserId} and deleted_at is null
        and (id = ${insuredCustomerId} or id in (select related_customer_id from app.customer_relation where customer_id = ${insuredCustomerId}))`),
  );
}

export async function hasActiveCustomer(tx: Tx, id: string, ownerUserId: string): Promise<boolean> {
  return (
    rowsOf<{ id: string }>(
      await tx.execute(
        sql`select id from app.customer where id = ${id} and owner_user_id = ${ownerUserId} and deleted_at is null`,
      ),
    ).length > 0
  );
}

export async function deleteParty(tx: Tx, claimId: string, role: string): Promise<void> {
  await tx.execute(sql`delete from app.claim_party where claim_id = ${claimId} and role = ${role}::app.party_role`);
}

export async function updateParty(tx: Tx, claimId: string, p: Party): Promise<void> {
  await tx.execute(sql`update app.claim_party set name = ${p.name}, phone = ${p.phone}, relation_code = ${p.relationCode},
      job_text = ${p.jobText}, workplace = ${p.workplace}, address = ${p.address}
    where claim_id = ${claimId} and role = ${p.role}::app.party_role`);
}

export async function insertParty(tx: Tx, tenantId: string, claimId: string, p: Party): Promise<void> {
  await tx.execute(sql`insert into app.claim_party (tenant_id, claim_id, role, same_as_role, customer_id, name, rrn_front6, rrn_back1,
      phone, relation_code, job_text, workplace, address)
    values (${tenantId}, ${claimId}, ${p.role}::app.party_role, ${p.sameAsRole}::app.party_role, ${p.customerId}::uuid, ${p.name},
      (select rrn_front6 from app.customer where id = ${p.customerId}::uuid), (select rrn_back1 from app.customer where id = ${p.customerId}::uuid),
      ${p.phone}, ${p.relationCode}, ${p.jobText}, ${p.workplace}, ${p.address})`);
}

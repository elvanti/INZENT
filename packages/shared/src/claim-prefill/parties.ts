// 청구 당사자 자동 채움(F09). 근거: plan/schema.md app.claim_party(작성 시점 스냅샷, same_as_role),
// app.customer, app.customer_relation("customer 기준 related는 ~이다"), §4-1(암호문 복사는 DB 함수 copy_party_from_customer).
// 민감 평문은 다루지 않는다: 주민번호 13자리 암호문은 "어느 고객에서 복사할지"(rrnEncFromCustomerId)만 표시.
import type { PARTY_ROLES } from '../codes.js';
import type { PartyRequirement } from '../templates/engine.js';

type Role = (typeof PARTY_ROLES)[number];

/** 자동 채움에 쓰는 고객 비민감 값(app.customer 일부). */
export interface PrefillCustomer {
  id: string;
  tenantId: string;
  deletedAt: string | null;
  name: string;
  phone: string | null;
  birthDate: string | null;
  rrnFront6: string | null;
  rrnBack1: string | null;
  /** rrn_enc 암호문이 있는지(내용은 엔진이 보지 않음) */
  hasRrnEnc: boolean;
  jobCode: string | null;
  jobText: string | null;
  workplaceName: string | null;
  homeAddress: string | null;
  homeAddressDetail: string | null;
}

/** app.customer_relation: customerId 기준 relatedCustomerId는 relationCode이다(PR #7과 같은 한글 코드). */
export interface PrefillRelation {
  customerId: string;
  relatedCustomerId: string;
  relationCode: string;
}

/** app.claim_party 초안(비민감 값). */
export interface ClaimPartyDraft {
  role: Role;
  sameAsRole: Role | null;
  customerId: string | null;
  name: string | null;
  rrnFront6: string | null;
  rrnBack1: string | null;
  /** DB 함수로 rrn_enc를 복사할 고객. null이면 복사하지 않음 */
  rrnEncFromCustomerId: string | null;
  phone: string | null;
  jobCode: string | null;
  jobText: string | null;
  workplace: string | null;
  address: string | null;
  /** 피보험자 기준 관계 */
  relationCode: string | null;
}

export interface ClaimPrefillNotice {
  role: Role;
  code: 'needs_input' | 'not_found' | 'ambiguous_guardian' | 'bad_customer';
  message: string;
}

const GUARDIAN_RELATION: Partial<Record<Role, string>> = { guardian_father: '부', guardian_mother: '모' };
/** 청구서 수익자 관계 → 고객 관계 코드(피보험자 기준 상대) */
const BENEFICIARY_RELATION: Record<string, readonly string[]> = {
  spouse: ['배우자'],
  child: ['자녀'],
  parent: ['부', '모', '부모'],
};
const digits = (s: string | null) => (s ? s.replace(/\D/g, '') || null : null);

function draftFrom(role: Role, c: PrefillCustomer, relationCode: string | null): ClaimPartyDraft {
  const address = [c.homeAddress, c.homeAddressDetail]
    .filter((x) => x && x.trim())
    .join(' ')
    .trim();
  return {
    role,
    sameAsRole: null,
    customerId: c.id,
    name: c.name,
    rrnFront6: c.rrnFront6,
    rrnBack1: c.rrnBack1,
    rrnEncFromCustomerId: c.hasRrnEnc ? c.id : null,
    phone: digits(c.phone),
    jobCode: c.jobCode,
    jobText: c.jobText,
    workplace: c.workplaceName,
    address: address || null,
    relationCode,
  };
}

function sameAsDraft(role: Role, sameAsRole: Role): ClaimPartyDraft {
  return {
    role,
    sameAsRole,
    customerId: null,
    name: null,
    rrnFront6: null,
    rrnBack1: null,
    rrnEncFromCustomerId: null,
    phone: null,
    jobCode: null,
    jobText: null,
    workplace: null,
    address: null,
    relationCode: null,
  };
}

export type ClaimPartyPrefillResult =
  | {
      ok: true;
      drafts: ClaimPartyDraft[];
      header: { insuredCustomerId: string; insuredName: string };
      notices: ClaimPrefillNotice[];
    }
  | { ok: false; reason: 'bad_insured' };

/**
 * 템플릿 당사자(resolveParties 결과)마다 고객 DB로 초안을 만든다. 필수이거나 assign으로 지정한 역할만.
 * 피보험자 = insured, 친권자(부·모) = 피보험자 기준 관계 '부'·'모', same_as가 피보험자를 허용하면 기본 "동일".
 * 삭제되었거나 다른 테넌트인 고객은 쓰지 않는다.
 */
export function planClaimPartyPrefill(input: {
  tenantId: string;
  parties: PartyRequirement[];
  insured: PrefillCustomer;
  customers: PrefillCustomer[];
  relations: PrefillRelation[];
  assign?: Partial<Record<Role, string>>;
  /** 청구서에서 피보험자와 다른 수익자를 지정한 경우 자동 동일 지정을 하지 않는다. */
  separateBeneficiary?: boolean;
  /** 청구 값 beneficiary_relation(spouse·child·parent 등). 별도 수익자를 고객 관계에서 찾을 때 쓴다 */
  beneficiaryRelation?: string;
}): ClaimPartyPrefillResult {
  const { tenantId, parties, insured, relations, assign = {} } = input;
  const usable = (c: PrefillCustomer | undefined): c is PrefillCustomer =>
    !!c && c.tenantId === tenantId && !c.deletedAt;
  if (!usable(insured)) return { ok: false, reason: 'bad_insured' };
  const byId = new Map(input.customers.filter(usable).map((c) => [c.id, c]));
  byId.set(insured.id, insured);
  const relationTo = (id: string) =>
    relations.find((r) => r.customerId === insured.id && r.relatedCustomerId === id)?.relationCode ?? null;

  const drafts: ClaimPartyDraft[] = [];
  const notices: ClaimPrefillNotice[] = [];
  for (const p of parties) {
    const assigned = assign[p.role];
    if (!p.required && !assigned) continue;
    if (p.role === 'insured') {
      drafts.push(draftFrom('insured', insured, '본인'));
      continue;
    }
    if (assigned) {
      const c = byId.get(assigned);
      if (!c) notices.push({ role: p.role, code: 'bad_customer', message: '고를 수 없는 고객입니다(삭제·다른 조직).' });
      else drafts.push(draftFrom(p.role, c, relationTo(c.id)));
      continue;
    }
    const code = GUARDIAN_RELATION[p.role];
    if (code) {
      const mine = relations.filter((r) => r.customerId === insured.id && byId.has(r.relatedCustomerId));
      const matches = [...new Set(mine.filter((r) => r.relationCode === code).map((r) => r.relatedCustomerId))];
      if (matches.length === 1) {
        drafts.push(draftFrom(p.role, byId.get(matches[0]!)!, code));
      } else if (matches.length > 1 || mine.some((r) => r.relationCode === '부모')) {
        notices.push({
          role: p.role,
          code: 'ambiguous_guardian',
          message:
            matches.length > 1
              ? '같은 관계(부·모)의 고객이 여러 명이라 정할 수 없습니다. 직접 고르세요.'
              : '관계가 "부모"로만 되어 있어 아버지·어머니를 정할 수 없습니다. 직접 고르세요.',
        });
      } else {
        notices.push({ role: p.role, code: 'not_found', message: '고객 관계에서 찾지 못했습니다. 직접 고르세요.' });
      }
      continue;
    }
    if (p.same_as.includes('insured') && !(p.role === 'beneficiary' && input.separateBeneficiary)) {
      drafts.push(sameAsDraft(p.role, 'insured'));
      continue;
    }
    // 별도 수익자: 청구서의 관계(배우자·자녀·부모)로 고객 관계에서 한 명만 찾아지면 그 고객으로 채운다(주민번호를 고객 기록에서 쓰게)
    const wanted = p.role === 'beneficiary' ? BENEFICIARY_RELATION[input.beneficiaryRelation ?? ''] : undefined;
    if (wanted) {
      const found = [
        ...new Set(
          relations
            .filter(
              (r) => r.customerId === insured.id && byId.has(r.relatedCustomerId) && wanted.includes(r.relationCode),
            )
            .map((r) => r.relatedCustomerId),
        ),
      ];
      if (found.length === 1) {
        drafts.push(draftFrom(p.role, byId.get(found[0]!)!, relationTo(found[0]!)));
        continue;
      }
    }
    notices.push({ role: p.role, code: 'needs_input', message: '이 역할은 직접 입력하거나 고객을 고르세요.' });
  }
  return { ok: true, drafts, header: { insuredCustomerId: insured.id, insuredName: insured.name }, notices };
}

const FILL_FIELDS = [
  'name',
  'rrnFront6',
  'rrnBack1',
  'rrnEncFromCustomerId',
  'phone',
  'jobCode',
  'jobText',
  'workplace',
  'address',
  'relationCode',
] as const;
type FillField = (typeof FILL_FIELDS)[number];

export interface ClaimPrefillConflict {
  role: Role;
  field: FillField | 'customerId';
  existing: string;
  fromCustomer: string;
}

const empty = (v: unknown) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');
const norm = (f: FillField, v: string) => (f === 'phone' ? v.replace(/\D/g, '') : v.trim());

/**
 * 이미 입력한 초안에 자동 채움을 합친다. 빈 칸만 채우고, 다른 값은 덮어쓰지 않고 conflicts로 알려 준다.
 * 같은 고객의 행에만 빈 칸을 채우고, 사용자가 "동일"로 둔 행·직접 입력한 사람·다른 고객으로 지정한 행은 그대로 둔다.
 * 완전히 빈 행은 자동 채움으로 바꾼다.
 */
export function mergeClaimPartyPrefill(
  existing: ClaimPartyDraft[],
  prefill: ClaimPartyDraft[],
): {
  drafts: ClaimPartyDraft[];
  filled: { role: Role; field: FillField | 'customerId' }[];
  conflicts: ClaimPrefillConflict[];
} {
  const filled: { role: Role; field: FillField | 'customerId' }[] = [];
  const conflicts: ClaimPrefillConflict[] = [];
  const out = existing.map((e) => ({ ...e }));
  for (const p of prefill) {
    const i = out.findIndex((x) => x.role === p.role);
    const e = out[i];
    if (!e) {
      out.push({ ...p });
      continue;
    }
    const untouched = e.customerId === null && e.sameAsRole === null && FILL_FIELDS.every((f) => empty(e[f]));
    if (untouched) {
      // 완전히 빈 행은 자동 채움으로 바꾼다(동일 기본값 포함).
      out[i] = { ...p };
      if (p.customerId) filled.push({ role: p.role, field: 'customerId' });
      for (const f of FILL_FIELDS) if (!empty(p[f])) filled.push({ role: p.role, field: f });
      continue;
    }
    // 사용자가 "동일"로 둔 행, 직접 입력한 사람, 다른 고객으로 지정한 행은 건드리지 않는다.
    // 다른 사람의 값(특히 주민번호 암호문 복사 대상)이 섞이지 않게 같은 고객일 때만 빈 칸을 채운다.
    if (e.sameAsRole !== null || !p.customerId) continue;
    if (e.customerId !== p.customerId) {
      conflicts.push({
        role: p.role,
        field: 'customerId',
        existing: e.customerId ?? '(직접 입력)',
        fromCustomer: p.customerId,
      });
      continue;
    }
    for (const f of FILL_FIELDS) {
      const pv = p[f];
      if (empty(pv)) continue;
      const ev = e[f];
      if (empty(ev)) {
        e[f] = pv;
        filled.push({ role: p.role, field: f });
      } else if (norm(f, ev!) !== norm(f, pv!)) {
        conflicts.push({ role: p.role, field: f, existing: ev!, fromCustomer: pv! });
      }
    }
  }
  return { drafts: out, filled, conflicts };
}

// 청구 서명(F10) 규칙. 근거: plan/schema.md app.signature(불변, UNIQUE(claim_id, party_role),
// preview_sha256 = 서명 시 보여준 미리보기 해시, commitment_sha256 = 비대면 민감 필드 암호문 해시 묶음),
// 템플릿 parties[].signature·same_as, resolveParties()의 필수 여부.
import { PARTY_ROLES } from '../codes.js';
import type { PartyRequirement } from '../templates/engine.js';
import { parseKstTime } from '../time/kst.js';

export type ClaimPartyRole = (typeof PARTY_ROLES)[number];

/** app.signature 한 행(이미지·획 데이터는 파일 ID로만). */
export interface ClaimSignature {
  id: string;
  claimId: string;
  partyRole: ClaimPartyRole;
  signerName: string;
  method: 'in_person' | 'untact';
  signatureRequestId: string | null;
  imageFileId: string;
  previewSha256: string;
  commitmentSha256: string | null;
  consentDocumentIds: string[];
  ip: string | null;
  userAgent: string | null;
  signedAt: string;
  createdAt: string;
}

export interface ClaimSignatureIssue {
  code:
    | 'bad_method'
    | 'missing_request'
    | 'unexpected_request'
    | 'missing_commitment'
    | 'bad_hash'
    | 'missing_name'
    | 'missing_image'
    | 'bad_date'
    | 'bad_role'
    | 'wrong_claim'
    | 'duplicate_role'
    | 'unexpected_role'
    | 'bad_same_as'
    | 'no_signers';
  message: string;
  role?: string;
}

const HEX64 = /^[0-9a-fA-F]{64}$/;

/** 서명 행 한 건의 형식 검증. 빈 배열이면 정상. */
export function validateClaimSignature(s: ClaimSignature): ClaimSignatureIssue[] {
  const out: ClaimSignatureIssue[] = [];
  if (s.method !== 'in_person' && s.method !== 'untact')
    out.push({ code: 'bad_method', message: '서명 방법은 대면 또는 비대면입니다.' });
  if (s.method === 'untact') {
    if (!s.signatureRequestId)
      out.push({ code: 'missing_request', message: '비대면 서명은 서명 링크 기록이 필요합니다.' });
    if (!s.commitmentSha256)
      out.push({ code: 'missing_commitment', message: '비대면 서명은 입력값 묶음 해시(commitment)가 필요합니다.' });
  } else if (s.method === 'in_person' && s.signatureRequestId) {
    out.push({ code: 'unexpected_request', message: '대면 서명에는 서명 링크 기록이 없어야 합니다.' });
  }
  if (!HEX64.test(s.previewSha256 ?? '') || (s.commitmentSha256 !== null && !HEX64.test(s.commitmentSha256 ?? '')))
    out.push({ code: 'bad_hash', message: '해시는 sha256 16진수 64자리여야 합니다.' });
  if (!s.signerName?.trim()) out.push({ code: 'missing_name', message: '서명자 이름이 없습니다.' });
  if (!s.imageFileId) out.push({ code: 'missing_image', message: '서명 이미지가 없습니다.' });
  if (Number.isNaN(parseKstTime(s.signedAt))) out.push({ code: 'bad_date', message: '서명 시각을 읽을 수 없습니다.' });
  if (!(PARTY_ROLES as readonly string[]).includes(s.partyRole))
    out.push({ code: 'bad_role', message: '알 수 없는 서명 역할입니다.' });
  return out;
}

export interface ClaimSignatureCheck {
  ready: boolean;
  /** 서명이 있어야 하는데 없는 역할 */
  missing: ClaimPartyRole[];
  /** 서명 뒤 문서가 바뀌어 다시 서명해야 하는 역할 */
  stale: ClaimPartyRole[];
  /** 서명이 끝난(유효한) 역할 */
  signed: ClaimPartyRole[];
  issues: ClaimSignatureIssue[];
}

/**
 * 청구 서명 점검. 서명 대상이면서 필수인 역할마다 유효한 서명이 있어야 한다.
 * sameAs[role] = other 이고 템플릿이 role의 same_as에 other를 허용하면 other의 서명이 role을 대신한다.
 * 서명 미리보기 해시가 현재 문서 해시와 다르면 stale(재서명). 애매하면 완료가 아니다.
 */
export function checkClaimSignatures(input: {
  claimId: string;
  parties: PartyRequirement[];
  signatures: ClaimSignature[];
  currentPreviewSha256: string;
  sameAs?: Partial<Record<ClaimPartyRole, ClaimPartyRole>>;
}): ClaimSignatureCheck {
  const { claimId, parties, signatures, sameAs = {} } = input;
  const current = input.currentPreviewSha256.toLowerCase();
  const issues: ClaimSignatureIssue[] = [];
  const byRole = new Map<string, ClaimSignature>();
  const templateRoles = new Set(parties.map((p) => p.role));

  for (const s of signatures) {
    if (s.claimId !== claimId) {
      issues.push({ code: 'wrong_claim', role: s.partyRole, message: '다른 청구의 서명이 섞여 있습니다.' });
      continue;
    }
    for (const i of validateClaimSignature(s)) issues.push({ ...i, role: s.partyRole });
    if (byRole.has(s.partyRole)) {
      issues.push({ code: 'duplicate_role', role: s.partyRole, message: '같은 역할의 서명이 두 개 있습니다.' });
    }
    if (!templateRoles.has(s.partyRole)) {
      issues.push({ code: 'unexpected_role', role: s.partyRole, message: '이 청구 양식에 없는 역할의 서명입니다.' });
    }
    byRole.set(s.partyRole, s);
  }

  const needed = parties.filter((p) => p.signature && p.required);
  if (needed.length === 0) issues.push({ code: 'no_signers', message: '서명할 사람이 정해지지 않았습니다.' });

  const missing: ClaimPartyRole[] = [];
  const stale: ClaimPartyRole[] = [];
  const signed: ClaimPartyRole[] = [];
  for (const p of needed) {
    // 동일 연쇄를 따라간다(예: 청구인 = 수익자 = 피보험자). 각 단계가 그 역할의 템플릿 same_as에 있어야 하고 순환은 안 된다.
    let source: ClaimPartyRole = p.role;
    const seen = new Set<ClaimPartyRole>([p.role]);
    let broken = false;
    for (let alias = sameAs[source]; alias; alias = sameAs[source]) {
      const at = parties.find((x) => x.role === source);
      if (!at || !at.same_as.includes(alias) || seen.has(alias)) {
        broken = true;
        break;
      }
      seen.add(alias);
      source = alias;
    }
    if (broken) {
      issues.push({ code: 'bad_same_as', role: p.role, message: '이 역할은 그 역할과 "동일"로 둘 수 없습니다.' });
      missing.push(p.role);
      continue;
    }
    const s = byRole.get(source);
    if (!s || validateClaimSignature(s).length > 0) {
      missing.push(p.role);
      continue;
    }
    if (s.previewSha256.toLowerCase() !== current) {
      stale.push(p.role);
      continue;
    }
    signed.push(p.role);
  }

  return {
    ready: needed.length > 0 && missing.length === 0 && stale.length === 0 && issues.length === 0,
    missing,
    stale,
    signed,
    issues,
  };
}

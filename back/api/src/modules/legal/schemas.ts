// zod 요청·응답 스키마(OpenAPI 원천). 동의 판정은 shared resolvePlannerLegal.
import { PLANNER_CONSENT_TYPES } from '@bozone/shared';
import { z } from 'zod';

export const LegalType = z.enum(PLANNER_CONSENT_TYPES);

export const LegalVersionOut = z.object({
  id: z.uuid(),
  consentType: LegalType,
  title: z.string(),
  version: z.string(),
  effectiveAt: z.string(),
  retiredAt: z.string().nullable(),
  requiresReconsent: z.boolean(),
});

export const LegalDocumentOut = LegalVersionOut.extend({
  /** 본문(문단을 줄바꿈으로 이은 평문). `## `로 시작하는 줄은 제목 */
  body: z.string(),
  /** 본문 UTF-8의 sha256(hex). 동의 근거 고정 */
  bodySha256: z.string(),
});

export const LegalDocumentsOut = z.object({
  /** 지금 시행 중인 문서(종류마다 1개, 본문 포함) */
  items: z.array(LegalDocumentOut),
  /** 시행된 적 있는 모든 버전(본문 없음, 최신 먼저) */
  versions: z.array(LegalVersionOut),
});

export const MyLegalOut = z.object({
  /** 하나라도 동의(재동의)가 필요하면 true */
  pending: z.boolean(),
  items: z.array(
    z.object({
      consentType: LegalType,
      title: z.string(),
      current: z.object({ id: z.uuid(), version: z.string(), effectiveAt: z.string() }).nullable(),
      acceptedVersion: z.string().nullable(),
      acceptedAt: z.string().nullable(),
      pending: z.boolean(),
    }),
  ),
});

export const AcceptBody = z.object({
  consentDocumentIds: z.array(z.uuid()).min(1).max(PLANNER_CONSENT_TYPES.length),
});

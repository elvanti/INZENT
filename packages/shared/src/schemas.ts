// zod 스키마(단일 원천, plan/extensibility.md §7). 코드값 enum 과 DeliveryPort capabilities 만 둔다.
import { z } from 'zod';
import * as c from './codes.js';
import { PLATFORM_ROLES, TENANT_ROLES } from './roles.js';

export const tenantRoleSchema = z.enum(TENANT_ROLES);
export const platformRoleSchema = z.enum(PLATFORM_ROLES);
export const claimStatusSchema = z.enum(c.CLAIM_STATUSES);
export const targetStatusSchema = z.enum(c.TARGET_STATUSES);
export const faxStatusSchema = z.enum(c.FAX_STATUSES);
export const sigreqStatusSchema = z.enum(c.SIGREQ_STATUSES);
export const partyRoleSchema = z.enum(c.PARTY_ROLES);
export const filePurposeSchema = z.enum(c.FILE_PURPOSES);
export const usageKindSchema = z.enum(c.USAGE_KINDS);
export const customerTypeSchema = z.enum(c.CUSTOMER_TYPES);
export const guardianModeSchema = z.enum(c.GUARDIAN_MODES);
export const accidentTypeSchema = z.enum(c.ACCIDENT_TYPES);
export const paymentTypeSchema = z.enum(c.PAYMENT_TYPES);
export const deliveryChannelSchema = z.enum(c.DELIVERY_CHANNELS);

// plan/extensibility.md §5-1 capabilities()
export const deliveryCapabilitiesSchema = z.object({
  automaticStatus: z.boolean(),
  cancel: z.enum(['none', 'before_handoff', 'reserved_only']),
  plaintextRecipient: z.enum(c.PLAINTEXT_RECIPIENTS),
  requiresHuman: z.boolean(),
});

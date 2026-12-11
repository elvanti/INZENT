// zod 요청·응답 스키마(OpenAPI 원천). 조직·팀·구성원 배치·참여 승인(0057), 1일 통계(0058).
import { JOIN_CODE_LENGTH, normalizeJoinCode, TENANT_ROLES } from '@inzent/shared';
import { z } from 'zod';

/** 한 번에 승인·거절하는 최대 인원. 한 트랜잭션이 감사 체인 잠금을 오래 쥐지 않게 나눠 보낸다 */
export const BULK_MAX = 100;
/** 통계 조회 최대 기간(일) */
export const STATS_MAX_DAYS = 366;

const Role = z.enum(TENANT_ROLES);
/** 사람이 친 코드(하이픈·공백·소문자·O/I/L 허용) → 정규화한 8자. 틀리면 400 */
export const JoinCode = z
  .string()
  .max(JOIN_CODE_LENGTH + 8)
  .transform((v, c) => {
    const n = normalizeJoinCode(v);
    if (!n) c.addIssue({ code: 'custom', message: '조직 코드 형식이 아닙니다.' });
    return n ?? z.NEVER;
  });
const Name = z.string().trim().min(1).max(50);
/** 숫자만 8~12자리(하이픈·공백은 지운다). 빈 문자열은 지우기 */
const Phone = z
  .string()
  .max(20)
  .transform((v) => v.replace(/[\s-]/g, ''))
  .refine((v) => v === '' || /^[0-9]{8,12}$/.test(v), '전화번호 형식이 아닙니다.');

export const JoinPreviewOut = z.object({
  tenantName: z.string(),
  teams: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export const JoinMembersQuery = z.object({ teamId: z.uuid().optional() });
export const JoinMembersOut = z.object({ members: z.array(z.object({ userId: z.uuid(), name: z.string() })) });

export const JoinRequestIn = z.object({
  code: JoinCode,
  teamId: z.uuid().nullish(),
  parentUserId: z.uuid().nullish(),
});
export const MyJoinRequestsOut = z.object({
  requests: z.array(
    z.object({ tenantId: z.uuid(), tenantName: z.string(), teamName: z.string().nullable(), requestedAt: z.string() }),
  ),
});

export const OrgOut = z.object({
  tenantId: z.uuid(),
  kind: z.enum(['solo', 'org']),
  name: z.string(),
  phone: z.string().nullable(),
  intro: z.string().nullable(),
  /** 보조에게는 null(코드를 볼 수 없다) */
  joinCode: z.string().nullable(),
  officers: z.array(z.object({ userId: z.uuid(), name: z.string(), office: z.enum(['owner', 'admin']) })),
});
export const OrgPatchIn = z
  .object({ name: Name.optional(), phone: Phone.optional(), intro: z.string().trim().max(1000).optional() })
  .refine((v) => Object.keys(v).length > 0, '바꿀 항목이 없습니다.');
export const JoinCodeOut = z.object({ joinCode: z.string() });

export const TeamOut = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  leaderUserId: z.uuid().nullable(),
});
export const TeamIn = z.object({ name: Name, description: z.string().trim().max(500).nullish() });
export const TeamPatchIn = z
  .object({ name: Name.optional(), description: z.string().trim().max(500).nullable().optional() })
  .refine((v) => Object.keys(v).length > 0, '바꿀 항목이 없습니다.');
export const LeaderIn = z.object({ userId: z.uuid().nullable() });

export const ChartOut = z.object({
  teams: z.array(TeamOut),
  members: z.array(
    z.object({
      userId: z.uuid(),
      name: z.string(),
      role: Role,
      teamId: z.uuid().nullable(),
      parentUserId: z.uuid().nullable(),
    }),
  ),
});

export const PendingOut = z.object({
  requests: z.array(
    z.object({
      userId: z.uuid(),
      name: z.string(),
      email: z.string(),
      teamId: z.uuid().nullable(),
      parentUserId: z.uuid().nullable(),
      requestedAt: z.string(),
    }),
  ),
});
export const ApproveIn = z.object({
  items: z
    .array(
      z.object({
        userId: z.uuid(),
        role: z.enum(['admin', 'planner', 'assistant']),
        teamId: z.uuid().nullable(),
        parentUserId: z.uuid().nullish(),
      }),
    )
    .min(1)
    .max(BULK_MAX),
});
export const RejectIn = z.object({ userIds: z.array(z.uuid()).min(1).max(BULK_MAX) });
/** 건마다 결과. 하나가 실패해도 나머지는 처리한다(건마다 savepoint) */
export const BulkOut = z.object({
  results: z.array(
    z.object({ userId: z.uuid(), ok: z.boolean(), code: z.string().optional(), message: z.string().optional() }),
  ),
});

export const PlacementIn = z.object({ teamId: z.uuid().nullable(), parentUserId: z.uuid().nullable() });
export const OfficeIn = z.object({ office: z.enum(['owner', 'admin']).nullable() });

const Day = z.iso.date();
export const StatsQuery = z.object({ metric: z.string().max(41), from: Day, to: Day, teamId: z.uuid().optional() });
export const StatsOut = z.object({
  metric: z.string(),
  unit: z.enum(['count', 'ratio', 'krw']),
  points: z.array(z.object({ day: z.string(), value: z.number(), base: z.number().nullable() })),
});

export const SignupOrgIn = z.object({ orgName: Name });
export const SignupJoinIn = z.object({
  code: JoinCode,
  teamId: z.uuid().nullish(),
  parentUserId: z.uuid().nullish(),
});

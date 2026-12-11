// 조직·팀·구성원 도메인의 유일한 공개 면(설계 docs/superpowers/specs/2026-12-09-org-signup-design.md §4).
export type { OrgRole } from './domain/roles.js';
export {
  JOIN_CODE_ALPHABET,
  JOIN_CODE_LENGTH,
  formatJoinCode,
  generateJoinCode,
  joinLinkPath,
  normalizeJoinCode,
} from './domain/join-code.js';
export type { OrgMember, OrgNode, OrgTeam } from './domain/hierarchy.js';
export { buildOrgChart, defaultParent, parentIndex, wouldCreateCycle, type ParentIndex } from './domain/hierarchy.js';
export type { Actor, ApprovalDecision, JoinRequest, Placement } from './domain/approval.js';
export { APPROVAL_DENIED_MESSAGES, canApprove, canPlace } from './domain/approval.js';

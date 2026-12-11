// 권한 카탈로그. 근거: plan/extensibility.md E3(권한 이름 기반 인가, 이름은 추가만·의미 변경 금지),
// plan/scope-draft.md S02(역할), D-024 문지기(TASK-033: 열람·전송·반출·기기 승인·분실 선언에 MFA 신선도).
// sensitive = 민감정보 복호화·평문이 밖으로 나가는 권한. mfa = 최근 MFA(mfa_at) 필요.
// scope = tenant(테넌트 역할) / platform(운영) / support(대리 접속 승인으로만 부여, 역할 표에 없음).
// 모든 표는 동결한다: 실행 중에 고쳐 권한을 올리지 못하게.

export interface RbacPermissionInfo {
  label: string;
  scope: 'tenant' | 'platform' | 'support';
  sensitive: boolean;
  mfa: boolean;
}

const p = (label: string, scope: RbacPermissionInfo['scope'], sensitive = false, mfa = sensitive): RbacPermissionInfo =>
  Object.freeze({ label, scope, sensitive, mfa });

export const RBAC_PERMISSIONS = Object.freeze({
  'customer.read': p('고객 조회(비민감)', 'tenant'),
  'customer.write': p('고객 등록·수정', 'tenant'),
  'customer.delete': p('고객 삭제', 'tenant'),
  'customer.import': p('고객 엑셀 일괄 등록', 'tenant'),
  'customer.sensitive.read': p('주민번호·계좌 원문 열람', 'tenant', true),
  'consent.record': p('동의·위임 기록', 'tenant'),
  'policy.read': p('보험내역 조회', 'tenant'),
  'policy.write': p('보험내역 등록·수정', 'tenant'),
  'claim.read': p('청구 조회', 'tenant'),
  'claim.write': p('청구 작성·수정·재청구', 'tenant'),
  'claim.delete': p('청구 삭제', 'tenant'),
  'claim.send': p('청구서 전송', 'tenant', true),
  'claim.export': p('청구내역 엑셀(마스킹)', 'tenant'),
  'claim.export_unmasked': p('청구내역 엑셀(마스킹 해제)', 'tenant', true),
  'signing_link.send': p('비대면 서명 링크 발송·재발송', 'tenant'),
  'signing_link.revoke': p('비대면 서명 링크 회수', 'tenant'),
  'device.approve': p('새 기기 승인(키 재래핑)', 'tenant', true),
  'key.loss_declare': p('키 분실 선언(덮어쓰기)', 'tenant', false, true),
  'member.invite': p('구성원 초대', 'tenant'),
  'member.manage': p('구성원 역할 변경·내보내기', 'tenant'),
  'tenant.settings': p('조직 설정', 'tenant'),
  'tenant.billing': p('요금제·결제 변경', 'tenant', false, true),
  'tenant.export': p('전체 데이터 반출', 'tenant', true),
  'tenant.close': p('조직 해지', 'tenant', false, true),
  'tenant.transfer_ownership': p('소유권 이전', 'tenant', false, true),
  'audit.read': p('감사 로그 전체 열람', 'tenant'),
  'audit.read_self': p('내 감사 로그 열람', 'tenant'),
  'usage.read': p('사용량 조회', 'tenant'),
  // 조직·팀(0057, 설계 docs/superpowers/specs/2026-12-09-org-signup-design.md §2). "자기 팀" 범위는 DB 함수·정책이 본다
  'join_code.read': p('조직 코드·가입 링크 보기', 'tenant'),
  'join_code.rotate': p('조직 코드 다시 발급', 'tenant'),
  'team.manage': p('팀 만들기·지우기', 'tenant'),
  'team.update': p('팀 이름·설명 고치기', 'tenant'),
  'team.lead.appoint': p('팀장 임명', 'tenant'),
  'member.approve': p('조직 참여 승인·거절', 'tenant'),
  'member.place': p('구성원 팀·상위자 바꾸기', 'tenant'),
  'platform.tenant.read': p('테넌트 목록·상태 조회(운영)', 'platform'),
  'platform.plan.manage': p('요금제 관리(운영)', 'platform'),
  'platform.usage.read': p('전체 사용량 조회(운영)', 'platform'),
  'platform.insurer.manage': p('보험사 마스터 관리(운영)', 'platform'),
  'platform.template.manage': p('청구 템플릿 관리(운영)', 'platform'),
  'support.tenant.read': p('대리 접속 중 테넌트 비민감 조회', 'support'),
} as const satisfies Record<string, RbacPermissionInfo>);

export type RbacPermission = keyof typeof RBAC_PERMISSIONS;
export const RBAC_PERMISSION_NAMES: readonly RbacPermission[] = Object.freeze(
  Object.keys(RBAC_PERMISSIONS) as RbacPermission[],
);

export function isRbacPermission(name: string): name is RbacPermission {
  return Object.hasOwn(RBAC_PERMISSIONS, name);
}

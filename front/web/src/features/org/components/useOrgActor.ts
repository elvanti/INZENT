import type { Actor } from '@inzent/shared';
import type { TenantRole } from '../../../platform/api/auth';
import { selectActiveMembership, selectSession } from '../../../state/sessionSlice';
import { useAppSelector } from '../../../state/store';
import { ledTeamOf, type Chart } from '../model/orgChart';

/** 지금 사람의 역할·이끄는 팀(조직도에서 찾는다). 화면 판정(canApprove·canPlace)용, 최종은 DB */
export function useOrgActor(chart: Chart | undefined): Actor & { role: TenantRole } {
  const active = useAppSelector(selectActiveMembership);
  const userId = useAppSelector(selectSession).me?.user.id ?? '';
  const role: TenantRole = active?.role ?? 'assistant';
  return { userId, role, ledTeamId: role === 'team_lead' ? ledTeamOf(chart, userId) : null };
}

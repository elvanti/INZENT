import { useSearchParams } from 'react-router';
import { roleCan } from '@inzent/shared';
import { PageHeader, Tabs, type TabItem } from '@inzent/ui';
import { selectActiveMembership } from '../../state/sessionSlice';
import { useAppSelector } from '../../state/store';
import { JoinRequestsSection } from './components/JoinRequestsSection';
import { OrganizationPanel } from './components/OrganizationPanel';
import { OrgChartSection } from './components/OrgChartSection';
import { OrgProfileSection } from './components/OrgProfileSection';
import { TeamsSection } from './components/TeamsSection';

type Tab = 'members' | 'requests' | 'chart' | 'teams' | 'profile';

/**
 * 조직: 조직도·팀·조직 정보는 구성원 모두, 승인 대기는 대표자·관리자·팀장, 구성원·초대·배정·팩스는 대표자·관리자.
 * 고른 탭은 주소(?tab=)에 둔다(새로 고침·링크 공유에도 그대로).
 */
export function OrganizationPage() {
  const role = useAppSelector(selectActiveMembership)?.role;
  const [params, setParams] = useSearchParams();
  const can = (p: Parameters<typeof roleCan>[1]) => !!role && roleCan(role, p);
  const items: TabItem<Tab>[] = [
    ...(can('member.manage')
      ? [{ value: 'members' as const, label: '구성원·초대', content: <OrganizationPanel /> }]
      : []),
    ...(can('member.approve')
      ? [{ value: 'requests' as const, label: '승인 대기', content: <JoinRequestsSection /> }]
      : []),
    { value: 'chart', label: '조직도', content: <OrgChartSection /> },
    { value: 'teams', label: '팀', content: <TeamsSection /> },
    { value: 'profile', label: '조직 정보', content: <OrgProfileSection /> },
  ];
  const asked = params.get('tab');
  const tab = items.find((i) => i.value === asked)?.value ?? items[0]!.value;
  return (
    <>
      <PageHeader title="조직 관리" />
      <Tabs
        aria-label="조직 관리"
        value={tab}
        onValueChange={(v) => setParams({ tab: v }, { replace: true })}
        items={items}
      />
    </>
  );
}

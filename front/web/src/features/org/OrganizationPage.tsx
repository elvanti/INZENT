import { PageHeader } from '@bozone/ui';
import { OrganizationPanel } from './components/OrganizationPanel';

/** 조직 관리(소유자·관리자): 구성원 역할, 초대, 보조자 배정, 팩스(팝빌) 설정 */
export function OrganizationPage() {
  return (
    <>
      <PageHeader title="조직 관리" />
      <OrganizationPanel />
    </>
  );
}

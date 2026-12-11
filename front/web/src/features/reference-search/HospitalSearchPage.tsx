import { PageHeader } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { FacilitySearch } from './components/FacilitySearch';

/** 병원 찾기(심평원 병원정보서비스). 이름·지역·종별·진료과목으로 찾는다 */
export function HospitalSearchPage() {
  return (
    <div className={page.stack}>
      <PageHeader title="병원 찾기" description="이름·지역·종별·진료과목이나 내 주변으로 병원과 의원을 찾습니다." />
      <FacilitySearch what="hospital" />
    </div>
  );
}

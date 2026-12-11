import { PageHeader } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { FacilitySearch } from './components/FacilitySearch';

/** 약국 찾기(심평원 약국정보서비스). 이름·지역으로 찾는다 */
export function PharmacySearchPage() {
  return (
    <div className={page.stack}>
      <PageHeader title="약국 찾기" description="이름·지역(시도·읍면동)이나 내 주변으로 약국을 찾습니다." />
      <FacilitySearch what="pharmacy" />
    </div>
  );
}

import { useLocation } from 'react-router';
import { PageHeader } from '@inzent/ui';
import page from '@inzent/ui/styles/page.module.css';
import { FacilitySearch } from './components/FacilitySearch';
import { areaOf } from './model/facility';

/** 약국 찾기(심평원 약국정보서비스). 이름·지역으로 찾는다 */
export function PharmacySearchPage() {
  // 고객 상세에서 지역을 들고 왔으면 그 지역으로 바로 찾는다. 다른 지역으로 다시 오면 처음부터(key)
  const area = areaOf(useLocation().state);
  return (
    <div className={page.stack}>
      <PageHeader title="약국 찾기" description="이름·지역(시도·읍면동)이나 내 주변으로 약국을 찾습니다." />
      <FacilitySearch key={area ? `${area.sido}:${area.emdong}` : '-'} what="pharmacy" area={area} />
    </div>
  );
}

import { Link } from 'react-router';
import { addressArea } from '@inzent/shared';
import type { FacilityLinkState } from '../../reference-search';
import styles from './customers.module.css';

/**
 * 고객 집 주소의 시도·읍면동으로 병원·약국 찾기를 여는 링크. 주소를 좌표로 바꾸지 않아 바깥으로 보내는 것은 지역 이름뿐이고,
 * 지역은 URL 이 아니라 라우터 상태로 넘긴다(서버 접근 로그에 남지 않게). 주소에서 읍면동을 못 찾으면 그리지 않는다.
 */
export function NearbyLinks({ address }: { address: string | null }) {
  const area = addressArea(address);
  if (!area) return null;
  const state: FacilityLinkState = {
    facilityArea: { sido: area.sido, emdong: area.emdong, label: `고객 집 주소 근처 ${area.sidoLabel}` },
  };
  return (
    <span className={styles.nearby}>
      <Link to="/tools/hospital" state={state} aria-label={`${area.emdong} 근처 병원 찾기`}>
        근처 병원
      </Link>
      <Link to="/tools/pharmacy" state={state} aria-label={`${area.emdong} 근처 약국 찾기`}>
        근처 약국
      </Link>
    </span>
  );
}

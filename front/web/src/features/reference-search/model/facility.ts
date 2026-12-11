// 병원·약국 찾기: 검색 조건 → API 인자, 표시용 손질(순수 로직)
import type { SearchHospitalsApiArg } from '../../../platform/api/generated';

/** 내 주변: 위도·경도(브라우저 위치)와 반경(m) */
export type Near = { lat: number; lng: number; radius: number };
export type FacilityFilter = {
  name: string;
  sido: string;
  emdong: string;
  kind: string;
  dept: string;
  near?: Near;
};
export const EMPTY_FILTER: FacilityFilter = { name: '', sido: '', emdong: '', kind: '', dept: '' };

/** 서버가 받는 조건: 이름·시도·읍면동 중 하나는 있어야 한다(종별·진료과목만으로는 전국 목록이라 막는다) */
export const isNarrowed = (f: FacilityFilter) => Boolean(f.name.trim() || f.sido || f.emdong.trim());

/** 빈 칸은 빼고 넘긴다. 코드 값은 화면 선택지(서버와 같은 코드표)에서만 온다 */
export function toArgs(f: FacilityFilter, page: number): SearchHospitalsApiArg {
  const a: Record<string, string | number> = { page };
  if (f.name.trim()) a.name = f.name.trim();
  if (f.sido) a.sido = f.sido;
  if (f.emdong.trim()) a.emdong = f.emdong.trim();
  if (f.kind) a.kind = f.kind;
  if (f.dept) a.dept = f.dept;
  if (f.near) {
    a.lat = f.near.lat;
    a.lng = f.near.lng;
    a.radius = f.near.radius;
  }
  return a as SearchHospitalsApiArg;
}

/** 내 주변 반경 선택지(서버가 받는 값과 같다) */
export const NEAR_RADII = [500, 1000, 3000, 5000] as const;
export const DEFAULT_RADIUS = 1000;

/** 거리(m) → '350m', '1.2km' */
export const distanceText = (m: number) =>
  m < 1000 ? `${m}m` : `${(m / 1000).toFixed(m < 10_000 ? 1 : 0).replace(/\.0$/, '')}km`;

/** 위치를 못 얻었을 때 안내 */
export function locateErrorText(f: 'unsupported' | 'denied' | 'unavailable'): string {
  if (f === 'unsupported') return '이 브라우저는 위치 찾기를 지원하지 않습니다. 지역으로 찾아 주세요.';
  if (f === 'denied')
    return '위치 사용이 허용되지 않았습니다. 브라우저 주소창의 위치 권한을 허용하거나 지역으로 찾아 주세요.';
  return '지금 위치를 확인하지 못했습니다. 잠시 후 다시 시도하거나 지역으로 찾아 주세요.';
}

/** 개설일자 20110309 → 2011.03.09 */
export const openedText = (d: string) => (/^\d{8}$/.test(d) ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}` : '');

/** 홈페이지는 http(s) 주소만 링크로 연다. 'www.' 로 시작하면 http:// 를 붙인다. 그 밖(javascript: 등)은 보이지 않는다 */
export function homepageHref(u: string): string | null {
  const s = u.trim();
  if (/^https?:\/\/[^\s]+$/i.test(s)) return s;
  if (/^www\.[^\s/]+\.[^\s]+$/i.test(s)) return `http://${s}`;
  return null;
}

/** 전화 걸기 링크용: 숫자·+ 만 */
export const telHref = (phone: string) => {
  const d = phone.replace(/[^\d+]/g, '');
  return d.length >= 7 ? `tel:${d}` : null;
};

/** 다른 화면(고객 상세)이 병원·약국 찾기를 지역으로 열 때 넘기는 라우터 상태. 주소가 URL(서버 접근 로그)에 남지 않게 상태로 넘긴다 */
export type FacilityArea = { sido: string; emdong: string; label: string };
export type FacilityLinkState = { facilityArea?: FacilityArea };

export function areaOf(state: unknown): FacilityArea | null {
  const a = (state as FacilityLinkState | null)?.facilityArea;
  return a && typeof a.sido === 'string' && typeof a.emdong === 'string' && typeof a.label === 'string' ? a : null;
}

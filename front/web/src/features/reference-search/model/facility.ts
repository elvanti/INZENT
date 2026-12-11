// 병원·약국 찾기: 검색 조건 → API 인자, 표시용 손질(순수 로직)
import type { SearchHospitalsApiArg } from '../../../platform/api/generated';

export type FacilityFilter = { name: string; sido: string; emdong: string; kind: string; dept: string };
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
  return a as SearchHospitalsApiArg;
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

// 병원·약국 찾기: 검색 조건 → API 인자, 표시용 손질(순수 로직)
import type { SearchHospitalsApiArg, SearchHospitalsApiResponse } from '../../../platform/api/generated';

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

// ── 세부정보(심평원 상세정보 파일, 0062) ──

export type FacilityItem = SearchHospitalsApiResponse['items'][number];
export type FacilityDetail = NonNullable<FacilityItem['detail']>;
export type OpeningHours = NonNullable<FacilityDetail['hours']>[number];
export type TransitInfo = FacilityItem['transit'][number];

const DAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'] as const;
const clock = (hhmm: string) => `${hhmm.slice(0, 2)}:${hhmm.slice(2)}`;
export const hoursText = (h: OpeningHours) => (h ? `${clock(h.open)}–${clock(h.close)}` : '');

/** 요일별 진료시간 줄(월요일부터). 모르는 날은 '정보 없음' */
export function weekHours(hours: readonly OpeningHours[]): { day: string; text: string }[] {
  return [1, 2, 3, 4, 5, 6, 0].map((i) => ({ day: DAY_NAMES[i]!, text: hoursText(hours[i] ?? null) || '정보 없음' }));
}

/** 한국 시각의 요일(0=일)·시분('HHMM'). 설계사 기기 시간대와 상관없이 병원 시간과 맞춘다 */
export function koreaNow(now: Date): { day: number; hhmm: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Seoul',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  return { day, hhmm: `${get('hour')}${get('minute')}` };
}

export type TodayStatus = { text: string; open: boolean };
/**
 * 오늘 진료시간과 지금 진료 중인지. 진료시간 자료가 없으면 null.
 * 닫는 시각이 여는 시각보다 이르면(2200–0200) 자정을 넘는 진료라, 새벽에는 전날 진료시간 안인지도 본다.
 * 점심시간·공휴일은 자료가 글로만 있어 따지지 않는다(화면에 따로 보인다).
 */
export function todayStatus(hours: readonly OpeningHours[] | null, now: Date): TodayStatus | null {
  if (!hours) return null;
  const { day, hhmm } = koreaNow(now);
  const prev = hours[(day + 6) % 7] ?? null;
  // 전날 밤에 시작한 진료가 아직 이어지는 새벽
  if (prev && prev.close < prev.open && hhmm < prev.close)
    return { text: `어제부터 ${hoursText(prev)} · 지금 진료 중`, open: true };
  const h = hours[day] ?? null;
  if (!h) return { text: '오늘은 진료시간 정보가 없습니다', open: false };
  const overnight = h.close < h.open;
  const open = overnight ? h.open <= hhmm : h.open <= hhmm && hhmm < h.close;
  const when = open ? '지금 진료 중' : hhmm < h.open ? '진료 전' : '진료 끝';
  return { text: `오늘 ${hoursText(h)} · ${when}`, open };
}

export function parkingText(d: FacilityDetail): string {
  const parts = [
    d.parkingSpaces === null
      ? ''
      : d.parkingSpaces === 0
        ? '주차 불가'
        : `${d.parkingSpaces.toLocaleString('ko-KR')}대`,
    d.parkingFee === 'paid' ? '유료' : d.parkingFee === 'free' ? '무료' : '',
    d.parkingNote,
  ].filter(Boolean);
  return parts.join(' · ');
}

export function transitText(t: TransitInfo): string {
  const head = [t.mode, t.route].filter(Boolean).join(' ');
  const stop = t.stop ? `${t.stop} 하차` : '';
  return [head, stop, t.direction, t.distance, t.note].filter(Boolean).join(' · ');
}

/** 진료과목 줄: '내과, 정형외과(전문의 2)' */
export const subjectsText = (subjects: FacilityItem['subjects']) =>
  subjects.map((x) => (x.specialists ? `${x.name}(전문의 ${x.specialists})` : x.name)).join(', ');

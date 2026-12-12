// 공공데이터 검색 자료(심평원·식약처 파일, seed:import 가 넣는다)의 검색 결과 모양

export interface DiseaseHit {
  code: string;
  name: string;
  /** 다른 이름들(' / ' 로 잇는다) */
  aliases?: string;
}
export interface DrugHit {
  itemSeq: string;
  name: string;
  company: string;
  efficacy: string;
  usage: string;
  warning: string;
  caution: string;
  interaction: string;
  sideEffect: string;
  storage: string;
}
export interface SearchPage<T> {
  items: T[];
  total: number;
}

/** 병원·약국 한 곳. 요양기호(ykiho)는 심평원이 암호화한 값이라 열쇠로만 쓴다 */
export interface FacilityHit {
  id: string;
  name: string;
  kind: string;
  address: string;
  phone: string;
  homepage: string;
  postNo: string;
  openedOn: string;
  doctors: number | null;
  /** 내 주변으로 찾았을 때 그 점에서 떨어진 거리(m) */
  distance: number | null;
}
/**
 * 병원·약국 검색 조건. 지역은 시도 코드(심평원 6자리)·읍면동 이름, 병원만 종별·진료과목.
 * near 는 설계사 브라우저가 준 위치(위도·경도·반경 m). DB 에서 찾는 데만 쓰고 저장·로그하지 않는다.
 */
export interface FacilityQuery {
  name?: string;
  sido?: string;
  emdong?: string;
  kind?: string;
  dept?: string;
  near?: { lat: number; lng: number; radius: number };
  page: number;
}

export const PAGE_SIZE = 20;

/** 질병코드 모양(I10, k35.8) */
export const looksLikeKcd = (q: string) => /^[A-Za-z]\d{2}(\.?\d{0,2})?$/.test(q.trim());

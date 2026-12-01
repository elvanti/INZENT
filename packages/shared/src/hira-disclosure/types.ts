// 심평원 "내 진료정보 열람" PDF → 알릴의무 판정 엔진의 자료형.
// PDF 를 여는 일(암호 해제 포함)은 이 엔진 밖에서 한다. 엔진은 페이지별 글자 조각(좌표 포함)만 받는다.

/** PDF 한 페이지의 글자 조각. pdf.js getTextContent() 의 item 을 그대로 옮기면 된다. */
export interface PdfTextItem {
  str: string;
  /** 왼쪽 아래 기준 x (pt) */
  x: number;
  /** 글자 기준선 y (pt). 위로 갈수록 크다. */
  y: number;
  /** 폭 (pt) */
  width: number;
}

export interface PdfPageText {
  items: PdfTextItem[];
}

/** 표 한 장을 읽은 결과. 여러 페이지가 이어 붙는다. */
export interface ExtractedTable {
  /** 첫 페이지 머리의 제목(예: '기본진료정보'). 못 찾으면 '' */
  title: string;
  /** 출력 시각(예: '2026-1-16 5:06 PM')에서 뽑은 날짜(YYYY-MM-DD). 못 찾으면 null */
  printedOn: string | null;
  /** 열 이름(여러 줄 머리글은 이어 붙임, 공백 제거) */
  headers: string[];
  /** 각 행의 칸 값. headers 와 길이가 같다. */
  rows: string[][];
  /** 읽다가 이상했던 점 */
  warnings: string[];
}

export const HiraDocKind = {
  BASIC: 'basic',
  DETAIL: 'detail',
  PRESCRIPTION: 'prescription',
  SUMMARY: 'summary',
  UNKNOWN: 'unknown',
} as const;
export type HiraDocKind = (typeof HiraDocKind)[keyof typeof HiraDocKind];

export const HIRA_DOC_LABEL: Record<HiraDocKind, string> = {
  basic: '기본진료정보',
  detail: '세부진료정보',
  prescription: '처방조제정보',
  summary: '진료정보요약',
  unknown: '알 수 없는 문서',
};

/** 기본진료정보 한 줄 = 한 번의 진료(청구 명세서 1건). */
export interface BasicVisit {
  seq: number;
  /** 진료시작일 YYYY-MM-DD */
  date: string;
  provider: string;
  department: string;
  /** '입원' | '외래' (원문 그대로) */
  visitType: string;
  /** 원문 상병코드(예: 'AI109', '$') */
  rawCode: string;
  /** 정규화한 KCD(예: 'I10.9'). 약국('$')·빈칸이면 null */
  kcd: string | null;
  /** '(양방)' 등 접두를 뗀 상병명 */
  diseaseName: string;
  /** 양방 | 한방 | 없음 */
  medicine: '양방' | '한방' | '';
  /** 내원일수(입원이면 입원일수) */
  days: number;
  totalCost: number | null;
}

/** 세부진료정보 한 줄 = 한 진료일의 행위·약제·재료 한 가지. */
export interface DetailItem {
  seq: number;
  date: string;
  provider: string;
  /** 진료내역 분류(예: '처치 및 수술/처치 및 수술(양방)') */
  category: string;
  /** 코드명(행위·약제 이름) */
  name: string;
  dose: string;
  timesPerDay: string;
  totalDays: number | null;
}

/** 처방조제정보 한 줄 = 약 한 가지. */
export interface PrescriptionItem {
  seq: number;
  date: string;
  provider: string;
  /** '처방조제'(약국) | '외래' | '입원' 등 */
  dispenseType: string;
  drugName: string;
  ingredient: string;
  dose: string;
  timesPerDay: string;
  totalDays: number;
}

/** 진료정보요약 한 줄 = 기관별 합계. 판정에는 쓰지 않고 대조용으로만 둔다. */
export interface SummaryRow {
  seq: number;
  provider: string;
  inpatientDays: number;
  outpatientDays: number;
  totalCost: number | null;
}

export interface ParsedHiraDocument {
  kind: HiraDocKind;
  /** 파일 이름 등 호출자가 붙인 이름 */
  sourceName: string;
  title: string;
  printedOn: string | null;
  basic: BasicVisit[];
  detail: DetailItem[];
  prescriptions: PrescriptionItem[];
  summary: SummaryRow[];
  warnings: string[];
}

/** 여러 PDF 를 합친 한 사람의 진료 이력. */
export interface HiraHistory {
  basic: BasicVisit[];
  detail: DetailItem[];
  prescriptions: PrescriptionItem[];
  summary: SummaryRow[];
  /** 문서들의 출력일 중 가장 늦은 날(판정 기준일 기본값) */
  printedOn: string | null;
  warnings: string[];
}

// 보험다모아(CODEF organization 0003) 자동차보험 응답 어댑터와 보험료계산 입력 만들기(2026-12-14 사용자 결정: 고객 링크에서 갱신 보험료 비교).
// 순서: 세션정보(서버가 붙인다) → 소유자동차 정보(본인인증) → 자동차보험정보(만기 30일 안 차량만 기존 담보가 온다) → 보험료계산.
// 응답은 단건이면 객체, 여러 건이면 목록이다(CODEF 공통). 필드 이름은 CODEF 개발가이드(2026-08-24 판) 기준이다.
import { amount, isoDate } from './codef-common.js';

export interface DamoaCoverage {
  /** 대인배상II ex) "가입" */
  bodily2: string;
  /** 대물배상 ex) "5억원" */
  property: string;
  /** 자기신체손해 ex) "자기신체손해" | "자동차상해" */
  selfInjury: string;
  /** 무보험차상해 ex) "가입(2억원)" */
  uninsured: string;
  /** 긴급출동 */
  roadside: string;
  /** 자기차량손해 ex) "가입" */
  ownCar: string;
  /** 물적사고할증기준금액 ex) "200만원" */
  surchargeBase: string;
  /** 운전자범위 ex) "부부한정" */
  driverRange: string;
  /** 최연소 운전자 생년월일 YYYY-MM-DD */
  youngestBirth: string | null;
}

export interface DamoaQuote {
  insurerName: string;
  insurerCode: string;
  /** 예상 납입 보험료(원) */
  premium: number | null;
  /** 마일리지 적용 뒤(후할인) 예상 보험료(원). 마일리지 할인을 고르지 않으면 없다 */
  mileageAfter: number | null;
  /** 보험사가 계산을 못 한 사유 */
  note: string | null;
}

export interface DamoaCar {
  insurerName: string;
  insurerCode: string;
  /** 보험다모아가 가린 그대로 ex) "6*거2**9" */
  carNo: string;
  carName: string | null;
  /** 지금 자동차보험 만기일 YYYY-MM-DD */
  endDate: string | null;
  /** 갱신 보험료 계산이 되는 차량(만기 30일 안) */
  calcAble: boolean;
  /** 기존 계약 담보(만기 30일 안 차량만 온다). 받지 못했으면 null */
  coverage: DamoaCoverage | null;
  /** 같은 조건으로 계산한 보험사별 갱신 보험료(낮은 순). 계산하지 않았으면 null */
  quotes: DamoaQuote[] | null;
  /** 담보를 못 받았거나 계산을 못 한 사유 */
  note: string | null;
}

const list = (d: unknown): Record<string, unknown>[] =>
  (Array.isArray(d) ? d : d && typeof d === 'object' ? [d] : []).filter(
    (x): x is Record<string, unknown> => !!x && typeof x === 'object',
  );
const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');
const date8 = (v: unknown): string | null => (/^\d{8}$/.test(str(v)) ? isoDate(str(v)) : null);

/**
 * 소유자동차 정보 응답 → 차량 목록. 소유 차량이 없으면 빈 항목 하나가 오는데 그건 버린다.
 * detailParam(세션 키)·vehicleId(차대번호, 만기 30일 안 차량만)는 뒤 조회에만 쓰고 제출본에 담지 않는다
 */
export function fromDamoaCars(data: unknown): (DamoaCar & { detailParam: string; vehicleId: string })[] {
  return list(data)
    .filter((c) => str(c.resCarNo))
    .map((c) => {
      const info = list(c.resCarInfoList)[0];
      return {
        insurerName: str(c.resCompanyNm),
        insurerCode: str(c.resOrganizationCode),
        carNo: str(c.resCarNo),
        carName: str(info?.commCarName) || null,
        endDate: date8(c.resAccountEndDate),
        calcAble: str(c.resCalcAbleYN) === '1',
        coverage: null,
        quotes: null,
        note: null,
        detailParam: str(c.commDetailParam),
        vehicleId: str(c.resVehicleIdNo),
      };
    });
}

/** 자동차보험정보 응답(차번호를 주지 않으면 차량마다 한 건) → 차량별 기존 담보. 만기 30일 밖이면 담보 없이 사유만 온다 */
export function fromDamoaCarInfo(
  data: unknown,
): { carNo: string; coverage: DamoaCoverage | null; note: string | null; detailParam: string }[] {
  return list(data).map(carInfoOf);
}
function carInfoOf(d: Record<string, unknown>) {
  const coverage: DamoaCoverage = {
    bodily2: str(d.reqBasicAgreement1),
    property: str(d.reqBasicAgreement2),
    selfInjury: str(d.reqBasicAgreement3),
    uninsured: str(d.reqBasicAgreement4),
    roadside: str(d.reqBasicAgreement5),
    ownCar: str(d.reqBasicAgreement6),
    surchargeBase: str(d.reqBasicAgreement7),
    driverRange: str(d.reqDriverRange),
    youngestBirth: date8(d.reqYoungestBirth),
  };
  const any = Object.entries(coverage).some(([k, v]) => k !== 'youngestBirth' && v);
  return {
    carNo: str(d.resCarNo),
    coverage: any ? coverage : null,
    note: str(d.resResultDesc) || null,
    detailParam: str(d.commDetailParam),
  };
}

/** 보험료계산 응답 → 보험사별 보험료(낮은 순, 못 낸 곳은 뒤로) */
export function fromDamoaFee(data: unknown): DamoaQuote[] {
  const won = (v: unknown) => amount(str(v));
  return list(data)
    .filter((q) => str(q.resCompanyNm))
    .map((q) => ({
      insurerName: str(q.resCompanyNm),
      insurerCode: str(q.resOrganizationCode),
      premium: won(q.resTotalPremium),
      mileageAfter: won(q.resMileageAfterAmt),
      note: str(q.resResultDesc) || null,
    }))
    .sort((a, b) => (a.premium ?? Infinity) - (b.premium ?? Infinity));
}

// 보험료계산 기본약정 코드(CODEF 보험료계산 입력부)
const PROPERTY: [RegExp, string][] = [
  [/^10억/, '9'],
  [/^5억/, '7'],
  [/^3억/, '6'],
  [/^2억/, '5'],
  [/^1억/, '4'],
  [/^7천/, '8'],
  [/^5천/, '3'],
  [/^3천/, '2'],
  [/^2천/, '1'],
];
const SURCHARGE: [RegExp, string][] = [
  [/^200만/, '4'],
  [/^150만/, '3'],
  [/^100만/, '2'],
  [/^50만/, '1'],
];
/** 금액 글 → 코드. 보험다모아 선택지에 없는 금액(7억 등)은 null */
const pick = (text: string, table: [RegExp, string][]) => {
  const t = text.replace(/\s/g, '');
  return table.find(([re]) => re.test(t))?.[1] ?? null;
};
const joined = (s: string) => !!s && !/미가입|없음/.test(s);

/** 운전자범위 글 → 코드. 모르는 글이면 null(잘못된 조건으로 계산하지 않는다) */
export function damoaDriverRange(text: string): string | null {
  const t = text.replace(/\s/g, '');
  if (!t) return null;
  if (/누구나/.test(t)) return '3';
  if (/부부/.test(t)) return '4';
  if (/가족/.test(t)) return /형제/.test(t) ? '6' : '5';
  if (/지정1인/.test(t)) return '2';
  if (/1인/.test(t)) return '1';
  return null;
}

/**
 * 기존 담보 → 보험료계산 입력(같은 조건으로 갱신 보험료 비교). 특별할인·블랙박스는 고르지 않는다(고객이 답하지 않은 조건).
 * 대물·운전자범위처럼 보험료를 크게 바꾸는 값을 읽지 못하면 null: 다른 조건으로 계산한 값을 비교라고 보이지 않는다.
 */
export function damoaFeeOptions(c: DamoaCoverage): Record<string, string> | null {
  const property = pick(c.property, PROPERTY);
  const driverRange = damoaDriverRange(c.driverRange);
  if (!property || !driverRange) return null;
  const self = /자동차상해/.test(c.selfInjury) ? '2' : joined(c.selfInjury) ? '1' : '0';
  const bodily2 = joined(c.bodily2) ? '1' : '0';
  // 무보험차상해는 대인II·자기신체를 같이 들어야 고를 수 있다
  const uninsured = joined(c.uninsured) && bodily2 === '1' && self !== '0' ? '1' : '0';
  return {
    baseCarType: '0',
    basicAgreement1: bodily2,
    basicAgreement2: property,
    basicAgreement3: self,
    basicAgreement4: uninsured,
    basicAgreement5: joined(c.roadside) ? '1' : '0',
    basicAgreement6: joined(c.ownCar) ? '1' : '0',
    basicAgreement7: pick(c.surchargeBase, SURCHARGE) ?? '4',
    driverRange,
    ...(driverRange !== '1' && c.youngestBirth ? { youngestBirth: c.youngestBirth.replace(/-/g, '') } : {}),
    specialDc1: '0',
    specialDcDetail1: '',
    blackBoxDc: '0',
    specialDc2: '0',
    specialDc3: '0',
    specialDc4: '0',
    specialDc7: '0',
    specialDc8: '0',
    specialDc9: '0',
    specialDc10: '0',
    specialDc11: '0',
    specialDc12: '0',
    specialDc13: '0',
    type: '1',
  };
}

/** 갱신 보험 시작일 YYYYMMDD: 지금 만기일(지났거나 모르면 오늘). today 는 서울 날짜 YYYY-MM-DD */
export function damoaStartDate(endDate: string | null, today: string): string {
  const d = endDate && endDate >= today ? endDate : today;
  return d.replace(/-/g, '');
}

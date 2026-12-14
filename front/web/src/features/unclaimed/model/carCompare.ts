// 보험다모아 갱신 보험료 비교(2026-12-14). 소유자동차 조회(본인인증)가 끝난 뒤 그 세션 키로 추가 인증 없이 이어 부른다:
// 자동차보험정보(만기 30일 안 차량의 기존 담보) → 같은 담보로 보험료계산. 한 차량이 실패해도 다른 차량과 제출은 이어 간다.
import {
  damoaFeeOptions,
  damoaStartDate,
  fromDamoaCarInfo,
  fromDamoaCars,
  fromDamoaFee,
  type DamoaCar,
} from '@inzent/shared';
import { codefMessage } from './codefMessages';
import type { CodefResult } from './customerFlow';

const SUCCESS = 'CF-00000';
export const NOT_RENEWABLE = '만기 30일 안에만 갱신 보험료를 비교할 수 있습니다.';
export const NO_COVERAGE = '기존 담보를 받지 못해 보험료를 비교하지 않았습니다.';
export const UNREADABLE = '기존 담보 중 대물·운전자범위를 읽지 못해 보험료를 비교하지 않았습니다.';
export const FAILED = '조회 기관 연결이 원활하지 않아 보험료를 비교하지 못했습니다.';

const failNote = (r: CodefResult) => codefMessage(r.code, r.message, r.extraMessage);

/**
 * @param carsData 소유자동차 정보 응답 data
 * @param person 소유자동차 1차 요청에 보낸 본인 정보(같은 값을 뒤 조회에도 싣는다)
 * @param ask CODEF 중계 한 번(오류는 던진다)
 * @param today 서울 날짜 YYYY-MM-DD
 */
export async function compareCars(
  carsData: unknown,
  person: Record<string, unknown>,
  ask: (api: 'carInfo' | 'carFee', input: Record<string, unknown>) => Promise<CodefResult>,
  today: string,
): Promise<DamoaCar[]> {
  const found = fromDamoaCars(carsData);
  // 세션 키·차대번호는 제출본에 담지 않는다(필요한 칸만 골라 옮긴다)
  const out: DamoaCar[] = found.map((c) => ({
    insurerName: c.insurerName,
    insurerCode: c.insurerCode,
    carNo: c.carNo,
    carName: c.carName,
    endDate: c.endDate,
    calcAble: c.calcAble,
    coverage: null,
    quotes: null,
    note: c.calcAble ? null : NOT_RENEWABLE,
  }));
  const targets = found.map((c, i) => ({ c, i })).filter(({ c }) => c.calcAble);
  if (!targets.length) return out;

  // 차번호를 주지 않으면 모든 차량의 담보가 한 번에 온다(호출 한 번)
  let infos: ReturnType<typeof fromDamoaCarInfo> = [];
  try {
    const r = await ask('carInfo', { ...person, detailParam: targets[0]!.c.detailParam });
    if (r.code === SUCCESS) infos = fromDamoaCarInfo(r.data);
    else for (const { i } of targets) out[i]!.note = failNote(r);
  } catch {
    for (const { i } of targets) out[i]!.note = FAILED;
  }
  if (!infos.length) return out;

  for (const { c, i } of targets) {
    const info = infos.find((x) => x.carNo === c.carNo) ?? (infos.length === 1 ? infos[0] : undefined);
    if (!info?.coverage) {
      out[i]!.note = info?.note ?? NO_COVERAGE;
      continue;
    }
    out[i]!.coverage = info.coverage;
    const options = damoaFeeOptions(info.coverage);
    if (!options) {
      out[i]!.note = UNREADABLE;
      continue;
    }
    try {
      const r = await ask('carFee', {
        ...person,
        ...options,
        detailParam: info.detailParam || c.detailParam,
        carNo: c.vehicleId || c.carNo,
        startDate: damoaStartDate(c.endDate, today),
      });
      if (r.code === SUCCESS) out[i]!.quotes = fromDamoaFee(r.data);
      else out[i]!.note = failNote(r);
    } catch {
      out[i]!.note = FAILED;
    }
  }
  return out;
}

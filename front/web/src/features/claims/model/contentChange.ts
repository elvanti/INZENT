// 청구 내용 변경 판정(UI 비의존, D-054): draft에서 서명을 받은 뒤 서명 대상 내용이 바뀌면 DB가 서명을 무효 표시한다(0023·0024).
// 화면은 저장 전에 "서명 N건이 무효가 됩니다"를 확인받으려고 이 판정을 쓴다. 판정이 틀려도 서버 동작은 같다(확인 문구만 영향).
import type { Values } from './formState';
import { encodeSensitiveValues } from './sensitiveValues';
import type { ClaimContent, ClaimDetail } from './types';

/** 화면의 비민감 내용이 불러온 청구와 다른가(0024 대상 열 중 이 화면이 고치는 것만) */
export function claimContentChanged(content: ClaimContent, saved: ClaimDetail): boolean {
  return (
    content.signMode !== saved.signMode ||
    (content.insuredCustomerId ?? null) !== saved.insuredCustomerId ||
    content.insuredName !== saved.insuredName ||
    (content.accidentType ?? null) !== saved.accidentType ||
    (content.accidentDate ?? null) !== saved.accidentDate ||
    encodeSensitiveValues((content.values ?? {}) as Values) !== encodeSensitiveValues(saved.values as Values)
  );
}

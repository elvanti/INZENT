// 수동 발송 순수 규칙(UI·React 비의존): 팩스 안내 분기, 받는 번호 검증, 멱등 키.
import type { ListInsurersApiResponse } from '../../../platform/api/generated';
import { uuidV7 } from '../../../platform/keystore';

export type InsurerInfo = ListInsurersApiResponse['items'][number];

export type FaxGuide =
  /** 보험사 고정 팩스 번호(D-052 fixed) */
  | { kind: 'fixed'; number: string }
  /** 청구마다 보험사가 번호를 알려 주는 방식(customer_issued): 설계사가 받은 번호를 입력한다 */
  | { kind: 'customer_issued'; callCenter: string | null }
  /** 팩스로 보낼 수 없음(faxAvailable=false 등): 콜센터·다른 경로 안내 */
  | { kind: 'unavailable'; callCenter: string | null; online: boolean };

/**
 * 팩스 안내 분기. customer_issued는 고정 번호가 없어 faxAvailable이 false이므로 그 모드를 먼저 본다(T2-3: faxAvailable 우선 + 모드는 안내 분기).
 * 그 밖에는 faxAvailable=false이거나 청구 시점 번호(snapshot)가 없으면 팩스 불가 안내.
 */
export function faxGuideOf(insurer: InsurerInfo | undefined, snapshotFax: string | null): FaxGuide {
  const callCenter = insurer?.callCenterPhone ?? null;
  if (insurer?.claimFaxMode === 'customer_issued') return { kind: 'customer_issued', callCenter };
  if (insurer?.faxAvailable && snapshotFax) return { kind: 'fixed', number: snapshotFax };
  return { kind: 'unavailable', callCenter, online: insurer?.claimFaxMode === 'online_only' };
}

/** 서버(receiverNumber) 허용 문자·길이에 숫자 8~15자리 조건을 더한다 */
export function receiverNumberError(v: string): string | null {
  const t = v.trim();
  if (!/^[0-9+\-() ]{5,40}$/.test(t)) return '번호는 숫자와 + - ( ) 공백만, 5~40자로 입력해 주세요.';
  const digits = t.replace(/\D/g, '').length;
  if (digits < 8 || digits > 15) return '전화·팩스 번호 자릿수가 맞지 않습니다(8~15자리).';
  return null;
}

/** 멱등 키: 조직 안에서 유일해야 하므로 예측 불가능한 UUID(CSPRNG 기반 v7, crypto 직접 사용은 keystore 경계 밖 금지)를 쓴다(서버 규칙 ^[A-Za-z0-9_-]{8,64}$) */
export function newRequestNo(): string {
  return `dlv-${uuidV7()}`;
}

export function pdfFileName(claimNo: number, insurerName: string): string {
  return `청구${claimNo}_${insurerName.replace(/[\\/:*?"<>|\s]+/g, '')}.pdf`;
}

/** 팝빌 결과 코드(전송 실패) 안내. 모르는 코드는 일반 문구 */
const FAX_RESULT: Record<number, string> = {
  503: '보험사 팩스가 통화 중이었습니다',
  504: '받는 팩스 번호가 잘못되었습니다',
  505: '보험사 팩스가 응답하지 않았습니다',
  507: '보험사 팩스가 수신을 거부했습니다',
  508: '통신망이 혼잡했습니다',
  513: '없는 번호입니다',
  516: '받는 번호가 팩스 기기가 아닙니다',
};
export function faxResultText(code: number | null): string {
  return (code !== null && FAX_RESULT[code]) || '팩스 전송에 실패했습니다';
}

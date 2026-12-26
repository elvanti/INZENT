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

/** 멱등 키: 조직 안에서 유일해야 하므로 예측 불가능한 UUID(CSPRNG 기반 v7, crypto 직접 사용은 keystore 경계 밖 금지)를 쓴다(자동 팩스는 최대 36자) */
export function newRequestNo(): string {
  return uuidV7();
}

export function pdfFileName(claimNo: number, insurerName: string): string {
  return `청구${claimNo}_${insurerName.replace(/[\\/:*?"<>|\s]+/g, '')}.pdf`;
}

export const faxNeedsConfirmation = (code: number | null) => code === 506 || code === 517;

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
/** 목록 한 줄용 짧은 안내(시안 08 청구 목록 '팩스가 응답하지 않았어요'). 모르는 코드는 null(보험사 이름으로 안내) */
const FAX_RESULT_SHORT: Record<number, string> = {
  503: '팩스가 통화 중이었어요',
  504: '팩스 번호가 잘못됐어요',
  505: '팩스가 응답하지 않았어요',
  507: '팩스가 수신을 거부했어요',
  508: '통신망이 혼잡했어요',
  513: '없는 팩스 번호예요',
  516: '팩스 기기가 아닌 번호예요',
};
export function faxResultShort(code: number | null): string | null {
  return (code !== null && FAX_RESULT_SHORT[code]) || null;
}

/**
 * 팩스 키 미등록 안내. 개인(solo)은 본인이, 조직(org)은 대표·관리자가 등록한다(같은 설정 화면, 테넌트 단위 키).
 * canRegister: 지금 사용자가 등록할 수 있는가(owner·admin). 자동 전송만 막히고 팩스 앱·PDF 받기는 그대로다.
 */
export function faxKeyMissingText(tenantKind: string | undefined, canRegister: boolean): string {
  const rest = '지금은 팩스 앱(모바일팩스 등)으로 보내거나 PDF를 받아 직접 보내 주세요.';
  if (tenantKind !== 'org')
    return `팩스 키가 등록되지 않아 자동 전송을 쓸 수 없습니다. 팩스(팝빌) 설정에서 본인의 팝빌 키를 등록하면 바로 보낼 수 있습니다. ${rest}`;
  return canRegister
    ? `조직의 팩스 키가 등록되지 않아 자동 전송을 쓸 수 없습니다. 팩스(팝빌) 설정에서 조직의 팝빌 키를 등록하면 구성원 모두가 보낼 수 있습니다. ${rest}`
    : `조직의 팩스 키가 등록되지 않아 자동 전송을 쓸 수 없습니다. 조직장(대표·관리자)에게 등록을 요청해 주세요. ${rest}`;
}

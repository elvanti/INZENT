// CODEF 결과 코드 → 고객 안내(spec §6). 코드의 정확한 의미는 데모 키로 확인한다(spec §9) — 확인 전에는 다시 시도하게 하는 문구로 둔다.
const MESSAGES: Record<string, string> = {
  'CF-12827':
    '아이디 또는 비밀번호가 맞지 않습니다. 아이디는 6~12자, 비밀번호는 9~20자(영문·숫자·특수문자 포함)인지 확인해 주세요.',
  'CF-12831':
    '휴대폰 본인인증이 필요합니다(처음이거나 1년이 지났습니다). 본인인증 정보를 함께 보내 다시 조회해 주세요.',
  'CF-12100': '입력한 정보가 맞지 않습니다. 다시 확인해 주세요.',
  'CF-13000': '조회 기관이 요청을 받지 못했습니다. 처음부터 다시 요청해 주세요.',
  'CF-12837': '보안문자가 맞지 않습니다. 다시 입력해 주세요.',
};
const TIMEOUT = '인증 시간이 지났습니다. 처음부터 다시 요청해 주세요.';
const CANCELLED = '인증이 취소되었습니다. 다시 요청해 주세요.';
const FALLBACK = '조회하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';

/** CODEF 응답 message 는 고객 입력값을 담을 수 있어 화면에 그대로 내지 않는다. 시간 초과·취소 여부만 읽는다 */
export function codefMessage(code: string, message: string): string {
  const known = MESSAGES[code];
  if (known) return known;
  if (/시간|timeout/i.test(message)) return TIMEOUT;
  if (/취소|cancel/i.test(message)) return CANCELLED;
  return FALLBACK;
}

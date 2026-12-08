// CODEF 결과 코드 → 고객 안내(spec §6). 코드의 정확한 의미는 데모 키로 확인한다(spec §9) — 확인 전에는 다시 시도하게 하는 문구로 둔다.
const MESSAGES: Record<string, string> = {
  'CF-12827':
    '아이디 또는 비밀번호가 맞지 않습니다. 아이디는 6~12자, 비밀번호는 9~20자(영문·숫자·특수문자 포함)인지 확인해 주세요.',
  'CF-12831':
    '휴대폰 본인인증이 필요합니다(처음이거나 1년이 지났습니다). 본인인증 정보를 함께 보내 다시 조회해 주세요.',
  'CF-13000': '조회 기관이 요청을 받지 못했습니다. 처음부터 다시 요청해 주세요.',
  'CF-12837': '보안문자가 맞지 않습니다. 다시 입력해 주세요.',
  // 내보험다보여 회원가입신청(CODEF 문서)
  'CF-12824': '아이디는 6~12자여야 합니다.',
  'CF-12825': '아이디는 영문으로 시작하는 영문·숫자 6~12자여야 합니다(특수문자 불가).',
  'CF-13349': '이미 등록된 아이디입니다. 다른 아이디를 넣어 주세요.',
  'CF-12826': '비밀번호는 9~20자여야 합니다.',
  'CF-13341': '이미 등록된 이메일입니다. 다른 이메일 주소를 넣어 주세요.',
  'CF-13342': '이메일 형식이 맞지 않습니다.',
  'CF-13343': '쓸 수 없는 이메일입니다. naver.com, daum.net, kakao.com 등 정해진 메일 주소를 넣어 주세요.',
  'CF-13300': '인증번호를 여러 번 틀렸습니다. 처음부터 다시 요청해 주세요.',
  'CF-12102': '인증이 취소되었습니다. 다시 요청해 주세요.',
};
const TIMEOUT = '인증 시간이 지났습니다. 처음부터 다시 요청해 주세요.';
const CANCELLED = '인증이 취소되었습니다. 다시 요청해 주세요.';
const FALLBACK = '조회하지 못했습니다. 잠시 뒤 다시 시도해 주세요.';

/**
 * CODEF 응답 message 는 고객 입력값을 담을 수 있어 그대로 내지 않는다. 시간 초과·취소 여부만 읽는다.
 * 예외: CF-12100("해당 기관 오류 메시지가 있습니다")은 이유가 기관 문구(extraMessage)에만 있어, 4자리 넘는 숫자를 가려 보여 준다.
 */
export function codefMessage(code: string, message: string, extraMessage = ''): string {
  const known = MESSAGES[code];
  if (known) return known;
  if (code === 'CF-12100') {
    const said = (extraMessage.trim() || message.trim()).replace(/\d{4,}/g, '****').slice(0, 160);
    return said ? `조회 기관 안내: ${said}` : `${FALLBACK} (${code})`;
  }
  message = `${message} ${extraMessage}`;
  if (/시간|timeout/i.test(message)) return TIMEOUT;
  if (/취소|cancel/i.test(message)) return CANCELLED;
  // 처음 보는 코드는 원인을 찾을 수 있게 코드를 붙인다(코드는 개인정보가 아니다)
  return code ? `${FALLBACK} (${code})` : FALLBACK;
}

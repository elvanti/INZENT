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
  'CF-12069': '이미 내보험다보여에 가입돼 있습니다. 가입한 아이디·비밀번호로 로그인해 주세요.',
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
/** 4자리 넘는 숫자(전화·주민번호 등)를 가리고 160자로 자른다 */
export const masked = (s: string) => s.replace(/\d{4,}/g, '****').slice(0, 160);

/**
 * 아는 코드는 정해 둔 문구로 바꾼다. 모르는 코드와 CF-12100("해당 기관 오류 메시지가 있습니다")은 CODEF·기관 문구를
 * 4자리 넘는 숫자(전화·주민번호 등)를 가려 보여 준다(2026-12-09: 처음 보는 CF-12069 의 원인을 고객 화면에서 알 수 없었다).
 */
export function codefMessage(code: string, message: string, extraMessage = ''): string {
  const known = MESSAGES[code];
  if (known) return known;
  if (code === 'CF-12100') {
    const said = masked(extraMessage.trim() || message.trim());
    return said ? `조회 기관 안내: ${said}` : `${FALLBACK} (${code})`;
  }
  const both = `${message} ${extraMessage}`;
  if (/시간|timeout/i.test(both)) return TIMEOUT;
  if (/취소|cancel/i.test(both)) return CANCELLED;
  // 처음 보는 코드는 원인을 알 수 있게 CODEF 문구(긴 숫자는 가림)와 코드를 붙인다. 고객 본인 화면에만 보이고 저장하지 않는다
  const said = masked(extraMessage.trim() || message.trim());
  if (said) return `조회 기관 안내: ${said}${code ? ` (${code})` : ''}`;
  return code ? `${FALLBACK} (${code})` : FALLBACK;
}

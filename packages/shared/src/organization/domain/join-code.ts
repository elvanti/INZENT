// 조직 코드: 사람이 말로 전하고 손으로 치는 값이라 Crockford base32(0·O, 1·I·L, U 제외)로 8자, 4-4로 끊어 보인다.
// 32^8 ≈ 1.1조. 추측은 로그인 전 미리보기의 속도 제한이 막는다.

export const JOIN_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const JOIN_CODE_LENGTH = 8;

const LOOKALIKE: Readonly<Record<string, string>> = { O: '0', I: '1', L: '1' };

/** 사람이 친 값을 저장 형식(대문자 8자, 구분자 없음)으로. 형식이 아니면 null. */
export function normalizeJoinCode(input: string): string | null {
  const raw = input
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/[OIL]/g, (c) => LOOKALIKE[c]!);
  if (raw.length !== JOIN_CODE_LENGTH) return null;
  for (const c of raw) if (!JOIN_CODE_ALPHABET.includes(c)) return null;
  return raw;
}

/** 저장 형식 → 보이는 형식(XXXX-XXXX). */
export function formatJoinCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

/** 새 코드. 난수는 호출자가 준다(도메인은 I/O를 모른다). 32는 256을 나누므로 하위 5비트만 쓰면 치우침이 없다. */
export function generateJoinCode(randomBytes: (n: number) => Uint8Array): string {
  const bytes = randomBytes(JOIN_CODE_LENGTH);
  if (bytes.length < JOIN_CODE_LENGTH) throw new Error('randomBytes 가 모자란 길이를 돌려줬다');
  let out = '';
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) out += JOIN_CODE_ALPHABET[bytes[i]! & 31];
  return out;
}

/** 가입 링크 경로. 팀은 신청자가 고를 기본값일 뿐이고 승인자가 바꿀 수 있어, 위조돼도 권한이 오르지 않는다. */
export function joinLinkPath(code: string, teamId?: string): string {
  const team = teamId ? `&team=${encodeURIComponent(teamId)}` : '';
  return `/join?code=${formatJoinCode(code)}${team}`;
}

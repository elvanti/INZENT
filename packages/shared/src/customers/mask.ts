// 표시용 마스킹. 주민번호는 앞6+뒤1만 보인다(scope-draft §5, TASK-046 "마스킹 표시(앞6+뒤1) 유지").

/** '900101', '1' → '900101-1******'. 뒤1이 없으면 '900101-*******'. 앞6이 없으면 ''. */
export function maskRrn(front6: string | null, back1: string | null): string {
  if (!front6) return '';
  return back1 ? `${front6}-${back1}******` : `${front6}-*******`;
}

/** 가운데 자리를 가린다. '01012345678' → '010-****-5678', '0212345678' → '02-****-5678'. */
export function maskPhone(digits: string | null): string {
  if (!digits) return '';
  if (digits.length < 8) return '*'.repeat(digits.length);
  const last = digits.slice(-4);
  const head = digits.startsWith('02') ? '02' : digits.startsWith('0') ? digits.slice(0, 3) : digits.slice(0, 4);
  const midLen = digits.length - head.length - 4;
  return midLen > 0 ? `${head}-${'*'.repeat(midLen)}-${last}` : `${head}-${last}`;
}

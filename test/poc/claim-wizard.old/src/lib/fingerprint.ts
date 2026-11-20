// 민감 값이 바뀌었는지 눈으로 확인하기 위한 지문(데모용).
// 실제 서명 commitment(TASK-062)는 암호화 설계에서 정한다. 여기 값을 저장하거나 서명 검증에 쓰지 않는다.

/** 키 순서에 상관없이 같은 값이면 같은 문자열이 나오는 JSON. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function sensitiveFingerprint(sensitive: Record<string, unknown>): Promise<string> {
  return sha256Hex(canonicalJson(sensitive));
}

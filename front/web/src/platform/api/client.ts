// API 오류 형식. UI·React 비의존: RN 포팅 시 그대로 재사용한다.
// 인증 흐름(로그인·refresh)은 auth.ts, 화면 호출은 RTK Query(baseApi.ts)를 쓴다.
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: unknown,
  ) {
    super(`API ${status}`);
    this.name = 'ApiError';
  }
}

/** API 오류 본문({ error: { code, message } })에서 사용자에게 보여 줄 문구·코드를 꺼낸다. */
export function apiErrorOf(e: unknown): { code: string; message: string } {
  if (e instanceof ApiError) {
    const b = e.body as { error?: { code?: string; message?: string } } | null;
    if (b && typeof b === 'object' && b.error?.code)
      return { code: b.error.code, message: b.error.message ?? '요청을 처리하지 못했습니다.' };
    return { code: `http_${e.status}`, message: '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.' };
  }
  return { code: 'network', message: '서버에 연결하지 못했습니다. 네트워크를 확인해 주세요.' };
}

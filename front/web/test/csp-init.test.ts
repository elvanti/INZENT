import '../src/csp-init';
import { z } from 'zod';
import { describe, expect, it, vi } from 'vitest';

// csp-init 뒤에 정의·사용하는 zod 스키마는 Function 생성자(eval)를 부르지 않는다. 모듈 순서 보장(shared보다 먼저)은
// 실브라우저 CSP 위반 0건으로 확인(커밋 메시지 참고).
describe('csp-init', () => {
  it('jitless 켜짐, 스키마 정의·파싱 중 Function 호출 없음, 검증 결과는 같다', () => {
    expect(z.config().jitless).toBe(true);
    const spy = vi.spyOn(globalThis, 'Function');
    const S = z.object({ a: z.string(), b: z.number().int() });
    expect(S.safeParse({ a: 'x', b: 1 }).success).toBe(true);
    expect(S.safeParse({ a: 1, b: 1.5 }).success).toBe(false);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

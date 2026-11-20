// engine 공개 면(index.ts 하나). 순수 함수와 zod만 쓴다. 전역 I/O·클래스·모듈 상태·다른 @bozone/* import 금지.
import { z } from 'zod';

export const __Name__Input = z.object({
  grantedAt: z.iso.datetime(),
  validDays: z.number().int().positive(),
});
export type __Name__Input = z.infer<typeof __Name__Input>;

/**
 * 부여 시각 기준 유효기간이 `now` 시점에 유효한지 판정한다.
 * 현재 시각은 Date.now()를 쓰지 않고 인자로 받는다(테스트 가능·서버/브라우저 동일 결과).
 */
export function is__Name__Valid(input: __Name__Input, now: Date): boolean {
  const granted = new Date(input.grantedAt).getTime();
  if (granted > now.getTime()) return false; // 미래 부여는 무효
  return now.getTime() - granted <= input.validDays * 86_400_000;
}

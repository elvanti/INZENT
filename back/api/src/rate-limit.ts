// 요청 속도 제한(TASK-015 남은 것): 로그인·MFA 로그인·재설정 요청의 대입·폭주를 막는다.
// 고정 창(window) 카운터, 키는 'IP'와 '대상 email' 두 축(한 IP의 여러 계정 시도와 한 계정을 여러 IP로 노리는 시도를 각각 막음).
// 메모리 보관: 단일 API 인스턴스 배포(stack S2 [제안]) 기준. 인스턴스가 늘면 공유 저장소(PG·Redis) 어댑터로 바꾼다.
import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from './http-error.js';

export interface RateRule {
  /** 창 안 최대 횟수 */
  max: number;
  windowSec: number;
}

export class RateLimiter {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();
  constructor(private readonly now: () => number = Date.now) {}

  /** 한도를 넘으면 남은 초, 아니면 null(그리고 1회 센다) */
  take(key: string, rule: RateRule): number | null {
    const t = this.now();
    const cur = this.hits.get(key);
    if (!cur || cur.resetAt <= t) {
      this.hits.set(key, { count: 1, resetAt: t + rule.windowSec * 1000 });
      this.sweep(t);
      return null;
    }
    if (cur.count >= rule.max) return Math.ceil((cur.resetAt - t) / 1000);
    cur.count += 1;
    return null;
  }

  private sweep(t: number) {
    if (this.hits.size < 10_000) return;
    for (const [k, v] of this.hits) if (v.resetAt <= t) this.hits.delete(k);
  }
}

/**
 * [제안] 값. 계정(email) 축이 대입을 막는 주된 장치다. IP 축은 넓게 둔다 — GA 지점처럼 여러 설계사가 한 공인 IP(NAT)로
 * 출근 시간에 함께 로그인하므로 좁히면 정상 사용자가 막힌다.
 */
export const RATE_RULES = {
  loginPerIp: { max: 100, windowSec: 15 * 60 },
  loginPerEmail: { max: 10, windowSec: 15 * 60 },
  resetPerIp: { max: 20, windowSec: 60 * 60 },
  resetPerEmail: { max: 3, windowSec: 60 * 60 },
  /** 재설정 확인(argon2 해시를 먼저 계산하므로 CPU 소모 방지) */
  resetConfirmPerIp: { max: 30, windowSec: 60 * 60 },
  /** 가입(요청마다 argon2 + 조직 생성). 한 지점 NAT 에서 여럿이 가입하는 경우를 감안해 넓게 */
  signupPerIp: { max: 20, windowSec: 60 * 60 },
  /** 기기 등록 요청(새 요청이 이전 등록을 취소하므로 남발 = 정상 등록 방해·pending 기기 행 증가) */
  enrollPerUser: { max: 10, windowSec: 60 * 60 },
  enrollPerIp: { max: 100, windowSec: 60 * 60 },
} as const;
export type RateRules = { [K in keyof typeof RATE_RULES]: RateRule };

export function enforce(limiter: RateLimiter, reply: FastifyReply, checks: { key: string; rule: RateRule }[]): void {
  for (const c of checks) {
    const wait = limiter.take(c.key, c.rule);
    if (wait !== null) {
      void reply.header('retry-after', String(wait));
      throw new HttpError(429, 'rate_limited', '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.');
    }
  }
}

export const ipOf = (req: FastifyRequest) => req.ip;

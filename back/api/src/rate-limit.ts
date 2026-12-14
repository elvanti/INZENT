// 요청 속도 제한(TASK-015 남은 것): 로그인·MFA 로그인·재설정 요청의 대입·폭주를 막는다.
// 고정 창(window) 카운터, 키는 'IP'와 '대상 email' 두 축(한 IP의 여러 계정 시도와 한 계정을 여러 IP로 노리는 시도를 각각 막음).
// 메모리 보관: 단일 API 인스턴스 배포(stack S2 [제안]) 기준. 인스턴스가 늘면 공유 저장소(PG·Redis) 어댑터로 바꾼다.
import { isIPv4, isIPv6 } from 'node:net';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { RateLimiter, type RateRule } from '@inzent/server-core';
import { HttpError } from './http-error.js';

export { RateLimiter, type RateRule };

/**
 * [제안] 값. 계정(email) 축이 대입을 막는 주된 장치다. IP 축은 넓게 둔다 — GA 지점처럼 여러 설계사가 한 공인 IP(NAT)로
 * 출근 시간에 함께 로그인하므로 좁히면 정상 사용자가 막힌다.
 */
export const RATE_RULES = {
  loginPerIp: { max: 100, windowSec: 15 * 60 },
  loginPerEmail: { max: 10, windowSec: 15 * 60 },
  /**
   * 같은 대역(IPv4 /24, IPv6 /64)에서 IP 를 바꿔 가며 들어오는 대입을 묶는다. 한 사무실 NAT 는 IP 하나라 IP 축(100)에 먼저 걸리므로,
   * 대역 축은 같은 망의 이웃 사무실·공유기 몇 곳이 함께 로그인해도 걸리지 않게 IP 축의 몇 배로 둔다
   */
  loginPerIpBlock: { max: 300, windowSec: 15 * 60 },
  resetPerIp: { max: 20, windowSec: 60 * 60 },
  resetPerEmail: { max: 3, windowSec: 60 * 60 },
  /** 재설정 확인(argon2 해시를 먼저 계산하므로 CPU 소모 방지) */
  resetConfirmPerIp: { max: 30, windowSec: 60 * 60 },
  /** 가입(요청마다 argon2 + 조직 생성). 한 지점 NAT 에서 여럿이 가입하는 경우를 감안해 넓게 */
  signupPerIp: { max: 20, windowSec: 60 * 60 },
  /**
   * 조직 참여 가입(조직 코드). 한 지점이 처음 들어올 때 한 사무실 NAT 에서 수백 명이 함께 가입한다(초기 400명 예상).
   * 조직을 만들지 않고 승인 대기 행만 남으므로 넓게. 코드 대입은 미리보기 규칙이 막는다
   */
  joinSignupPerIp: { max: 500, windowSec: 60 * 60 },
  /**
   * 조직 코드 미리보기(로그인 전). 코드 대입(32^8) 속도를 늦춘다. 한 사무실 400명이 15분 안에 확인·재확인해도 걸리지 않게.
   * 상위자 후보 조회는 확인마다 따라 불리므로 예산을 따로 둔다(joinMembersPerIp)
   */
  joinPreviewPerIp: { max: 1000, windowSec: 15 * 60 },
  joinMembersPerIp: { max: 1000, windowSec: 15 * 60 },
  /** 기기 등록 요청(새 요청이 이전 등록을 취소하므로 남발 = 정상 등록 방해·pending 기기 행 증가) */
  enrollPerUser: { max: 10, windowSec: 60 * 60 },
  enrollPerIp: { max: 100, windowSec: 60 * 60 },
  /** 기기 분실 선언 링크 메일(본인당). 메일 폭탄 방지 */
  keyLossPerUser: { max: 5, windowSec: 60 * 60 },
  /** 분실 선언·취소 링크 확인(로그인 없음). 토큰 대입을 늦춘다 */
  keyLossLinkPerIp: { max: 30, windowSec: 60 * 60 },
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

/**
 * IP 가 속한 대역 키. IPv4 는 /24, IPv6 는 /64(가정·사무실 한 곳에 보통 /64 하나가 나간다).
 * IPv4 매핑 IPv6(::ffff:a.b.c.d)는 IPv4 로 본다. 알아볼 수 없는 값은 그대로 돌려줘 IP 축과 같은 키가 된다
 */
export function ipBlockOf(ip: string): string {
  const v4 = ip.toLowerCase().startsWith('::ffff:') && isIPv4(ip.slice(7)) ? ip.slice(7) : ip;
  if (isIPv4(v4)) return `${v4.split('.').slice(0, 3).join('.')}.0/24`;
  if (!isIPv6(ip)) return ip;
  const [head = '', tail = ''] = ip.toLowerCase().split('%')[0]!.split('::');
  const h = head ? head.split(':') : [];
  const t = ip.includes('::') ? (tail ? tail.split(':') : []) : [];
  const groups = ip.includes('::') ? [...h, ...Array<string>(8 - h.length - t.length).fill('0'), ...t] : h;
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
